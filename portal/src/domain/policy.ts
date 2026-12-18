import type { Policy, PolicyVersion } from './types'

/** 인사규정 v7 초기값 (PRD §4). 근거 조항은 주석으로 표기. */
export const POLICY_V7: Policy = {
  label: '인사규정 v7',
  week_start: 'MON', // §8①
  work_days: [1, 2, 3, 4, 5], // §8①
  work_start: '09:00',
  work_end: '18:00',
  daily_minutes: 480,
  weekly_minutes: 2400,
  break_default: ['12:00', '13:00'], // §8①
  break_over4h_minutes: 30, // §8②
  break_over8h_minutes: 60,
  half_day_am: ['09:00', '13:00'], // §14①, 결정 2
  half_day_pm: ['14:00', '18:00'],
  saturday: 'unpaid_off', // §8①
  weekly_holiday_dow: 0, // §10①
  headcount_5plus: false, // §3②, §22④, 결정 1 (현재 5인 미만)
  leave_units: ['DAY', 'HALF_DAY'], // §14①
  leave_notice_days: 3, // §14② (경고만)
  monthly_leave_max: 11, // §11
  annual_leave_base: 15, // §12①
  annual_leave_cap: 25, // §12③ (법정 연차만)
  attendance_threshold: 0.8, // §12①
  parttime_min_weekly_minutes: 900, // §13②
  contract_leave_extension_months: 3, // §16③
  overtime_rate: 1.5, // §22①
  fixed_ot_hours_default: 30, // §22②
  fixed_ot_round_unit: 1000, // §22②
  ordinary_wage_hours: 209, // §22②
  holiday_premium_within8: 0.5, // §22④ (5인 이상일 때만)
  holiday_premium_over8: 1.0,
  night_premium: 0.5, // §22④ (5인 이상일 때만)
  night_window: ['22:00', '06:00'],
  weekly_ot_limit_minutes: 720, // §9② (5인 이상일 때 경고)
  pay_day: 5, // §21①
  retire_settlement_days: 14, // §31
  probation_max_months: 3, // §7①
}

/** 특정 날짜에 유효한 규정 버전. 가장 이른 버전보다 앞선 날짜는 가장 이른 버전을 쓴다. */
export function policyAt(versions: PolicyVersion[], date: string): PolicyVersion | null {
  if (versions.length === 0) return null
  const sorted = [...versions].sort((a, b) =>
    a.effective_from === b.effective_from
      ? a.created_at.localeCompare(b.created_at)
      : a.effective_from.localeCompare(b.effective_from),
  )
  let found = sorted[0]
  for (const v of sorted) if (v.effective_from <= date) found = v
  return found
}

/** 5인 스위치가 켜질 때 함께 바뀌는 항목 설명(화면 표시용). */
export const HEADCOUNT_EFFECTS = [
  '이후 발생하는 월차·연차를 "법정 연차"로 관리 (근속 가산 적용, §12③)',
  '휴일근로 가산: 8시간 이내 +50%, 초과 +100% (§22④)',
  '야간근로(22~06시) 가산 +50% (§22④)',
  '주 연장근로 12시간 초과 경고 (§9②)',
]
