// Dates are stored as local "YYYY-MM-DD" strings; these helpers never touch UTC.

export function parseLocal(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function toYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

export function isWeekendYMD(ymd: string): boolean {
  const dow = parseLocal(ymd).getDay()
  return dow === 0 || dow === 6
}

// Counts business days only (Mon–Fri); day 1 = startDate
export function endDateOf(start: string, dur: number): string {
  const d = parseLocal(start)
  let count = 1
  while (count < dur) {
    d.setDate(d.getDate() + 1)
    const dow = d.getDay()
    if (dow !== 0 && dow !== 6) count++
  }
  return toYMD(d)
}

// Every business day from start to end (inclusive).
export function businessDaysBetween(start: string, end: string): string[] {
  const out: string[] = []
  const d = parseLocal(start), last = parseLocal(end)
  while (d <= last) {
    const ymd = toYMD(d)
    if (!isWeekendYMD(ymd)) out.push(ymd)
    d.setDate(d.getDate() + 1)
  }
  return out
}

export function todayYMD(): string { return toYMD(new Date()) }
