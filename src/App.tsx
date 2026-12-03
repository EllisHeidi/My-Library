import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SettingsProvider } from './contexts/SettingsContext';
import { ToastProvider } from './contexts/ToastContext';
import { LibraryProvider } from './contexts/LibraryContext';
import { UploadProvider } from './contexts/UploadContext';
import { AppLayout } from './components/layout/AppLayout';
import { PageLoader } from './components/ui/Spinner';
import { PwaPrompt } from './components/layout/PwaPrompt';
import { isSupabaseConfigured } from './lib/supabase';
import { flushPending } from './lib/sync';
import { requestPersistentStorage } from './lib/offline';
import { LoginPage } from './pages/auth/LoginPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { SetupNotice } from './pages/auth/SetupNotice';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { BookDetailsPage } from './pages/BookDetailsPage';
import { CollectionsPage } from './pages/CollectionsPage';
import { CollectionDetailPage } from './pages/CollectionDetailPage';
import { JournalPage } from './pages/JournalPage';
import { SettingsPage } from './pages/SettingsPage';
import { ProfilePage } from './pages/ProfilePage';
import { NotFoundPage } from './pages/NotFoundPage';

// The two heaviest screens load on demand (both are precached for offline use).
const ReaderPage = lazy(() => import('./pages/ReaderPage'));
const StatisticsPage = lazy(() => import('./pages/StatisticsPage'));

function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading, recovering } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (recovering) return <Navigate to="/reset-password" replace />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (session) return <Navigate to={(location.state as { from?: string })?.from || '/'} replace />;
  return <>{children}</>;
}

function SyncOnReconnect() {
  const { session } = useAuth();
  useEffect(() => {
    if (!session) return;
    flushPending().catch(() => undefined);
    requestPersistentStorage();
    const on = () => flushPending().catch(() => undefined);
    window.addEventListener('online', on);
    const t = window.setInterval(on, 60_000);
    return () => {
      window.removeEventListener('online', on);
      clearInterval(t);
    };
  }, [session]);
  return null;
}

function PrivateApp() {
  return (
    <RequireAuth>
      <LibraryProvider>
        <UploadProvider>
          <SyncOnReconnect />
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/read/:id" element={<ReaderPage />} />
              <Route element={<AppLayout />}>
                <Route index element={<HomePage />} />
                <Route path="library" element={<LibraryPage />} />
                <Route path="reading" element={<LibraryPage preset="reading" />} />
                <Route path="want-to-read" element={<LibraryPage preset="want" />} />
                <Route path="finished" element={<LibraryPage preset="finished" />} />
                <Route path="favourites" element={<LibraryPage preset="favourites" />} />
                <Route path="books/:id" element={<BookDetailsPage />} />
                <Route path="collections" element={<CollectionsPage />} />
                <Route path="collections/:id" element={<CollectionDetailPage />} />
                <Route path="journal" element={<JournalPage />} />
                <Route path="statistics" element={<StatisticsPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </Suspense>
        </UploadProvider>
      </LibraryProvider>
    </RequireAuth>
  );
}

export function App() {
  if (!isSupabaseConfigured) return <SetupNotice />;
  return (
    <ToastProvider>
      <AuthProvider>
        <SettingsProvider>
          <PwaPrompt />
          <Routes>
            <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
            <Route path="/forgot-password" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/*" element={<PrivateApp />} />
          </Routes>
        </SettingsProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
