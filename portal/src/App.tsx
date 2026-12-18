import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthContext'
import { RequireEmployee, RequireManager, RequireOwner } from './auth/guards'
import { DemoBanner } from './components/ui'
import { AdminDashboard, AdminLayout, AdminLogin } from './pages/admin/AdminShell'
import { ApproversPage, AuditPage, CalendarPage, EmployeesPage, PolicyPage, WagesPage } from './pages/admin/AdminPages'
import { EmployeeLayout, EmployeeLogin, EmployeeMe, EmployeeSignup } from './pages/employee/EmployeePages'
import { EmployeeHome, MyRecordsPage, RequestPage } from './pages/employee/WorkPages'
import { InboxPage, OfficeIpPage, RecordsAdminPage, TeamCalendarPage } from './pages/admin/WorkAdminPages'

// 단일 HTML 파일 빌드(npm run build:single)나 file:// 로 열 때는 해시 주소(#/admin)를 쓴다.
const Router =
  import.meta.env.VITE_SINGLE_FILE === '1' || location.protocol === 'file:' ? HashRouter : BrowserRouter

export default function App() {
  return (
    <AuthProvider>
      <Router>
        <DemoBanner />
        <Routes>
          {/* 직원 앱 */}
          <Route path="/login" element={<EmployeeLogin />} />
          <Route path="/signup" element={<EmployeeSignup />} />
          <Route
            element={
              <RequireEmployee>
                <EmployeeLayout />
              </RequireEmployee>
            }
          >
            <Route index element={<EmployeeHome />} />
            <Route path="request" element={<RequestPage />} />
            <Route path="records" element={<MyRecordsPage />} />
            <Route path="me" element={<EmployeeMe />} />
          </Route>

          {/* 관리자 콘솔 */}
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route
            path="/admin"
            element={
              <RequireManager>
                <AdminLayout />
              </RequireManager>
            }
          >
            <Route index element={<AdminDashboard />} />
            <Route path="inbox" element={<InboxPage />} />
            <Route path="team" element={<TeamCalendarPage />} />
            <Route path="records" element={<RecordsAdminPage />} />
            <Route path="office" element={<RequireOwner><OfficeIpPage /></RequireOwner>} />
            <Route path="employees" element={<EmployeesPage />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="policy" element={<PolicyPage />} />
            <Route path="wages" element={<RequireOwner><WagesPage /></RequireOwner>} />
            <Route path="approvers" element={<RequireOwner><ApproversPage /></RequireOwner>} />
            <Route path="audit" element={<RequireOwner><AuditPage /></RequireOwner>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
    </AuthProvider>
  )
}
