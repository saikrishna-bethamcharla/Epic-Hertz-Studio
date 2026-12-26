// Epic Hertz Studio for Windows.
// Shows the live site in its own window, so sign-in and updates work as they do in a browser,
// and adds what a browser cannot do: writing ProRes 4444 with FFmpeg (see prores.cjs).
const { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } = require('electron');
const path = require('node:path');
const prores = require('./prores.cjs');

const LIVE_URL = 'https://epic-hertz-studio.vercel.app/';

/** EPIC_URL points the app at a local dev server. Only this computer is accepted. */
function appUrl() {
  const override = process.env.EPIC_URL;
  return override && /^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(override)
    ? override
    : LIVE_URL;
}

const APP_URL = appUrl();
const APP_ORIGIN = new URL(APP_URL).origin;

// Sign-in pages may replace the app's page. Everything else opens in the normal browser.
const SIGN_IN_HOSTS = [
  'fzfdrwtidewlxmcgqplx.supabase.co',
  'accounts.google.com',
  'github.com',
];

const parse = (url) => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};
const isApp = (url) => parse(url)?.origin === APP_ORIGIN;
const isSignIn = (url) => {
  const u = parse(url);
  return u?.protocol === 'https:' && SIGN_IN_HOSTS.includes(u.hostname);
};
const openInBrowser = (url) => {
  if (/^(https|mailto):/i.test(url)) void shell.openExternal(url);
};

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#101114',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: [`--epic-origin=${APP_ORIGIN}`],
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Exports must keep full speed while the window is behind Premiere.
      backgroundThrottling: false,
    },
  });
  const contents = win.webContents;

  contents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (isApp(url) || isSignIn(url)) return;
    event.preventDefault();
    openInBrowser(url);
  });
  contents.on('did-fail-load', (_event, code, _text, _url, isMainFrame) => {
    // -3 means the load was replaced by another one, which is not a failure.
    if (isMainFrame && code !== -3) {
      void win?.loadFile(path.join(__dirname, 'offline.html'), { query: { url: APP_URL } });
    }
  });
  // Without this, a page with unsaved work would silently refuse to close.
  contents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Leave', 'Stay'],
      defaultId: 1,
      cancelId: 1,
      message: 'Leave Epic Hertz Studio?',
      detail: 'Work that has not been saved may be lost.',
    });
    if (choice === 0) event.preventDefault();
  });
  contents.on('render-process-gone', () => void prores.cancelAll());
  win.on('closed', () => {
    win = null;
  });

  void win.loadURL(APP_URL).catch(() => {});
}

function menu() {
  return Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'quit' }],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' },
      ],
    },
  ]);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.whenReady().then(() => {
    const allowed = new Set(['fileSystem', 'fullscreen', 'clipboard-sanitized-write']);
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((_wc, permission, done, details) =>
      done(allowed.has(permission) && isApp(details.requestingUrl)),
    );
    ses.setPermissionCheckHandler(
      (_wc, permission, origin) => allowed.has(permission) && isApp(origin),
    );
    Menu.setApplicationMenu(menu());
    prores.register(ipcMain, {
      isTrusted: (event) => isApp(event.senderFrame?.url ?? ''),
      window: () => win,
    });
    createWindow();
  });
  // Stop FFmpeg and remove its unfinished file before leaving.
  app.on('window-all-closed', () => void prores.cancelAll().finally(() => app.quit()));
}
