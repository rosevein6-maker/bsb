/** 시각 변환 도우미. 모든 근무 시각은 "근무일 00:00(KST)부터의 분"으로 다룬다. */

const KST_OFFSET_MS = 9 * 3600_000

export function hhmmToMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function minToHhmm(min: number): string {
  const m = ((min % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** 근무일 KST 자정의 UTC 밀리초 */
export function kstMidnightMs(date: string): number {
  const [y, mo, d] = date.split('-').map(Number)
  return Date.UTC(y, mo - 1, d) - KST_OFFSET_MS
}

/** ISO 시각 → 근무일 자정부터의 분 (다음 날이면 1440 이상) */
export function isoToDayMinutes(iso: string, workDate: string): number {
  return Math.floor((Date.parse(iso) - kstMidnightMs(workDate)) / 60000)
}

/** 근무일 + HH:MM(+다음 날 여부) → ISO */
export function dayTimeToIso(workDate: string, hhmm: string, nextDay = false): string {
  return new Date(kstMidnightMs(workDate) + (hhmmToMin(hhmm) + (nextDay ? 1440 : 0)) * 60000).toISOString()
}

/** ISO 시각의 KST 날짜 */
export function kstDateOf(iso: string): string {
  return new Date(Date.parse(iso) + KST_OFFSET_MS).toISOString().slice(0, 10)
}

/** 분 → "8시간 30분" */
export function fmtMinutes(min: number): string {
  if (min === 0) return '0분'
  const sign = min < 0 ? '-' : ''
  const a = Math.abs(min)
  const h = Math.floor(a / 60)
  const m = a % 60
  return sign + [h ? `${h}시간` : '', m ? `${m}분` : ''].filter(Boolean).join(' ')
}

/** 분 → "8.5h" (표 표시용) */
export function fmtHours(min: number): string {
  return `${Math.round((min / 60) * 100) / 100}h`
}

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  let t = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))
  const end = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10))
  while (t <= end) {
    out.push(new Date(t).toISOString().slice(0, 10))
    t += 86400_000
  }
  return out
}

export function monthRange(ym: string): { from: string; to: string } {
  const [y, m] = ym.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` }
}

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

/** 날짜가 속한 주의 월요일 (§8① 1주=월~일) */
export function weekMonday(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d))
  const dow = (t.getUTCDay() + 6) % 7
  return new Date(t.getTime() - dow * 86400_000).toISOString().slice(0, 10)
}
