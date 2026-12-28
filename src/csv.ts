// Parser for Hevy's "Export workouts" CSV
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '"') { if (text[i+1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c }
    else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else if (c !== '\r') cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}

export function hevyWorkouts(text: string) {
  const [head, ...rows] = parseCsv(text.replace(/^\uFEFF/, ''))
  const col = (r: string[], n: string) => r[head.indexOf(n)] ?? ''
  if (!head?.includes('exercise_title') || !head.includes('start_time')) throw new Error('This is not a Hevy workout export.')
  const out = new Map<string, any>()
  for (const r of rows) {
    const start = col(r, 'start_time'); if (!start) continue
    const date = new Date(start.replace(',', '')); if (isNaN(+date)) throw new Error(`Unreadable date: ${start}`)
    const id = `${start}|${col(r, 'title')}`
    const w = out.get(id) ?? { source: 'csv', external_id: id, title: col(r, 'title'), started_at: date.toISOString(), performed_on: date.toLocaleDateString('en-CA'), seconds: 0, sets: [] }
    out.set(id, w)
    const lbs = col(r, 'weight_lbs'), kg = col(r, 'weight_kg') || (lbs ? (Number(lbs) * 0.45359237).toFixed(2) : '')
    const reps = col(r, 'reps')
    if (reps) w.sets.push({ exercise: col(r, 'exercise_title'), reps: +reps, weight_kg: kg ? +kg : null, warmup: col(r, 'set_type') === 'warmup' })
    else if (col(r, 'distance_km') || col(r, 'distance_miles')) w.seconds += Number(col(r, 'duration_seconds')) || 0
    else if (col(r, 'duration_seconds')) w.sets.push({ exercise: col(r, 'exercise_title'), reps: 1, warmup: col(r, 'set_type') === 'warmup' })
  }
  return [...out.values()].map(({ seconds, ...w }) => ({ ...w, cardio_minutes: Math.min(600, Math.round(seconds / 60)) }))
    .sort((a, b) => a.started_at.localeCompare(b.started_at))
}
