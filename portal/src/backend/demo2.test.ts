import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_ADMIN, DemoBackend, type Storage } from './demo'
import type { NewRequest } from '../domain/types'

class Mem implements Storage {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
}
const nr = (o: Partial<NewRequest>): NewRequest => ({
  kind: 'leave', subkind: null, date_from: '2027-01-11', date_to: '2027-01-11', unit: 'DAY', start_time: null, end_time: null,
  end_next_day: false, minutes: 480, reason: '', timing: null, leave_class: 'contract', details: {}, warnings: [], ...o,
})

describe('DemoBackend 2단계', () => {
  let b: DemoBackend
  let empId: string
  beforeEach(async () => {
    b = new DemoBackend(new Mem())
    await b.signIn(DEMO_ADMIN.email, DEMO_ADMIN.password)
    for (const [name, email] of [['A', 'a@x.com'], ['B', 'b@x.com']])
      await b.saveEmployee({ name, email, hire_date: '2027-01-01', leave_date: null, emp_type: 'regular', is_worker: true,
        weekly_hours: 40, probation_end: null, protected_pregnant: false, protected_minor: false })
    empId = (await b.listEmployees())[0].id
    await b.signOut()
    await b.signUp('a@x.com', 'password1')
    await b.signUp('b@x.com', 'password1')
    await b.signIn('a@x.com', 'password1')
  })

  it('출근·퇴근은 서버(현재) 시각으로, KST 날짜 기준', async () => {
    b.now = () => new Date('2027-01-04T00:02:00Z') // 09:02 KST
    const r = await b.clockIn()
    expect(r.work_date).toBe('2027-01-04')
    await expect(b.clockIn()).rejects.toThrow('이미 출근')
    b.now = () => new Date('2027-01-04T09:30:00Z') // 18:30 KST
    const out = await b.clockOut({ skipBreak: false, breakWorkMinutes: 0 })
    expect(out.clock_out).toBe('2027-01-04T09:30:00.000Z')
    await expect(b.clockIn()).rejects.toThrow('정정 신청')
  })
  it('자정을 넘긴 퇴근도 같은 근무일에 기록', async () => {
    b.now = () => new Date('2027-01-04T00:00:00Z')
    await b.clockIn()
    b.now = () => new Date('2027-01-04T16:30:00Z') // 01:30 KST 다음 날
    const out = await b.clockOut({ skipBreak: false, breakWorkMinutes: 0 })
    expect(out.work_date).toBe('2027-01-04')
  })
  it('직원은 정직을 신청할 수 없고, 다른 사람 신청을 취소할 수 없다', async () => {
    await expect(b.submitRequest(nr({ kind: 'suspension' }))).rejects.toThrow('관리자')
    const r = await b.submitRequest(nr({}))
    await b.signIn('b@x.com', 'password1')
    await expect(b.cancelRequest(r.id)).rejects.toThrow('찾을 수 없')
  })
  it('직원은 승인할 수 없다', async () => {
    const r = await b.submitRequest(nr({}))
    await expect(b.decideRequest(r.id, 'approve', '')).rejects.toThrow('관리자')
  })
  it('약정휴가 시기변경 제안 → 직원 수락 → 회사 사유 기록', async () => {
    const r = await b.submitRequest(nr({}))
    await b.signIn(DEMO_ADMIN.email, DEMO_ADMIN.password)
    await b.decideRequest(r.id, 'propose', '입출고 집중', { from: '2027-01-13', to: '2027-01-13' })
    await b.signIn('a@x.com', 'password1')
    await b.respondProposal(r.id, true)
    const [after] = await b.myRequests()
    expect(after).toMatchObject({ status: 'approved', date_from: '2027-01-13', original_from: '2027-01-11', company_caused_delay: true })
  })
  it('법정 연차 반려 불가', async () => {
    const r = await b.submitRequest(nr({ leave_class: 'legal' }))
    await b.signIn(DEMO_ADMIN.email, DEMO_ADMIN.password)
    await expect(b.decideRequest(r.id, 'reject', '바쁨')).rejects.toThrow('반려할 수 없습니다')
  })
  it('정정 승인 시 출퇴근 기록 생성(출처=정정), 감사 로그', async () => {
    const r = await b.submitRequest(nr({ kind: 'correction', unit: null, date_from: '2027-01-05', date_to: '2027-01-05',
      reason: '버튼 누락', details: { clock_in: '09:00', clock_out: '21:00' } }))
    await b.signIn(DEMO_ADMIN.email, DEMO_ADMIN.password)
    await b.decideRequest(r.id, 'approve', '')
    const recs = await b.listRecords('2027-01-01', '2027-01-31')
    expect(recs).toHaveLength(1)
    expect(recs[0]).toMatchObject({ source: 'correction', clock_in: '2027-01-05T00:00:00.000Z', clock_out: '2027-01-05T12:00:00.000Z' })
    expect((await b.listAudit(5)).map((a) => a.entity)).toContain('time_records')
  })
  it('사후 초과근로 승인 시 지시·묵인 확인 기록', async () => {
    const r = await b.submitRequest(nr({ kind: 'overtime', unit: null, timing: 'post', start_time: '18:00', end_time: '20:00', minutes: 120, reason: '마감' }))
    await b.signIn(DEMO_ADMIN.email, DEMO_ADMIN.password)
    await b.decideRequest(r.id, 'approve', '')
    expect((await b.listRequests('2027-01-01'))[0].details.directed).toBe(true)
  })
  it('지정 담당자는 본인 신청을 처리할 수 없다', async () => {
    const r = await b.submitRequest(nr({}))
    await b.signIn(DEMO_ADMIN.email, DEMO_ADMIN.password)
    await b.assignApprover('a@x.com')
    await b.signIn('a@x.com', 'password1')
    await expect(b.decideRequest(r.id, 'approve', '')).rejects.toThrow('본인 신청')
  })
  it('정직은 대표만, 근거 메모 필수', async () => {
    await expect(b.addSuspension(empId, '2027-02-01', '2027-02-05', '사유')).rejects.toThrow('대표')
    await b.signIn(DEMO_ADMIN.email, DEMO_ADMIN.password)
    await expect(b.addSuspension(empId, '2027-02-01', '2027-02-05', '')).rejects.toThrow('근거')
    await b.addSuspension(empId, '2027-02-01', '2027-02-05', '2027-01-25 서면 통지')
    expect((await b.listRequests('2027-01-01')).find((r) => r.kind === 'suspension')?.status).toBe('approved')
  })
})
