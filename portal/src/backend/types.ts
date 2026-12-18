import type {
  AuditLog,
  CalendarDay,
  Employee,
  EmployeeInput,
  PolicyVersion,
  Role,
  RoleAssignment,
  WageTerm,
  WageTermInput,
  Policy,
  NewRequest,
  OfficeIp,
  TimeRecord,
  WorkRequest,
} from '../domain/types'
import type { Decision } from '../domain/requests'

export interface AuthUser {
  id: string
  email: string
}

export interface Backend {
  mode: 'demo' | 'supabase'
  // 인증
  signIn(email: string, password: string): Promise<void>
  signUp(email: string, password: string): Promise<{ needsEmailConfirm: boolean }>
  signOut(): Promise<void>
  currentUser(): Promise<AuthUser | null>
  onAuthChange(cb: () => void): () => void
  myRoles(): Promise<Role[]>
  myEmployee(): Promise<Employee | null>
  isRegisteredEmail(email: string): Promise<boolean>
  // 직원 명부
  listEmployees(): Promise<Employee[]>
  saveEmployee(input: EmployeeInput): Promise<Employee>
  // 근로조건(이력, 추가만)
  listWageTerms(employeeId: string): Promise<WageTerm[]>
  addWageTerm(input: WageTermInput): Promise<WageTerm>
  // 규정(버전, 추가만)
  listPolicyVersions(): Promise<PolicyVersion[]>
  addPolicyVersion(effectiveFrom: string, data: Policy, note: string): Promise<PolicyVersion>
  // 휴일 캘린더
  listCalendar(year: number): Promise<CalendarDay[]>
  saveCalendarDay(day: CalendarDay): Promise<void>
  deleteCalendarDay(date: string): Promise<void>
  // 역할
  listRoles(): Promise<RoleAssignment[]>
  assignApprover(email: string): Promise<void>
  removeApprover(userId: string): Promise<void>
  // 감사 로그
  listAudit(limit: number): Promise<AuditLog[]>

  // ---- 2단계: 출퇴근 (서버 시각 기록) ----
  clockIn(): Promise<TimeRecord>
  clockOut(opts: { skipBreak: boolean; breakWorkMinutes: number }): Promise<TimeRecord>
  myRecords(from: string, to: string): Promise<TimeRecord[]>
  listRecords(from: string, to: string): Promise<TimeRecord[]> // 관리자
  // ---- 신청·승인 ----
  myRequests(): Promise<WorkRequest[]>
  listRequests(from: string): Promise<WorkRequest[]> // 관리자: date_to >= from 이거나 대기 중인 건
  submitRequest(r: NewRequest): Promise<WorkRequest>
  cancelRequest(id: string): Promise<void>
  respondProposal(id: string, accept: boolean): Promise<void>
  decideRequest(id: string, d: Decision, note: string, proposed?: { from: string; to: string }): Promise<void>
  addSuspension(employeeId: string, from: string, to: string, note: string): Promise<void> // 대표
  // ---- 사무실 IP (표시용) ----
  listOfficeIps(): Promise<OfficeIp[]>
  saveOfficeIp(ip: OfficeIp): Promise<void>
  removeOfficeIp(ip: string): Promise<void>
  myIp(): Promise<string | null>
}

export class AppError extends Error {}
