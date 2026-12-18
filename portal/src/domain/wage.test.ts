import { describe, expect, it } from 'vitest'
import { ceilDiv, fixedOtAmount, hourlyWage, minutesPay } from './wage'

describe('통상시급·고정연장 (§22②, PRD §5.10)', () => {
  it('예시 A: 통상임금 2,508,000원 / 209 = 12,000원, 30h 고정연장 = 540,000원', () => {
    expect(hourlyWage(2_508_000, 209)).toBe(12_000)
    expect(fixedOtAmount(2_508_000, 209, 30 * 60, 1.5, 1000)).toBe(540_000)
  })
  it('1,000원 미만은 올린다', () => {
    // 2,500,000/209 × 30 × 1.5 = 538,277.51… → 539,000
    expect(fixedOtAmount(2_500_000, 209, 1800, 1.5, 1000)).toBe(539_000)
  })
  it('정확히 나누어떨어지면 올리지 않는다(부동소수점 오차 없음)', () => {
    expect(fixedOtAmount(2_090_000, 209, 1800, 1.5, 1000)).toBe(450_000)
  })
  it('약정시간 0 또는 통상임금 0이면 0', () => {
    expect(fixedOtAmount(2_508_000, 209, 0)).toBe(0)
    expect(fixedOtAmount(0, 209, 1800)).toBe(0)
  })
  it('시간 기반 금액은 원 미만 올림 (예시 C: 4.5h × 1.5 = 81,000)', () => {
    expect(minutesPay(2_508_000, 209, 270, 1.5)).toBe(81_000)
    expect(minutesPay(2_500_000, 209, 1, 1)).toBe(200) // 199.36… → 200
  })
  it('ceilDiv', () => {
    expect(ceilDiv(10, 3)).toBe(4)
    expect(ceilDiv(9, 3)).toBe(3)
    expect(ceilDiv(0, 3)).toBe(0)
  })
})
