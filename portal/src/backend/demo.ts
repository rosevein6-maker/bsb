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
} from '../domain/types'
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
    if (raw) return JSON.parse(raw) as DemoDB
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
}
