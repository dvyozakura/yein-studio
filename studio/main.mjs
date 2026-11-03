// yein Studio — Electron main process.
// Security: contextIsolation + sandbox + no nodeIntegration; only preload.cjs talks to this process over IPC.
import { app, BrowserWindow, ipcMain, dialog, shell, clipboard, safeStorage, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { STUDIO_DIR, PLAY_PUBLIC_DIR, sharedPath, importShared } from './lib/paths.mjs';
import { TEMPLATES, listTree, readText, writeText, createFile, deleteFile, renameFile, createFromTemplate } from './lib/project.mjs';
import { runCheck, buildZip } from './lib/check.mjs';
import { buildAiText } from './lib/aiexport.mjs';
import { createApi, DEFAULT_API, checkBase } from './lib/api.mjs';

if (process.env.YEIN_STUDIO_USERDATA) app.setPath('userData', process.env.YEIN_STUDIO_USERDATA);
if (!app.requestSingleInstanceLock() && !process.env.YEIN_STUDIO_USERDATA) app.quit();

const UPDATE_URL = 'https://dev.yein.jp/download/update/';
let updater = null; // electron-updater (packaged app only)
let updateInfo = { state: 'none', version: '' };
function sendUpdate(info) {
  updateInfo = { ...updateInfo, ...info };
  win?.webContents.send('update:status', updateInfo);
}
let win = null;
let projectRoot = null;
let previewServer = null;
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const tokenFile = () => path.join(app.getPath('userData'), 'token.bin');

function loadSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}
function saveSettings(s) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}
let settings = {};
const apiBase = () => process.env.YEIN_STUDIO_API || settings.apiBase || DEFAULT_API;

function saveToken(token) {
  if (!token) { fs.rmSync(tokenFile(), { force: true }); return; }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('この PC では安全な保存(safeStorage)が使えません');
  fs.writeFileSync(tokenFile(), safeStorage.encryptString(token));
}
function loadToken() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    return safeStorage.decryptString(fs.readFileSync(tokenFile()));
  } catch { return null; }
}
const api = createApi(apiBase, loadToken);

function requireProject() {
  if (!projectRoot) throw new Error('プロジェクトを開いてください');
  return projectRoot;
}

async function openProject(dir) {
  const root = path.resolve(dir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('フォルダが見つかりません');
  projectRoot = root;
  settings.recent = [root, ...(settings.recent || []).filter((r) => r !== root)].slice(0, 8);
  saveSettings(settings);
  if (previewServer) previewServer.setProjectDir(root);
  win?.setTitle(`yein Studio — ${path.basename(root)}`);
  return { root, name: path.basename(root), tree: listTree(root) };
}

async function ensurePreviewServer() {
  if (previewServer) return previewServer;
  const { startStudioServer } = await importShared('server/play/standalone.mjs');
  previewServer = await startStudioServer({
    projectDir: requireProject(),
    playPublicDir: PLAY_PUBLIC_DIR,
    dictPath: settings.dictPath || process.env.YOZAKURA_DICT || '',
  });
  return previewServer;
}

// ---------- IPC ----------
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    // Only our own top-level renderer may call (never the preview iframes).
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('forbidden');
    try {
      return { ok: true, value: await fn(...args) };
    } catch (e) {
      return { ok: false, error: e?.message || String(e) };
    }
  });
}

handle('app:info', () => ({ version: app.getVersion(), apiBase: apiBase(), templates: TEMPLATES, recent: settings.recent || [], project: projectRoot ? { root: projectRoot, name: path.basename(projectRoot) } : null }));
handle('sdk:dts', () => fs.readFileSync(sharedPath('shared/yein-sdk.d.ts'), 'utf8'));
handle('rules:text', async () => (await importShared('shared/submission-rules.mjs')).RULES_TEXT);

handle('project:openDialog', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'ゲームのフォルダを開く', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return openProject(r.filePaths[0]);
});
handle('project:open', (dir) => openProject(String(dir)));
handle('project:new', async ({ template, parentDir, folder, name }) => {
  // YEIN_STUDIO_PICK_DIR: automated tests answer the native folder picker with this folder.
  let parent = parentDir || process.env.YEIN_STUDIO_PICK_DIR;
  if (!parent) {
    const r = await dialog.showOpenDialog(win, { title: '作る場所(フォルダ)を選ぶ', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    parent = r.filePaths[0];
  }
  const id = String(folder || '').trim();
  if (!/^[a-z0-9-]{2,40}$/.test(id)) throw new Error('ゲーム ID(フォルダ名)は英小文字・数字・ハイフンで 2〜40 文字にしてください');
  const dest = path.join(String(parent), id);
  createFromTemplate(String(template), dest, { name, id });
  return openProject(dest);
});
handle('project:tree', () => listTree(requireProject()));
handle('file:read', (rel) => readText(requireProject(), String(rel)));
handle('file:write', (rel, content) => writeText(requireProject(), String(rel), String(content)));
handle('file:create', (rel, content) => createFile(requireProject(), String(rel), typeof content === 'string' ? content : ''));
handle('file:delete', (rel) => deleteFile(requireProject(), String(rel)));
handle('file:rename', (from, to) => renameFile(requireProject(), String(from), String(to)));

handle('preview:start', async (n) => {
  const count = Math.max(2, Math.min(8, Number(n) || 4));
  const srv = await ensurePreviewServer();
  srv.setProjectDir(requireProject());
  const room = srv.newRoom();
  const names = ['ホスト', 'ダミー1', 'ダミー2', 'ダミー3', 'ダミー4', 'ダミー5', 'ダミー6', 'ダミー7'];
  return { code: room.code, origin: srv.origin, frames: names.slice(0, count).map((nm, i) => ({ slot: String(i), name: nm, url: room.roomUrl(i, nm) })) };
});

handle('check:run', () => runCheck(requireProject()));

handle('auth:status', async () => {
  const has = !!loadToken();
  if (!has) return { loggedIn: false, email: settings.email || '' };
  const me = await api.me();
  if (me.status === 401) { saveToken(null); return { loggedIn: false, email: settings.email || '' }; }
  return { loggedIn: me.ok === true, email: me.user?.email || settings.email || '', name: me.user?.name || '', offline: me.status === 0 };
});
handle('auth:request', async (email) => {
  settings.email = String(email || '').trim();
  saveSettings(settings);
  return api.requestCode(settings.email);
});
handle('auth:code', async (email, code) => {
  const r = await api.exchangeCode(String(email).trim(), String(code).trim(), `yein Studio (${process.env.COMPUTERNAME || 'PC'})`);
  if (!r.ok) return r;
  saveToken(r.token);
  settings.email = r.user.email;
  saveSettings(settings);
  return { ok: true, user: r.user };
});
handle('auth:logout', () => { saveToken(null); return true; });

handle('submit', async ({ gameId, agree }) => {
  if (agree !== true) return { ok: false, error: 'must_agree' };
  const check = await runCheck(requireProject());
  if (!check.canSubmit) return { ok: false, error: 'check_failed', check };
  const zip = await buildZip(requireProject());
  return api.submit(zip, String(gameId || check.gameId || ''));
});
handle('preview:publish', async () => {
  const check = await runCheck(requireProject());
  if (!check.canPreview) return { ok: false, error: 'check_failed', check };
  const zip = await buildZip(requireProject());
  return api.createPreview(zip);
});
handle('ai:export', () => {
  const r = buildAiText(requireProject());
  clipboard.writeText(r.text);
  return { bytes: r.bytes, included: r.included, skipped: r.skipped, binaries: r.binaries.length };
});
handle('settings:set', (patch) => {
  if (patch && typeof patch.apiBase === 'string') settings.apiBase = patch.apiBase ? checkBase(patch.apiBase) : undefined;
  if (patch && typeof patch.dictPath === 'string') settings.dictPath = patch.dictPath;
  saveSettings(settings);
  return { apiBase: apiBase() };
});
handle('update:status', () => updateInfo);
handle('update:install', () => {
  if (!updater || updateInfo.state !== 'ready') throw new Error('インストールできる更新はありません');
  setImmediate(() => updater.quitAndInstall(false, true));
  return true;
});
handle('shell:openExternal', (url) => {
  const u = new URL(String(url));
  if (u.protocol !== 'https:') throw new Error('https のリンクだけ開けます');
  return shell.openExternal(u.href);
});

// ---------- window ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'yein Studio',
    backgroundColor: '#0f1020',
    // dev runs: window icon from build/ (the installed app uses the .exe icon set by electron-builder)
    ...(fs.existsSync(path.join(STUDIO_DIR, 'build', 'icon.png')) ? { icon: path.join(STUDIO_DIR, 'build', 'icon.png') } : {}),
    show: !process.env.YEIN_STUDIO_HIDDEN,
    webPreferences: {
      preload: path.join(STUDIO_DIR, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(STUDIO_DIR, 'renderer', 'index.html'));
  win.on('closed', () => { win = null; });
}

app.on('web-contents-created', (_e, contents) => {
  // No new windows; external https links open in the default browser.
  contents.setWindowOpenHandler(({ url }) => {
    try { if (new URL(url).protocol === 'https:') shell.openExternal(url); } catch {}
    return { action: 'deny' };
  });
  // The top-level page never navigates away from the bundled renderer.
  contents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) e.preventDefault();
  });
  contents.on('will-attach-webview', (e) => e.preventDefault());
});

app.whenReady().then(async () => {
  settings = loadSettings();
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  if (process.env.YEIN_STUDIO_OPEN) {
    try { await openProject(process.env.YEIN_STUDIO_OPEN); } catch {}
  }
  createWindow();
  if (app.isPackaged && !process.env.YEIN_STUDIO_NO_UPDATE) {
    try {
      const { autoUpdater } = createRequire(import.meta.url)('electron-updater');
      // Only the https feed on dev.yein.jp (same as package.json build.publish). electron-updater verifies the
      // installer's sha512 from latest.yml before installing; no downgrades, no pre-releases.
      if (!UPDATE_URL.startsWith('https://dev.yein.jp/')) throw new Error('update feed must be https://dev.yein.jp/');
      autoUpdater.setFeedURL({ provider: 'generic', url: UPDATE_URL });
      autoUpdater.allowDowngrade = false;
      autoUpdater.allowPrerelease = false;
      updater = autoUpdater;
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.on('error', (err) => console.error('[updater]', err?.message || err));
      autoUpdater.on('update-available', (i) => sendUpdate({ state: 'downloading', version: String(i?.version || '') }));
      autoUpdater.on('download-progress', (p) => sendUpdate({ state: 'downloading', version: updateInfo.version, percent: Math.round(p?.percent || 0) }));
      autoUpdater.on('update-downloaded', (i) => sendUpdate({ state: 'ready', version: String(i?.version || '') }));
      autoUpdater.checkForUpdates().catch((err) => console.error('[updater]', err?.message || err));
    } catch (e) {
      console.error('[updater] unavailable', e?.message || e);
    }
  }
});

app.on('window-all-closed', async () => {
  if (previewServer) await previewServer.close().catch(() => {});
  app.quit();
});
