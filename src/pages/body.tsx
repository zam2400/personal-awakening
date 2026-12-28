import { useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, Empty, Form, day, q, sb, useAct, useApp, useLoad } from '../lib'
import { tip } from './training'

const KINDS: [string,string][] = [['weight','Weight (kg)'],['body_fat','Body fat (%)'],['waist','Waist (cm)'],['chest','Chest (cm)'],['arms','Arms (cm)'],['thighs','Thighs (cm)'],['calves','Calves (cm)'],['neck','Neck (cm)']]
const RANGES: [string,number][] = [['7 days',7],['30 days',30],['90 days',90],['6 months',183],['1 year',365]]
const mean = (a: number[]) => a.length ? Math.round(a.reduce((x,y) => x+y, 0) / a.length * 10) / 10 : null

function Chart({ data, lines }: { data: any[]; lines: [string,string,string?][] }) {
  return data.length ? <ResponsiveContainer height={240}><LineChart data={data}><CartesianGrid stroke="#3a3046" vertical={false} />
    <XAxis dataKey="date" stroke="#9d92a6" tickFormatter={d => d.slice(5)} /><YAxis yAxisId="left" stroke="#9d92a6" domain={['auto','auto']} />
    {lines.some(l => l[2]) && <YAxis yAxisId="right" orientation="right" stroke="#9d92a6" domain={['auto','auto']} />}
    <Tooltip {...tip} /><Legend />{lines.map(([k,c,axis]) => <Line key={k} dataKey={k} stroke={c} yAxisId={axis ?? 'left'} dot={false} connectNulls />)}</LineChart></ResponsiveContainer>
    : <Empty>No readings in this range.</Empty>
}

export function Body() {
  const [range, setRange] = useState(90); const [kind, setKind] = useState('waist'); const [act] = useAct()
  const rows = useLoad<any>(() => sb.from('measurements').select('*').order('measured_on', { ascending: false }).order('id', { ascending: false }).limit(1000))
  const series = (k: string) => { const by: Record<string,number[]> = {}; rows.filter(r => r.kind === k).forEach(r => (by[r.measured_on] ??= []).push(+r.value)); return by }
  const w = series('weight'), bf = series('body_fat'), waist = series('waist'), other = series(kind)
  const rolling = (d: string) => { const from = new Date(Date.parse(d) - 6*864e5).toISOString().slice(0,10)
    return mean(Object.entries(w).filter(([x]) => x >= from && x <= d).flatMap(([,v]) => v)) }
  const dates = (...s: Record<string,number[]>[]) => [...new Set(s.flatMap(Object.keys))].filter(d => d >= day(range-1)).sort()
  return <>
    <div className="row" style={{ marginBottom: '1rem' }}>{RANGES.map(([l,n]) => <button key={n} className={range === n ? '' : 'ghost'} onClick={() => setRange(n)}>{l}</button>)}</div>
    <Card title="Record a measurement"><Form submit="Record" fields={[{ name: 'kind', label: 'Measurement', options: KINDS }, { name: 'value', label: 'Value', type: 'number' }, { name: 'measured_on', label: 'Date', type: 'date', value: day() }]}
      onSubmit={async v => { await q(sb.from('measurements').insert(v)); return 'Recorded.' }} /></Card>
    <Card title="Weight and 7-day average"><Chart data={dates(w).map(d => ({ date: d, weight: mean(w[d]), '7-day average': rolling(d) }))} lines={[['weight','#9d92a6'],['7-day average','#c9a45c']]} /></Card>
    <div className="grid">
      <Card title="Weight against waist"><Chart data={dates(w,waist).map(d => ({ date: d, 'weight kg': w[d] ? mean(w[d]) : null, 'waist cm': waist[d] ? mean(waist[d]) : null }))} lines={[['weight kg','#c9a45c'],['waist cm','#5b8bd0','right']]} /></Card>
      <Card title="Body fat and fat-free mass (estimates)"><Chart data={dates(bf).map(d => ({ date: d, 'body fat %': mean(bf[d]), 'fat-free kg': w[d] ? Math.round(mean(w[d])! * (1 - mean(bf[d])!/100) * 10)/10 : null }))} lines={[['body fat %','#c4554d'],['fat-free kg','#5fa883','right']]} />
        <p className="muted small">Scale body-fat readings are rough. Watch the trend. Fat-free mass needs weight and body fat on the same day.</p></Card>
      <Card title="Circumferences" extra={<select aria-label="Circumference" value={kind} onChange={e => setKind(e.target.value)}>{KINDS.slice(2).map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select>}>
        <Chart data={dates(other).map(d => ({ date: d, [kind]: mean(other[d]) }))} lines={[[kind,'#9a72c9']]} /></Card>
      <Card title="Recent readings">{rows.length ? <ul className="list">{rows.slice(0,12).map(r => <li key={r.id}><span>{KINDS.find(k => k[0] === r.kind)?.[1]}: <b>{r.value}</b><br /><span className="small muted">{r.measured_on} · {r.source}</span></span>
        {r.source === 'manual' && <button className="ghost" aria-label="Delete reading" onClick={() => confirm('Delete this reading?') && act(async () => { await q(sb.from('measurements').delete().eq('id', r.id)) })}>✕</button>}</li>)}</ul> : <Empty>Nothing recorded.</Empty>}</Card>
    </div></>
}

const MEALS = ['Breakfast','Lunch','Dinner','Snack']
export function Nutrition() {
  const { profile } = useApp(); const [act] = useAct(); const [date, setDate] = useState(day()); const [edit, setEdit] = useState<any>(null)
  const entries = useLoad<any>(() => sb.from('nutrition_entries').select('*').gte('eaten_on', day(29)).order('eaten_at'))
  const older = useLoad<any>(() => sb.from('nutrition_entries').select('*').eq('eaten_on', date).order('eaten_at'), [date])
  const saved = useLoad<any>(() => sb.from('saved_meals').select('*').order('name'))
  const bmr = useLoad<any>(() => sb.from('bmr_records').select('*').order('recorded_on').order('id'))
  const sum = (d: string) => entries.filter(e => e.eaten_on === d).reduce((t,e) => t + e.calories, 0)
  const week = Array.from({ length: 7 }, (_,i) => sum(day(i))).filter(Boolean)
  const days = [...new Set(entries.map(e => e.eaten_on))].sort().map(d => ({ date: d as string, kcal: sum(d as string) }))
  const latest = bmr[bmr.length-1]
  const stamp = (d: string) => d === day() ? new Date().toISOString() : new Date(d + 'T12:00:00').toISOString()
  const add = (v: any) => q(sb.from('nutrition_entries').insert({ name: v.name || 'Quick entry', serving: v.serving, calories: v.calories, category: v.category, notes: v.notes, eaten_on: date, eaten_at: stamp(date) }))
  const fields = (x: any = {}) => [{ name: 'name', label: 'Food or meal', optional: true, value: x.name }, { name: 'calories', label: 'Calories (est.)', type: 'number', step: '1', value: x.calories },
    { name: 'serving', label: 'Serving', optional: true, value: x.serving }, { name: 'category', label: 'Meal', options: MEALS, value: x.category ?? 'Snack' }, { name: 'notes', label: 'Notes', optional: true, value: x.notes }]
  return <>
    <div className="grid">
      <Card title="Today"><div className="stat">{sum(day())}</div><div className="muted">estimated kcal</div></Card>
      <Card title="7-day average"><div className="stat">{week.length ? Math.round(week.reduce((a,b)=>a+b,0)/week.length) : '–'}</div><div className="muted">across {week.length} logged days</div></Card>
      <Card title="BMR / TDEE"><div className="stat">{latest ? latest.bmr : '–'}</div><div className="muted">latest BMR{latest && profile.activity_factor ? ` · TDEE estimate ${Math.round(latest.bmr * profile.activity_factor)}` : ''}</div>
        <p className="muted small">BMR and TDEE are different, and neither is automatically your calorie target.</p></Card></div>
    <Card title="Food log" extra={<input type="date" aria-label="Log date" value={date} max={day()} onChange={e => setDate(e.target.value || day())} />}>
      <Form key={edit?.id ?? 'new'} submit={edit ? 'Save changes' : 'Add'} fields={fields(edit ?? {})} onSubmit={async v => {
        if (edit) { await q(sb.from('nutrition_entries').update({ ...v, name: v.name || 'Quick entry' }).eq('id', edit.id)); setEdit(null) } else await add(v) }} />
      {edit && <button className="ghost" onClick={() => setEdit(null)}>Cancel edit</button>}
      <ul className="list">{older.map(e => <li key={e.id}><span>{e.name} · <b>{e.calories}</b> kcal<br /><span className="small muted">{e.category}{e.serving && ` · ${e.serving}`}{e.notes && ` · ${e.notes}`}</span></span>
        <span className="row" style={{ flexWrap: 'nowrap' }}><button className="ghost" onClick={() => setEdit(e)}>Edit</button>
          <button className="ghost" onClick={() => act(async () => { await q(sb.from('saved_meals').insert({ name: e.name, serving: e.serving, calories: e.calories, category: e.category })); return 'Saved as a frequent meal.' })}>Keep</button>
          <button className="ghost" aria-label="Delete entry" onClick={() => act(async () => { await q(sb.from('nutrition_entries').delete().eq('id', e.id)) })}>✕</button></span></li>)}</ul></Card>
    {saved.length > 0 && <Card title="Frequent meals"><div className="row">{saved.map(m => <span key={m.id} className="row" style={{ gap: 0 }}>
      <button onClick={() => act(async () => { await add(m); return `Added ${m.name}.` })}>{m.name} · {m.calories}</button>
      <button className="ghost" aria-label={`Forget ${m.name}`} onClick={() => act(async () => { await q(sb.from('saved_meals').delete().eq('id', m.id)) })}>✕</button></span>)}</div></Card>}
    <div className="grid">
      <Card title="Intake, last 30 days"><Chart data={days} lines={[['kcal','#5fa883']]} /></Card>
      <Card title="Weekly BMR"><Form submit="Record BMR" fields={[{ name: 'bmr', label: 'Estimated BMR', type: 'number', step: '1' }, { name: 'method', label: 'Method', options: ['Mifflin-St Jeor','Katch-McArdle','Smart scale','Lab test','Other'] },
        { name: 'recorded_on', label: 'Date', type: 'date', value: day() }, { name: 'weight_kg', label: 'Weight (kg)', type: 'number', optional: true }, { name: 'notes', label: 'Notes', optional: true }]}
        onSubmit={async v => { await q(sb.from('bmr_records').insert(v)) }} />
        <Chart data={bmr.map(b => ({ date: b.recorded_on, BMR: b.bmr }))} lines={[['BMR','#c9a45c']]} /></Card></div></>
}
