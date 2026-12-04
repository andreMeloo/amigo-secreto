import { lazy, Suspense, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createHashRouter, Navigate, RouterProvider } from 'react-router';
import { AuthProvider } from './hooks/useAuth';
import { ToastProvider } from './components/ui/Toast';
import { AdminLayout, RequireAuth } from './components/layout/layouts';
import { isSupabaseConfigured } from './lib/supabase';
import { NotFoundPage, SetupRequiredPage } from './pages/MiscPages';
import { Spinner } from './components/ui/primitives';

// Route-level code splitting: participants only download the reveal page.
const EventsPage = lazy(() => import('./pages/EventsPage').then((m) => ({ default: m.EventsPage })));
const EventFormPage = lazy(() => import('./pages/EventFormPage').then((m) => ({ default: m.EventFormPage })));
const EventLayout = lazy(() => import('./pages/event/EventLayout').then((m) => ({ default: m.EventLayout })));
const DashboardPage = lazy(() => import('./pages/event/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const CategoriesPage = lazy(() => import('./pages/event/CategoriesPage').then((m) => ({ default: m.CategoriesPage })));
const ParticipantsPage = lazy(() => import('./pages/event/ParticipantsPage').then((m) => ({ default: m.ParticipantsPage })));
const RestrictionsPage = lazy(() => import('./pages/event/RestrictionsPage').then((m) => ({ default: m.RestrictionsPage })));
const DrawPage = lazy(() => import('./pages/event/DrawPage').then((m) => ({ default: m.DrawPage })));
const LinksPage = lazy(() => import('./pages/event/LinksPage').then((m) => ({ default: m.LinksPage })));
const ReportPage = lazy(() => import('./pages/event/ReportPage').then((m) => ({ default: m.ReportPage })));
const SettingsPage = lazy(() => import('./pages/event/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const RevealPage = lazy(() => import('./pages/public/RevealPage').then((m) => ({ default: m.RevealPage })));
const RegisterPage = lazy(() => import('./pages/public/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));

const page = (node: ReactNode) => <Suspense fallback={<Spinner />}>{node}</Suspense>;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: true,
      staleTime: 10_000,
    },
  },
});

/**
 * Hash-based routing: works on GitHub Pages under a repository sub-path and
 * keeps secret tokens in the URL fragment, which is never sent to the server
 * nor included in Referer headers.
 */
const router = createHashRouter([
  { path: '/reveal/:token', element: page(<RevealPage />) },
  { path: '/register/:token', element: page(<RegisterPage />) },
  { path: '/login', element: page(<LoginPage />) },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AdminLayout />,
        children: [
          { index: true, element: <Navigate to="/events" replace /> },
          { path: '/events', element: page(<EventsPage />) },
          { path: '/events/new', element: page(<EventFormPage />) },
          {
            path: '/events/:eventId',
            element: page(<EventLayout />),
            children: [
              { index: true, element: page(<DashboardPage />) },
              { path: 'edit', element: page(<EventFormPage />) },
              { path: 'categories', element: page(<CategoriesPage />) },
              { path: 'participants', element: page(<ParticipantsPage />) },
              { path: 'restrictions', element: page(<RestrictionsPage />) },
              { path: 'draw', element: page(<DrawPage />) },
              { path: 'links', element: page(<LinksPage />) },
              { path: 'report', element: page(<ReportPage />) },
              { path: 'settings', element: page(<SettingsPage />) },
            ],
          },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
]);

export function App() {
  if (!isSupabaseConfigured) return <SetupRequiredPage />;
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
