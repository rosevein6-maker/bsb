import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { backend } from '../../backend'
import { useAuth } from '../../auth/AuthContext'
import { canUseAdminConsole, headcount, isOwnerAdmin } from '../../domain/access'
import { nextPaidHoliday, todayKST, dowKo } from '../../domain/calendar'
import { policyAt } from '../../domain/policy'
import { DemoLoginHelp, ErrorText, LoginForm, useLoad } from '../../components/ui'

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
        help={(fill) => <DemoLoginHelp kind="admin" onPick={fill} />}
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
          <NavLink to="/admin/inbox">
            승인함 <InboxBadge />
          </NavLink>
          <NavLink to="/admin/team">팀 달력</NavLink>
          <NavLink to="/admin/records">근태 기록</NavLink>
          <NavLink to="/admin/employees">직원 명부</NavLink>
          {owner && <NavLink to="/admin/wages">근로조건·임금</NavLink>}
          <NavLink to="/admin/calendar">휴일 캘린더</NavLink>
          <NavLink to="/admin/policy">규정 설정</NavLink>
          {owner && <NavLink to="/admin/approvers">승인자 지정</NavLink>}
          {owner && <NavLink to="/admin/office">사무실 IP</NavLink>}
          {owner && <NavLink to="/admin/audit">감사 로그</NavLink>}
        </nav>
        <main className="content wide">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

function InboxBadge() {
  const loc = useLocation()
  const { data } = useLoad(() => backend.listRequests(todayKST()), [loc.pathname])
  const n = data?.filter((r) => r.status === 'pending').length ?? 0
  return n > 0 ? <span className="badge">{n}</span> : null
}

export function AdminDashboard() {
  const today = todayKST()
  const year = Number(today.slice(0, 4))
  const { data, error } = useLoad(async () => {
    const [emps, policies, cal, cal2, reqs, recs] = await Promise.all([
      backend.listEmployees(),
      backend.listPolicyVersions(),
      backend.listCalendar(year),
      backend.listCalendar(year + 1),
      backend.listRequests(today),
      backend.listRecords(today, today),
    ])
    return { emps, policies, cal: [...cal, ...cal2], reqs, recs }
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
      <section className="card">
        <div className="row">
          <h2>오늘 출근 현황</h2>
          <span className="spacer" />
          <Link to="/admin/inbox">승인 대기 {data.reqs.filter((r) => r.status === 'pending').length}건 →</Link>
        </div>
        <ul className="plain">
          {data.emps
            .filter((e) => e.is_worker && e.hire_date <= today && (!e.leave_date || e.leave_date >= today))
            .map((e) => {
              const rec = data.recs.find((r) => r.employee_id === e.id)
              const off = data.reqs.find((r) => r.employee_id === e.id && r.status === 'approved' && r.date_from <= today && today <= r.date_to && r.kind !== 'overtime' && r.kind !== 'correction')
              return (
                <li key={e.id}>
                  <b>{e.name}</b>{' '}
                  {rec ? (rec.clock_out ? '퇴근' : '근무 중') : off ? `${off.kind === 'leave' ? '휴가' : '부재'}` : <span className="muted">출근 기록 없음</span>}
                </li>
              )
            })}
        </ul>
      </section>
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
