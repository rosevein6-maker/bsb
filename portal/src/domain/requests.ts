/**
 * 신청 규칙 (§9, §14, §17, §19, §25). 순수 함수 — 화면과 데모 백엔드가 함께 쓴다.
 * 경고(warnings)는 제출을 막지 않는다. 오류(errors)만 제출을 막는다.
 */
import { addDays, isPaidRestDay } from './calendar'
import { daysBetween, hhmmToMin, weekMonday } from './time'
import type { DayKind, Employee, NewRequest, Policy, RequestKind, RequestStatus, WorkRequest } from './types'

export const KIND_LABEL: Record<RequestKind, string> = {
  leave: '휴가(월차·연차)',
  late: '지각',
  early_leave: '조퇴',
  absence: '결근',
  unpaid_leave: '무급휴무',
  suspension: '정직',
  overtime: '초과근로',
  statutory_leave: '법정휴가·휴직',
  correction: '출퇴근 정정',
}

export const STATUS_LABEL: Record<RequestStatus, string> = {
  pending: '대기',
  approved: '승인',
  rejected: '반려',
  reschedule_proposed: '시기변경 제안',
  cancelled: '취소',
}

export const UNIT_LABEL = { DAY: '1일', HALF_AM: '오전 반차', HALF_PM: '오후 반차' } as const

export const STATUTORY_KINDS: Record<string, string> = {
  maternity: '출산전후휴가',
  spouse_birth: '배우자 출산휴가',
  miscarriage: '유산·사산휴가',
  infertility: '난임치료휴가',
  parental: '육아휴직',
  family_care_leave: '가족돌봄휴가',
  family_care: '가족돌봄휴직',
  reduced_hours: '근로시간 단축',
  public_duty: '공가(예비군·민방위 등)',
  injury: '업무상 재해 휴업',
}

export const OVERTIME_TASKS = ['지게차 점검', '작업 준비', '입출고 마감', '지휘·감독 하 대기']

/** 통지성 신청(승인 대신 "확인") */
export function isNotice(kind: RequestKind): boolean {
  return kind === 'late' || kind === 'early_leave' || kind === 'absence'
}

export interface RequestContext {
  emp: Employee
  today: string
  kindOf: (date: string) => DayKind
  policyOf: (date: string) => Policy
  existing: WorkRequest[] // 본인 기존 신청
}

export interface Checked {
  errors: string[]
  warnings: string[]
  request: NewRequest
}

/** 초과근로 예정 분 */
export function overtimeMinutes(start: string, end: string, nextDay: boolean): number {
  return hhmmToMin(end) + (nextDay ? 1440 : 0) - hhmmToMin(start)
}

export function checkRequest(input: NewRequest, ctx: RequestContext): Checked {
  const errors: string[] = []
  const warnings: string[] = []
  const r: NewRequest = { ...input, details: { ...input.details }, warnings: [] }
  const policy = ctx.policyOf(r.date_from)
  const fivePlus = policy.headcount_5plus

  if (!r.date_from || !r.date_to) errors.push('날짜를 입력하세요.')
  if (r.date_to < r.date_from) errors.push('종료일이 시작일보다 빠릅니다.')
  if (r.date_from < ctx.emp.hire_date) errors.push('입사일 이전 날짜입니다.')
  if (ctx.emp.leave_date && r.date_to > ctx.emp.leave_date) errors.push('퇴사일 이후 날짜입니다.')
  if (r.kind === 'suspension') errors.push('정직은 관리자만 입력합니다.')

  const days = errors.length ? [] : daysBetween(r.date_from, r.date_to)
  const workdays = days.filter((d) => ctx.kindOf(d) === 'workday')
  const overlapping = ctx.existing.filter(
    (x) => (x.status === 'pending' || x.status === 'approved' || x.status === 'reschedule_proposed') &&
      x.date_from <= r.date_to && r.date_from <= x.date_to,
  )

  switch (r.kind) {
    case 'leave': {
      if (r.unit !== 'DAY' && r.date_from !== r.date_to) errors.push('반차는 하루만 신청할 수 있습니다.')
      if (days.length && days.every((d) => isPaidRestDay(ctx.kindOf(d))))
        errors.push('주휴일·유급휴일·노동절에는 휴가를 쓰지 않습니다(차감 없음, §10①).')
      else if (days.length && workdays.length === 0) errors.push('선택한 기간에 근무일이 없습니다.')
      const per = r.unit === 'DAY' ? policy.daily_minutes : policy.daily_minutes / 2
      r.minutes = Math.round(workdays.length * per)
      r.leave_class = fivePlus ? 'legal' : 'contract'
      const lead = daysBetween(ctx.today, r.date_from).length - 1
      if (lead < policy.leave_notice_days)
        warnings.push(`사용일 ${policy.leave_notice_days}일 전 통지를 권장합니다(§14②). 제출은 가능합니다.`)
      if (overlapping.some((x) => x.kind === 'leave' || x.kind === 'unpaid_leave' || x.kind === 'statutory_leave'))
        errors.push('같은 날짜에 이미 휴가·휴무 신청이 있습니다.')
      break
    }
    case 'late':
    case 'early_leave':
    case 'absence': {
      if (r.kind !== 'absence' && r.date_from !== r.date_to) errors.push('지각·조퇴는 하루 단위로 통지합니다.')
      if (r.kind !== 'absence' && !r.details.expected_time) errors.push('예정 시각을 입력하세요.')
      r.timing = r.date_from > ctx.today || (r.date_from === ctx.today && r.timing === 'pre') ? 'pre' : 'post'
      if (r.timing === 'post') warnings.push('사후 통지로 기록됩니다(§25①: 미리 알리고, 긴급하면 즉시 연락).')
      if (!r.reason.trim()) errors.push('사유를 입력하세요.')
      break
    }
    case 'unpaid_leave': {
      if (!r.reason.trim()) errors.push('사유를 입력하세요(§19②).')
      if (workdays.length === 0) errors.push('선택한 기간에 근무일이 없습니다.')
      if (!r.details.return_date) errors.push('복귀 예정일을 입력하세요.')
      else if (r.details.return_date <= r.date_to) errors.push('복귀일은 종료일 다음 날 이후여야 합니다.')
      break
    }
    case 'statutory_leave': {
      if (!r.subkind || !STATUTORY_KINDS[r.subkind]) errors.push('법정휴가 종류를 선택하세요.')
      warnings.push('법정휴가는 월차·연차에서 차감하지 않습니다(§17②). 유급 여부는 관리자가 확인합니다.')
      break
    }
    case 'overtime': {
      if (r.date_from !== r.date_to) errors.push('초과근로는 하루 단위로 신청합니다.')
      if (!r.start_time || !r.end_time) errors.push('시작·종료 시각을 입력하세요.')
      else {
        r.minutes = overtimeMinutes(r.start_time, r.end_time, r.end_next_day)
        if (r.minutes <= 0) errors.push('종료 시각이 시작 시각보다 늦어야 합니다.')
        if (r.minutes > 16 * 60) errors.push('16시간을 넘는 신청은 나누어 제출하세요.')
      }
      if (!r.reason.trim()) errors.push('사유를 입력하세요(§9①).')
      if (r.timing !== 'pre' && r.timing !== 'post') r.timing = r.date_from >= ctx.today ? 'pre' : 'post'
      if (ctx.emp.emp_type === 'part_time' && !r.details.part_time_consent)
        errors.push('단시간 직원의 초과근로는 본인 동의 확인이 필요합니다(§9③).')
      const kind = ctx.kindOf(r.date_from)
      const night = r.start_time && r.end_time ? touchesNight(r.start_time, r.end_time, r.end_next_day, policy) : false
      if ((ctx.emp.protected_pregnant || ctx.emp.protected_minor) && (night || isPaidRestDay(kind)))
        warnings.push('임산부·연소자의 야간·휴일근로는 법령상 금지·제한되거나 동의·인가가 필요합니다(§9③).')
      if (fivePlus && r.minutes > 0) {
        const mon = weekMonday(r.date_from)
        const sun = addDays(mon, 6)
        const sameWeek = ctx.existing.filter(
          (x) => x.kind === 'overtime' && (x.status === 'pending' || x.status === 'approved') && x.date_from >= mon && x.date_from <= sun,
        )
        const total = sameWeek.reduce((s, x) => s + x.minutes, 0) + r.minutes
        if (total > policy.weekly_ot_limit_minutes)
          warnings.push(`이번 주 연장근로가 ${Math.round((total / 60) * 10) / 10}시간으로 주 12시간을 넘습니다(§9②).`)
      }
      if (r.timing === 'post') warnings.push('사후 보고: 승인자가 회사 지시·묵인 여부를 확인합니다(§9⑤).')
      break
    }
    case 'correction': {
      if (r.date_from !== r.date_to) errors.push('정정은 하루 단위입니다.')
      if (r.date_from > ctx.today) errors.push('미래 날짜는 정정할 수 없습니다.')
      if (!r.details.clock_in || !r.details.clock_out) errors.push('출근·퇴근 시각을 입력하세요.')
      else if (overtimeMinutes(r.details.clock_in, r.details.clock_out, !!r.details.out_next_day) <= 0)
        errors.push('퇴근 시각이 출근 시각보다 늦어야 합니다.')
      if (!r.reason.trim()) errors.push('정정 사유를 입력하세요(§9④).')
      break
    }
  }
  r.warnings = warnings
  return { errors, warnings, request: r }
}

function touchesNight(start: string, end: string, nextDay: boolean, policy: Policy): boolean {
  const s = hhmmToMin(start)
  const e = hhmmToMin(end) + (nextDay ? 1440 : 0)
  const ns = hhmmToMin(policy.night_window[0])
  const ne = hhmmToMin(policy.night_window[1])
  return s < ne || e > ns
}

/* ---------------- 승인 규칙 ---------------- */

export type Decision = 'approve' | 'reject' | 'propose'

/** 승인자가 할 수 있는 결정 */
export function allowedDecisions(r: WorkRequest): Decision[] {
  if (r.status !== 'pending') return []
  if (isNotice(r.kind)) return ['approve'] // "확인"
  if (r.kind === 'leave') return r.leave_class === 'legal' ? ['approve', 'propose'] : ['approve', 'reject', 'propose']
  return ['approve', 'reject']
}

export function decisionError(r: WorkRequest, d: Decision, note: string, proposed?: { from: string; to: string }): string | null {
  if (!allowedDecisions(r).includes(d)) {
    if (r.kind === 'leave' && r.leave_class === 'legal' && d === 'reject')
      return '법정 연차는 반려할 수 없습니다. 사업 운영에 막대한 지장이 있으면 시기변경만 가능합니다(§14③).'
    return '이 신청에는 할 수 없는 처리입니다.'
  }
  if (d === 'reject' && !note.trim()) return '반려 사유를 입력하세요.'
  if (d === 'propose') {
    if (!note.trim())
      return r.leave_class === 'legal'
        ? '시기변경 사유(사업 운영에 막대한 지장)를 입력하세요(§14③).'
        : '시기변경 사유(대체인력·입출고 일정 등)를 입력하세요(§14③).'
    if (!proposed?.from || !proposed?.to || proposed.to < proposed.from) return '변경할 날짜를 입력하세요.'
  }
  return null
}

/** 직원이 취소할 수 있는지 */
export function canCancel(r: WorkRequest): boolean {
  return r.status === 'pending' || r.status === 'reschedule_proposed'
}
