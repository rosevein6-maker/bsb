/**
 * 운영 백엔드: Supabase(Postgres + Auth). 권한은 supabase/migrations 의 RLS가 강제한다.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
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
import type { Decision } from '../domain/requests'
import { AppError, type AuthUser, type Backend } from './types'

function check<R extends { data: unknown; error: { message: string } | null }>(res: R): NonNullable<R['data']> {
  if (res.error) throw new AppError(translate(res.error.message))
  return res.data as NonNullable<R['data']>
}

function translate(msg: string): string {
  if (/Invalid login credentials/i.test(msg)) return '이메일 또는 비밀번호가 올바르지 않습니다.'
  if (/Email not confirmed/i.test(msg)) return '이메일 인증을 먼저 완료해 주세요(받은 메일함 확인).'
  if (/User already registered/i.test(msg)) return '이미 가입된 이메일입니다.'
  if (/row-level security|permission denied/i.test(msg)) return '권한이 없습니다.'
  return msg
}

export class SupabaseBackend implements Backend {
  mode = 'supabase' as const
  private sb: SupabaseClient
  constructor(url: string, anonKey: string) {
    this.sb = createClient(url, anonKey)
  }

  async signIn(email: string, password: string) {
    check(await this.sb.auth.signInWithPassword({ email: email.trim(), password }))
  }
  async signUp(email: string, password: string) {
    const data = check(await this.sb.auth.signUp({ email: email.trim(), password }))
    return { needsEmailConfirm: !data.session }
  }
  async signOut() {
    await this.sb.auth.signOut()
  }
  async currentUser(): Promise<AuthUser | null> {
    const { data } = await this.sb.auth.getSession()
    const u = data.session?.user
    return u ? { id: u.id, email: u.email ?? '' } : null
  }
  onAuthChange(cb: () => void) {
    const { data } = this.sb.auth.onAuthStateChange(() => cb())
    return () => data.subscription.unsubscribe()
  }
  async myRoles(): Promise<Role[]> {
    const u = await this.currentUser()
    if (!u) return []
    const rows = check(await this.sb.from('user_roles').select('role').eq('user_id', u.id))
    return (rows as { role: Role }[]).map((r) => r.role)
  }
  async myEmployee(): Promise<Employee | null> {
    const u = await this.currentUser()
    if (!u) return null
    const rows = check(await this.sb.from('employees').select('*').eq('user_id', u.id).limit(1))
    return ((rows as Employee[])[0] ?? null)
  }
  async isRegisteredEmail(email: string) {
    return check(await this.sb.rpc('is_registered_email', { p_email: email.trim() })) as boolean
  }

  async listEmployees() {
    return check(await this.sb.from('employees').select('*').order('hire_date')) as Employee[]
  }
  async saveEmployee(input: EmployeeInput) {
    const { id, ...rest } = input
    const row = { ...rest, email: rest.email.trim().toLowerCase() }
    if (id) return check(await this.sb.from('employees').update(row).eq('id', id).select().single()) as Employee
    return check(await this.sb.from('employees').insert(row).select().single()) as Employee
  }

  async listWageTerms(employeeId: string) {
    return check(
      await this.sb.from('wage_terms').select('*').eq('employee_id', employeeId).order('effective_from', { ascending: false }),
    ) as WageTerm[]
  }
  async addWageTerm(input: WageTermInput) {
    return check(await this.sb.from('wage_terms').insert(input).select().single()) as WageTerm
  }

  async listPolicyVersions() {
    return check(await this.sb.from('policy_versions').select('*').order('effective_from')) as PolicyVersion[]
  }
  async addPolicyVersion(effectiveFrom: string, data: Policy, note: string) {
    return check(
      await this.sb.from('policy_versions').insert({ effective_from: effectiveFrom, data, note }).select().single(),
    ) as PolicyVersion
  }

  async listCalendar(year: number) {
    return check(
      await this.sb.from('calendar_days').select('*').gte('date', `${year}-01-01`).lte('date', `${year}-12-31`).order('date'),
    ) as CalendarDay[]
  }
  async saveCalendarDay(day: CalendarDay) {
    check(await this.sb.from('calendar_days').upsert(day))
  }
  async deleteCalendarDay(date: string) {
    check(await this.sb.from('calendar_days').delete().eq('date', date))
  }

  async listRoles() {
    return check(await this.sb.from('user_roles').select('user_id,email,role')) as RoleAssignment[]
  }
  async assignApprover(email: string) {
    check(await this.sb.rpc('assign_approver', { p_email: email.trim() }))
  }
  async removeApprover(userId: string) {
    check(await this.sb.rpc('remove_approver', { p_user_id: userId }))
  }

  async listAudit(limit: number) {
    return check(await this.sb.from('audit_logs').select('*').order('at', { ascending: false }).limit(limit)) as AuditLog[]
  }

  /* ---------------- 2단계 ---------------- */
  async clockIn() {
    return check(await this.sb.rpc('clock_in')) as TimeRecord
  }
  async clockOut(o: { skipBreak: boolean; breakWorkMinutes: number }) {
    return check(await this.sb.rpc('clock_out', { p_skip_break: o.skipBreak, p_break_work_minutes: o.breakWorkMinutes })) as TimeRecord
  }
  async myRecords(from: string, to: string) {
    const emp = await this.myEmployee()
    if (!emp) return []
    return check(
      await this.sb.from('time_records').select('*').eq('employee_id', emp.id).gte('work_date', from).lte('work_date', to),
    ) as TimeRecord[]
  }
  async listRecords(from: string, to: string) {
    return check(await this.sb.from('time_records').select('*').gte('work_date', from).lte('work_date', to)) as TimeRecord[]
  }
  async myRequests() {
    const emp = await this.myEmployee()
    if (!emp) return []
    return check(
      await this.sb.from('requests').select('*').eq('employee_id', emp.id).order('created_at', { ascending: false }),
    ) as WorkRequest[]
  }
  async listRequests(from: string) {
    return check(
      await this.sb
        .from('requests')
        .select('*')
        .or(`date_to.gte.${from},status.eq.pending,status.eq.reschedule_proposed`)
        .order('created_at', { ascending: false }),
    ) as WorkRequest[]
  }
  async submitRequest(r: NewRequest) {
    const emp = await this.myEmployee()
    if (!emp) throw new AppError('직원 명부에 연결된 계정이 아닙니다.')
    return check(await this.sb.from('requests').insert({ ...r, employee_id: emp.id }).select().single()) as WorkRequest
  }
  async cancelRequest(id: string) {
    check(await this.sb.rpc('cancel_request', { p_id: id }))
  }
  async respondProposal(id: string, accept: boolean) {
    check(await this.sb.rpc('respond_proposal', { p_id: id, p_accept: accept }))
  }
  async decideRequest(id: string, d: Decision, note: string, proposed?: { from: string; to: string }) {
    check(
      await this.sb.rpc('decide_request', {
        p_id: id, p_decision: d, p_note: note, p_from: proposed?.from ?? null, p_to: proposed?.to ?? null,
      }),
    )
  }
  async addSuspension(employeeId: string, from: string, to: string, note: string) {
    check(await this.sb.rpc('add_suspension', { p_employee_id: employeeId, p_from: from, p_to: to, p_note: note }))
  }
  async listOfficeIps() {
    return check(await this.sb.from('office_ips').select('ip,label').order('ip')) as OfficeIp[]
  }
  async saveOfficeIp(ip: OfficeIp) {
    check(await this.sb.from('office_ips').upsert(ip))
  }
  async removeOfficeIp(ip: string) {
    check(await this.sb.from('office_ips').delete().eq('ip', ip))
  }
  async myIp() {
    return check(await this.sb.rpc('my_ip')) as string | null
  }
}
