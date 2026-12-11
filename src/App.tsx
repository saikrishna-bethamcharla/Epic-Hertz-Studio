import { useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { hasAuthCallback, supabase } from './account/client';
import { initializeWorkspace } from './account/workspace';
import SubtitleTool from './subtitle-tool/SubtitleTool';

export default function App() {
  const [session, setSession] = useState<Session | null>();
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);
  const workspace = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, next) => {
      const id = next?.user.id ?? null;
      if (workspace.current !== undefined && workspace.current !== id) {
        // Give each document a single storage scope, including in-flight work.
        setSwitchingWorkspace(true);
        return;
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

  if (supabase && (session === undefined || switchingWorkspace)) {
    return (
      <main className="min-h-dvh grid place-items-center bg-ink text-mist" role="status">
        Opening Epic Hertzâ€¦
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
