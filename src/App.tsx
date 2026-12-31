import React, { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Navbar } from './components/layout/Navbar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { Signup } from './pages/Signup';
import { JoinInvite } from './pages/JoinInvite';
import { ResetPassword } from './pages/ResetPassword';
import { UpdatePassword } from './pages/UpdatePassword';
import './App.css';

// Lazy-load heavy app shells so visitors on Home / Login / Signup don't download dashboard & admin code.
const Dashboard = lazy(() => import('./pages/Dashboard').then(m => ({ default: m.Dashboard })));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const AdminSchoolInsights = lazy(() => import('./pages/AdminSchoolInsights').then(m => ({ default: m.AdminSchoolInsights })));

const Spinner = () => <div className="loading-spinner"><div className="loading-spinner-icon" /> Loading…</div>;

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { session, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!session) return <Navigate to="/login" replace />;
  return <Suspense fallback={<Spinner />}>{children}</Suspense>;
};

const NotFound = () => (
  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', gap: '0.75rem', padding: '2rem', textAlign: 'center' }}>
    <h2 style={{ fontSize: '1.75rem', margin: 0 }}>Page not found</h2>
    <p style={{ color: 'var(--text-muted)', margin: 0 }}>The page you requested does not exist.</p>
    <Link to="/" style={{ marginTop: '0.5rem', color: 'var(--primary)', fontWeight: 600 }}>Return to Home</Link>
  </div>
);

function AppContent() {
  const location = useLocation();
  // Dashboard and admin are full-screen apps — no public navbar
  const isAppRoute = location.pathname.startsWith('/admin') || location.pathname.startsWith('/dashboard');
  // Auth pages and home page have dark header
  const isAuthPage = location.pathname === '/login' || location.pathname === '/signup' || location.pathname === '/' || location.pathname === '/reset-password' || location.pathname === '/update-password';

  return (
    <div className="app-layout">
      {!isAppRoute && <Navbar dark={isAuthPage} />}
      <main className={`main-content${isAppRoute ? ' admin-page' : ''}`}>
        <Routes>
          <Route path="/"        element={<Home />} />
          <Route path="/login"   element={<Login />} />
          <Route path="/signup"  element={<Signup />} />
          <Route path="/join/:token" element={<JoinInvite />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/update-password" element={<UpdatePassword />} />
          <Route path="/dashboard/*" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/admin/school/:id" element={<ProtectedRoute><AdminSchoolInsights /></ProtectedRoute>} />
          <Route path="/admin/*"     element={<ProtectedRoute><AdminDashboard /></ProtectedRoute>} />
          <Route path="*"            element={<NotFound />} />
        </Routes>
      </main>
    </div>
  );
}

// Cached screen data: show what we have instantly, refresh in the background; never refetch just because
// the window regained focus; collapse duplicate requests fired within 5 s (e.g. React's dev double effects).
const swrOptions = { revalidateOnFocus: false, dedupingInterval: 5000 };

export default function App() {
  return (
    <SWRConfig value={swrOptions}>
      <AuthProvider>
        <Router>
          <ErrorBoundary>
            <AppContent />
          </ErrorBoundary>
        </Router>
      </AuthProvider>
    </SWRConfig>
  );
}
