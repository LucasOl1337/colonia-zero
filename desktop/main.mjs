/**
 * App de PC do Colônia Zero (Electron).
 *
 * Abre o jogo numa janela própria, sem barra de navegador. O servidor local (build de produção +
 * rotas de IA e vídeo) roda dentro deste mesmo processo e fecha junto com a janela.
 */
import { app, BrowserWindow, ipcMain, Menu, nativeImage, shell } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ICON = join(HERE, 'icon.png');
const PORT = Number(process.env.COLONIA_ZERO_PORT) || 47178;

app.setName('colonia-zero');
// Mantém configurações, histórico de runs e cenários salvos num lugar fixo e previsível.
// COLONIA_ZERO_PERFIL aponta outra pasta (testes automáticos sem mexer no histórico real).
app.setPath('userData', process.env.COLONIA_ZERO_PERFIL || join(homedir(), '.config', 'colonia-zero'));
if (process.platform === 'linux') app.commandLine.appendSwitch('class', 'colonia-zero');

if (!app.requestSingleInstanceLock()) {
  // Já existe uma janela aberta: ela vem para frente e este segundo processo sai
  app.quit();
  process.exit(0);
}

/** @type {BrowserWindow | null} */
let win = null;
/** @type {{ url: string, port: number, close: () => Promise<void> } | null} */
let server = null;

const stateFile = () => join(app.getPath('userData'), 'janela.json');

function loadWindowState() {
  try {
    const s = JSON.parse(readFileSync(stateFile(), 'utf8'));
    if (s && Number.isFinite(s.width) && Number.isFinite(s.height)) return s;
  } catch {
    // primeira vez
  }
  return { width: 1440, height: 900, maximized: false };
}

function saveWindowState() {
  if (!win || win.isDestroyed()) return;
  try {
    const b = win.getNormalBounds();
    mkdirSync(app.getPath('userData'), { recursive: true });
    writeFileSync(
      stateFile(),
      JSON.stringify({ width: b.width, height: b.height, maximized: win.isMaximized() }),
    );
  } catch {
    // não impede fechar
  }
}

/**
 * Pasta do usuário (XDG): lê ~/.config/user-dirs.dirs como o desktop faz. Sem ela, ou se apontar
 * para a própria home, usa o nome padrão (Pictures, Documents, Videos).
 */
function userDir(key, fallback) {
  const home = homedir();
  let dir = '';
  try {
    const txt = readFileSync(join(home, '.config', 'user-dirs.dirs'), 'utf8');
    const m = txt.match(new RegExp(`^XDG_${key}_DIR="([^"]*)"`, 'm'));
    if (m) dir = m[1].replace(/^\$HOME/, home);
  } catch {
    // sem user-dirs
  }
  if (!dir || dir.replace(/\/+$/, '') === home) dir = join(home, fallback);
  return dir;
}

function picturesDir() {
  const dir = join(userDir('PICTURES', 'Pictures'), 'Colonia Zero');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

function slug(raw) {
  return (
    String(raw || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'colonia-zero'
  );
}

function documentsDir() {
  const dir = join(userDir('DOCUMENTS', 'Documents'), 'Colonia Zero');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Nome de arquivo vindo do jogo: só o nome, sem pasta, com extensão conhecida. */
function safeFileName(raw) {
  const name = String(raw || '').split(/[\\/]/).pop() || '';
  const clean = name.replace(/[^\p{L}\p{N}._ -]+/gu, '-').replace(/^\.+/, '').slice(0, 120);
  return /\.(json|csv|txt|srt)$/i.test(clean) ? clean : `${clean || 'colonia-zero'}.json`;
}

async function captureWindow(name) {
  if (!win || win.isDestroyed()) throw new Error('janela fechada');
  const image = await win.webContents.capturePage();
  const file = join(picturesDir(), `${slug(name)}_${stamp()}.png`);
  writeFileSync(file, image.toPNG());
  return file;
}

ipcMain.handle('cz:capturar', async (_event, name) => captureWindow(name));
ipcMain.handle('cz:salvar-arquivo', async (_event, name, content) => {
  const file = join(documentsDir(), safeFileName(name));
  writeFileSync(file, String(content ?? ''), 'utf8');
  return file;
});
ipcMain.handle('cz:abrir-pasta', async (_event, kind) => {
  const dir =
    kind === 'videos'
      ? join(userDir('VIDEOS', 'Videos'), 'Colonia Zero')
      : kind === 'saves'
        ? documentsDir()
        : picturesDir();
  mkdirSync(dir, { recursive: true });
  return shell.openPath(dir);
});
ipcMain.handle('cz:tela-cheia', async () => {
  if (!win) return false;
  win.setFullScreen(!win.isFullScreen());
  return win.isFullScreen();
});
ipcMain.handle('cz:versao', async () => {
  try {
    return readFileSync(join(HERE, 'versao.txt'), 'utf8').trim();
  } catch {
    return app.getVersion();
  }
});

function createWindow(url) {
  const state = loadWindowState();
  win = new BrowserWindow({
    title: 'Colônia Zero',
    width: state.width,
    height: state.height,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#8cc9fb',
    icon: existsSync(ICON) ? nativeImage.createFromPath(ICON) : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(HERE, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.setMenuBarVisibility(false);
  if (state.maximized) win.maximize();

  // O título da página é longo; a janela fica sempre "Colônia Zero"
  win.on('page-title-updated', (e) => e.preventDefault());
  win.once('ready-to-show', () => win?.show());
  win.on('close', saveWindowState);
  win.on('closed', () => {
    win = null;
  });

  // Links externos vão para o navegador; a janela do jogo nunca sai do jogo
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/i.test(target) && !target.startsWith(url)) void shell.openExternal(target);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, target) => {
    if (!target.startsWith(url)) {
      e.preventDefault();
      if (/^https?:/i.test(target)) void shell.openExternal(target);
    }
  });

  // Atalhos de janela (sem menu visível)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || !win) return;
    const ctrl = input.control || input.meta;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    } else if (input.key === 'F12' || (ctrl && input.shift && input.key.toLowerCase() === 'i')) {
      win.webContents.toggleDevTools();
      e.preventDefault();
    } else if (ctrl && input.shift && input.key.toLowerCase() === 'r') {
      // Recarregar a interface (F5 fica para o salvamento rápido do jogo)
      win.webContents.reload();
      e.preventDefault();
    } else if (ctrl && (input.key === '=' || input.key === '+')) {
      win.webContents.setZoomLevel(win.webContents.getZoomLevel() + 0.5);
      e.preventDefault();
    } else if (ctrl && input.key === '-') {
      win.webContents.setZoomLevel(win.webContents.getZoomLevel() - 0.5);
      e.preventDefault();
    } else if (ctrl && input.key === '0') {
      win.webContents.setZoomLevel(0);
      e.preventDefault();
    } else if (input.key === 'Escape' && win.isFullScreen()) {
      win.setFullScreen(false);
    }
  });

  void win.loadURL(url);
}

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

app.on('window-all-closed', () => app.quit());

let quitting = false;
app.on('before-quit', (e) => {
  if (quitting || !server) return;
  // Fecha o servidor (e as conexões de IA abertas) antes de sair
  e.preventDefault();
  quitting = true;
  const s = server;
  server = null;
  Promise.race([s.close(), new Promise((ok) => setTimeout(ok, 1500))]).finally(() => app.quit());
});

process.on('SIGTERM', () => app.quit());
process.on('SIGINT', () => app.quit());

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  try {
    const { startDesktopServer } = await import(join(HERE, 'server.mjs'));
    server = await startDesktopServer({ root: HERE, dist: join(HERE, 'dist'), port: PORT });
    createWindow(server.url);
  } catch (err) {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    console.error('[colonia-zero] não abriu:', msg);
    const fail = new BrowserWindow({ width: 720, height: 360, title: 'Colônia Zero', autoHideMenuBar: true });
    const html = `<body style="font:15px system-ui;padding:24px;background:#0f172a;color:#e2e8f0"><h2>Colônia Zero não abriu</h2><pre style="white-space:pre-wrap;color:#fca5a5">${msg.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</pre><p>Log: ~/.local/state/colonia-zero/app.log</p></body>`;
    void fail.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  }
});
