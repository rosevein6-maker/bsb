export type EmpType = 'regular' | 'fixed_term' | 'part_time'
export type Role = 'admin' | 'approver'

export interface Employee {
  id: string
  user_id: string | null
  name: string
  email: string
  hire_date: string // YYYY-MM-DD
  leave_date: string | null
  emp_type: EmpType
  is_worker: boolean
  weekly_hours: number
  probation_end: string | null
  protected_pregnant: boolean
  protected_minor: boolean
}
export type EmployeeInput = Omit<Employee, 'id' | 'user_id'> & { id?: string }

export interface WageTerm {
  id: string
  employee_id: string
  effective_from: string
  base_pay: number // 월 기본급(원)
  ordinary_allowances: number // 통상임금 산입 고정수당(원, 고정연장수당 제외)
  ordinary_hours: number // 통상임금 산정 기준시간 (기본 209)
  fixed_ot_enabled: boolean
  fixed_ot_hours: number // 월 약정시간 (기본 30)
  fixed_ot_amount: number // 약정액(원) = ceil_1000(w × H × 1.5)
  note: string
}
export type WageTermInput = Omit<WageTerm, 'id'>

export type DayKind =
  | 'workday'
  | 'unpaid_off' // 무급휴무일(토요일)
  | 'weekly_holiday' // 주휴일(일요일)
  | 'paid_holiday' // 공휴일·대체공휴일·회사 지정 유급휴일
  | 'labor_day' // 노동절(5/1), 대체 불가
  | 'company_closure' // 회사 휴업일(§23③)

export interface CalendarDay {
  date: string
  kind: DayKind
  name: string
  note: string
  substitute_of?: string | null // 휴일 대체: 맞바꾼 날짜 (§10③)
}

export interface PolicyVersion {
  id: string
  effective_from: string
  data: Policy
  note: string
  created_at: string
}

export interface RoleAssignment {
  user_id: string
  email: string
  role: Role
}

export interface AuditLog {
  id: string
  at: string
  actor_email: string | null
  entity: string
  entity_id: string | null
  action: string
  before: unknown
  after: unknown
}

export interface Policy {
  label: string
  week_start: 'MON'
  work_days: number[] // 0=일 … 6=토
  work_start: string
  work_end: string
  daily_minutes: number
  weekly_minutes: number
  break_default: [string, string]
  break_over4h_minutes: number
  break_over8h_minutes: number
  half_day_am: [string, string]
  half_day_pm: [string, string]
  saturday: 'unpaid_off'
  weekly_holiday_dow: number
  headcount_5plus: boolean
  leave_units: Array<'DAY' | 'HALF_DAY'>
  leave_notice_days: number
  monthly_leave_max: number
  annual_leave_base: number
  annual_leave_cap: number
  attendance_threshold: number
  parttime_min_weekly_minutes: number
  contract_leave_extension_months: number
  overtime_rate: number
  fixed_ot_hours_default: number
  fixed_ot_round_unit: number
  ordinary_wage_hours: number
  holiday_premium_within8: number
  holiday_premium_over8: number
  night_premium: number
  night_window: [string, string]
  weekly_ot_limit_minutes: number
  pay_day: number
  retire_settlement_days: number
  probation_max_months: number
}

/* ---------------- 2단계: 근태 기록·신청 ---------------- */

export interface TimeRecord {
  id: string
  employee_id: string
  work_date: string // 출근한 날(KST)
  clock_in: string // ISO
  clock_out: string | null
  skip_break: boolean // 정확히 4시간 근로일 휴게 미사용 요청 (§8③)
  break_work_minutes: number // 휴게시간 중 실제 근무한 분 (§8③)
  in_office: boolean | null // 사무실 IP 일치 여부(표시만, 결정 5)
  out_office: boolean | null
  source: 'app' | 'correction'
  created_at: string
}

export type RequestKind =
  | 'leave' // 월차·연차 (1일/반일)
  | 'late' // 지각 통지
  | 'early_leave' // 조퇴 통지
  | 'absence' // 결근 통지
  | 'unpaid_leave' // 무급휴무 (§19②)
  | 'suspension' // 정직 (관리자 입력)
  | 'overtime' // 연장·휴일·야간 근로 (사전/사후)
  | 'statutory_leave' // 법정휴가·휴직 (§17)
  | 'correction' // 출퇴근 정정

export type LeaveUnit = 'DAY' | 'HALF_AM' | 'HALF_PM'
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'reschedule_proposed' | 'cancelled'

export interface RequestDetails {
  // 초과근로
  directed?: boolean // 회사 지시·묵인 확인(사후 보고)
  tasks?: string[] // 지게차 점검·작업 준비·입출고 마감·대기
  part_time_consent?: boolean
  // 정정
  clock_in?: string // HH:MM
  clock_out?: string // HH:MM
  out_next_day?: boolean
  skip_break?: boolean
  break_work_minutes?: number
  // 무급휴무
  return_date?: string
  // 지각·조퇴: 예정 시각
  expected_time?: string
}

export interface WorkRequest {
  id: string
  employee_id: string
  kind: RequestKind
  subkind: string | null
  date_from: string
  date_to: string
  unit: LeaveUnit | null
  start_time: string | null // HH:MM (초과근로)
  end_time: string | null
  end_next_day: boolean
  minutes: number // 초과근로 예정 분 / 휴가 사용 분
  reason: string
  timing: 'pre' | 'post' | null
  leave_class: 'legal' | 'contract' | null
  details: RequestDetails
  warnings: string[]
  status: RequestStatus
  created_at: string
  decided_by_email: string | null
  decided_at: string | null
  decision_note: string
  proposed_from: string | null
  proposed_to: string | null
  original_from: string | null
  original_to: string | null
  company_caused_delay: boolean
}

export type NewRequest = Pick<
  WorkRequest,
  'kind' | 'subkind' | 'date_from' | 'date_to' | 'unit' | 'start_time' | 'end_time' | 'end_next_day' | 'minutes' | 'reason' | 'timing' | 'leave_class' | 'details' | 'warnings'
>

export interface OfficeIp {
  ip: string
  label: string
}
