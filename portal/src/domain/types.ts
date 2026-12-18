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
