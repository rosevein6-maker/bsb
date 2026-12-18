import type { ReactNode } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { canUseAdminConsole, canUseEmployeeApp, isOwnerAdmin } from '../domain/access'
import { todayKST } from '../domain/calendar'
import { useAuth } from './AuthContext'

function Denied({ msg, to, label }: { msg: string; to: string; label: string }) {
  const { logout } = useAuth()
  return (
    <div className="center-card">
      <div className="card">
        <h2>접근 권한 없음</h2>
        <p>{msg}</p>
        <div className="row">
          <Link className="btn" to={to} onClick={() => void logout()}>
            {label}
          </Link>
        </div>
      </div>
    </div>
  )
}

export function RequireEmployee({ children }: { children: ReactNode }) {
  const { loading, user, employee } = useAuth()
  if (loading) return <p className="pad">불러오는 중…</p>
  if (!user) return <Navigate to="/login" replace />
  if (!canUseEmployeeApp(employee, todayKST()))
    return <Denied msg="이 계정은 직원 앱을 사용할 수 없습니다." to="/login" label="로그아웃 후 다시 로그인" />
  return <>{children}</>
}

export function RequireManager({ children }: { children: ReactNode }) {
  const { loading, user, roles } = useAuth()
  if (loading) return <p className="pad">불러오는 중…</p>
  if (!user) return <Navigate to="/admin/login" replace />
  if (!canUseAdminConsole(roles))
    return <Denied msg="관리자 콘솔은 대표와 지정 담당자만 사용할 수 있습니다." to="/admin/login" label="로그아웃 후 관리자 로그인" />
  return <>{children}</>
}

export function RequireOwner({ children }: { children: ReactNode }) {
  const { roles } = useAuth()
  if (!isOwnerAdmin(roles)) return <p className="pad notice">이 메뉴는 대표(관리자)만 사용할 수 있습니다.</p>
  return <>{children}</>
}
