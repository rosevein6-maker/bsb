import type { CalendarDay, DayKind, Policy } from './types'

export const DAY_KIND_LABEL: Record<DayKind, string> = {
  workday: '근무일',
  unpaid_off: '무급휴무일',
  weekly_holiday: '주휴일',
  paid_holiday: '유급휴일',
  labor_day: '노동절(유급, 대체 불가)',
  company_closure: '회사 휴업일',
}

/** 휴가를 쓸 필요가 없는(차감 금지) 날인지 — §10① */
export function isPaidRestDay(kind: DayKind): boolean {
  return kind === 'weekly_holiday' || kind === 'paid_holiday' || kind === 'labor_day'
}

export function dow(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

const DOW_KO = ['일', '월', '화', '수', '목', '금', '토']
export function dowKo(date: string): string {
  return DOW_KO[dow(date)]
}

/** 날짜의 근무 구분. 캘린더 지정이 요일 기본값보다 우선한다. */
export function dayKind(date: string, policy: Policy, overrides: CalendarDay[]): { kind: DayKind; name: string } {
  const o = overrides.find((c) => c.date === date)
  if (o) return { kind: o.kind, name: o.name }
  const w = dow(date)
  if (w === policy.weekly_holiday_dow) return { kind: 'weekly_holiday', name: '주휴일' }
  if (!policy.work_days.includes(w)) return { kind: 'unpaid_off', name: '무급휴무일' }
  return { kind: 'workday', name: '' }
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return t.toISOString().slice(0, 10)
}

export function todayKST(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10)
}

/** 오늘 이후(오늘 포함) 첫 유급휴일 */
export function nextPaidHoliday(from: string, overrides: CalendarDay[]): CalendarDay | null {
  return (
    [...overrides]
      .filter((c) => c.date >= from && (c.kind === 'paid_holiday' || c.kind === 'labor_day'))
      .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
  )
}

/**
 * 2027년 법정 공휴일·대체공휴일 + 노동절 (결정 6: 전부 유급휴일).
 * 음력 기반 날짜와 대체공휴일은 매년 정부 고시(인사혁신처·우주항공청 월력요항)와 대조할 것.
 */
export const HOLIDAYS_2027: CalendarDay[] = [
  { date: '2027-01-01', kind: 'paid_holiday', name: '신정', note: '' },
  { date: '2027-02-05', kind: 'paid_holiday', name: '설날 연휴', note: '' },
  { date: '2027-02-06', kind: 'paid_holiday', name: '설날', note: '' },
  { date: '2027-02-07', kind: 'paid_holiday', name: '설날 연휴', note: '일요일과 겹침' },
  { date: '2027-02-08', kind: 'paid_holiday', name: '대체공휴일(설날)', note: '정부 고시 확인' },
  { date: '2027-03-01', kind: 'paid_holiday', name: '삼일절', note: '' },
  { date: '2027-05-01', kind: 'labor_day', name: '노동절', note: '대체 불가(§10③)' },
  { date: '2027-05-05', kind: 'paid_holiday', name: '어린이날', note: '' },
  { date: '2027-05-13', kind: 'paid_holiday', name: '부처님오신날', note: '정부 고시 확인' },
  { date: '2027-06-06', kind: 'paid_holiday', name: '현충일', note: '일요일, 대체공휴일 없음' },
  { date: '2027-08-15', kind: 'paid_holiday', name: '광복절', note: '일요일과 겹침' },
  { date: '2027-08-16', kind: 'paid_holiday', name: '대체공휴일(광복절)', note: '' },
  { date: '2027-09-14', kind: 'paid_holiday', name: '추석 연휴', note: '정부 고시 확인' },
  { date: '2027-09-15', kind: 'paid_holiday', name: '추석', note: '정부 고시 확인' },
  { date: '2027-09-16', kind: 'paid_holiday', name: '추석 연휴', note: '정부 고시 확인' },
  { date: '2027-10-03', kind: 'paid_holiday', name: '개천절', note: '일요일과 겹침' },
  { date: '2027-10-04', kind: 'paid_holiday', name: '대체공휴일(개천절)', note: '' },
  { date: '2027-10-09', kind: 'paid_holiday', name: '한글날', note: '토요일과 겹침' },
  { date: '2027-10-11', kind: 'paid_holiday', name: '대체공휴일(한글날)', note: '' },
  { date: '2027-12-25', kind: 'paid_holiday', name: '성탄절', note: '토요일과 겹침' },
  { date: '2027-12-27', kind: 'paid_holiday', name: '대체공휴일(성탄절)', note: '' },
]
