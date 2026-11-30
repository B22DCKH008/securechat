import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../features/auth/authStore';
import { applyTheme, useSettings } from './settings';
import { BenchPage } from '../pages/BenchPage';
import { ChatListPage, EmptyChatPane } from '../pages/ChatListPage';
import { ChatRoomPage } from '../pages/ChatRoomPage';
import { LoginPage } from '../pages/LoginPage';
import { RecoveryCodeNotice } from '../components/account/RecoveryCodeNotice';
import { RestoreBackupDialog } from '../components/backup/RestoreBackupDialog';
import { ConfirmHost } from '../components/ui/confirm';

export function App() {
  const { status, session, restore, recoveryCode, dismissRecoveryCode, restorePrompt } = useAuth();
  const theme = useSettings((s) => s.theme);
  useEffect(() => {
    void restore();
  }, [restore]);
  useEffect(() => applyTheme(theme), [theme]);

  const restoreDialog = restorePrompt && (
    <RestoreBackupDialog error={restorePrompt.error} onAnswer={restorePrompt.answer} />
  );
  if (status === 'booting')
    return (
      <>
        <p className="empty">Đang tải…</p>
        {restoreDialog}
        <ConfirmHost />
      </>
    );

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <Routes>
        <Route path="/bench" element={<BenchPage />} />
        {session ? (
          <>
            <Route element={<ChatListPage session={session} />}>
              <Route index element={<EmptyChatPane />} />
              <Route path="c/:id" element={<ChatRoomPage session={session} />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </>
        ) : (
          <Route path="*" element={<LoginPage />} />
        )}
      </Routes>
      {restoreDialog}
      <ConfirmHost />
      {session && recoveryCode && (
        <RecoveryCodeNotice code={recoveryCode} onDone={dismissRecoveryCode} />
      )}
    </BrowserRouter>
  );
}
