import { loadPreferences, retryPendingPreferences } from './account/preferences';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { hasAuthCallback, phoneRecoveryKey, supabase } from './account/client';
import { rememberStartPage } from './account/startPage';
import { initializeWorkspace } from './account/workspace';
import SubtitleTool from './subtitle-tool/SubtitleTool';

const PasswordRecovery = lazy(() => import('./account/PasswordRecovery'));

export default function App() {
  const [session, setSession] = useState<Session | null>();
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [recoverPassword, setRecoverPassword] = useState(false);
  const workspace = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, next) => {
      const id = next?.user.id ?? null;
      if (workspace.current !== undefined && workspace.current !== id) {
        rememberStartPage(id ? 'studio' : 'home');
        // Give each document a single storage scope, including in-flight work.
        setSwitchingWorkspace(true);
        return;
      }
      if (
        next &&
        (event === 'PASSWORD_RECOVERY' ||
          (next.user.phone &&
            sessionStorage.getItem(phoneRecoveryKey)?.replace(/^\+/, '') ===
              next.user.phone.replace(/^\+/, '')))
      ) {
        setRecoverPassword(true);
      }
      workspace.current = id;
      initializeWorkspace(id);
      setSession(next);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (switchingWorkspace) window.location.reload();
  }, [switchingWorkspace]);

  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) return;
    let active = true;
    window.addEventListener('online', retryPendingPreferences);
    loadPreferences(userId)
      .catch((error) => console.warn('Could not sync preferences', error))
      .finally(() => {
        if (active) setPreferencesReady(true);
      });
    return () => {
      active = false;
      window.removeEventListener('online', retryPendingPreferences);
    };
  }, [userId]);

  if (session && recoverPassword && !switchingWorkspace) {
    return (
      <Suspense
        fallback={
          <p className="p-6 text-bone" role="status">
            Opening password recovery...
          </p>
        }
      >
        <PasswordRecovery
          onDone={() => {
            sessionStorage.removeItem(phoneRecoveryKey);
            setRecoverPassword(false);
          }}
        />
      </Suspense>
    );
  }

  if (supabase && (session === undefined || switchingWorkspace || (userId && !preferencesReady))) {
    return (
      <main className="min-h-dvh grid place-items-center bg-ink text-mist" role="status">
        Opening Epic Hertz...
      </main>
    );
  }

  return (
    <SubtitleTool
      accountUser={supabase ? (session?.user ?? null) : undefined}
      accountSignInFailed={Boolean(supabase && !session && hasAuthCallback)}
    />
  );
}
