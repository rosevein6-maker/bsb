import { Link, NavLink, Navigate, Outlet, useNavigate } from 'react-router-dom'
import { backend } from '../../backend'
import { useAuth } from '../../auth/AuthContext'
import { canUseAdminConsole, headcount, isOwnerAdmin } from '../../domain/access'
import { nextPaidHoliday, todayKST, dowKo } from '../../domain/calendar'
import { policyAt } from '../../domain/policy'
import { ErrorText, LoginForm, useLoad } from '../../components/ui'

export function AdminLogin() {
  const { user, roles, loginAdmin } = useAuth()
  const nav = useNavigate()
  if (user && canUseAdminConsole(roles)) return <Navigate to="/admin" replace />
  return (
    <div className="admin-login">
      <LoginForm
        title="관리자 로그인"
        subtitle="대표 · 지정 담당자 전용"
        onSubmit={async (e, p) => {
          await loginAdmin(e, p)
          nav('/admin')
        }}
        footer={
          <div className="links">
            <Link to="/login" className="muted">
              ← 직원 로그인
            </Link>
          </div>
        }
      />
    </div>
  )
}

export function AdminLayout() {
  const { user, roles, logout } = useAuth()
  const owner = isOwnerAdmin(roles)
  return (
    <div className="app admin">
      <header className="topbar admin-bar">
        <strong>관리자 콘솔</strong>
        <span className="spacer" />
        <span className="muted">
          {user?.email} · {owner ? '대표' : '지정 담당자'}
        </span>
        <button className="btn small" onClick={() => void logout()}>
          로그아웃
        </button>
      </header>
      <div className="admin-body">
        <nav className="sidenav">
          <NavLink to="/admin" end>
            대시보드
          </NavLink>
          <NavLink to="/admin/employees">직원 명부</NavLink>
          {owner && <NavLink to="/admin/wages">근로조건·임금</NavLink>}
          <NavLink to="/admin/calendar">휴일 캘린더</NavLink>
          <NavLink to="/admin/policy">규정 설정</NavLink>
          {owner && <NavLink to="/admin/approvers">승인자 지정</NavLink>}
          {owner && <NavLink to="/admin/audit">감사 로그</NavLink>}
        </nav>
        <main className="content wide">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export function AdminDashboard() {
  const today = todayKST()
  const year = Number(today.slice(0, 4))
  const { data, error } = useLoad(async () => {
    const [emps, policies, cal, cal2] = await Promise.all([
      backend.listEmployees(),
      backend.listPolicyVersions(),
      backend.listCalendar(year),
      backend.listCalendar(year + 1),
    ])
    return { emps, policies, cal: [...cal, ...cal2] }
  }, [year])
  if (error) return <ErrorText error={error} />
  if (!data) return <p>불러오는 중…</p>
  const hc = headcount(data.emps, today)
  const pv = policyAt(data.policies, today)
  const next = nextPaidHoliday(today, data.cal)
  const unlinked = data.emps.filter((e) => e.is_worker && !e.user_id)
  return (
    <div className="stack">
      <h1>대시보드</h1>
      <div className="grid3">
        <section className="card stat">
          <div className="muted">재직 근로자 (단시간 포함)</div>
          <div className="big">{hc.total}명</div>
          <div className="muted small">단시간 {hc.partTime}명</div>
        </section>
        <section className="card stat">
          <div className="muted">5인 스위치 (오늘 적용 규정)</div>
          <div className="big">{pv?.data.headcount_5plus ? '5인 이상' : '5인 미만'}</div>
          <div className="muted small">
            {pv?.data.label} · {pv?.effective_from}부터
          </div>
        </section>
        <section className="card stat">
          <div className="muted">다음 유급휴일</div>
          <div className="big">{next ? next.date.slice(5) : '-'}</div>
          <div className="muted small">{next ? `${dowKo(next.date)} ${next.name}` : ''}</div>
        </section>
      </div>
      {hc.total >= 5 && !pv?.data.headcount_5plus && (
        <p className="notice">
          재직 근로자가 5명 이상입니다. 상시근로자 수(직전 1개월 평균)를 확인하고 규정 설정에서 5인 스위치 전환일을 지정하세요.
        </p>
      )}
      {unlinked.length > 0 && (
        <p className="notice">
          아직 계정을 만들지 않은 직원: {unlinked.map((e) => e.name).join(', ')} — 직원에게 /signup 에서 가입하도록 안내하세요.
        </p>
      )}
    </div>
  )
}
