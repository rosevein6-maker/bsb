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
} from '../domain/types'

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
}

export class AppError extends Error {}
