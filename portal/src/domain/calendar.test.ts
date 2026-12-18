import { describe, expect, it } from 'vitest'
import { HOLIDAYS_2027, addDays, dayKind, dow, isPaidRestDay, nextPaidHoliday, todayKST } from './calendar'
import { POLICY_V7 } from './policy'

describe('휴일 판정 (§8, §10)', () => {
  it('요일 기본값: 일=주휴, 토=무급휴무, 평일=근무', () => {
    expect(dayKind('2027-01-03', POLICY_V7, []).kind).toBe('weekly_holiday') // 일
    expect(dayKind('2027-01-02', POLICY_V7, []).kind).toBe('unpaid_off') // 토
    expect(dayKind('2027-01-04', POLICY_V7, []).kind).toBe('workday') // 월
  })
  it('캘린더 지정이 요일보다 우선', () => {
    expect(dayKind('2027-01-01', POLICY_V7, HOLIDAYS_2027)).toEqual({ kind: 'paid_holiday', name: '신정' })
    expect(dayKind('2027-05-01', POLICY_V7, HOLIDAYS_2027).kind).toBe('labor_day')
  })
  it('유급 휴식일(휴가 차감 금지) 판정', () => {
    expect(isPaidRestDay('labor_day')).toBe(true)
    expect(isPaidRestDay('weekly_holiday')).toBe(true)
    expect(isPaidRestDay('unpaid_off')).toBe(false)
    expect(isPaidRestDay('company_closure')).toBe(false)
  })
  it('2027 시드: 노동절 포함, 날짜 중복 없음, 대체공휴일은 평일', () => {
    const dates = HOLIDAYS_2027.map((h) => h.date)
    expect(new Set(dates).size).toBe(dates.length)
    expect(HOLIDAYS_2027.filter((h) => h.kind === 'labor_day').map((h) => h.date)).toEqual(['2027-05-01'])
    for (const h of HOLIDAYS_2027.filter((x) => x.name.startsWith('대체'))) expect([1, 2, 3, 4, 5]).toContain(dow(h.date))
  })
  it('다음 유급휴일, 날짜 더하기, KST 오늘', () => {
    expect(nextPaidHoliday('2027-04-20', HOLIDAYS_2027)?.date).toBe('2027-05-01')
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01')
    expect(todayKST(new Date('2026-12-31T15:30:00Z'))).toBe('2027-01-01')
  })
})
