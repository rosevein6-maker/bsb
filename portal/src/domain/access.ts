import type { Employee, Role } from './types'

/** 관리자 콘솔 접근: 대표(admin) 또는 지정 담당자(approver) */
export function canUseAdminConsole(roles: Role[]): boolean {
  return roles.includes('admin') || roles.includes('approver')
}

/** 임금·규정·승인자 지정·감사 로그: 대표(admin)만 */
export function isOwnerAdmin(roles: Role[]): boolean {
  return roles.includes('admin')
}

/** 직원 앱 접근: 명부에 연결된 근로자이며 퇴사하지 않음 */
export function canUseEmployeeApp(emp: Employee | null, today: string): boolean {
  if (!emp || !emp.is_worker) return false
  if (emp.leave_date && emp.leave_date < today) return false
  return true
}

export function isActiveOn(emp: Employee, date: string): boolean {
  return emp.hire_date <= date && (!emp.leave_date || emp.leave_date >= date)
}

/** 인원 현황(상시근로자 수 판단 참고용, 부칙③). 단시간 포함. */
export function headcount(emps: Employee[], date: string) {
  const active = emps.filter((e) => e.is_worker && isActiveOn(e, date))
  return {
    total: active.length,
    partTime: active.filter((e) => e.emp_type === 'part_time').length,
  }
}

export const EMP_TYPE_LABEL = { regular: '정규', fixed_term: '기간제', part_time: '단시간' } as const
