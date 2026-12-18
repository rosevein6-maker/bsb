import { describe, expect, it } from 'vitest'
import { POLICY_V7, policyAt } from './policy'
import type { PolicyVersion } from './types'

const v = (id: string, from: string, five: boolean, created = '2027-01-01T00:00:00Z'): PolicyVersion => ({
  id, effective_from: from, data: { ...POLICY_V7, headcount_5plus: five }, note: '', created_at: created,
})

describe('규정 버전 (적용 시작일)', () => {
  it('v7 초기값은 결정사항과 일치', () => {
    expect(POLICY_V7.headcount_5plus).toBe(false)
    expect(POLICY_V7.half_day_am).toEqual(['09:00', '13:00'])
    expect(POLICY_V7.half_day_pm).toEqual(['14:00', '18:00'])
    expect(POLICY_V7.leave_units).toEqual(['DAY', 'HALF_DAY'])
    expect(POLICY_V7.fixed_ot_hours_default).toBe(30)
    expect(POLICY_V7.ordinary_wage_hours).toBe(209)
  })
  it('날짜에 맞는 버전을 고른다', () => {
    const vs = [v('a', '2027-01-01', false), v('b', '2027-04-01', true)]
    expect(policyAt(vs, '2027-03-31')?.id).toBe('a')
    expect(policyAt(vs, '2027-04-01')?.id).toBe('b')
    expect(policyAt(vs, '2026-12-01')?.id).toBe('a')
    expect(policyAt([], '2027-01-01')).toBeNull()
  })
  it('같은 시작일이면 나중에 저장한 버전', () => {
    const vs = [v('a', '2027-04-01', true, '2027-03-01T00:00:00Z'), v('b', '2027-04-01', false, '2027-03-02T00:00:00Z')]
    expect(policyAt(vs, '2027-05-01')?.id).toBe('b')
  })
})
