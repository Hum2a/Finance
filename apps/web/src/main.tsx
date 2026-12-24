import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import '@fontsource/manrope/latin-400.css';
import '@fontsource/manrope/latin-500.css';
import '@fontsource/manrope/latin-600.css';
import '@fontsource/manrope/latin-700.css';
import './app.css';
import { LoginPage } from './LoginPage';
import { RequireAuth } from './RequireAuth';
import { UpdateToast } from './components/update-toast';
import { ErrorBoundary, NotFoundPage } from './components/error-boundary';
import { registerServiceWorker } from './sw/register';

registerServiceWorker();

const queryClient = new QueryClient();
const App = lazy(() =>
  import('./App').then((module) => ({ default: module.App }))
);
const Dashboard = lazy(() =>
  import('./dashboard/Dashboard').then((module) => ({
    default: module.Dashboard,
  }))
);
const AuditPage = lazy(() =>
  import('./audit/AuditPage').then((module) => ({ default: module.AuditPage }))
);
const ActivityPage = lazy(() => import('./activity/ActivityPage').then((module) => ({ default: module.ActivityPage })));
const InterestPage = lazy(() => import('./interest/InterestPage').then((module) => ({ default: module.InterestPage })));
const GoalsPage = lazy(() => import('./planning/GoalsPage').then((module) => ({ default: module.GoalsPage })));
const IncomePage = lazy(() => import('./income/IncomePage').then((module) => ({ default: module.IncomePage })));
const ReportsPage = lazy(() => import('./reports/ReportsPage').then((module) => ({ default: module.ReportsPage })));
const SpendingPage = lazy(() => import('./spending/SpendingPage').then((module) => ({ default: module.SpendingPage })));
const BillsPage = lazy(() => import('./bills/BillsPage').then((module) => ({ default: module.BillsPage })));
const QuickUpdatePage = lazy(() => import('./quick-update/QuickUpdatePage').then((module) => ({ default: module.QuickUpdatePage })));
const SettingsPage = lazy(() => import('./settings/SettingsPage').then((module) => ({ default: module.SettingsPage })));
const CreditPage = lazy(() => import('./credit/CreditPage').then((module) => ({ default: module.CreditPage })));

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root');
}

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <UpdateToast />
      <BrowserRouter>
        <ErrorBoundary>
          <Suspense
            fallback={
              <main className="route-loading" role="status">
                Opening your workspace…
              </main>
            }
          >
            <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/activity" element={<RequireAuth><ActivityPage /></RequireAuth>} />
            <Route path="/cards" element={<RequireAuth><CreditPage /></RequireAuth>} />
            <Route path="/interest" element={<RequireAuth><InterestPage /></RequireAuth>} />
            <Route path="/goals" element={<RequireAuth><GoalsPage /></RequireAuth>} />
            <Route path="/income" element={<RequireAuth><IncomePage /></RequireAuth>} />
            <Route path="/reports" element={<RequireAuth><ReportsPage /></RequireAuth>} />
            <Route path="/reports/:taxYear" element={<RequireAuth><ReportsPage /></RequireAuth>} />
            <Route path="/spending" element={<RequireAuth><SpendingPage /></RequireAuth>} />
            <Route path="/bills" element={<RequireAuth><BillsPage /></RequireAuth>} />
            <Route path="/quick-update" element={<RequireAuth><QuickUpdatePage /></RequireAuth>} />
            <Route path="/settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
            <Route
              path="/"
              element={
                <RequireAuth>
                  <App />
                </RequireAuth>
              }
            />
            <Route
              path="/dashboard"
              element={
                <RequireAuth>
                  <Dashboard />
                </RequireAuth>
              }
            />
            <Route
              path="/audit"
              element={
                <RequireAuth>
                  <AuditPage />
                </RequireAuth>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
          </Suspense>
        </ErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>
);
