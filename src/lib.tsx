import { createClient } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useState, ReactNode, FormEvent } from 'react'

const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const configured = Boolean(url && key)
export const sb = createClient(url || 'http://localhost', key || 'missing', { auth: { flowType: 'pkce' } })
export const HEVY = import.meta.env.VITE_HEVY_ENABLED === 'true'

export type Attr = 'VIG'|'INT'|'CRA'|'RES'|'STW'
export const ATTRS: Attr[] = ['VIG','INT','CRA','RES','STW']
export const NAMES: Record<Attr,string> = { VIG:'Vigor', INT:'Intellect', CRA:'Craft', RES:'Resolve', STW:'Stewardship' }
export const MUSCLES = ['Chest','Back','Shoulders','Biceps','Triceps','Quadriceps','Hamstrings','Glutes','Calves','Core']

/** Today in the browser's timezone, optionally shifted back n days (YYYY-MM-DD) */
export const day = (back = 0) => new Date(Date.now() - back*864e5).toLocaleDateString('en-CA')
const isoWeek = (s: string) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const y = d.getUTCFullYear(); return `${y}-W${String(Math.ceil(((+d - Date.UTC(y,0,1))/864e5 + 1)/7)).padStart(2,'0')}` }
export const doneNow = (x: any) => x.quest_completions.some((c: any) => c.period === (x.repeat === 'once' ? 'once' : x.repeat === 'daily' ? day() : isoWeek(day())))
export const need = (level: number) => 100 + 50*(level-1)
export const intoLevel = (xp: number, level: number) => xp - (100*(level-1) + 25*(level-1)*(level-2))
export const age = (birthday: string) => { const t = day(), y = +t.slice(0,4) - +birthday.slice(0,4); return t.slice(5) < birthday.slice(5) ? y-1 : y }

export type Ctx = { character: any; profile: any; progress: any[]; prof: any; unread: number; version: number
  reload: () => Promise<void>; say: (m: string) => void }
export const App = createContext<Ctx>(null as any)
export const useApp = () => useContext(App)

/** Throws Supabase errors so callers can show them */
export async function q<T = any>(p: PromiseLike<{ data: T; error: any }>): Promise<T> {
  const { data, error } = await p; if (error) throw new Error(error.message); return data
}
/** Loads data, reloading whenever the app state changes */
export function useLoad<T = any>(fn: () => PromiseLike<{ data: any; error: any }>, deps: any[] = []): T[] {
  const { version, say } = useApp(); const [rows, set] = useState<T[]>([])
  useEffect(() => { let live = true; q(fn()).then(d => live && set(d ?? [])).catch(e => say(e.message)); return () => { live = false } }, [version, ...deps])
  return rows
}
/** Run a change, report problems, then refresh everything */
export function useAct() {
  const { reload, say } = useApp(); const [busy, set] = useState(false)
  const act = useCallback(async (fn: () => Promise<string|void>) => {
    set(true)
    try { const m = await fn(); if (m) say(m); await reload(); return true }
    catch (e: any) { say(e.message); return false }
    finally { set(false) }
  }, [reload, say])
  return [act, busy] as const
}

export function Card({ title, children, extra }: { title?: string; children: ReactNode; extra?: ReactNode }) {
  return <section className="card">{title && <div className="row between"><h2>{title}</h2>{extra}</div>}{children}</section>
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="muted">{children}</p>

type Field = { name: string; label: string; type?: string; options?: (string|[string,string])[]; value?: any; optional?: boolean; step?: string }
/** Small form: collects named fields and returns them, blanks as null */
export function Form({ fields, submit, onSubmit }: { fields: Field[]; submit: string; onSubmit: (v: any) => Promise<string|void> }) {
  const [act, busy] = useAct()
  async function go(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = e.currentTarget
    const v = Object.fromEntries([...new FormData(f)].map(([k, x]) => [k, x === '' ? null : x]))
    if (await act(() => onSubmit(v))) f.reset()
  }
  return <form className="row" onSubmit={go} style={{ alignItems: 'flex-end' }}>
    {fields.map(f => <label key={f.name + (f.options ? f.options.length : '')}>{f.label}
      {f.options ? <select name={f.name} defaultValue={f.value}>{f.options.map(o => { const [v,l] = Array.isArray(o) ? o : [o,o]; return <option key={v} value={v}>{l}</option> })}</select>
        : <input name={f.name} type={f.type ?? 'text'} step={f.step ?? (f.type === 'number' ? 'any' : undefined)} defaultValue={f.value} required={!f.optional} />}
    </label>)}
    <button disabled={busy}>{submit}</button>
  </form>
}

export function AttrBars() {
  const { progress } = useApp()
  return <>{ATTRS.map(a => { const p = progress.find(x => x.attribute === a); if (!p) return null
    const have = intoLevel(p.total_xp, p.level), goal = need(p.level)
    return <div className="attr" key={a}>
      <div className="row between"><span><b style={{ color: `var(--${a})` }}>{NAMES[a]}</b> · level {p.level}
        {p.status !== 'steady' && <> <span className={'tag ' + p.status}>{p.status === 'warning' ? 'dormancy warning' : 'deteriorating'}</span></>}</span>
        <span className="muted small">{have} / {goal} EXP</span></div>
      <div className="bar" role="progressbar" aria-label={NAMES[a]} aria-valuenow={have} aria-valuemax={goal}><i style={{ width: `${Math.min(100, 100*have/goal)}%`, background: `var(--${a})` }} /></div>
    </div> })}</>
}
