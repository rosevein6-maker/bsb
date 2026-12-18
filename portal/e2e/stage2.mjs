// 2단계 흐름 테스트 (데모 모드). 오늘 날짜 기준으로 과거·미래 날짜를 계산한다.
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const BASE = process.env.BASE_URL ?? 'http://localhost:4173'
const shots = process.env.SHOTS === '1'
const kst = (offsetDays) => new Date(Date.now() + 9 * 3600_000 + offsetDays * 86400_000).toISOString().slice(0, 10)
const dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay()
/** 오늘 기준 n번째 이전/이후 평일 (공휴일은 피하려고 12월 말·1월 1일 제외) */
const weekday = (dir, n) => {
  let i = 0, k = 0
  for (;;) {
    k += dir
    const d = kst(k)
    if (dow(d) === 0 || dow(d) === 6 || d.endsWith('-12-25') || d.endsWith('-01-01') || d.endsWith('-12-24') || d.endsWith('-12-31')) continue
    if (++i === n) return d
  }
}
const PAST1 = weekday(-1, 2) // 정정 대상
const PAST2 = weekday(-1, 3) // 사후 초과근로
const FUT = weekday(1, 5) // 휴가 신청
const FUT2 = weekday(1, 6) // 시기변경 제안일
const HIRE = kst(-40)

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
page.on('dialog', (d) => d.accept())
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const step = (m) => console.log('✓', m)
const see = (t) => page.getByText(t, { exact: false }).first().waitFor({ timeout: 5000 })
const shot = async (n) => shots && (await page.screenshot({ path: `e2e/s2-${n}.png`, fullPage: true }))
const login = async (path, email, pw) => {
  await page.goto(BASE + path)
  await page.getByLabel('이메일').fill(email)
  await page.getByLabel('비밀번호').fill(pw)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
}
const logout = () => page.getByRole('button', { name: '로그아웃' }).click()

// 준비: 관리자 → 직원 등록, 직원 가입
await login('/admin/login', 'admin@demo.local', 'demo1234')
await see('대시보드')
await page.getByRole('link', { name: '직원 명부' }).click()
await page.getByRole('button', { name: '+ 직원 등록' }).click()
const f = page.getByRole('form', { name: '직원 정보' })
await f.getByLabel('이름').fill('김직원')
await f.getByLabel('이메일 (로그인 ID)').fill('kim@demo.local')
await f.getByLabel('입사일').fill(HIRE)
await f.getByRole('button', { name: '저장' }).click()
await see('kim@demo.local')
await logout()
await page.goto(BASE + '/signup')
await page.getByLabel('이메일').fill('kim@demo.local')
await page.getByLabel('비밀번호 (8자 이상)').fill('password1')
await page.getByLabel('비밀번호 확인').fill('password1')
await page.getByRole('button', { name: '가입' }).click()
await see('가입 완료')
step('준비: 직원 등록·가입')

// 1) 출근·퇴근 버튼
await login('/login', 'kim@demo.local', 'password1')
await page.getByRole('button', { name: '출근' }).click()
await page.getByRole('button', { name: '퇴근' }).waitFor()
step('출근 버튼 → 퇴근 버튼으로 전환')
await page.setViewportSize({ width: 390, height: 860 })
await shot('01-clock')
await page.getByRole('button', { name: '퇴근' }).click()
await see('오늘 기록 완료')
step('퇴근 기록')

// 2) 휴일 휴가 신청 차단
await page.getByRole('link', { name: '신청' }).click()
const rf = page.getByRole('form', { name: '신청서' })
await rf.getByLabel('시작일').fill('2027-05-01')
await rf.getByLabel('종료일').fill('2027-05-01')
await see('§10①')
if (await rf.getByRole('button', { name: '신청하기' }).isEnabled()) throw new Error('휴일 휴가 신청 버튼이 활성화됨')
step('노동절 휴가 신청 차단')

// 3) 휴가 신청 (약정휴가)
await rf.getByLabel('시작일').fill(FUT)
await rf.getByLabel('종료일').fill(FUT)
await see('약정휴가')
await shot('02-request-leave')
await rf.getByRole('button', { name: '신청하기' }).click()
await see('신청을 제출했습니다')
step(`휴가 신청 ${FUT}`)

// 4) 출퇴근 정정 (지난 근무일 09:00~21:00)
await page.goto(BASE + `/request?kind=correction&date=${PAST1}`)
await rf.getByLabel('출근').fill('09:00')
await rf.getByLabel('퇴근', { exact: true }).fill('21:00')
await rf.getByLabel('사유').fill('출퇴근 버튼 누락')
await rf.getByRole('button', { name: '신청하기' }).click()
await see('신청을 제출했습니다')
step(`정정 신청 ${PAST1} 09:00~21:00`)

// 5) 사후 초과근로 보고
await page.getByRole('link', { name: '신청' }).click()
await rf.getByRole('button', { name: '초과근로' }).click()
await rf.getByLabel('날짜').fill(PAST2)
await rf.getByLabel('시작', { exact: true }).fill('18:00')
await rf.getByLabel('종료', { exact: true }).fill('20:30')
await rf.getByLabel('입출고 마감').check()
await rf.getByLabel('사유').fill('긴급 출고')
await see('사후 보고')
await shot('03-request-overtime')
await rf.getByRole('button', { name: '신청하기' }).click()
await see('신청을 제출했습니다')
step(`사후 초과근로 보고 ${PAST2}`)

// 6) 지각 통지
await page.getByRole('link', { name: '신청' }).click()
await rf.getByRole('button', { name: '지각', exact: true }).click()
await rf.getByLabel('날짜').fill(FUT2)
await rf.getByLabel('출근 예정 시각').fill('10:00')
await rf.getByLabel('사유').fill('병원 진료')
await rf.getByRole('button', { name: '통지하기' }).click()
await see('신청을 제출했습니다')
step('지각 사전 통지')
await logout()

// 7) 관리자 승인함
await page.setViewportSize({ width: 1200, height: 900 })
await login('/admin/login', 'admin@demo.local', 'demo1234')
await page.getByRole('link', { name: /승인함/ }).click()
await see('처리 대기')
await shot('04-inbox')
const card = (t) => page.locator('li.req').filter({ hasText: t }).first()
await card('출퇴근 정정').getByRole('button', { name: '승인' }).click()
await card('초과근로').getByRole('button', { name: '승인' }).click()
await card('지각').getByRole('button', { name: '확인' }).click()
const leave = card('휴가(월차·연차)')
await leave.getByRole('button', { name: '시기변경…' }).click()
await leave.getByLabel('변경일').fill(FUT2)
await leave.getByPlaceholder('변경 사유 (필수)').fill('입출고 집중 기간')
await leave.getByRole('button', { name: '시기변경 제안' }).click()
await see('직원 응답 대기')
await see('처리할 신청이 없습니다')
step('승인함: 정정·초과근로 승인, 지각 확인, 휴가 시기변경 제안')

// 8) 근태 기록 요약
await page.getByRole('link', { name: '근태 기록' }).click()
const ym = PAST1.slice(0, 7)
await see('직원별 요약 (시간)')
if (ym !== kst(0).slice(0, 7)) await page.getByRole('button', { name: '이전 달' }).click()
await see(`${ym} 직원별 요약`)
const row = page.locator('table').first().locator('tr', { hasText: '김직원' })
const txt = await row.innerText()
console.log('  요약:', txt.replace(/\s+/g, ' '))
if (!txt.includes('3h')) throw new Error('정정으로 생긴 평일연장 3시간이 요약에 없음')
await shot('05-records')
step('근태 기록: 정정 09~21 → 평일연장 3h 집계')

await page.getByRole('link', { name: '팀 달력' }).click()
await see('김직원')
await shot('06-team')
step('팀 달력')

// 9) 감사 로그에 출퇴근 정정 기록
await page.getByRole('link', { name: '감사 로그' }).click()
await see('time_records')
step('감사 로그: 출퇴근 기록 변경')
await logout()

// 10) 직원: 시기변경 수락
await page.setViewportSize({ width: 390, height: 860 })
await login('/login', 'kim@demo.local', 'password1')
await see('휴가 시기변경 제안 1건')
await page.getByRole('link', { name: '내 기록', exact: true }).click()
await page.getByRole('button', { name: '변경 수락' }).click()
await see(`원 신청일 ${FUT}`)
step('직원: 시기변경 수락 → 원 신청일 기록')
await shot('07-my-records')

if (errors.length) throw new Error('페이지 오류: ' + errors.join('; '))
await browser.close()
console.log('STAGE2 OK')
