import { describe, expect, it } from 'vitest'
import { classifyDay, classifyMonth, daySchedule } from './classify'
import { dayKind, HOLIDAYS_2027 } from './calendar'
import { POLICY_V7 } from './policy'
import { dayTimeToIso, daysBetween } from './time'
import type { Employee, TimeRecord, WorkRequest } from './types'

const emp: Employee = {
  id: 'e1', user_id: 'u1', name: 'A', email: 'a@x', hire_date: '2027-01-01', leave_date: null, emp_type: 'regular',
  is_worker: true, weekly_hours: 40, probation_end: null, protected_pregnant: false, protected_minor: false,
}
const rec = (date: string, inT: string, outT: string | null, o: Partial<TimeRecord> = {}): TimeRecord => ({
  id: date, employee_id: 'e1', work_date: date, clock_in: dayTimeToIso(date, inT),
  clock_out: outT === null ? null : dayTimeToIso(date, outT.replace('+', ''), outT.startsWith('+')),
  skip_break: false, break_work_minutes: 0, in_office: null, out_office: null, source: 'app', created_at: '', ...o,
})
const req = (o: Partial<WorkRequest>): WorkRequest => ({
  id: 'r', employee_id: 'e1', kind: 'leave', subkind: null, date_from: '', date_to: '', unit: 'DAY', start_time: null,
  end_time: null, end_next_day: false, minutes: 0, reason: '', timing: null, leave_class: 'contract', details: {},
  warnings: [], status: 'approved', created_at: '', decided_by_email: null, decided_at: null, decision_note: '',
  proposed_from: null, proposed_to: null, original_from: null, original_to: null, company_caused_delay: false, ...o,
})
const day = (r: TimeRecord, approved: WorkRequest[] = [], e: Employee = emp) => {
  const kind = dayKind(r.work_date, POLICY_V7, HOLIDAYS_2027).kind
  return classifyDay(r, kind, daySchedule(r.work_date, kind, e, POLICY_V7, approved), POLICY_V7)
}
// 2027-01-04 월, 01-09 토, 01-10 일
describe('하루 분류 (§8, §22)', () => {
  it('정상 근무 09~18: 8시간, 휴게 1시간, 연장 0', () => {
    expect(day(rec('2027-01-04', '09:00', '18:00'))).toMatchObject({ work: 480, regular: 480, weekdayOT: 0, breakMinutes: 60, late: 0, early: 0, breakShort: 0 })
  })
  it('09~21: 평일연장 3시간', () => {
    expect(day(rec('2027-01-04', '09:00', '21:00'))).toMatchObject({ work: 660, weekdayOT: 180, night: 0 })
  })
  it('09~23: 연장 5시간, 야간 1시간', () => {
    expect(day(rec('2027-01-04', '09:00', '23:00'))).toMatchObject({ weekdayOT: 300, night: 60 })
  })
  it('다음 날 02시 퇴근: 야간 4시간', () => {
    expect(day(rec('2027-01-04', '09:00', '+02:00'))).toMatchObject({ work: 960, weekdayOT: 480, night: 240 })
  })
  it('토요일(무급휴무일) 근로는 휴무일근로', () => {
    expect(day(rec('2027-01-09', '09:00', '14:00'))).toMatchObject({ work: 240, offdayWork: 240, weekdayOT: 0, holidayWork: 0 })
  })
  it('일요일 10시간 근로: 휴일근로, 8시간 초과 1시간', () => {
    expect(day(rec('2027-01-10', '09:00', '20:00'))).toMatchObject({ holidayWork: 600, holidayOver8: 120, weekdayOT: 0 })
  })
  it('노동절·공휴일 근로도 휴일근로', () => {
    expect(day(rec('2027-05-01', '09:00', '13:00')).holidayWork).toBe(180)
    expect(day(rec('2027-01-01', '09:00', '18:00')).holidayWork).toBe(480)
  })
  it('지각 1시간: 일하지 않은 소정 분만 기록, 연장 없음', () => {
    expect(day(rec('2027-01-04', '10:00', '18:00'))).toMatchObject({ late: 60, early: 0, work: 420, weekdayOT: 0 })
  })
  it('지각 시간 중 점심은 빼고 계산', () => {
    expect(day(rec('2027-01-04', '13:30', '18:00')).late).toBe(210)
  })
  it('조퇴 2시간', () => {
    expect(day(rec('2027-01-04', '09:00', '16:00'))).toMatchObject({ early: 120, late: 0 })
  })
  it('늦게 와서 늦게 가면 8시간까지는 연장이 아니다', () => {
    expect(day(rec('2027-01-04', '10:00', '19:00'))).toMatchObject({ work: 480, weekdayOT: 0, late: 60 })
  })
  it('휴게 중 30분 근무 → 근로시간에 포함', () => {
    expect(day(rec('2027-01-04', '09:00', '18:00', { break_work_minutes: 30 }))).toMatchObject({ work: 510, weekdayOT: 30, breakMinutes: 30, breakShort: 30 })
  })
  it('오전 반차일: 14~18 근무, 정확히 4시간 → 본인 요청 시 휴게 생략 (§8③)', () => {
    const half = [req({ date_from: '2027-01-04', date_to: '2027-01-04', unit: 'HALF_AM' })]
    expect(day(rec('2027-01-04', '14:00', '18:00', { skip_break: true }), half)).toMatchObject({ work: 240, weekdayOT: 0, breakShort: 0, late: 0 })
    expect(day(rec('2027-01-04', '14:00', '18:00'), half).breakShort).toBe(30)
  })
  it('오후 반차일: 09~13 근무, 점심 차감 없음', () => {
    const half = [req({ date_from: '2027-01-04', date_to: '2027-01-04', unit: 'HALF_PM' })]
    expect(day(rec('2027-01-04', '09:00', '13:00', { skip_break: true }), half)).toMatchObject({ work: 240, early: 0, late: 0 })
  })
  it('반차일에 18시까지 일하면 4시간 초과분이 연장', () => {
    const half = [req({ date_from: '2027-01-04', date_to: '2027-01-04', unit: 'HALF_PM' })]
    expect(day(rec('2027-01-04', '09:00', '18:00'), half)).toMatchObject({ work: 480, weekdayOT: 240 })
  })
  it('주 20시간 단시간: 소정 4시간, 점심 자동 차감 없음', () => {
    const pt = { ...emp, emp_type: 'part_time' as const, weekly_hours: 20 }
    expect(day(rec('2027-01-04', '09:00', '15:00'), [], pt)).toMatchObject({ work: 360, regular: 240, weekdayOT: 120, breakShort: 30 })
  })
  it('퇴근 기록이 없으면 미완료', () => {
    expect(day(rec('2027-01-04', '09:00', null)).open).toBe(true)
  })
})

describe('월 집계', () => {
  const dates = daysBetween('2027-01-01', '2027-01-31')
  const base = {
    emp, dates, today: '2027-02-01',
    kindOf: (d: string) => dayKind(d, POLICY_V7, HOLIDAYS_2027).kind,
    policyOf: () => POLICY_V7,
  }
  it('지각이 여러 번이어도 결근·휴가로 바뀌지 않는다 (§25②)', () => {
    const records = ['04', '05', '06', '07', '08'].map((d) => rec(`2027-01-${d}`, '09:30', '18:00'))
    const { sum } = classifyMonth({ ...base, records, approved: [] })
    expect(sum.late).toBe(150)
    expect(sum.unpaidFullDays).toBe(0)
    expect(sum.leaveDays).toBe(0)
  })
  it('T = 평일연장 + 휴무일근로, 휴일근로는 별도', () => {
    const records = [rec('2027-01-04', '09:00', '21:00'), rec('2027-01-09', '09:00', '13:00'), rec('2027-01-10', '09:00', '13:00')]
    const { sum } = classifyMonth({ ...base, records, approved: [] })
    expect(sum.weekdayOT).toBe(180)
    expect(sum.offdayWork).toBe(180)
    expect(sum.T).toBe(360)
    expect(sum.holidayWork).toBe(180)
  })
  it('기록 없는 근무일은 미기록으로 표시하되 결근 처리하지 않는다. 휴가·휴일은 제외', () => {
    const approved = [
      req({ date_from: '2027-01-04', date_to: '2027-01-05', unit: 'DAY' }),
      req({ kind: 'absence', date_from: '2027-01-06', date_to: '2027-01-06', unit: null }),
      req({ date_from: '2027-01-07', date_to: '2027-01-07', unit: 'HALF_AM' }),
    ]
    const { sum } = classifyMonth({ ...base, records: [], approved })
    expect(sum.missing).not.toContain('2027-01-01') // 신정
    expect(sum.missing).not.toContain('2027-01-04')
    expect(sum.missing).not.toContain('2027-01-06')
    expect(sum.missing).toContain('2027-01-07') // 반차일도 근무 기록 필요
    expect(sum.missing).toContain('2027-01-08')
    expect(sum.missing).not.toContain('2027-01-09') // 토
    expect(sum.leaveDays).toBe(2.5)
    expect(sum.unpaidFullDays).toBe(1)
  })
})
