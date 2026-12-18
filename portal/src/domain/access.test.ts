import { describe, expect, it } from 'vitest'
import { canUseAdminConsole, canUseEmployeeApp, headcount, isOwnerAdmin } from './access'
import type { Employee } from './types'

const emp = (o: Partial<Employee> = {}): Employee => ({
  id: '1', user_id: 'u', name: 'a', email: 'a@x', hire_date: '2027-01-01', leave_date: null, emp_type: 'regular',
  is_worker: true, weekly_hours: 40, probation_end: null, protected_pregnant: false, protected_minor: false, ...o,
})

describe('권한 가드', () => {
  it('관리자 콘솔은 admin·approver만', () => {
    expect(canUseAdminConsole(['admin'])).toBe(true)
    expect(canUseAdminConsole(['approver'])).toBe(true)
    expect(canUseAdminConsole([])).toBe(false)
    expect(isOwnerAdmin(['approver'])).toBe(false)
  })
  it('직원 앱은 재직 근로자만', () => {
    expect(canUseEmployeeApp(null, '2027-02-01')).toBe(false)
    expect(canUseEmployeeApp(emp(), '2027-02-01')).toBe(true)
    expect(canUseEmployeeApp(emp({ is_worker: false }), '2027-02-01')).toBe(false)
    expect(canUseEmployeeApp(emp({ leave_date: '2027-01-31' }), '2027-02-01')).toBe(false)
    expect(canUseEmployeeApp(emp({ leave_date: '2027-02-01' }), '2027-02-01')).toBe(true)
  })
  it('인원 현황: 근로자·재직만, 단시간 포함', () => {
    const list = [emp(), emp({ emp_type: 'part_time' }), emp({ is_worker: false }), emp({ hire_date: '2027-03-01' })]
    expect(headcount(list, '2027-02-01')).toEqual({ total: 2, partTime: 1 })
  })
})
