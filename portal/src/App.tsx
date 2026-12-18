import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthContext'
import { RequireEmployee, RequireManager, RequireOwner } from './auth/guards'
import { DemoBanner } from './components/ui'
import { AdminDashboard, AdminLayout, AdminLogin } from './pages/admin/AdminShell'
import { ApproversPage, AuditPage, CalendarPage, EmployeesPage, PolicyPage, WagesPage } from './pages/admin/AdminPages'
import { EmployeeHome, EmployeeLayout, EmployeeLogin, EmployeeMe, EmployeeSignup } from './pages/employee/EmployeePages'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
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
            <Route path="employees" element={<EmployeesPage />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="policy" element={<PolicyPage />} />
            <Route path="wages" element={<RequireOwner><WagesPage /></RequireOwner>} />
            <Route path="approvers" element={<RequireOwner><ApproversPage /></RequireOwner>} />
            <Route path="audit" element={<RequireOwner><AuditPage /></RequireOwner>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
