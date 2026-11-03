// Preload (sandboxed): expose only the functions the renderer needs. No Node APIs leak to the page.
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('studio', {
  info: () => call('app:info'),
  sdkTypes: () => call('sdk:dts'),
  rulesText: () => call('rules:text'),
  openDialog: () => call('project:openDialog'),
  openProject: (dir) => call('project:open', dir),
  newProject: (opts) => call('project:new', opts),
  tree: () => call('project:tree'),
  readFile: (rel) => call('file:read', rel),
  writeFile: (rel, content) => call('file:write', rel, content),
  createFile: (rel, content) => call('file:create', rel, content),
  deleteFile: (rel) => call('file:delete', rel),
  renameFile: (from, to) => call('file:rename', from, to),
  startPreview: (n) => call('preview:start', n),
  check: () => call('check:run'),
  authStatus: () => call('auth:status'),
  requestCode: (email) => call('auth:request', email),
  loginWithCode: (email, code) => call('auth:code', email, code),
  logout: () => call('auth:logout'),
  submit: (opts) => call('submit', opts),
  publishPreview: () => call('preview:publish'),
  exportForAi: () => call('ai:export'),
  setSettings: (patch) => call('settings:set', patch),
  openExternal: (url) => call('shell:openExternal', url),
  updateStatus: () => call('update:status'),
  installUpdate: () => call('update:install'),
  // Only the plain status object is passed on (never the IPC event).
  onUpdateStatus: (cb) => { ipcRenderer.on('update:status', (_e, info) => cb({ state: String(info?.state || ''), version: String(info?.version || ''), percent: Number(info?.percent) || 0 })); },
});
