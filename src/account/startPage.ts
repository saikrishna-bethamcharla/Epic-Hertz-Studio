import { desktopApp } from '../subtitle-tool/desktopApp';
import { hasAuthCallback } from './client';

export type StartPage = 'home' | 'studio';

const KEY = 'ehs.start-page';

/** Remembers the page for this tab, so a refresh stays where the person was. */
export function rememberStartPage(page: StartPage) {
  try {
    sessionStorage.setItem(KEY, page);
  } catch {}
}

/** Signed-in people start on the homepage unless they just signed in, refreshed or use the app. */
export function startPage(): StartPage {
  if (desktopApp() || hasAuthCallback) return 'studio';
  try {
    return sessionStorage.getItem(KEY) === 'studio' ? 'studio' : 'home';
  } catch {
    return 'home';
  }
}
