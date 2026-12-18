import { backend } from '../backend'
import { dayKind } from '../domain/calendar'
import { POLICY_V7, policyAt } from '../domain/policy'
import type { CalendarDay, DayKind, Policy, PolicyVersion } from '../domain/types'
import { useLoad } from './ui'

export interface WorkCtx {
  policies: PolicyVersion[]
  calendar: CalendarDay[]
  policyOf: (date: string) => Policy
  kindOf: (date: string) => DayKind
  dayName: (date: string) => string
}

export function buildCtx(policies: PolicyVersion[], calendar: CalendarDay[]): WorkCtx {
  const policyOf = (d: string) => policyAt(policies, d)?.data ?? POLICY_V7
  return {
    policies,
    calendar,
    policyOf,
    kindOf: (d) => dayKind(d, policyOf(d), calendar).kind,
    dayName: (d) => dayKind(d, policyOf(d), calendar).name,
  }
}

/** 규정 버전 + 앞뒤 1년 휴일 캘린더 */
export function useWorkCtx(year: number) {
  return useLoad(async () => {
    const [policies, a, b, c] = await Promise.all([
      backend.listPolicyVersions(),
      backend.listCalendar(year - 1),
      backend.listCalendar(year),
      backend.listCalendar(year + 1),
    ])
    return buildCtx(policies, [...a, ...b, ...c])
  }, [year])
}
