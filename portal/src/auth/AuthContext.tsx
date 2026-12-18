import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { AppError, backend } from '../backend'
import type { AuthUser } from '../backend/types'
import { canUseAdminConsole, canUseEmployeeApp } from '../domain/access'
import { todayKST } from '../domain/calendar'
import type { Employee, Role } from '../domain/types'

interface AuthState {
  loading: boolean
  user: AuthUser | null
  roles: Role[]
  employee: Employee | null
}
interface AuthApi extends AuthState {
  loginAdmin(email: string, password: string): Promise<void>
  loginEmployee(email: string, password: string): Promise<void>
  logout(): Promise<void>
  refresh(): Promise<void>
}

const Ctx = createContext<AuthApi | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ loading: true, user: null, roles: [], employee: null })

  const refresh = useCallback(async () => {
    const user = await backend.currentUser()
    if (!user) {
      setState({ loading: false, user: null, roles: [], employee: null })
      return
    }
    const [roles, employee] = await Promise.all([backend.myRoles(), backend.myEmployee()])
    setState({ loading: false, user, roles, employee })
  }, [])

  useEffect(() => {
    refresh()
    return backend.onAuthChange(() => void refresh())
  }, [refresh])

  const loginAdmin = async (email: string, password: string) => {
    await backend.signIn(email, password)
    const roles = await backend.myRoles()
    if (!canUseAdminConsole(roles)) {
      await backend.signOut()
      throw new AppError('관리자 권한이 없는 계정입니다. 직원은 직원 로그인을 이용하세요.')
    }
    await refresh()
  }

  const loginEmployee = async (email: string, password: string) => {
    await backend.signIn(email, password)
    const emp = await backend.myEmployee()
    if (!canUseEmployeeApp(emp, todayKST())) {
      const roles = await backend.myRoles()
      await backend.signOut()
      throw new AppError(
        roles.length
          ? '관리자 계정입니다. 아래 "관리자 로그인 →"으로 들어가세요.'
          : '직원 명부에 등록된 재직 직원 계정이 아닙니다. 관리자에게 문의하세요.',
      )
    }
    await refresh()
  }

  const logout = async () => {
    await backend.signOut()
    await refresh()
  }

  return <Ctx.Provider value={{ ...state, loginAdmin, loginEmployee, logout, refresh }}>{children}</Ctx.Provider>
}

export function useAuth(): AuthApi {
  const v = useContext(Ctx)
  if (!v) throw new Error('AuthProvider missing')
  return v
}
