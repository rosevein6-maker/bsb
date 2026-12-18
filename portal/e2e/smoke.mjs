// 1단계 스모크 테스트 (데모 모드). 사용: npm run build && npx vite preview --port 4173 & node e2e/smoke.mjs
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const BASE = process.env.BASE_URL ?? 'http://localhost:4173'
const shots = process.env.SHOTS === '1'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 850 } })
page.on('dialog', (d) => d.accept())
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const step = (m) => console.log('✓', m)
const expectText = async (t) => {
  await page.getByText(t, { exact: false }).first().waitFor({ timeout: 5000 })
}
const shot = async (name) => shots && (await page.screenshot({ path: `e2e/${name}.png`, fullPage: true }))

// 1) 루트 접속 → 직원 로그인으로 이동
await page.goto(BASE + '/')
await expectText('직원 로그인')
step('비로그인 → 직원 로그인 화면')
await shot('01-employee-login')

// 2) 관리자 로그인
await page.goto(BASE + '/admin/login')
await page.getByLabel('이메일').fill('admin@demo.local')
await page.getByLabel('비밀번호').fill('demo1234')
await page.getByRole('button', { name: '로그인', exact: true }).click()
await expectText('대시보드')
await expectText('5인 미만')
step('관리자 로그인 → 대시보드 (5인 미만)')
await shot('02-admin-dashboard')

// 3) 직원 등록
await page.getByRole('link', { name: '직원 명부' }).click()
await page.getByRole('button', { name: '+ 직원 등록' }).click()
const form = page.getByRole('form', { name: '직원 정보' })
await form.getByLabel('이름').fill('테스트직원')
await form.getByLabel('이메일 (로그인 ID)').fill('worker@demo.local')
await form.getByLabel('입사일').fill('2027-01-04')
await form.getByRole('button', { name: '저장' }).click()
await expectText('worker@demo.local')
await expectText('미가입')
step('직원 등록')

// 4) 근로조건 추가 → 고정연장 자동계산
await page.getByRole('link', { name: '근로조건·임금' }).click()
const wf = page.getByRole('form', { name: '근로조건 추가' })
await wf.getByLabel('월 기본급(원)').fill('2508000')
await page.getByTestId('ot-amount').filter({ hasText: '540,000원' }).waitFor()
await wf.getByRole('button', { name: '추가' }).click()
await expectText('30h / 540,000원')
step('근로조건: 통상시급 12,000원 → 고정연장 540,000원')
await shot('03-admin-wages')

// 5) 휴일 캘린더
await page.getByRole('link', { name: '휴일 캘린더' }).click()
await page.locator('table').getByText('노동절(유급, 대체 불가)').waitFor()
await expectText('대체공휴일(광복절)')
step('휴일 캘린더 2027 (노동절 포함)')
await shot('04-admin-calendar')

// 6) 규정 → 5인 스위치 전환
await page.getByRole('link', { name: '규정 설정' }).click()
const pf = page.getByRole('form', { name: '5인 스위치 전환' })
await pf.getByLabel('적용 시작일').fill('2027-04-01')
await pf.getByRole('button', { name: '전환 버전 저장' }).click()
await page.getByRole('dialog').getByRole('button', { name: '예' }).click()
await expectText('새 규정 버전을 저장했습니다')
await page.getByRole('cell', { name: '5인 이상', exact: true }).waitFor()
step('5인 스위치 전환 버전 저장 (2027-04-01부터)')
await shot('05-admin-policy')

// 7) 감사 로그
await page.getByRole('link', { name: '감사 로그' }).click()
await expectText('근로조건')
step('감사 로그 기록 확인')

// 8) 로그아웃 → 직원 가입
await page.getByRole('button', { name: '로그아웃' }).click()
await page.goto(BASE + '/signup')
await page.getByLabel('이메일').fill('stranger@demo.local')
await page.getByLabel('비밀번호 (8자 이상)').fill('password1')
await page.getByLabel('비밀번호 확인').fill('password1')
await page.getByRole('button', { name: '가입' }).click()
await expectText('직원 명부에 없는 이메일')
step('명부 외 이메일 가입 거부')
await page.getByLabel('이메일').fill('worker@demo.local')
await page.getByRole('button', { name: '가입' }).click()
await expectText('가입 완료')
step('명부 등록 이메일 가입')

// 9) 직원 로그인
await page.getByRole('link', { name: '로그인하러 가기' }).click()
await page.getByLabel('이메일').fill('worker@demo.local')
await page.getByLabel('비밀번호').fill('password1')
await page.getByRole('button', { name: '로그인', exact: true }).click()
await expectText('다음 유급휴일')
step('직원 로그인 → 홈')
await page.setViewportSize({ width: 390, height: 800 })
await shot('06-employee-home')
await page.getByRole('link', { name: '내 정보' }).click()
await expectText('2027-01-04')
const body = await page.textContent('body')
if (body.includes('540,000') || body.includes('2,508,000')) throw new Error('직원 화면에 금액 노출')
step('직원 내 정보: 금액 미노출')
await shot('07-employee-me')

// 10) 직원이 관리자 콘솔 접근 → 거부
await page.goto(BASE + '/admin')
await expectText('접근 권한 없음')
step('직원 계정으로 /admin 접근 거부')
await page.goto(BASE + '/admin/login')
await page.getByLabel('이메일').fill('worker@demo.local')
await page.getByLabel('비밀번호').fill('password1')
await page.getByRole('button', { name: '로그인', exact: true }).click()
await expectText('관리자 권한이 없는 계정')
step('직원 계정으로 관리자 로그인 거부')

// 11) 관리자 계정은 직원 로그인 거부 (명부 미등록)
await page.goto(BASE + '/login')
await page.getByLabel('이메일').fill('admin@demo.local')
await page.getByLabel('비밀번호').fill('demo1234')
await page.getByRole('button', { name: '로그인', exact: true }).click()
await expectText('관리자 계정입니다')
step('명부 미등록 관리자 계정은 직원 로그인 거부')

if (errors.length) throw new Error('페이지 오류: ' + errors.join('; '))
await browser.close()
console.log('SMOKE OK')
