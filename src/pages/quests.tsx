import { useState } from 'react'
import { ATTRS, NAMES, Card, Empty, Form, doneNow, q, sb, useAct, useLoad } from '../lib'

const CATS = ['Routine','Progression','Challenge','Recovery','Life']

export default function Quests() {
  const quests = useLoad<any>(() => sb.from('quests').select('*, quest_completions(period,completed_on,xp)').eq('archived', false).order('created_at'))
  const [cat, setCat] = useState('All'); const [act, busy] = useAct()
  const shown = quests.filter(x => cat === 'All' || x.category === cat)
  const chainOpen = (x: any) => !x.previous_quest || quests.find(p => p.id === x.previous_quest)?.quest_completions.length !== 0
  async function complete(x: any) {
    let value: number|null = null
    if (x.target) { const v = prompt(`How many ${x.unit ?? ''}? Target: ${x.target}`); if (v === null) return; value = Number(v) || 0 }
    const evidence = prompt('Evidence or notes (optional)'); if (evidence === null) return
    await act(async () => { const got = await q(sb.rpc('complete_quest', { p_quest: x.id, p_value: value, p_evidence: evidence || null }))
      return got ? `Quest complete: +${got} ${NAMES[x.attribute as 'VIG']} EXP` : 'Already rewarded for this period.' })
  }
  const row = (x: any) => <li key={x.id}>
    <span><b>{x.name}</b> <span className="tag" style={{ color: `var(--${x.attribute})` }}>{NAMES[x.attribute as 'VIG']}</span>
      <br /><span className="small muted">{x.category} · {x.difficulty} · {x.repeat}{x.due_on && ` · due ${x.due_on}`}{x.target && ` · target ${x.target} ${x.unit ?? ''}`}{x.previous_quest && ` · follows “${quests.find(p => p.id === x.previous_quest)?.name ?? 'an archived quest'}”`}</span>
      {x.description && <><br /><span className="small">{x.description}</span></>}</span>
    <span className="row" style={{ flexWrap: 'nowrap' }}>
      <button disabled={busy || doneNow(x) || !chainOpen(x)} onClick={() => complete(x)}>{doneNow(x) ? 'Done' : chainOpen(x) ? 'Complete' : 'Locked'}</button>
      <button className="ghost" aria-label={`Archive ${x.name}`} onClick={() => confirm('Archive this quest?') && act(async () => { await q(sb.from('quests').update({ archived: true }).eq('id', x.id)) })}>✕</button></span></li>
  return <>
    <div className="row" style={{ marginBottom: '1rem' }}>{['All', ...CATS].map(c => <button key={c} className={cat === c ? '' : 'ghost'} onClick={() => setCat(c)}>{c}</button>)}</div>
    <Card title="Open">{shown.some(x => !doneNow(x)) ? <ul className="list">{shown.filter(x => !doneNow(x)).map(row)}</ul> : <Empty>Nothing open here. Forge a new quest below.</Empty>}</Card>
    {shown.some(doneNow) && <Card title="Fulfilled"><ul className="list">{shown.filter(doneNow).map(row)}</ul></Card>}
    <Card title="Forge a quest"><Form submit="Add quest" fields={[
      { name: 'name', label: 'Name' }, { name: 'description', label: 'Description', optional: true },
      { name: 'attribute', label: 'Attribute', options: ATTRS.map(a => [a, NAMES[a]] as [string,string]) },
      { name: 'category', label: 'Category', options: CATS, value: 'Life' },
      { name: 'difficulty', label: 'Difficulty', options: ['Trivial','Easy','Normal','Hard','Epic'], value: 'Normal' },
      { name: 'repeat', label: 'Repeats', options: ['once','daily','weekly'] },
      { name: 'xp_override', label: 'Custom EXP (1–100)', type: 'number', step: '1', optional: true },
      { name: 'due_on', label: 'Due date', type: 'date', optional: true },
      { name: 'target', label: 'Numeric target', type: 'number', optional: true }, { name: 'unit', label: 'Unit', optional: true },
      { name: 'previous_quest', label: 'Comes after (chain)', options: [['','None'], ...quests.map(x => [x.id, x.name] as [string,string])] }]}
      onSubmit={async v => { await q(sb.from('quests').insert(v)); return 'Quest added.' }} /></Card></>
}
