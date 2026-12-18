/**
 * 데모 백엔드: Supabase 설정이 없을 때 브라우저 localStorage에 저장한다.
 * 실제 운영용이 아니다(보안·다중 기기 공유 없음). 권한 규칙은 Supabase RLS와 같게 흉내 낸다.
 */
import { HOLIDAYS_2027 } from '../domain/calendar'
import { POLICY_V7 } from '../domain/policy'
import type {
  AuditLog,
  CalendarDay,
  Employee,
  EmployeeInput,
  Policy,
  PolicyVersion,
  Role,
  RoleAssignment,
  WageTerm,
  WageTermInput,
  NewRequest,
  OfficeIp,
  TimeRecord,
  WorkRequest,
} from '../domain/types'
import { decisionError, canCancel, type Decision } from '../domain/requests'
import { dayTimeToIso, kstDateOf } from '../domain/time'
import { AppError, type AuthUser, type Backend } from './types'

interface DemoUser {
  id: string
  email: string
  password: string
}
interface DemoDB {
  users: DemoUser[]
  sessionUserId: string | null
  roles: RoleAssignment[]
  employees: Employee[]
  wageTerms: WageTerm[]
  policies: PolicyVersion[]
  calendar: CalendarDay[]
  audit: AuditLog[]
  records: TimeRecord[]
  requests: WorkRequest[]
  officeIps: OfficeIp[]
}

export const DEMO_ADMIN = { email: 'admin@demo.local', password: 'demo1234' }
const KEY = 'pure-portal-demo-v1'

function uid(): string {
  return crypto.randomUUID()
}
function nowIso(): string {
  return new Date().toISOString()
}

function seed(): DemoDB {
  const adminId = uid()
  return {
    users: [{ id: adminId, ...DEMO_ADMIN }],
    sessionUserId: null,
    roles: [{ user_id: adminId, email: DEMO_ADMIN.email, role: 'admin' }],
    employees: [],
    wageTerms: [],
    policies: [{ id: uid(), effective_from: '2027-01-01', data: POLICY_V7, note: '인사규정 v7 초기값', created_at: nowIso() }],
    calendar: HOLIDAYS_2027,
    audit: [],
    records: [],
    requests: [],
    officeIps: [],
  }
}

export interface Storage {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
}

/** localStorage를 못 쓰는 환경(샌드박스 미리보기 등)에서는 메모리에 저장한다. */
function defaultStorage(): Storage {
  try {
    const ls = globalThis.localStorage
    ls.setItem('__t', '1')
    ls.removeItem('__t')
    return ls
  } catch {
    const m = new Map<string, string>()
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }
  }
}

export class DemoBackend implements Backend {
  mode = 'demo' as const
  private listeners = new Set<() => void>()
  constructor(private store: Storage = defaultStorage()) {}

  private load(): DemoDB {
    const raw = this.store.getItem(KEY)
    if (raw) {
      const db = JSON.parse(raw) as Partial<DemoDB> & Omit<DemoDB, 'records' | 'requests' | 'officeIps'>
      return { ...db, records: db.records ?? [], requests: db.requests ?? [], officeIps: db.officeIps ?? [] }
    }
    const db = seed()
    this.save(db)
    return db
  }
  private save(db: DemoDB) {
    this.store.setItem(KEY, JSON.stringify(db))
  }
  private me(db: DemoDB): DemoUser | null {
    return db.users.find((u) => u.id === db.sessionUserId) ?? null
  }
  private rolesOf(db: DemoDB, userId: string | undefined): Role[] {
    return db.roles.filter((r) => r.user_id === userId).map((r) => r.role)
  }
  private require(db: DemoDB, need: 'admin' | 'manager' | 'user'): DemoUser {
    const u = this.me(db)
    if (!u) throw new AppError('로그인이 필요합니다.')
    const roles = this.rolesOf(db, u.id)
    if (need === 'admin' && !roles.includes('admin')) throw new AppError('대표(관리자)만 할 수 있습니다.')
    if (need === 'manager' && roles.length === 0) throw new AppError('관리자 권한이 없습니다.')
    return u
  }
  private log(db: DemoDB, entity: string, entityId: string | null, action: string, before: unknown, after: unknown) {
    db.audit.unshift({ id: uid(), at: nowIso(), actor_email: this.me(db)?.email ?? null, entity, entity_id: entityId, action, before, after })
  }
  private emit() {
    this.listeners.forEach((l) => l())
  }

  async signIn(email: string, password: string) {
    const db = this.load()
    const u = db.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase())
    if (!u || u.password !== password) throw new AppError('이메일 또는 비밀번호가 올바르지 않습니다.')
    db.sessionUserId = u.id
    this.save(db)
    this.emit()
  }
  async signUp(email: string, password: string) {
    const db = this.load()
    const e = email.trim().toLowerCase()
    if (password.length < 8) throw new AppError('비밀번호는 8자 이상이어야 합니다.')
    if (db.users.some((u) => u.email.toLowerCase() === e)) throw new AppError('이미 가입된 이메일입니다.')
    const user = { id: uid(), email: e, password }
    db.users.push(user)
    // Supabase 트리거와 같은 동작: 명부의 같은 이메일에 계정 연결
    const emp = db.employees.find((x) => x.email.toLowerCase() === e && !x.user_id)
    if (emp) emp.user_id = user.id
    this.save(db)
    return { needsEmailConfirm: false }
  }
  async signOut() {
    const db = this.load()
    db.sessionUserId = null
    this.save(db)
    this.emit()
  }
  async currentUser(): Promise<AuthUser | null> {
    const u = this.me(this.load())
    return u ? { id: u.id, email: u.email } : null
  }
  onAuthChange(cb: () => void) {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  async myRoles() {
    const db = this.load()
    return this.rolesOf(db, this.me(db)?.id)
  }
  async myEmployee() {
    const db = this.load()
    const u = this.me(db)
    return u ? (db.employees.find((e) => e.user_id === u.id) ?? null) : null
  }
  async isRegisteredEmail(email: string) {
    const e = email.trim().toLowerCase()
    return this.load().employees.some((x) => x.email.toLowerCase() === e)
  }

  async listEmployees() {
    const db = this.load()
    this.require(db, 'manager')
    return [...db.employees].sort((a, b) => a.hire_date.localeCompare(b.hire_date))
  }
  async saveEmployee(input: EmployeeInput) {
    const db = this.load()
    this.require(db, 'admin')
    const email = input.email.trim().toLowerCase()
    if (db.employees.some((e) => e.email.toLowerCase() === email && e.id !== input.id))
      throw new AppError('같은 이메일의 직원이 이미 있습니다.')
    const linked = db.users.find((u) => u.email.toLowerCase() === email)
    if (input.id) {
      const i = db.employees.findIndex((e) => e.id === input.id)
      if (i < 0) throw new AppError('직원을 찾을 수 없습니다.')
      const before = db.employees[i]
      const after: Employee = { ...before, ...input, email, id: before.id, user_id: before.user_id ?? linked?.id ?? null }
      db.employees[i] = after
      this.log(db, 'employees', after.id, 'UPDATE', before, after)
      this.save(db)
      return after
    }
    const emp: Employee = { ...input, email, id: uid(), user_id: linked?.id ?? null }
    db.employees.push(emp)
    this.log(db, 'employees', emp.id, 'INSERT', null, emp)
    this.save(db)
    return emp
  }

  async listWageTerms(employeeId: string) {
    const db = this.load()
    this.require(db, 'admin')
    return db.wageTerms.filter((w) => w.employee_id === employeeId).sort((a, b) => b.effective_from.localeCompare(a.effective_from))
  }
  async addWageTerm(input: WageTermInput) {
    const db = this.load()
    this.require(db, 'admin')
    const t: WageTerm = { ...input, id: uid() }
    db.wageTerms.push(t)
    this.log(db, 'wage_terms', t.id, 'INSERT', null, t)
    this.save(db)
    return t
  }

  async listPolicyVersions() {
    const db = this.load()
    this.require(db, 'user')
    return [...db.policies]
  }
  async addPolicyVersion(effectiveFrom: string, data: Policy, note: string) {
    const db = this.load()
    this.require(db, 'admin')
    const v: PolicyVersion = { id: uid(), effective_from: effectiveFrom, data, note, created_at: nowIso() }
    db.policies.push(v)
    this.log(db, 'policy_versions', v.id, 'INSERT', null, v)
    this.save(db)
    return v
  }

  async listCalendar(year: number) {
    const db = this.load()
    this.require(db, 'user')
    return db.calendar.filter((c) => c.date.startsWith(String(year))).sort((a, b) => a.date.localeCompare(b.date))
  }
  async saveCalendarDay(day: CalendarDay) {
    const db = this.load()
    this.require(db, 'admin')
    const i = db.calendar.findIndex((c) => c.date === day.date)
    const before = i >= 0 ? db.calendar[i] : null
    if (i >= 0) db.calendar[i] = day
    else db.calendar.push(day)
    this.log(db, 'calendar_days', day.date, before ? 'UPDATE' : 'INSERT', before, day)
    this.save(db)
  }
  async deleteCalendarDay(date: string) {
    const db = this.load()
    this.require(db, 'admin')
    const before = db.calendar.find((c) => c.date === date) ?? null
    db.calendar = db.calendar.filter((c) => c.date !== date)
    this.log(db, 'calendar_days', date, 'DELETE', before, null)
    this.save(db)
  }

  async listRoles() {
    const db = this.load()
    this.require(db, 'manager')
    return [...db.roles]
  }
  async assignApprover(email: string) {
    const db = this.load()
    this.require(db, 'admin')
    const e = email.trim().toLowerCase()
    const u = db.users.find((x) => x.email.toLowerCase() === e)
    if (!u) throw new AppError('가입된 계정이 없습니다. 먼저 해당 이메일로 가입해야 합니다.')
    if (db.roles.some((r) => r.user_id === u.id)) throw new AppError('이미 관리자 역할이 있는 계정입니다.')
    if (db.roles.some((r) => r.role === 'approver')) throw new AppError('지정 담당자는 1명까지입니다. 기존 담당자를 먼저 해제하세요.')
    const r: RoleAssignment = { user_id: u.id, email: u.email, role: 'approver' }
    db.roles.push(r)
    this.log(db, 'user_roles', u.id, 'INSERT', null, r)
    this.save(db)
  }
  async removeApprover(userId: string) {
    const db = this.load()
    this.require(db, 'admin')
    const before = db.roles.find((r) => r.user_id === userId && r.role === 'approver')
    if (!before) return
    db.roles = db.roles.filter((r) => r !== before && !(r.user_id === userId && r.role === 'approver'))
    this.log(db, 'user_roles', userId, 'DELETE', before, null)
    this.save(db)
  }

  async listAudit(limit: number) {
    const db = this.load()
    this.require(db, 'admin')
    return db.audit.slice(0, limit)
  }

  /* ---------------- 2단계 ---------------- */

  /** 테스트에서 시각을 고정할 수 있게 한다 */
  now: () => Date = () => new Date()

  private myEmp(db: DemoDB): Employee {
    const u = this.require(db, 'user')
    const e = db.employees.find((x) => x.user_id === u.id && x.is_worker)
    if (!e) throw new AppError('직원 명부에 연결된 계정이 아닙니다.')
    return e
  }

  async clockIn() {
    const db = this.load()
    const e = this.myEmp(db)
    const nowIso = this.now().toISOString()
    const date = kstDateOf(nowIso)
    if (db.records.some((r) => r.employee_id === e.id && !r.clock_out)) throw new AppError('이미 출근 처리되어 있습니다. 먼저 퇴근을 기록하세요.')
    if (db.records.some((r) => r.employee_id === e.id && r.work_date === date))
      throw new AppError('오늘 출퇴근 기록이 이미 있습니다. 수정은 정정 신청을 이용하세요.')
    const rec: TimeRecord = {
      id: uid(), employee_id: e.id, work_date: date, clock_in: nowIso, clock_out: null, skip_break: false,
      break_work_minutes: 0, in_office: null, out_office: null, source: 'app', created_at: nowIso,
    }
    db.records.push(rec)
    this.log(db, 'time_records', rec.id, 'INSERT', null, rec)
    this.save(db)
    return rec
  }

  async clockOut(opts: { skipBreak: boolean; breakWorkMinutes: number }) {
    const db = this.load()
    const e = this.myEmp(db)
    const rec = db.records.filter((r) => r.employee_id === e.id && !r.clock_out).sort((a, b) => b.clock_in.localeCompare(a.clock_in))[0]
    if (!rec) throw new AppError('출근 기록이 없습니다. 정정 신청으로 기록을 남기세요.')
    const now = this.now()
    if (now.getTime() - Date.parse(rec.clock_in) > 24 * 3600_000)
      throw new AppError('출근 후 24시간이 지났습니다. 정정 신청으로 퇴근 시각을 남기세요.')
    const before = { ...rec }
    rec.clock_out = now.toISOString()
    rec.skip_break = opts.skipBreak
    rec.break_work_minutes = Math.max(0, Math.round(opts.breakWorkMinutes || 0))
    this.log(db, 'time_records', rec.id, 'UPDATE', before, rec)
    this.save(db)
    return rec
  }

  async myRecords(from: string, to: string) {
    const db = this.load()
    const e = this.myEmp(db)
    return db.records.filter((r) => r.employee_id === e.id && r.work_date >= from && r.work_date <= to)
  }
  async listRecords(from: string, to: string) {
    const db = this.load()
    this.require(db, 'manager')
    return db.records.filter((r) => r.work_date >= from && r.work_date <= to)
  }

  async myRequests() {
    const db = this.load()
    const e = this.myEmp(db)
    return db.requests.filter((r) => r.employee_id === e.id).sort((a, b) => b.created_at.localeCompare(a.created_at))
  }
  async listRequests(from: string) {
    const db = this.load()
    this.require(db, 'manager')
    return db.requests
      .filter((r) => r.date_to >= from || r.status === 'pending' || r.status === 'reschedule_proposed')
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
  }
  async submitRequest(n: NewRequest) {
    const db = this.load()
    const e = this.myEmp(db)
    if (n.kind === 'suspension') throw new AppError('정직은 관리자만 입력합니다.')
    const r: WorkRequest = {
      ...n, id: uid(), employee_id: e.id, status: 'pending', created_at: this.now().toISOString(),
      decided_by_email: null, decided_at: null, decision_note: '', proposed_from: null, proposed_to: null,
      original_from: null, original_to: null, company_caused_delay: false,
    }
    db.requests.push(r)
    this.log(db, 'requests', r.id, 'INSERT', null, r)
    this.save(db)
    return r
  }
  private ownRequest(db: DemoDB, id: string): WorkRequest {
    const e = this.myEmp(db)
    const r = db.requests.find((x) => x.id === id && x.employee_id === e.id)
    if (!r) throw new AppError('신청을 찾을 수 없습니다.')
    return r
  }
  async cancelRequest(id: string) {
    const db = this.load()
    const r = this.ownRequest(db, id)
    if (!canCancel(r)) throw new AppError('처리된 신청은 취소할 수 없습니다.')
    const before = { ...r }
    r.status = 'cancelled'
    this.log(db, 'requests', r.id, 'UPDATE', before, r)
    this.save(db)
  }
  async respondProposal(id: string, accept: boolean) {
    const db = this.load()
    const r = this.ownRequest(db, id)
    if (r.status !== 'reschedule_proposed' || !r.proposed_from || !r.proposed_to) throw new AppError('시기변경 제안이 없습니다.')
    const before = { ...r }
    if (accept) {
      r.original_from = r.date_from
      r.original_to = r.date_to
      r.date_from = r.proposed_from
      r.date_to = r.proposed_to
      r.status = 'approved'
      r.company_caused_delay = true // 회사 사유로 사용일이 바뀜 (§15①, §16③ 근거)
    } else {
      r.status = 'cancelled'
    }
    this.log(db, 'requests', r.id, 'UPDATE', before, r)
    this.save(db)
  }
  async decideRequest(id: string, d: Decision, note: string, proposed?: { from: string; to: string }) {
    const db = this.load()
    const u = this.require(db, 'manager')
    const r = db.requests.find((x) => x.id === id)
    if (!r) throw new AppError('신청을 찾을 수 없습니다.')
    const own = db.employees.find((e) => e.id === r.employee_id)?.user_id === u.id
    if (own && !this.rolesOf(db, u.id).includes('admin')) throw new AppError('본인 신청은 대표가 처리합니다.')
    const err = decisionError(r, d, note, proposed)
    if (err) throw new AppError(err)
    const before = { ...r, details: { ...r.details } }
    r.decided_by_email = u.email
    r.decided_at = this.now().toISOString()
    r.decision_note = note.trim()
    if (d === 'approve') {
      r.status = 'approved'
      if (r.kind === 'overtime' && r.timing === 'post') r.details = { ...r.details, directed: true }
      if (r.kind === 'correction') this.applyCorrection(db, r)
    } else if (d === 'reject') {
      r.status = 'rejected'
    } else {
      r.status = 'reschedule_proposed'
      r.proposed_from = proposed!.from
      r.proposed_to = proposed!.to
    }
    this.log(db, 'requests', r.id, 'UPDATE', before, r)
    this.save(db)
  }
  private applyCorrection(db: DemoDB, r: WorkRequest) {
    const d = r.details
    const date = r.date_from
    const existing = db.records.find((x) => x.employee_id === r.employee_id && x.work_date === date)
    const next: TimeRecord = {
      id: existing?.id ?? uid(), employee_id: r.employee_id, work_date: date,
      clock_in: dayTimeToIso(date, d.clock_in!), clock_out: dayTimeToIso(date, d.clock_out!, !!d.out_next_day),
      skip_break: !!d.skip_break, break_work_minutes: d.break_work_minutes ?? 0,
      in_office: existing?.in_office ?? null, out_office: existing?.out_office ?? null, source: 'correction',
      created_at: existing?.created_at ?? this.now().toISOString(),
    }
    if (existing) {
      this.log(db, 'time_records', next.id, 'UPDATE', { ...existing }, next)
      Object.assign(existing, next)
    } else {
      db.records.push(next)
      this.log(db, 'time_records', next.id, 'INSERT', null, next)
    }
  }
  async addSuspension(employeeId: string, from: string, to: string, note: string) {
    const db = this.load()
    const u = this.require(db, 'admin')
    if (!note.trim()) throw new AppError('징계 처분 근거(서면 통지일 등)를 메모에 남기세요.')
    if (to < from) throw new AppError('종료일이 시작일보다 빠릅니다.')
    const nowIso = this.now().toISOString()
    const r: WorkRequest = {
      id: uid(), employee_id: employeeId, kind: 'suspension', subkind: null, date_from: from, date_to: to, unit: null,
      start_time: null, end_time: null, end_next_day: false, minutes: 0, reason: note.trim(), timing: null,
      leave_class: null, details: {}, warnings: [], status: 'approved', created_at: nowIso, decided_by_email: u.email,
      decided_at: nowIso, decision_note: '', proposed_from: null, proposed_to: null, original_from: null,
      original_to: null, company_caused_delay: false,
    }
    db.requests.push(r)
    this.log(db, 'requests', r.id, 'INSERT', null, r)
    this.save(db)
  }

  async listOfficeIps() {
    const db = this.load()
    this.require(db, 'manager')
    return [...db.officeIps]
  }
  async saveOfficeIp(ip: OfficeIp) {
    const db = this.load()
    this.require(db, 'admin')
    db.officeIps = [...db.officeIps.filter((x) => x.ip !== ip.ip), ip]
    this.log(db, 'office_ips', ip.ip, 'INSERT', null, ip)
    this.save(db)
  }
  async removeOfficeIp(ip: string) {
    const db = this.load()
    this.require(db, 'admin')
    db.officeIps = db.officeIps.filter((x) => x.ip !== ip)
    this.log(db, 'office_ips', ip, 'DELETE', { ip }, null)
    this.save(db)
  }
  async myIp() {
    return null // 데모 모드는 IP를 알 수 없다
  }
}
