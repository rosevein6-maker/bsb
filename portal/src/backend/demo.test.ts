import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_ADMIN, DemoBackend, type Storage } from './demo'
import type { EmployeeInput } from '../domain/types'

class Mem implements Storage {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
}
const E: EmployeeInput = {
  name: '홍길동', email: 'Hong@Example.com', hire_date: '2027-01-04', leave_date: null, emp_type: 'regular',
  is_worker: true, weekly_hours: 40, probation_end: null, protected_pregnant: false, protected_minor: false,
}

describe('DemoBackend 권한·가입 흐름', () => {
  let b: DemoBackend
  beforeEach(() => { b = new DemoBackend(new Mem()) })

  it('로그인 전에는 명부 조회 불가', async () => {
    await expect(b.listEmployees()).rejects.toThrow('로그인')
  })
  it('관리자 등록 → 직원 가입 시 명부와 연결, 직원은 명부·임금 조회 불가', async () => {
    await b.signIn(DEMO_ADMIN.email, DEMO_ADMIN.password)
    expect(await b.myRoles()).toEqual(['admin'])
    const emp = await b.saveEmployee(E)
    expect(emp.email).toBe('hong@example.com')
    await b.addWageTerm({ employee_id: emp.id, effective_from: '2027-01-04', base_pay: 2_508_000, ordinary_allowances: 0,
      ordinary_hours: 209, fixed_ot_enabled: true, fixed_ot_hours: 30, fixed_ot_amount: 540_000, note: '' })
    await b.signOut()

    expect(await b.isRegisteredEmail('hong@example.com')).toBe(true)
    expect(await b.isRegisteredEmail('nobody@example.com')).toBe(false)
    await b.signUp('hong@example.com', 'password1')
    await b.signIn('hong@example.com', 'password1')
    expect((await b.myEmployee())?.id).toBe(emp.id)
    expect(await b.myRoles()).toEqual([])
    await expect(b.listEmployees()).rejects.toThrow()
    await expect(b.listWageTerms(emp.id)).rejects.toThrow()
    await expect(b.saveCalendarDay({ date: '2027-06-01', kind: 'paid_holiday', name: 'x', note: '' })).rejects.toThrow()
    expect((await b.listCalendar(2027)).length).toBeGreaterThan(10)
  })
  it('지정 담당자는 1명까지, 임금·규정 변경 불가', async () => {
    await b.signUp('a@x.com', 'password1')
    await b.signUp('b@x.com', 'password1')
    await b.signIn(DEMO_ADMIN.email, DEMO_ADMIN.password)
    await b.assignApprover('a@x.com')
    await expect(b.assignApprover('b@x.com')).rejects.toThrow('1명')
    await expect(b.assignApprover('none@x.com')).rejects.toThrow('가입된 계정')
    await b.signIn('a@x.com', 'password1')
    expect(await b.myRoles()).toEqual(['approver'])
    expect(await b.listEmployees()).toEqual([])
    await expect(b.saveEmployee(E)).rejects.toThrow('대표')
    await expect(b.listWageTerms('x')).rejects.toThrow('대표')
    await expect(b.addPolicyVersion('2027-04-01', (await b.listPolicyVersions())[0].data, '')).rejects.toThrow('대표')
  })
  it('변경은 감사 로그에 남는다', async () => {
    await b.signIn(DEMO_ADMIN.email, DEMO_ADMIN.password)
    await b.saveEmployee(E)
    await b.deleteCalendarDay('2027-01-01')
    const logs = await b.listAudit(10)
    expect(logs.map((l) => `${l.entity}:${l.action}`)).toEqual(['calendar_days:DELETE', 'employees:INSERT'])
    expect(logs[0].actor_email).toBe(DEMO_ADMIN.email)
  })
  it('비밀번호 8자 미만 가입 거부, 중복 가입 거부', async () => {
    await expect(b.signUp('c@x.com', 'short')).rejects.toThrow('8자')
    await b.signUp('c@x.com', 'password1')
    await expect(b.signUp('C@x.com', 'password1')).rejects.toThrow('이미')
  })
})
