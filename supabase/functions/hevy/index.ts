// Hevy OAuth, sync and webhook. Tokens and the client secret never reach the browser.
//
// UNCONFIRMED until Hevy approves your app and gives you their documentation: the OAuth
// URLs (set as secrets), token response field names, webhook body and signature encoding.
// Check each place marked CONFIRM before switching the feature on.
//
// Deploy with: supabase functions deploy hevy --no-verify-jwt   (this file checks auth itself)
import { createClient } from 'npm:@supabase/supabase-js@2'

const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing secret ${k}`); return v }
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'))
const API = 'https://api.hevyapp.com/v1'
const SCOPES = 'read-workout read-exercise read-body-measurement'
const redirectUri = () => `${env('SUPABASE_URL')}/functions/v1/hevy/callback`
const cors = () => ({ 'Access-Control-Allow-Origin': new URL(env('SITE_URL')).origin, 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(), 'Content-Type': 'application/json' } })
const ok = <T>({ data, error }: { data: T; error: any }) => { if (error) throw new Error(error.message); return data }

// ---- token encryption (AES-256-GCM) ----
const key = async () => crypto.subtle.importKey('raw', Uint8Array.from(atob(env('TOKEN_KEY')), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt','decrypt'])
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
async function seal(text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return b64(iv) + '.' + b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(text))))
}
async function open(s: string) {
  const [iv, data] = s.split('.').map(p => Uint8Array.from(atob(p), c => c.charCodeAt(0)))
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(), data))
}

async function tokenRequest(params: Record<string,string>) { // CONFIRM request format
  const res = await fetch(env('HEVY_TOKEN_URL'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, client_id: env('HEVY_CLIENT_ID'), client_secret: env('HEVY_CLIENT_SECRET') }) })
  if (!res.ok) throw new Error(`Hevy token request failed (${res.status})`)
  return await res.json()
}
const tokens = async (t: any) => ({ access_token: await seal(t.access_token), refresh_token: await seal(t.refresh_token),
  expires_at: new Date(Date.now() + (t.expires_in ?? 3600) * 1000).toISOString() })

/** Returns a valid access token. Refresh tokens are single use, so only one caller may refresh at a time. */
async function accessToken(user: string): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const c = ok(await db.from('hevy_connections').select('*').eq('user_id', user).single()) as any
    if (Date.parse(c.expires_at) > Date.now() + 60_000) return open(c.access_token)
    // atomic claim: the update only matches if nobody else holds the lock and the token is unchanged
    const claimed = ok(await db.from('hevy_connections').update({ refresh_lock_until: new Date(Date.now() + 30_000).toISOString() })
      .eq('user_id', user).eq('refresh_token', c.refresh_token).lt('refresh_lock_until', new Date().toISOString()).select('user_id')) as any[]
    if (!claimed.length) { await new Promise(r => setTimeout(r, 1000)); continue }
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: await open(c.refresh_token) })
    ok(await db.from('hevy_connections').update({ ...await tokens(t), refresh_lock_until: new Date(0).toISOString() }).eq('user_id', user))
    return t.access_token
  }
  throw new Error('Token refresh is busy; try again')
}

async function hevyGet(user: string, path: string) {
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${await accessToken(user)}` } })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Hevy request failed (${res.status})`)
  return await res.json()
}

async function importWorkout(user: string, w: any) {
  let seconds = 0; const sets: any[] = []
  for (const ex of w.exercises ?? []) for (const s of ex.sets ?? []) {
    if (s.reps != null) sets.push({ exercise: ex.title, reps: s.reps, weight_kg: s.weight_kg, warmup: s.type === 'warmup' })
    else if (s.distance_meters) seconds += s.duration_seconds ?? 0
    else if (s.duration_seconds) sets.push({ exercise: ex.title, reps: 1, warmup: s.type === 'warmup' })
  }
  ok(await db.rpc('ingest_workout', { u: user, w: { source: 'hevy', external_id: w.id, title: w.title, started_at: w.start_time,
    cardio_minutes: Math.min(600, Math.round(seconds / 60)), sets } }))
}

async function sync(user: string) {
  const started = new Date().toISOString(); let imported = 0
  try {
    const c = ok(await db.from('hevy_connections').select('last_synced_at').eq('user_id', user).single()) as any
    if (!c.last_synced_at) {
      for (let page = 1; page <= 100; page++) {
        const r = await hevyGet(user, `/workouts?page=${page}&pageSize=10`); if (!r?.workouts?.length) break
        for (const w of r.workouts) { await importWorkout(user, w); imported++ }
        if (page >= r.page_count) break
      }
    } else {
      for (let page = 1; page <= 100; page++) {
        const r = await hevyGet(user, `/workouts/events?page=${page}&pageSize=10&since=${encodeURIComponent(c.last_synced_at)}`); if (!r?.events?.length) break
        for (const e of r.events) {
          if (e.type === 'deleted') ok(await db.from('workout_sessions').delete().eq('user_id', user).eq('source', 'hevy').eq('external_id', e.id))
          else { await importWorkout(user, e.workout); imported++ }
        }
        if (page >= r.page_count) break
      }
    }
    const m = await hevyGet(user, '/body_measurements?page=1&pageSize=10') // CONFIRM field names
    for (const b of m?.body_measurements ?? []) for (const [field, kind] of [['weight_kg','weight'],['fat_percent','body_fat'],['waist','waist'],['chest_cm','chest'],['neck_cm','neck']])
      if (b[field] > 0) ok(await db.from('measurements').upsert({ user_id: user, kind, value: b[field], measured_on: b.date, source: 'hevy', external_id: `${b.date}:${kind}` }, { onConflict: 'user_id,source,external_id' }))
    ok(await db.from('hevy_connections').update({ last_synced_at: started, last_error: null }).eq('user_id', user))
  } catch (e) {
    await db.from('hevy_connections').update({ last_error: (e as Error).message }).eq('user_id', user); throw e
  }
  return imported
}

async function processPending(user: string) {
  const rows = ok(await db.from('hevy_webhook_events').select('*').eq('user_id', user).neq('status', 'done').limit(20)) as any[]
  for (const ev of rows) {
    try {
      const r = await hevyGet(user, `/workouts/${encodeURIComponent(ev.workout_id)}`)
      if (r) await importWorkout(user, r.workout ?? r)
      await db.from('hevy_webhook_events').update({ status: 'done', error: null }).eq('event_key', ev.event_key)
    } catch (e) { await db.from('hevy_webhook_events').update({ status: 'failed', error: (e as Error).message }).eq('event_key', ev.event_key) }
  }
}

async function webhook(req: Request) {
  const raw = new Uint8Array(await req.arrayBuffer())
  const hk = await crypto.subtle.importKey('raw', new TextEncoder().encode(env('HEVY_WEBHOOK_SECRET')), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const given = (req.headers.get('Hevy-Signature') ?? '').replace(/^sha256=/, '') // CONFIRM encoding
  let sig: Uint8Array<ArrayBuffer>
  try { sig = /^[0-9a-f]{64}$/i.test(given) ? Uint8Array.from(given.match(/../g)!, h => parseInt(h, 16)) : Uint8Array.from(atob(given), c => c.charCodeAt(0)) }
  catch { return new Response('bad signature', { status: 401 }) }
  if (!await crypto.subtle.verify('HMAC', hk, sig, raw)) return new Response('bad signature', { status: 401 })
  const body = JSON.parse(new TextDecoder().decode(raw))
  const workout = body.workoutId ?? body.payload?.workoutId, hevyUser = body.userId ?? body.payload?.userId // CONFIRM body shape
  const c = ok(await db.from('hevy_connections').select('user_id').eq('hevy_user_id', String(hevyUser)).maybeSingle()) as any
  if (c && workout) {
    // same event twice -> same key; an edited workout is picked up by the next sync
    const { error } = await db.from('hevy_webhook_events').insert({ event_key: body.id ?? `${c.user_id}:${workout}`, user_id: c.user_id, workout_id: workout })
    if (error && error.code !== '23505') return new Response('retry', { status: 500 })
    // answer at once, import afterwards
    ;(globalThis as any).EdgeRuntime.waitUntil(processPending(c.user_id))
  }
  return new Response('ok')
}

async function callback(url: URL) {
  const back = (msg: string) => Response.redirect(`${env('SITE_URL').replace(/\/$/, '')}/?hevy=${msg}#/settings`, 302)
  // delete-and-return makes the state single use
  const s = ok(await db.from('hevy_oauth_states').delete().eq('state', url.searchParams.get('state') ?? '').gt('expires_at', new Date().toISOString()).select('user_id')) as any[]
  const code = url.searchParams.get('code')
  if (!s.length || !code) return back('failed')
  try {
    const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri() })
    const hevyUser = t.user_id ?? t.hevy_user_id ?? t.user?.id // CONFIRM field name
    ok(await db.from('hevy_connections').upsert({ user_id: s[0].user_id, hevy_user_id: hevyUser ? String(hevyUser) : null, ...await tokens(t), last_synced_at: null, last_error: null }))
    ;(globalThis as any).EdgeRuntime.waitUntil(sync(s[0].user_id).catch(console.error))
    return back('connected')
  } catch (e) { console.error(e); return back('failed') }
}

Deno.serve(async req => {
  const url = new URL(req.url)
  try {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors() })
    if (url.pathname.endsWith('/callback')) return await callback(url)
    if (url.pathname.endsWith('/webhook')) return await webhook(req)
    const { data } = await db.auth.getUser(req.headers.get('Authorization')?.replace('Bearer ', '') ?? '')
    const user = data.user?.id; if (!user) return json({ error: 'Not signed in' }, 401)
    const { action } = await req.json()
    if (action === 'start') {
      const state = b64(crypto.getRandomValues(new Uint8Array(32)))
      ok(await db.from('hevy_oauth_states').insert({ state, user_id: user, expires_at: new Date(Date.now() + 600_000).toISOString() }))
      return json({ url: `${env('HEVY_AUTHORIZE_URL')}?` + new URLSearchParams({ response_type: 'code', client_id: env('HEVY_CLIENT_ID'), redirect_uri: redirectUri(), scope: SCOPES, state }) })
    }
    if (action === 'sync') { await processPending(user); return json({ imported: await sync(user) }) }
    if (action === 'disconnect') { ok(await db.rpc('purge_hevy', { u: user })); return json({ disconnected: true }) } // CONFIRM whether Hevy needs a revoke call
    return json({ error: 'Unknown action' }, 400)
  } catch (e) { console.error(e); return json({ error: (e as Error).message }, 500) }
})
