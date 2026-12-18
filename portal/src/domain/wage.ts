/**
 * 임금 계산 기본 함수 (§22②⑤).
 * 부동소수점 오차로 1,000원 올림이 틀어지지 않도록 정수 분수로 계산한다.
 */

/** 양의 정수 나눗셈 올림 */
export function ceilDiv(num: number, den: number): number {
  if (den <= 0) throw new Error('den must be positive')
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den)) throw new Error('integer overflow')
  return Math.floor((num + den - 1) / den)
}

/** 소수(최대 소수점 2자리)를 정수 분수로 */
function toCents(x: number): number {
  return Math.round(x * 100)
}

/** 월 통상임금 산입액 (고정연장수당 제외) */
export function monthlyOrdinaryWage(basePay: number, ordinaryAllowances: number): number {
  return basePay + ordinaryAllowances
}

/** 통상시급 (표시용, 반올림하지 않음 §22⑤) */
export function hourlyWage(monthlyOrdinary: number, ordinaryHours: number): number {
  return monthlyOrdinary / ordinaryHours
}

/**
 * 고정연장수당 약정액 = ceil_unit(통상시급 × 약정시간 × 배율)   (§22②)
 * = monthlyOrdinary × minutes × rate / (ordinaryHours × 60), 단위 미만 올림
 */
export function fixedOtAmount(
  monthlyOrdinary: number,
  ordinaryHours: number,
  otMinutes: number,
  rate = 1.5,
  unit = 1000,
): number {
  if (monthlyOrdinary <= 0 || otMinutes <= 0) return 0
  const num = monthlyOrdinary * otMinutes * toCents(rate)
  const den = toCents(ordinaryHours) * 60 // ×100 은 rate 쪽 100과 상쇄
  return ceilDiv(num, den * unit) * unit
}

/**
 * 시간 기반 금액 = ceil_won(통상시급 × 분/60 × 배율)   (§22⑤: 원 미만 올림)
 */
export function minutesPay(monthlyOrdinary: number, ordinaryHours: number, minutes: number, rate = 1): number {
  if (minutes <= 0) return 0
  const num = monthlyOrdinary * minutes * toCents(rate)
  const den = toCents(ordinaryHours) * 60
  return ceilDiv(num, den)
}

export function formatWon(n: number): string {
  return n.toLocaleString('ko-KR') + '원'
}

export function formatHourly(n: number): string {
  return n.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '원'
}
