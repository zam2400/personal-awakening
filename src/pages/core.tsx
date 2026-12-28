import { Link } from 'react-router-dom'
import { ATTRS, NAMES, AttrBars, Card, Empty, Form, HEVY, age, day, doneNow, need, intoLevel, q, sb, useAct, useApp, useLoad } from '../lib'

const when = (t: string) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

function NextRank() {
  const { prof } = useApp(), n = prof.next
  if (!n) return <p>You stand at the highest rank.</p>
  return <><p>Next rank: <b>{n.rank}</b></p><ul className="list">
    {[['Mastery level', prof.level, n.min_level], ['Quests completed', prof.quests, n.quests_required], ['Skills unlocked', prof.skills, n.skills_required]].map(([l, have, want]) =>
      <li key={l}><span>{l}</span><span className={have >= want ? 'good' : 'muted'}>{have} / {want}</span></li>)}</ul></>
}

export function Command() {
  const quests = useLoad(() => sb.from('quests').select('*, quest_completions(period)').eq('archived', false).order('due_on'))
  const training = useLoad(() => sb.from('workout_sessions').select('*').order('performed_on', { ascending: false }).limit(3))
  const notes = useLoad(() => sb.from('notifications').select('*').order('id', { ascending: false }).limit(5))
  const { progress, prof, character } = useApp()
  const open = quests.filter((x: any) => !doneNow(x))
  const slipping = progress.filter(p => p.status !== 'steady')
  return <>
    <p className="muted">{character.name} · Chronicle level {age(character.birthday)} · {prof.rank} Artificer</p>
    {slipping.length > 0 && <Card title="Deterioration warnings"><ul className="list">{slipping.map(p =>
      <li key={p.attribute}><span>{NAMES[p.attribute as 'VIG']}: {p.idle_days} days without qualifying activity</span><span className={'tag ' + p.status}>{p.status}</span></li>)}</ul></Card>}
    <div className="grid">
      <Card title="Attributes"><AttrBars /></Card>
      <Card title="Active quests" extra={<Link to="/quests">Quest Board</Link>}>
        {open.length ? <ul className="list">{open.slice(0, 6).map((x: any) => <li key={x.id}><span>{x.name}</span><span className="tag">{NAMES[x.attribute as 'VIG']}</span></li>)}</ul>
          : <Empty>No quests yet. Write your first one on the Quest Board.</Empty>}</Card>
      <Card title="Artificer"><div className="stat">{prof.mastery}</div><div className="muted small">mastery score</div><NextRank /></Card>
      <Card title="Recent training">{training.length ? <ul className="list">{training.map((w: any) => <li key={w.id}><span>{w.title}</span><span className="muted">{when(w.performed_on)}</span></li>)}</ul> : <Empty>No sessions recorded.</Empty>}</Card>
      <Card title="Notifications">{notes.map((n: any) => <p key={n.id} className="small"><b>{n.kind}:</b> {n.message}</p>)}</Card>
    </div></>
}

export function Character() {
  const { character, prof, progress, profile } = useApp()
  const skills = useLoad(() => sb.from('unlocked_skills').select('skill_catalog(name,tree)'))
  const feats = useLoad(() => sb.from('chronicle_events').select('*').in('kind', ['achievement','training','rank']).order('id', { ascending: false }))
  const weight = useLoad(() => sb.from('measurements').select('*').eq('kind','weight').order('measured_on', { ascending: false }).limit(1))
  const sessions = useLoad(() => sb.from('workout_sessions').select('id').gte('performed_on', day(29)))
  return <>
    <Card><h2>{character.name}</h2><p>{prof.rank} Artificer · Chronicle level {age(character.birthday)} · mastery {prof.mastery}</p></Card>
    <div className="grid">
      <Card title="Attributes"><AttrBars /><p className="muted small">Highest ever: {ATTRS.map(a => `${NAMES[a]} ${progress.find(p => p.attribute === a)?.highest_level}`).join(', ')}</p></Card>
      <Card title="Condition"><ul className="list">{progress.map(p => <li key={p.attribute}><span>{NAMES[p.attribute as 'VIG']}</span><span className={'tag ' + p.status}>{p.status} · {p.idle_days}d idle</span></li>)}</ul></Card>
      <Card title="Skills">{skills.length ? <ul className="list">{skills.map((s: any) => <li key={s.skill_catalog.name}><span>{s.skill_catalog.name}</span><span className="muted">{s.skill_catalog.tree}</span></li>)}</ul> : <Empty>None unlocked yet.</Empty>}</Card>
      <Card title="Achievements">{feats.length ? <ul className="list">{feats.map((f: any) => <li key={f.id}>{f.title}</li>)}</ul> : <Empty>Your first awaits.</Empty>}</Card>
      <Card title="Training and body"><p>{sessions.length} training sessions in the last 30 days.</p>
        <p>{weight[0] ? `Latest weight: ${(weight[0] as any).value} kg (${when((weight[0] as any).measured_on)})` : 'No weight recorded.'}</p>
        <p className="muted small">Timezone: {profile?.timezone}</p></Card>
    </div></>
}

export function Skills() {
  const { progress, prof } = useApp()
  const all = useLoad(() => sb.from('skill_catalog').select('*').order('tree').order('tier'))
  const got = useLoad(() => sb.from('unlocked_skills').select('skill_id'))
  const done = useLoad(() => sb.from('quest_completions').select('quests(attribute)'))
  const trees = [...new Set(all.map((s: any) => s.tree))]
  return <><Card title={`${prof.rank} Artificer · level ${prof.level}`}><NextRank />
      <p className="muted small">Mastery = 10% Vigor + 25% Intellect + 30% Craft + 20% Resolve + 15% Stewardship. A rank also needs its milestones.</p></Card>
    <div className="grid">{trees.map(t => <Card key={t} title={t}><ul className="list">{all.filter((s: any) => s.tree === t).map((s: any) => {
      const open = got.some((g: any) => g.skill_id === s.id), lvl = progress.find(p => p.attribute === s.attribute)?.level ?? 1
      const n = done.filter((d: any) => d.quests?.attribute === s.attribute).length
      return <li key={s.id} style={{ opacity: open ? 1 : .65 }}><span><b>{s.name}</b><br /><span className="small muted">{NAMES[s.attribute as 'VIG']} {lvl}/{s.level_required} · quests {n}/{s.quests_required}</span></span>
        <span className="tag">{open ? 'unlocked' : 'sealed'}</span></li> })}</ul></Card>)}</div></>
}

export function Codex() {
  const rules = useLoad(() => sb.from('rule_versions').select('*').order('version', { ascending: false }).limit(1))
  const journal = useLoad(() => sb.from('journal_entries').select('*').order('id', { ascending: false }).limit(50))
  const [act] = useAct(); const c: any = (rules[0] as any)?.config
  return <>{c && <div className="grid">
    <Card title="Earning EXP"><ul className="list">
      <li><span>Strength session</span><span>+{c.session_vig} Vigor</span></li><li><span>Each completed working set</span><span>+{c.set_vig} Vigor</span></li>
      <li><span>Cardio, {c.cardio_min}+ minutes</span><span>+{c.cardio_vig} Vigor, +{c.cardio_per10} per further 10</span></li>
      <li><span>Planned workout kept</span><span>+{c.planned_res} Resolve</span></li><li><span>Training cap per day</span><span>{c.training_daily_cap} Vigor</span></li>
      {Object.entries(c.difficulty).map(([k, v]) => <li key={k}><span>{k} quest</span><span>+{v as number}</span></li>)}</ul></Card>
    <Card title="Levels and decline"><p>Reaching the next level costs 100 + 50 × (level − 1) EXP.</p>
      <p>After the dormancy limit, each further full week removes {c.regress_pct*100}% of the current level's requirement. Protected days do not count. Trivial quests do not reset the clock.</p>
      <table><thead><tr><th>Attribute</th><th>Warning</th><th>Decline</th></tr></thead><tbody>{ATTRS.map(a => <tr key={a}><td>{NAMES[a]}</td><td>{c.inactivity[a][0]} days</td><td>{c.inactivity[a][1]} days</td></tr>)}</tbody></table></Card></div>}
    <Card title="Journal">
      <Form submit="Inscribe" fields={[{ name: 'body', label: 'Entry' }]} onSubmit={async v => { await q(sb.from('journal_entries').insert(v)) }} />
      <ul className="list">{journal.map((j: any) => <li key={j.id}><span>{j.body}<br /><span className="small muted">{when(j.created_at)}</span></span>
        <button className="ghost" onClick={() => act(async () => { await q(sb.from('journal_entries').delete().eq('id', j.id)) })}>Remove</button></li>)}</ul></Card></>
}

export function Chronicle() {
  const rows = useLoad(() => sb.from('chronicle_events').select('*').order('id', { ascending: false }).limit(300))
  const ledger = useLoad(() => sb.from('xp_events').select('*').order('id', { ascending: false }).limit(100))
  return <div className="grid"><Card title="Events"><ul className="list">{rows.map((r: any) => <li key={r.id}><span>{r.title}</span><span className="muted small">{when(r.occurred_at)}</span></li>)}</ul></Card>
    <Card title="EXP ledger">{ledger.length ? <ul className="list">{ledger.map((e: any) => <li key={e.id}><span>{e.reason}<br /><span className="small muted">{NAMES[e.attribute as 'VIG']} · {when(e.activity_on)} · rules v{e.rule_version}</span></span>
      <b className={e.delta < 0 ? 'bad' : 'good'}>{e.delta > 0 ? '+' : ''}{e.delta}</b></li>)}</ul> : <Empty>Every gain and loss will be listed here.</Empty>}</Card></div>
}

export function Notifications() {
  const rows = useLoad(() => sb.from('notifications').select('*').order('id', { ascending: false }).limit(200))
  const [act] = useAct()
  return <Card title="System messages" extra={<button onClick={() => act(async () => { await q(sb.from('notifications').update({ read: true }).eq('read', false)) })}>Mark all read</button>}>
    <ul className="list">{rows.map((n: any) => <li key={n.id} style={{ opacity: n.read ? .6 : 1 }}><span><b>{n.kind}:</b> {n.message}</span><span className="muted small">{when(n.created_at)}</span></li>)}</ul></Card>
}

export function Settings() {
  const { character, profile, say } = useApp(); const [act, busy] = useAct()
  const protections = useLoad(() => sb.from('protection_periods').select('*').order('starts_on', { ascending: false }))
  const rules = useLoad(() => sb.from('deterioration_rules').select('*'))
  const hevy = useLoad(() => sb.rpc('hevy_status').then(r => ({ data: r.data ? [r.data] : [], error: r.error })))[0] as any
  const call = (action: string) => q(sb.functions.invoke('hevy', { body: { action } }))
  return <>
    <Card title="Character"><Form key={character.name + character.birthday} submit="Save" fields={[{ name: 'name', label: 'Name', value: character.name }, { name: 'birthday', label: 'Birthday', type: 'date', value: character.birthday }]}
      onSubmit={async v => { await q(sb.from('characters').update(v).eq('user_id', character.user_id)); return 'Saved.' }} /></Card>
    <Card title="Preferences"><Form key={JSON.stringify(profile)} submit="Save" fields={[
      { name: 'timezone', label: 'Timezone', value: profile.timezone, options: Intl.supportedValuesOf('timeZone').includes(profile.timezone) ? Intl.supportedValuesOf('timeZone') : [profile.timezone, ...Intl.supportedValuesOf('timeZone')] },
      { name: 'weight_threshold', label: 'Weight review threshold (kg)', type: 'number', optional: true, value: profile.weight_threshold ?? '' },
      { name: 'activity_factor', label: 'Activity factor for TDEE (1–2.5)', type: 'number', optional: true, value: profile.activity_factor ?? '' }]}
      onSubmit={async v => { await q(sb.from('profiles').update(v).eq('user_id', profile.user_id)); return 'Saved.' }} /></Card>
    <Card title="Protection periods"><p className="muted small">Pauses decline for illness, injury, planned rest or travel. Can be backdated up to 14 days.</p>
      <Form submit="Declare" fields={[{ name: 'starts_on', label: 'From', type: 'date', value: day() }, { name: 'ends_on', label: 'Until', type: 'date' }, { name: 'reason', label: 'Reason', options: ['Illness','Injury','Planned recovery','Travel','Other'] }]}
        onSubmit={async v => { await q(sb.from('protection_periods').insert(v)); return 'Protection declared.' }} />
      <ul className="list">{protections.map((p: any) => <li key={p.id}><span>{p.reason}: {p.starts_on} to {p.ends_on}</span>
        {p.ends_on >= day() && <button className="ghost" onClick={() => act(async () => { await q(sb.from('protection_periods').delete().eq('id', p.id)) })}>Cancel</button>}</li>)}</ul></Card>
    <Card title="Dormancy limits"><p className="muted small">Your own limits in days. Warning 7–60, decline 14–90.</p>
      <Form submit="Set" fields={[{ name: 'attribute', label: 'Attribute', options: ATTRS.map(a => [a, NAMES[a]] as [string,string]) }, { name: 'warn_days', label: 'Warning after', type: 'number', step: '1' }, { name: 'regress_days', label: 'Decline after', type: 'number', step: '1' }]}
        onSubmit={async v => { await q(sb.from('deterioration_rules').upsert({ ...v, user_id: character.user_id })); return 'Limits set.' }} />
      <ul className="list">{rules.map((r: any) => <li key={r.attribute}>{NAMES[r.attribute as 'VIG']}: warn {r.warn_days}, decline {r.regress_days}</li>)}</ul></Card>
    <Card title="Hevy">{!HEVY ? <Empty>Hevy sync is switched off until Hevy approves this application. Use manual entry or CSV import in the Training Hall.</Empty>
      : hevy?.connected ? <><p>Connected. Last sync: {hevy.last_synced_at ? when(hevy.last_synced_at) : 'never'}</p>{hevy.last_error && <p className="bad">{hevy.last_error}</p>}
        <div className="row"><button disabled={busy} onClick={() => act(async () => { const r: any = await call('sync'); return `Imported ${r.imported} workouts.` })}>Sync now</button>
        <button className="ghost" disabled={busy} onClick={() => confirm('Disconnect Hevy and delete all imported Hevy data?') && act(async () => { await call('disconnect'); return 'Hevy disconnected.' })}>Disconnect</button></div></>
      : <button disabled={busy} onClick={() => act(async () => { const r: any = await call('start'); location.href = r.url })}>Connect Hevy</button>}</Card>
    <Card title="Account"><button className="ghost" onClick={() => sb.auth.signOut().catch(e => say(e.message))}>Sign out</button></Card></>
}
