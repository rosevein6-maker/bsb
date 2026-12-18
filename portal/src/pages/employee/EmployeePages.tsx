import { useState, type FormEvent } from 'react'
import { Link, NavLink, Navigate, Outlet, useNavigate } from 'react-router-dom'
import { backend } from '../../backend'
import { useAuth } from '../../auth/AuthContext'
import { EMP_TYPE_LABEL } from '../../domain/access'
import { DAY_KIND_LABEL, dayKind, dowKo, nextPaidHoliday, todayKST } from '../../domain/calendar'
import { policyAt } from '../../domain/policy'
import { ErrorText, LoginForm, useLoad } from '../../components/ui'

export function EmployeeLogin() {
  const { user, employee, loginEmployee } = useAuth()
  const nav = useNavigate()
  if (user && employee) return <Navigate to="/" replace />
  return (
    <LoginForm
      title="직원 로그인"
      subtitle="퓨어솔루션 경영지원포탈"
      onSubmit={async (e, p) => {
        await loginEmployee(e, p)
        nav('/')
      }}
      footer={
        <div className="links">
          <Link to="/signup">처음이신가요? 계정 만들기</Link>
          <Link to="/admin/login" className="muted">
            관리자 로그인 →
          </Link>
        </div>
      }
    />
  )
}

export function EmployeeSignup() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<null | 'ok' | 'confirm'>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (pw.length < 8) return setError('비밀번호는 8자 이상이어야 합니다.')
    if (pw !== pw2) return setError('비밀번호 확인이 일치하지 않습니다.')
    setBusy(true)
    try {
      if (!(await backend.isRegisteredEmail(email)))
        throw new Error('직원 명부에 없는 이메일입니다. 관리자에게 이메일 등록을 요청하세요.')
      const r = await backend.signUp(email, pw)
      setDone(r.needsEmailConfirm ? 'confirm' : 'ok')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done)
    return (
      <div className="center-card">
        <div className="card">
          <h1>가입 완료</h1>
          <p>{done === 'confirm' ? '받은 메일함의 인증 링크를 누른 뒤 로그인하세요.' : '이제 로그인할 수 있습니다.'}</p>
          <Link className="btn primary" to="/login">
            로그인하러 가기
          </Link>
        </div>
      </div>
    )

  return (
    <div className="center-card">
      <form className="card" onSubmit={submit}>
        <h1>직원 계정 만들기</h1>
        <p className="muted">관리자가 직원 명부에 등록한 이메일로만 가입할 수 있습니다.</p>
        <label>
          이메일
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          비밀번호 (8자 이상)
          <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
        </label>
        <label>
          비밀번호 확인
          <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required />
        </label>
        <ErrorText error={error} />
        <button className="btn primary" disabled={busy}>
          가입
        </button>
        <div className="links">
          <Link to="/login">로그인으로 돌아가기</Link>
        </div>
      </form>
    </div>
  )
}

export function EmployeeLayout() {
  const { employee, logout } = useAuth()
  return (
    <div className="app employee">
      <header className="topbar">
        <strong>경영지원포탈</strong>
        <span className="spacer" />
        <span className="muted">{employee?.name}님</span>
        <button className="btn small" onClick={() => void logout()}>
          로그아웃
        </button>
      </header>
      <main className="content">
        <Outlet />
      </main>
      <nav className="tabbar">
        <NavLink to="/" end>
          홈
        </NavLink>
        <NavLink to="/me">내 정보</NavLink>
      </nav>
    </div>
  )
}

export function EmployeeHome() {
  const today = todayKST()
  const year = Number(today.slice(0, 4))
  const { data, error } = useLoad(async () => {
    const [policies, cal, calNext] = await Promise.all([
      backend.listPolicyVersions(),
      backend.listCalendar(year),
      backend.listCalendar(year + 1),
    ])
    return { policies, cal: [...cal, ...calNext] }
  }, [year])
  if (error) return <ErrorText error={error} />
  if (!data) return <p>불러오는 중…</p>
  const pv = policyAt(data.policies, today)
  const kind = pv ? dayKind(today, pv.data, data.cal) : null
  const next = nextPaidHoliday(today, data.cal)
  return (
    <div className="stack">
      <section className="card">
        <h2>
          오늘 {today} ({dowKo(today)})
        </h2>
        {kind && (
          <p>
            <span className={`tag k-${kind.kind}`}>{DAY_KIND_LABEL[kind.kind]}</span> {kind.name}
          </p>
        )}
        {pv && (
          <p className="muted">
            근무시간 {pv.data.work_start}~{pv.data.work_end} · 휴게 {pv.data.break_default[0]}~{pv.data.break_default[1]}
          </p>
        )}
      </section>
      <section className="card">
        <h2>다음 유급휴일</h2>
        {next ? (
          <p>
            {next.date} ({dowKo(next.date)}) {next.name}
          </p>
        ) : (
          <p className="muted">등록된 휴일이 없습니다.</p>
        )}
      </section>
      <section className="card muted">
        <h2>준비 중</h2>
        <p>출퇴근 기록, 휴가·반차 신청, 지각·조퇴 통지, 초과근로 신청은 2단계에서 제공됩니다.</p>
      </section>
    </div>
  )
}

export function EmployeeMe() {
  const { employee, user } = useAuth()
  if (!employee) return null
  return (
    <section className="card">
      <h2>내 정보</h2>
      <dl className="kv">
        <dt>이름</dt>
        <dd>{employee.name}</dd>
        <dt>이메일</dt>
        <dd>{user?.email}</dd>
        <dt>입사일</dt>
        <dd>{employee.hire_date}</dd>
        <dt>고용형태</dt>
        <dd>{EMP_TYPE_LABEL[employee.emp_type]}</dd>
        <dt>주 소정근로시간</dt>
        <dd>{employee.weekly_hours}시간</dd>
        {employee.probation_end && (
          <>
            <dt>수습 종료일</dt>
            <dd>{employee.probation_end}</dd>
          </>
        )}
      </dl>
      <p className="muted small">근로시간 내역은 시간 단위로만 표시됩니다. 임금 금액은 임금명세서를 확인하세요.</p>
    </section>
  )
}
