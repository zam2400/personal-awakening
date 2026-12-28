import { StrictMode, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, NavLink, Route, Routes } from 'react-router-dom'
import './styles.css'
import { App, configured, q, sb, day, useAct, Form } from './lib'
import { Command, Character, Skills, Codex, Chronicle, Notifications, Settings } from './pages/core'
import Quests from './pages/quests'
import Training from './pages/training'
import { Body, Nutrition } from './pages/body'

const NAV: [string,string,() => any][] = [
  ['/','Command Centre',Command],['/character','Character Sheet',Character],['/quests','Quest Board',Quests],
  ['/training','Training Hall',Training],['/body','Body Observatory',Body],['/nutrition','Nutrition Hall',Nutrition],
  ['/skills','Profession & Skills',Skills],['/codex','Codex',Codex],['/chronicle','Chronicle',Chronicle],
  ['/notifications','Notifications',Notifications],['/settings','Configuration',Settings]]

function Auth({ recovering }: { recovering: boolean }) {
  const [mode, setMode] = useState<'in'|'up'|'forgot'>('in'); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  async function go(e: any) {
    e.preventDefault(); setBusy(true); setMsg('')
    const { email, password } = Object.fromEntries(new FormData(e.currentTarget)) as any
    const redirectTo = location.origin + location.pathname
    const { data, error }: any = recovering ? await sb.auth.updateUser({ password })
      : mode === 'in' ? await sb.auth.signInWithPassword({ email, password })
      : mode === 'up' ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } })
      : await sb.auth.resetPasswordForEmail(email, { redirectTo })
    setBusy(false)
    if (error) setMsg(error.message)
    else if (recovering) location.reload()
    else if (mode === 'up' && !data.session) setMsg('Check your email to confirm your account.')
    else if (mode === 'forgot') setMsg('If that account exists, a reset link is on its way.')
  }
  return <div className="auth"><h1>The Awakening</h1><p className="muted">Your real deeds, written into a character.</p>
    <section className="card"><form onSubmit={go}>
      {!recovering && <label>Email<input name="email" type="email" required autoComplete="email" /></label>}
      {(recovering || mode !== 'forgot') && <label>{recovering ? 'New password' : 'Password'}<input name="password" type="password" minLength={8} required autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>}
      <button disabled={busy}>{recovering ? 'Set password' : mode === 'in' ? 'Enter' : mode === 'up' ? 'Create account' : 'Send reset link'}</button>
      {msg && <p role="alert">{msg}</p>}
    </form>
    {!recovering && <div className="row between" style={{ marginTop: '.7rem' }}>
      <button className="ghost" onClick={() => setMode(mode === 'up' ? 'in' : 'up')}>{mode === 'up' ? 'I have an account' : 'Create an account'}</button>
      <button className="ghost" onClick={() => setMode('forgot')}>Forgot password</button></div>}
    </section></div>
}

function Onboard() {
  return <div className="auth"><h1>Name your character</h1><section className="card">
    <Form submit="Awaken" fields={[{ name: 'name', label: 'Character name' }, { name: 'birthday', label: 'Birthday (sets Chronicle level)', type: 'date' }]}
      onSubmit={async v => { await q(sb.rpc('create_character', { p_name: v.name, p_birthday: v.birthday, p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })) }} />
  </section></div>
}

function Root() {
  const [session, setSession] = useState<any>(undefined); const [recovering, setRecovering] = useState(false)
  const [state, setState] = useState<any>(null); const [toast, setToast] = useState(''); const [version, setVersion] = useState(0)
  const say = useCallback((m: string) => setToast(m), [])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 6000); return () => clearTimeout(t) }, [toast])
  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = sb.auth.onAuthStateChange((ev, s) => { setSession(s); if (ev === 'PASSWORD_RECOVERY') setRecovering(true) })
    return () => data.subscription.unsubscribe()
  }, [])
  const uid = session?.user?.id
  const reload = useCallback(async () => {
    if (!uid) return
    try {
      const prof = await q(sb.rpc('sync_me'))
      const [character, profile, progress, n] = await Promise.all([
        q(sb.from('characters').select('*').maybeSingle()), q(sb.from('profiles').select('*').maybeSingle()),
        q(sb.from('attribute_progress').select('*')), sb.from('notifications').select('id', { count: 'exact', head: true }).eq('read', false)])
      setState({ uid, prof, character, profile, progress: progress ?? [], unread: n.count ?? 0 }); setVersion(v => v+1)
    } catch (e: any) { say(e.message); setState((s: any) => s ?? { error: e.message }) }
  }, [uid, say])
  useEffect(() => { setState(null); reload() }, [reload])

  if (session === undefined) return null
  if (!session || recovering) return <Auth recovering={recovering && !!session} />
  if (!state) return <div className="auth muted">Reading the Chronicle…</div>
  if (state.error) return <div className="auth"><p className="bad">Could not load: {state.error}</p><button onClick={reload}>Try again</button> <button className="ghost" onClick={() => sb.auth.signOut()}>Sign out</button></div>
  return <App.Provider value={{ ...state, version, reload, say }}>
    {!state.character ? <Onboard /> : <div className="shell">
      <nav aria-label="Main"><div className="brand">The Awakening</div>
        {NAV.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}{to === '/notifications' && state.unread ? ` (${state.unread})` : ''}</NavLink>)}</nav>
      <main><Routes>{NAV.map(([to, label, Page]) => <Route key={to} path={to} element={<><h1>{label}</h1><Page /></>} />)}
        <Route path="*" element={<Command />} /></Routes></main>
    </div>}
    {toast && <div className="toast" role="status" onClick={() => setToast('')}>{toast}</div>}
  </App.Provider>
}

createRoot(document.getElementById('root')!).render(<StrictMode>{configured ? <HashRouter><Root /></HashRouter>
  : <div className="auth"><h1>The Awakening</h1><p>Not connected yet. Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>, then rebuild. See SETUP.md.</p></div>}</StrictMode>)
