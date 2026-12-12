import PasswordRecovery from './account/PasswordRecovery';
import { phoneRecoveryKey } from './account/PasswordSignIn';
import { loadPreferences } from './account/preferences';
import { useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { hasAuthCallback, supabase } from './account/client';
import { initializeWorkspace } from './account/workspace';
import SubtitleTool from './subtitle-tool/SubtitleTool';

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
    loadPreferences(userId)
      .catch((error) => console.warn('Could not sync preferences', error))
      .finally(() => {
        if (active) setPreferencesReady(true);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  if (session && recoverPassword && !switchingWorkspace) {
    return (
      <PasswordRecovery
        onDone={() => {
          sessionStorage.removeItem(phoneRecoveryKey);
          setRecoverPassword(false);
        }}
      />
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
