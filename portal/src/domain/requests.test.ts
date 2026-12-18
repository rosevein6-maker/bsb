import { describe, expect, it } from 'vitest'
import { dayKind, HOLIDAYS_2027 } from './calendar'
import { POLICY_V7 } from './policy'
import { allowedDecisions, checkRequest, decisionError, type RequestContext } from './requests'
import type { Employee, NewRequest, WorkRequest } from './types'

const emp: Employee = {
  id: 'e1', user_id: 'u1', name: 'A', email: 'a@x', hire_date: '2027-01-01', leave_date: null, emp_type: 'regular',
  is_worker: true, weekly_hours: 40, probation_end: null, protected_pregnant: false, protected_minor: false,
}
const ctx = (o: Partial<RequestContext> = {}, five = false): RequestContext => ({
  emp, today: '2027-01-04',
  kindOf: (d) => dayKind(d, POLICY_V7, HOLIDAYS_2027).kind,
  policyOf: () => ({ ...POLICY_V7, headcount_5plus: five }),
  existing: [], ...o,
})
const nr = (o: Partial<NewRequest>): NewRequest => ({
  kind: 'leave', subkind: null, date_from: '2027-01-11', date_to: '2027-01-11', unit: 'DAY', start_time: null, end_time: null,
  end_next_day: false, minutes: 0, reason: '', timing: null, leave_class: null, details: {}, warnings: [], ...o,
})
const wr = (o: Partial<WorkRequest>): WorkRequest => ({
  ...nr({}), id: 'x', employee_id: 'e1', status: 'pending', created_at: '', decided_by_email: null, decided_at: null,
  decision_note: '', proposed_from: null, proposed_to: null, original_from: null, original_to: null, company_caused_delay: false, ...o,
})

describe('휴가 신청 (§14)', () => {
  it('1일 휴가: 5인 미만이면 약정휴가, 사용 분 480', () => {
    const r = checkRequest(nr({}), ctx())
    expect(r.errors).toEqual([])
    expect(r.request.leave_class).toBe('contract')
    expect(r.request.minutes).toBe(480)
  })
  it('5인 이상이면 법정 연차', () => {
    expect(checkRequest(nr({}), ctx({}, true)).request.leave_class).toBe('legal')
  })
  it('주말이 낀 기간은 근무일만 계산', () => {
    expect(checkRequest(nr({ date_from: '2027-01-08', date_to: '2027-01-11' }), ctx()).request.minutes).toBe(960)
  })
  it('유급휴일·노동절에는 신청 불가', () => {
    expect(checkRequest(nr({ date_from: '2027-05-01', date_to: '2027-05-01' }), ctx()).errors[0]).toMatch('§10①')
    expect(checkRequest(nr({ date_from: '2027-01-10', date_to: '2027-01-10' }), ctx()).errors[0]).toMatch('§10①')
  })
  it('반차는 하루만, 사용 분 240. 시간 단위 없음', () => {
    expect(checkRequest(nr({ unit: 'HALF_AM' }), ctx()).request.minutes).toBe(240)
    expect(checkRequest(nr({ unit: 'HALF_PM', date_to: '2027-01-12' }), ctx()).errors).toContain('반차는 하루만 신청할 수 있습니다.')
  })
  it('3일 전 미만은 경고만, 제출 가능 (§14②)', () => {
    const r = checkRequest(nr({ date_from: '2027-01-05', date_to: '2027-01-05' }), ctx())
    expect(r.errors).toEqual([])
    expect(r.warnings[0]).toMatch('§14②')
  })
  it('같은 날 휴가 중복 불가', () => {
    expect(checkRequest(nr({}), ctx({ existing: [wr({ date_from: '2027-01-11', date_to: '2027-01-11' })] })).errors[0]).toMatch('이미')
  })
})

describe('초과근로 (§9)', () => {
  const ot = (o: Partial<NewRequest> = {}) =>
    nr({ kind: 'overtime', unit: null, start_time: '18:00', end_time: '21:00', reason: '출고 마감', ...o })
  it('예정 분 계산, 사전 신청', () => {
    const r = checkRequest(ot(), ctx())
    expect(r.errors).toEqual([])
    expect(r.request.minutes).toBe(180)
    expect(r.request.timing).toBe('pre')
  })
  it('지난 날짜는 사후 보고', () => {
    const r = checkRequest(ot({ date_from: '2027-01-02', date_to: '2027-01-02' }), ctx())
    expect(r.request.timing).toBe('post')
    expect(r.warnings.join()).toMatch('§9⑤')
  })
  it('단시간 직원은 본인 동의 필수', () => {
    const c = ctx({ emp: { ...emp, emp_type: 'part_time', weekly_hours: 20 } })
    expect(checkRequest(ot(), c).errors.join()).toMatch('§9③')
    expect(checkRequest(ot({ details: { part_time_consent: true } }), c).errors).toEqual([])
  })
  it('임산부 야간근로 경고', () => {
    const c = ctx({ emp: { ...emp, protected_pregnant: true } })
    expect(checkRequest(ot({ end_time: '23:00' }), c).warnings.join()).toMatch('임산부')
  })
  it('주 12시간 초과 경고는 5인 이상일 때만', () => {
    const existing = [wr({ kind: 'overtime', date_from: '2027-01-11', date_to: '2027-01-11', minutes: 600, status: 'approved' })]
    const r = ot({ date_from: '2027-01-12', date_to: '2027-01-12' })
    expect(checkRequest(r, ctx({ existing }, true)).warnings.join()).toMatch('12시간')
    expect(checkRequest(r, ctx({ existing }, false)).warnings.join()).not.toMatch('12시간')
  })
})

describe('정정·통지', () => {
  it('미래 정정 불가, 사유 필수', () => {
    const r = checkRequest(nr({ kind: 'correction', unit: null, date_from: '2027-01-05', date_to: '2027-01-05', details: { clock_in: '09:00', clock_out: '18:00' } }), ctx())
    expect(r.errors).toContain('미래 날짜는 정정할 수 없습니다.')
    expect(r.errors.join()).toMatch('사유')
  })
  it('지각 통지는 예정 시각 필요', () => {
    expect(checkRequest(nr({ kind: 'late', unit: null, reason: '병원' }), ctx()).errors).toContain('예정 시각을 입력하세요.')
  })
  it('직원은 정직을 신청할 수 없다', () => {
    expect(checkRequest(nr({ kind: 'suspension', unit: null }), ctx()).errors).toContain('정직은 관리자만 입력합니다.')
  })
})

describe('승인 규칙 (§14③)', () => {
  it('법정 연차는 반려 불가, 시기변경만', () => {
    const r = wr({ leave_class: 'legal' })
    expect(allowedDecisions(r)).toEqual(['approve', 'propose'])
    expect(decisionError(r, 'reject', '바쁨')).toMatch('반려할 수 없습니다')
    expect(decisionError(r, 'propose', '', { from: '2027-01-12', to: '2027-01-12' })).toMatch('막대한 지장')
    expect(decisionError(r, 'propose', '입출고 집중', { from: '2027-01-12', to: '2027-01-12' })).toBeNull()
  })
  it('약정휴가는 반려·시기변경 가능, 반려 사유 필수', () => {
    const r = wr({ leave_class: 'contract' })
    expect(allowedDecisions(r)).toEqual(['approve', 'reject', 'propose'])
    expect(decisionError(r, 'reject', '')).toMatch('사유')
  })
  it('통지(지각·조퇴·결근)는 확인만', () => {
    expect(allowedDecisions(wr({ kind: 'late' }))).toEqual(['approve'])
  })
  it('처리된 신청은 다시 처리 불가', () => {
    expect(allowedDecisions(wr({ status: 'approved' }))).toEqual([])
  })
})
