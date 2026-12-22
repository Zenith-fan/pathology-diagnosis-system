import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Spin } from 'antd';
import { useAuth } from './stores/auth';
import AppLayout from './layouts/AppLayout';
import LoginPage from './pages/LoginPage';

// 路由级代码分割:各页面独立 chunk,首屏只加载当前路由
const HomePage = lazy(() => import('./pages/HomePage'));
const DiagnosisPage = lazy(() => import('./pages/DiagnosisPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const CaseListPage = lazy(() => import('./pages/cases/CaseListPage'));
const CaseNewPage = lazy(() => import('./pages/cases/CaseNewPage'));
const CaseDetailPage = lazy(() => import('./pages/cases/CaseDetailPage'));
const PrintPage = lazy(() => import('./pages/print/PrintPage'));
const PatientListPage = lazy(() => import('./pages/patients/PatientListPage'));
const StatsPage = lazy(() => import('./pages/stats/StatsPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const UsersPage = lazy(() => import('./pages/users/UsersPage'));

/** 路由切换时的加载占位 */
function RouteFallback() {
  return (
    <div style={{ padding: 80, textAlign: 'center' }}>
      <Spin size="large" />
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  // 会话恢复进行中先挂起，避免整页刷新时被误踢回登录页
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Suspense fallback={<RouteFallback />}>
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
          <Route path="/" element={<HomePage />} />
          <Route path="/diagnosis" element={<DiagnosisPage />} />
          <Route path="/workbench" element={<DashboardPage />} />
          <Route path="/cases" element={<CaseListPage />} />
          <Route path="/voided" element={<CaseListPage voided />} />
          <Route path="/cases/new" element={<CaseNewPage />} />
          <Route path="/cases/:id" element={<CaseDetailPage />} />
          <Route path="/patients" element={<PatientListPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/users" element={<UsersPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
