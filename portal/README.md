# 퓨어솔루션 경영지원포탈 (1단계)

근태·휴가·초과근로 기록과 정산을 위한 웹앱(PWA)입니다. 기준 문서는 `../docs/PRD_경영지원포탈.md`, 단계별 개발 계획은 `../docs/DEV_PROMPTS.md`에 있습니다.

## 1단계에 포함된 것
- 로그인 분리: 직원 앱 `/login`·`/signup`, 관리자 콘솔 `/admin/login`
  - 관리자 로그인은 대표(admin)·지정 담당자(approver)만 됩니다. 직원 계정으로 시도하면 거부합니다.
  - 직원 가입은 관리자가 직원 명부에 먼저 등록한 이메일로만 할 수 있습니다.
- 관리자 콘솔: 대시보드(인원 현황·5인 스위치), 직원 명부, 근로조건·임금 이력(통상시급·고정연장 자동 계산), 규정 설정(5인 스위치 버전 전환), 휴일 캘린더, 승인자 지정(지정 담당자는 최대 1명), 감사 로그
- 직원 앱: 홈(오늘 근무 구분, 다음 유급휴일), 내 정보(금액은 표시하지 않음)
- DB 권한(RLS): 직원은 본인 정보만 볼 수 있고 임금 테이블은 읽을 수 없습니다. 지정 담당자는 임금·규정을 볼 수도 바꿀 수도 없습니다.

## 로컬에서 실행 (데모 모드)
```bash
npm install
npm run dev          # http://localhost:5173
```
Supabase 환경변수가 없으면 **데모 모드**로 동작하고, 데이터는 브라우저 localStorage에만 저장됩니다.
관리자 데모 계정: `admin@demo.local` / `demo1234`

## 테스트
```bash
npm test                                   # 단위 테스트 (임금 계산, 휴일, 규정 버전, 권한, 데모 백엔드)
npm run build && (npx vite preview --port 4173 &) && NODE_PATH=$(npm root -g) node e2e/smoke.mjs   # 화면 흐름
# DB 권한 테스트(로컬 Postgres 16):
psql -f supabase/tests/auth_stub.sql -f supabase/migrations/0001_init.sql -f supabase/tests/rls_test.sql
```

## 운영 배포 (월 0원)

### 1. Supabase 프로젝트 만들기
1. https://supabase.com 에서 무료 프로젝트를 만듭니다. 리전은 Seoul(ap-northeast-2)을 고릅니다.
2. **SQL Editor**에서 `supabase/migrations/0001_init.sql` 전체를 붙여 넣고 실행합니다.
3. **Authentication → Providers → Email**: Email 로그인을 켭니다. **Confirm email은 켜 둡니다.** 다른 사람이 직원 이메일로 먼저 가입하는 것을 막기 위해서입니다.
4. **Authentication → URL Configuration**: Site URL을 배포 주소(예: `https://portal-xxx.pages.dev`)로 바꿉니다.

### 2. 첫 대표 계정 지정
1. 배포한 앱의 `/signup`은 명부에 등록된 직원 이메일만 받으므로, 대표 계정은 Supabase **Authentication → Users → Add user**에서 이메일·비밀번호로 만듭니다(Auto confirm 체크).
2. SQL Editor에서 한 번 실행합니다.
   ```sql
   select public.bootstrap_admin('대표이메일@회사.com');
   ```
3. `/admin/login`으로 로그인합니다.

### 3. 프론트 배포 (Cloudflare Pages)
1. Cloudflare Pages에서 이 저장소를 연결합니다. Root directory는 `portal`, Build command는 `npm run build`, Output은 `dist`로 둡니다.
2. 환경변수 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`를 넣습니다(Supabase **Project Settings → API**). anon key는 공개되어도 되는 키입니다. 권한은 RLS가 막습니다. **service_role key는 절대 넣지 마세요.**
3. SPA 라우팅을 위해 `public/_redirects`가 포함되어 있습니다.

### 4. 운영 시작 순서
1. 관리자 콘솔 → **휴일 캘린더**: 2027년 공휴일을 정부 고시와 대조합니다. "정부 고시 확인" 표시가 있는 음력 공휴일·대체공휴일은 특히 확인합니다. 선거일·임시공휴일이 생기면 추가합니다.
2. **직원 명부**에 직원을 등록합니다(이메일 = 로그인 ID).
3. **근로조건·임금**에 근로계약서 금액을 입력합니다(적용 시작일 = 계약 시작일).
4. 직원에게 앱 주소를 알려 주고 `/signup`에서 가입하게 합니다. 휴대폰에서는 "홈 화면에 추가"로 앱처럼 쓸 수 있습니다.
5. (선택) **승인자 지정**: 지정 담당자 1명. 그 사람이 먼저 가입되어 있어야 합니다.
6. 상시근로자가 5명 이상이 되면 **규정 설정 → 5인 스위치 전환**에서 적용 시작일을 지정합니다.

## 주의
- Supabase 무료 프로젝트는 7일 동안 요청이 없으면 일시정지됩니다. 매일 쓰면 문제없고, 연휴 전후에는 한 번 접속하거나 Supabase 대시보드에서 재개합니다.
- 기록은 삭제하지 않는 것이 원칙입니다. 근로조건·규정은 새 버전을 추가하는 방식으로만 바꿉니다.
