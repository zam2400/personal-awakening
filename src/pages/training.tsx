import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { MUSCLES, Card, Empty, Form, day, q, sb, useAct, useApp, useLoad } from '../lib'
import { hevyWorkouts } from '../csv'

export const tip = { contentStyle: { background: '#17131d', border: '1px solid #3a3046' } }
const monday = (s: string) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay()+6) % 7)); return d.toLocaleDateString('en-CA') }

export default function Training() {
  const { say } = useApp(); const [act, busy] = useAct()
  const catalog = useLoad<any>(() => sb.from('exercise_catalog').select('*').order('name'))
  const sessions = useLoad<any>(() => sb.from('workout_sessions').select('*, workout_sets(*)').order('performed_on', { ascending: false }).limit(200))
  const [sets, setSets] = useState<any[]>([]); const [lift, setLift] = useState('')
  const find = (n: string) => catalog.find(c => c.name.toLowerCase() === n.toLowerCase())
  const all = sessions.flatMap(s => s.workout_sets.filter((x: any) => x.completed && !x.warmup).map((x: any) => ({ ...x, date: s.performed_on })))
  const week = all.filter(s => s.date >= day(6)), month = all.filter(s => s.date >= day(27))
  const muscles = MUSCLES.map(m => ({ muscle: m,
    primary: week.filter(s => find(s.exercise)?.primary_muscle === m).length,
    secondary: week.filter(s => find(s.exercise)?.secondary_muscles.includes(m)).length,
    days: new Set(month.filter(s => find(s.exercise)?.primary_muscle === m).map(s => s.date)).size }))
  const volume = Object.entries(all.reduce((t: any, s) => { const w = monday(s.date); t[w] = (t[w] ?? 0) + (s.reps ?? 0) * (s.weight_kg ?? 0); return t }, {}))
    .sort().slice(-12).map(([week, kg]) => ({ week: week.slice(5), kg: Math.round(kg as number) }))
  const lifts = [...new Set(all.filter(s => s.weight_kg).map(s => s.exercise))].sort()
  const picked = lift || lifts[0]
  const history = Object.entries(all.filter(s => s.exercise === picked && s.weight_kg).reduce((t: any, s) => { t[s.date] = Math.max(t[s.date] ?? 0, s.weight_kg); return t }, {}))
    .sort().map(([date, kg]) => ({ date: date.slice(5), kg }))
  const record = Math.max(0, ...history.map(h => h.kg as number))
  const unmapped = [...new Set(all.map(s => s.exercise))].filter(n => catalog.length && !find(n))

  async function importCsv(file: File) {
    await act(async () => {
      const list = hevyWorkouts(await file.text()); let xp = 0
      for (let i = 0; i < list.length; i++) { say(`Importing ${i+1} of ${list.length}…`); xp += await q(sb.rpc('log_workout', { w: list[i] })) as number }
      return `Imported ${list.length} workouts, +${xp} EXP.`
    })
  }
  return <>
    <Card title="Record a session">
      <datalist id="ex">{catalog.map(c => <option key={c.id} value={c.name} />)}</datalist>
      <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={e => { e.preventDefault(); const f = e.currentTarget, v: any = Object.fromEntries(new FormData(f))
        setSets([...sets, ...Array.from({ length: Math.min(10, +v.count || 1) }, () => ({ exercise: v.exercise.trim(), reps: +v.reps, weight_kg: v.weight ? +v.weight : null, warmup: !!v.warmup }))]) }}>
        <label>Exercise<input name="exercise" list="ex" required /></label><label>Reps<input name="reps" type="number" min="1" max="1000" required /></label>
        <label>Weight (kg)<input name="weight" type="number" step="any" min="0" /></label><label>Sets<input name="count" type="number" min="1" max="10" defaultValue="3" /></label>
        <label style={{ flexDirection: 'row', flex: '0 0 auto' }}><input name="warmup" type="checkbox" /> warm-up</label><button>Add sets</button></form>
      {sets.length > 0 && <ul className="list">{sets.map((s, i) => <li key={i}><span>{s.exercise}: {s.reps} × {s.weight_kg ?? 'bodyweight'}{s.warmup && ' (warm-up)'}</span>
        <button className="ghost" onClick={() => setSets(sets.filter((_, j) => j !== i))} aria-label="Remove set">✕</button></li>)}</ul>}
      <hr style={{ borderColor: 'var(--edge)' }} />
      <Form submit="Finish session" fields={[{ name: 'title', label: 'Session name', value: 'Training' }, { name: 'performed_on', label: 'Date', type: 'date', value: day() },
        { name: 'cardio_minutes', label: 'Cardio minutes', type: 'number', step: '1', value: 0 }, { name: 'planned', label: 'Was it planned?', options: [['false','No'],['true','Yes']] }]}
        onSubmit={async v => {
          if (!sets.length && !(+v.cardio_minutes > 0)) throw new Error('Add at least one set or some cardio.')
          const got = await q(sb.rpc('log_workout', { w: { ...v, source: 'manual', external_id: crypto.randomUUID(), cardio_minutes: +v.cardio_minutes || 0, planned: v.planned === 'true', sets } }))
          setSets([]); return `Session recorded, +${got} EXP.` }} />
    </Card>
    <Card title="Import from Hevy (CSV)"><p className="muted small">In Hevy, export your workout data and choose the file here. Re-importing never pays twice. Sessions from more than a week before your character was created are kept for graphs but earn no EXP.</p>
      <input type="file" accept=".csv" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = '' }} /></Card>
    <div className="grid">
      <Card title="Muscles this week"><table><thead><tr><th>Muscle</th><th>Sets</th><th>Assisting</th><th>Days / 4 wks</th></tr></thead>
        <tbody>{muscles.map(m => <tr key={m.muscle}><td>{m.muscle}</td><td>{m.primary}</td><td className="muted">{m.secondary}</td><td>{m.days}</td></tr>)}</tbody></table>
        {month.length > 0 && <p className="small">Least trained: {[...muscles].sort((a,b) => a.days - b.days).slice(0,3).map(m => m.muscle).join(', ')}.</p>}
        <p className="muted small">This counts recorded training, not muscle size or strength.</p></Card>
      <Card title="Weekly volume (kg)">{volume.length ? <ResponsiveContainer height={230}><BarChart data={volume}><CartesianGrid stroke="#3a3046" vertical={false} /><XAxis dataKey="week" stroke="#9d92a6" /><YAxis stroke="#9d92a6" /><Tooltip {...tip} /><Bar dataKey="kg" fill="#c4554d" /></BarChart></ResponsiveContainer> : <Empty>No volume yet.</Empty>}</Card>
      <Card title="Exercise progression">{lifts.length ? <><select aria-label="Exercise" value={picked} onChange={e => setLift(e.target.value)}>{lifts.map(l => <option key={l}>{l}</option>)}</select>
        <p>Personal record: <b>{record} kg</b></p><ResponsiveContainer height={200}><LineChart data={history}><CartesianGrid stroke="#3a3046" vertical={false} /><XAxis dataKey="date" stroke="#9d92a6" /><YAxis stroke="#9d92a6" /><Tooltip {...tip} /><Line dataKey="kg" stroke="#c9a45c" /></LineChart></ResponsiveContainer></> : <Empty>Log a weighted exercise to see it here.</Empty>}</Card>
      <Card title="Sessions">{sessions.length ? <ul className="list">{sessions.slice(0,10).map(s => <li key={s.id}><span>{s.title}<br /><span className="small muted">{s.performed_on} · {s.workout_sets.length} sets{s.cardio_minutes > 0 && ` · ${s.cardio_minutes} min cardio`}</span></span><span className="tag">{s.source}</span></li>)}</ul> : <Empty>No sessions yet.</Empty>}</Card>
    </div>
    <Card title="Map an exercise to muscles">{unmapped.length > 0 && <p className="small">Unmapped: {unmapped.join(', ')}</p>}
      <Form submit="Save mapping" fields={[{ name: 'name', label: 'Exercise name' }, { name: 'primary_muscle', label: 'Primary', options: MUSCLES },
        { name: 'secondary', label: 'Secondary', options: [['','None'], ...MUSCLES.map(m => [m,m] as [string,string])] }]}
        onSubmit={async v => { await q(sb.from('exercise_catalog').insert({ name: v.name.trim(), primary_muscle: v.primary_muscle, secondary_muscles: v.secondary ? [v.secondary] : [] })); return 'Mapped.' }} /></Card></>
}
