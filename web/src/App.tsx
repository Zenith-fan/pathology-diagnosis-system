import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './stores/auth';
import AppLayout from './layouts/AppLayout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import CaseListPage from './pages/cases/CaseListPage';
import CaseNewPage from './pages/cases/CaseNewPage';
import CaseDetailPage from './pages/cases/CaseDetailPage';
import PrintPage from './pages/print/PrintPage';
import PatientListPage from './pages/patients/PatientListPage';
import StatsPage from './pages/stats/StatsPage';
import ProfilePage from './pages/ProfilePage';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  // 会话恢复进行中先挂起，避免整页刷新时被误踢回登录页
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      {/* 打印页独立于主布局，避免侧边栏/顶栏进入打印输出 */}
      <Route
        path="/print/:id"
        element={
          <RequireAuth>
            <PrintPage />
          </RequireAuth>
        }
      />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<DashboardPage />} />
        <Route path="/cases" element={<CaseListPage key="cases" />} />
        <Route path="/voided" element={<CaseListPage key="voided" voided />} />
        <Route path="/cases/new" element={<CaseNewPage />} />
        <Route path="/cases/:id" element={<CaseDetailPage />} />
        <Route path="/patients" element={<PatientListPage />} />
        <Route path="/stats" element={<StatsPage />} />
        <Route path="/profile" element={<ProfilePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
