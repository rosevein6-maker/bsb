/**
 * 하루 근무 분류 엔진 (§8, §9, §22, §25). 순수 함수.
 * - 평일 소정근로시간 초과 → 평일연장
 * - 무급휴무일(토요일 등) 근로 → 휴무일근로 (고정연장 대상에 합산)
 * - 주휴일·유급휴일·노동절 근로 → 휴일근로 (고정연장과 별도)
 * - 22:00~06:00 → 야간 (중복 태그)
 * - 지각·조퇴는 "일하지 않은 소정근로 분"으로만 기록한다. 결근으로 바꾸거나 휴가를 차감하지 않는다(§25②).
 */
import { isPaidRestDay } from './calendar'
import { hhmmToMin, isoToDayMinutes } from './time'
import type { DayKind, Employee, LeaveUnit, Policy, TimeRecord, WorkRequest } from './types'

type Interval = [number, number]

function overlap(a: Interval, b: Interval): number {
  return Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]))
}

/** 하루 일정 (승인된 휴가·무급 처리 반영) */
export interface DaySchedule {
  scheduled: number // 그날 소정근로 분
  start: number // 소정 시작(분)
  end: number // 소정 종료(분)
  lunch: Interval // 기본 휴게 구간
  leaveUnit: LeaveUnit | null
  fullDayOff: 'leave' | 'unpaid_leave' | 'absence' | 'suspension' | 'statutory_leave' | null
}

export function dailyScheduledMinutes(emp: Pick<Employee, 'weekly_hours'>, policy: Policy): number {
  const perDay = Math.round((emp.weekly_hours * 60) / policy.work_days.length)
  return Math.min(perDay, policy.daily_minutes)
}

export function daySchedule(
  date: string,
  kind: DayKind,
  emp: Pick<Employee, 'weekly_hours'>,
  policy: Policy,
  approved: WorkRequest[],
): DaySchedule {
  const lunch: Interval = [hhmmToMin(policy.break_default[0]), hhmmToMin(policy.break_default[1])]
  const start = hhmmToMin(policy.work_start)
  const base = dailyScheduledMinutes(emp, policy)
  const fullEnd = start + base + (base > 240 ? lunch[1] - lunch[0] : 0)
  const none: DaySchedule = { scheduled: 0, start, end: start, lunch, leaveUnit: null, fullDayOff: null }
  if (kind !== 'workday' && kind !== 'company_closure') return none

  const onDay = approved.filter((r) => r.status === 'approved' && r.date_from <= date && date <= r.date_to)
  const full = onDay.find(
    (r) =>
      (r.kind === 'leave' && r.unit === 'DAY') ||
      r.kind === 'unpaid_leave' ||
      r.kind === 'absence' ||
      r.kind === 'suspension' ||
      r.kind === 'statutory_leave',
  )
  if (full) return { ...none, fullDayOff: full.kind as DaySchedule['fullDayOff'], leaveUnit: full.kind === 'leave' ? 'DAY' : null }
  if (kind === 'company_closure') return none // 휴업일: 근무 의무 없음, 무급 처리 금지(§23③)

  const half = onDay.find((r) => r.kind === 'leave' && (r.unit === 'HALF_AM' || r.unit === 'HALF_PM'))
  if (half) {
    // 반차일: 오전 09~13 / 오후 14~18, 휴게는 13~14로 이동 (결정 2)
    const am: Interval = [hhmmToMin(policy.half_day_am[0]), hhmmToMin(policy.half_day_am[1])]
    const pm: Interval = [hhmmToMin(policy.half_day_pm[0]), hhmmToMin(policy.half_day_pm[1])]
    const work = half.unit === 'HALF_AM' ? pm : am
    return {
      scheduled: Math.round(base / 2),
      start: work[0],
      end: work[1],
      lunch: [am[1], pm[0]],
      leaveUnit: half.unit,
      fullDayOff: null,
    }
  }
  // 소정 4시간 이하(단시간 등)는 기본 점심 휴게를 자동 적용하지 않는다 → 휴게 부족은 경고로 표시
  const dayLunch: Interval = base > 240 ? lunch : [fullEnd, fullEnd]
  return { scheduled: base, start, end: fullEnd, lunch: dayLunch, leaveUnit: null, fullDayOff: null }
}

export interface DayResult {
  date: string
  kind: DayKind
  open: boolean // 퇴근 기록 없음
  work: number // 실근로 분
  regular: number // 소정 내 근로
  weekdayOT: number // 평일 연장
  offdayWork: number // 무급휴무일 근로
  holidayWork: number // 휴일근로
  holidayOver8: number // 휴일근로 중 8시간 초과분
  night: number // 야간(22~06)
  late: number // 지각으로 일하지 않은 소정 분
  early: number // 조퇴로 일하지 않은 소정 분
  breakMinutes: number
  breakShort: number // 법정 휴게 부족분(경고)
}

export function emptyDay(date: string, kind: DayKind): DayResult {
  return {
    date, kind, open: false, work: 0, regular: 0, weekdayOT: 0, offdayWork: 0, holidayWork: 0,
    holidayOver8: 0, night: 0, late: 0, early: 0, breakMinutes: 0, breakShort: 0,
  }
}

/** 소정 구간 중 휴게를 뺀 분 */
function scheduledMinutesIn(seg: Interval, lunch: Interval): number {
  return Math.max(0, seg[1] - seg[0]) - overlap(seg, lunch)
}

export function classifyDay(rec: TimeRecord, kind: DayKind, sched: DaySchedule, policy: Policy): DayResult {
  const r = emptyDay(rec.work_date, kind)
  const inMin = isoToDayMinutes(rec.clock_in, rec.work_date)
  if (!rec.clock_out) return { ...r, open: true }
  const outMin = isoToDayMinutes(rec.clock_out, rec.work_date)
  const span = Math.max(0, outMin - inMin)

  // 휴게 (§8②③): 기본 휴게 구간과 겹친 시간을 휴게로 보고, 휴게 중 근무분은 근로로 넣는다.
  const skipAllowed = rec.skip_break && span === 240
  let brk: Interval = [0, 0]
  if (!skipAllowed) {
    const ovStart = Math.max(inMin, sched.lunch[0])
    const ovLen = overlap([inMin, outMin], sched.lunch)
    const len = Math.max(0, ovLen - Math.max(0, rec.break_work_minutes))
    brk = [ovStart, ovStart + len]
  }
  const breakMinutes = brk[1] - brk[0]
  const work = span - breakMinutes
  const required = work >= 480 ? policy.break_over8h_minutes : work >= 240 ? policy.break_over4h_minutes : 0
  r.breakMinutes = breakMinutes
  r.breakShort = skipAllowed ? 0 : Math.max(0, required - breakMinutes)
  r.work = work

  // 야간 (22:00~06:00), 전날 밤·당일 새벽·다음 날 새벽까지
  const [ns, ne] = [hhmmToMin(policy.night_window[0]), hhmmToMin(policy.night_window[1])]
  const nights: Interval[] = [
    [ns - 1440, ne],
    [ns, ne + 1440],
    [ns + 1440, ne + 2880],
  ]
  const segs: Interval[] =
    breakMinutes > 0
      ? [
          [inMin, brk[0]],
          [brk[1], outMin],
        ]
      : [[inMin, outMin]]
  r.night = segs.reduce((s, seg) => s + nights.reduce((t, n) => t + overlap(seg, n), 0), 0)

  if (isPaidRestDay(kind)) {
    r.holidayWork = work
    r.holidayOver8 = Math.max(0, work - 480)
  } else if (kind === 'unpaid_off') {
    r.offdayWork = work
  } else {
    r.regular = Math.min(work, sched.scheduled)
    r.weekdayOT = Math.max(0, work - sched.scheduled)
    if (sched.scheduled > 0) {
      r.late = inMin > sched.start ? scheduledMinutesIn([sched.start, Math.min(inMin, sched.end)], sched.lunch) : 0
      r.early = outMin < sched.end ? scheduledMinutesIn([Math.max(outMin, sched.start), sched.end], sched.lunch) : 0
    }
  }
  return r
}

export interface MonthSummary {
  work: number
  regular: number
  weekdayOT: number
  offdayWork: number
  T: number // 고정연장 대상시간 = 평일연장 + 휴무일근로 (§22② 표)
  holidayWork: number
  holidayOver8: number
  night: number
  late: number
  early: number
  breakShortDays: number
  leaveDays: number // 월차·연차 사용일 (반차 0.5)
  unpaidFullDays: number // 전일 무급(결근·무급휴무·정직)
  statutoryDays: number
  openDays: number
  missing: string[] // 기록 없는 소정근로일
}

export interface MonthInput {
  emp: Employee
  dates: string[]
  today: string
  kindOf: (date: string) => DayKind
  policyOf: (date: string) => Policy
  records: TimeRecord[]
  approved: WorkRequest[]
}

export function classifyMonth(input: MonthInput): { days: Array<DayResult & { sched: DaySchedule; record: TimeRecord | null }>; sum: MonthSummary } {
  const { emp, dates, today, kindOf, policyOf, records, approved } = input
  const sum: MonthSummary = {
    work: 0, regular: 0, weekdayOT: 0, offdayWork: 0, T: 0, holidayWork: 0, holidayOver8: 0, night: 0,
    late: 0, early: 0, breakShortDays: 0, leaveDays: 0, unpaidFullDays: 0, statutoryDays: 0, openDays: 0, missing: [],
  }
  const days = dates.map((date) => {
    const kind = kindOf(date)
    const policy = policyOf(date)
    const sched = daySchedule(date, kind, emp, policy, approved)
    const record = records.find((x) => x.work_date === date) ?? null
    const active = emp.hire_date <= date && (!emp.leave_date || emp.leave_date >= date)
    const d = record && active ? classifyDay(record, kind, sched, policy) : emptyDay(date, kind)
    if (active) {
      if (sched.fullDayOff === 'leave') sum.leaveDays += 1
      else if (sched.leaveUnit === 'HALF_AM' || sched.leaveUnit === 'HALF_PM') sum.leaveDays += 0.5
      if (sched.fullDayOff === 'statutory_leave') sum.statutoryDays += 1
      if (sched.fullDayOff === 'absence' || sched.fullDayOff === 'unpaid_leave' || sched.fullDayOff === 'suspension')
        sum.unpaidFullDays += 1
      if (!record && sched.scheduled > 0 && date < today) sum.missing.push(date)
    }
    return { ...d, sched, record }
  })
  for (const d of days) {
    sum.work += d.work
    sum.regular += d.regular
    sum.weekdayOT += d.weekdayOT
    sum.offdayWork += d.offdayWork
    sum.holidayWork += d.holidayWork
    sum.holidayOver8 += d.holidayOver8
    sum.night += d.night
    sum.late += d.late
    sum.early += d.early
    if (d.breakShort > 0) sum.breakShortDays += 1
    if (d.open) sum.openDays += 1
  }
  sum.T = sum.weekdayOT + sum.offdayWork
  return { days, sum }
}
