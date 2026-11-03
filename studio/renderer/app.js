// yein Studio renderer. Talks to the main process only through window.studio (preload).
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const S = window.studio;

  const state = {
    project: null,
    tree: [],
    file: null,
    dirty: false,
    editor: null, // {getValue, setValue, setLanguage, focus}
    info: null,
    auth: { loggedIn: false, email: '' },
    frames: [],
    lastCheck: null,
  };
  window.__studio = state; // for automated tests

  async function unwrap(p) {
    const r = await p;
    if (!r || !r.ok) throw new Error((r && r.error) || 'エラー');
    return r.value;
  }

  // ---------- UI helpers ----------
  let toastTimer = 0;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  /** Simple modal. buttons: [{label, primary, onClick -> (false keeps open)}] */
  function modal(title, bodyHtml, buttons) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = bodyHtml;
    const actions = $('#modal-actions');
    actions.innerHTML = '';
    for (const b of buttons) {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = b.label;
      if (b.primary) el.className = 'primary';
      if (b.id) el.id = b.id;
      el.addEventListener('click', async () => {
        el.disabled = true;
        try {
          const keep = b.onClick ? await b.onClick() : undefined;
          if (keep !== false) closeModal();
        } catch (e) {
          toast(e.message);
        } finally {
          el.disabled = false;
        }
      });
      actions.append(el);
    }
    $('#modal').hidden = false;
    const first = $('#modal-body input');
    if (first) first.focus();
    return $('#modal-body');
  }
  function closeModal() { $('#modal').hidden = true; }

  const API_ERRORS = {
    login_required: 'ログインしてください',
    network: 'dev.yein.jp に接続できません',
    invalid_code: 'コードが違うか期限切れです',
    rate_limited: '回数が多すぎます。しばらく待ってください',
    must_agree: '投稿ルールへの同意が必要です',
    check_failed: '提出前チェックに問題があります',
    daily_limit: '今日の投稿数の上限(20)です',
    storage_limit: '保存容量の上限(300MB)です。dev.yein.jp で古い版を削除してください',
    preview_limit: '一時公開は同時に 3 件までです。dev.yein.jp の一覧から消してください',
    invalid_zip: 'zip の中身に問題があります',
    bad_game_id: 'ゲーム ID は英小文字・数字・ハイフンで 2〜40 文字です',
    bad_email: 'メールアドレスが正しくありません',
  };
  const apiMsg = (r) => API_ERRORS[r.error] || r.error || 'エラー';

  // ---------- editor ----------
  function langOf(p) {
    const ext = (p.split('.').pop() || '').toLowerCase();
    return { js: 'javascript', html: 'html', css: 'css', json: 'json', md: 'markdown', svg: 'xml', txt: 'plaintext' }[ext] || 'plaintext';
  }
  function useFallbackEditor() {
    const ta = $('#fallback-editor');
    $('#editor').hidden = true;
    ta.hidden = false;
    ta.addEventListener('input', () => setDirty(true));
    state.editor = {
      kind: 'textarea',
      getValue: () => ta.value,
      setValue: (v) => { ta.value = v; },
      setLanguage: () => {},
      focus: () => ta.focus(),
    };
  }
  function initEditor(dts) {
    return new Promise((resolve) => {
      if (typeof window.require !== 'function' || !window.require.config) { useFallbackEditor(); resolve(); return; }
      const timer = setTimeout(() => { if (!state.editor) { useFallbackEditor(); resolve(); } }, 8000);
      window.require.config({ paths: { vs: '../node_modules/monaco-editor/min/vs' } });
      window.require(['vs/editor/editor.main'], () => {
        clearTimeout(timer);
        if (state.editor) { resolve(); return; }
        const monaco = window.monaco;
        const ts = (monaco.languages && monaco.languages.typescript) || monaco.typescript;
        try {
          if (ts && dts) {
            ts.javascriptDefaults.addExtraLib(dts, 'file:///yein-sdk.d.ts');
            ts.javascriptDefaults.setCompilerOptions({ allowNonTsExtensions: true, checkJs: false, target: 99 });
          }
        } catch (e) { console.warn('extraLib', e); }
        const ed = monaco.editor.create($('#editor'), {
          value: '', language: 'html', theme: 'vs-dark', automaticLayout: true, minimap: { enabled: false }, fontSize: 14, tabSize: 2,
        });
        ed.onDidChangeModelContent(() => { if (!state._settingValue) setDirty(true); });
        ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveCurrent());
        state.editor = {
          kind: 'monaco',
          monaco,
          instance: ed,
          getValue: () => ed.getValue(),
          setValue: (v) => { state._settingValue = true; ed.setValue(v); state._settingValue = false; },
          setLanguage: (lang) => monaco.editor.setModelLanguage(ed.getModel(), lang),
          focus: () => ed.focus(),
        };
        resolve();
      }, () => { clearTimeout(timer); if (!state.editor) useFallbackEditor(); resolve(); });
    });
  }

  function setDirty(v) {
    state.dirty = v;
    $('#dirty').hidden = !v;
    $('#btn-save').disabled = !state.file || !v;
  }

  // ---------- project ----------
  function setProjectUi(on) {
    for (const id of ['#btn-preview', '#btn-phone', '#btn-check', '#btn-submit', '#btn-ai', '#btn-newfile']) $(id).disabled = !on;
  }
  async function loadProject(p) {
    state.project = p;
    state.file = null;
    setDirty(false);
    $('#project-name').textContent = p.name;
    $('#project-name').title = p.root;
    state.tree = p.tree || (await unwrap(S.tree()));
    renderTree();
    setProjectUi(true);
    const first = state.tree.find((e) => e.path === 'index.html') || state.tree.find((e) => !e.dir && e.text);
    if (first) await openFile(first.path);
    clearPreview();
  }
  function renderTree() {
    const ul = $('#tree');
    ul.innerHTML = '';
    for (const e of state.tree) {
      const li = document.createElement('li');
      const depth = e.path.split('/').length - 1;
      li.style.paddingLeft = 8 + depth * 14 + 'px';
      li.textContent = (e.dir ? '📁 ' : '') + e.path.split('/').pop();
      li.dataset.path = e.path;
      li.className = e.dir ? 'dir' : e.text ? 'file' : 'file bin';
      if (state.file === e.path) li.classList.add('active');
      if (!e.dir && e.text) li.addEventListener('click', () => openFile(e.path));
      ul.append(li);
    }
  }
  async function refreshTree() {
    state.tree = await unwrap(S.tree());
    renderTree();
    unblockSubmit();
  }
  async function openFile(rel) {
    if (state.dirty) await saveCurrent();
    const text = await unwrap(S.readFile(rel));
    state.file = rel;
    state.editor.setLanguage(langOf(rel));
    state.editor.setValue(text);
    setDirty(false);
    $('#current-file').textContent = rel;
    $('#btn-delfile').disabled = false;
    $('#btn-renfile').disabled = false;
    renderTree();
  }
  async function saveCurrent() {
    if (!state.file) return;
    await unwrap(S.writeFile(state.file, state.editor.getValue()));
    setDirty(false);
    unblockSubmit();
    toast(`保存しました: ${state.file}`);
  }
  async function saveIfDirty() { if (state.dirty) await saveCurrent(); }

  // ---------- preview ----------
  function clearPreview() {
    state.frames = [];
    $('#preview-grid').innerHTML = '';
    $('#preview-hint').hidden = false;
  }
  async function startPreview() {
    await saveIfDirty();
    const n = Number($('#players').value);
    const p = await unwrap(S.startPreview(n));
    clearPreview();
    $('#preview-hint').hidden = true;
    showPanel('preview');
    const grid = $('#preview-grid');
    state.preview = p;
    state.frames = p.frames.map((f) => {
      const box = document.createElement('div');
      box.className = 'frame-box';
      box.dataset.slot = f.slot;
      box.innerHTML = `<div class="frame-head"><span>${esc(f.name)}</span><span class="role"></span></div>`;
      const iframe = document.createElement('iframe');
      iframe.title = f.name;
      iframe.dataset.slot = f.slot;
      box.append(iframe);
      grid.append(box);
      return { ...f, box, iframe, loaded: false, joined: false };
    });
    // The host frame first, so it becomes the room's host; the others follow once it has joined.
    loadFrame(state.frames[0]);
    setTimeout(() => loadRest(), 3000); // fallback
  }
  function loadFrame(f) {
    if (f.loaded) return;
    f.loaded = true;
    f.iframe.src = f.url;
  }
  function loadRest() {
    for (const f of state.frames.slice(1)) loadFrame(f);
  }
  window.addEventListener('message', (e) => {
    const f = state.frames.find((x) => x.iframe.contentWindow === e.source);
    if (!f) return; // not a room page we created (e.g. a game frame trying window.top)
    const d = e.data;
    if (!d || d.yeinRoom !== 1) return;
    f.joined = !!d.joined;
    f.box.querySelector('.role').innerHTML = d.isHost ? '<span class="host">ホスト</span>' : '';
    if (f.slot === '0' && d.joined) loadRest();
  });

  // ---------- check ----------
  function showPanel(name) {
    document.querySelectorAll('#panel-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.panel === name));
    $('#panel-preview').hidden = name !== 'preview';
    $('#panel-check').hidden = name !== 'check';
  }
  function renderCheck(c) {
    state.lastCheck = c;
    const sum = $('#check-summary');
    sum.innerHTML = c.canSubmit
      ? `<span class="ok-text">提出できます</span>(zip ${(c.zipSize / 1024).toFixed(1)}KB)`
      : `<span class="ng-text">提出できません</span> — 下の問題を直してください`;
    const ul = $('#check-list');
    ul.innerHTML = '';
    const add = (cls, label, it) => {
      const li = document.createElement('li');
      li.className = cls;
      li.dataset.code = it.code;
      li.innerHTML = `<strong>${label}</strong> ${esc(it.message)} ${it.path ? `<code>${esc(it.path)}</code>` : ''}`;
      ul.append(li);
    };
    for (const it of c.errors) add('error', 'エラー', it);
    for (const it of c.warnings) add(c.blocking.some((b) => b.code === it.code && b.path === it.path) ? 'block' : 'warn', c.blocking.some((b) => b.code === it.code && b.path === it.path) ? '要修正' : '注意', it);
    $('#btn-submit').dataset.blocked = c.canSubmit ? '' : '1';
    $('#btn-submit').disabled = !c.canSubmit;
    $('#btn-submit').title = c.canSubmit ? '' : '提出前チェックの問題を直してください';
  }
  /** After an edit the last check is stale: allow 提出 again (the submit dialog re-runs the check). */
  function unblockSubmit() {
    if (!state.project) return;
    $('#btn-submit').disabled = false;
    $('#btn-submit').dataset.blocked = '';
    $('#btn-submit').title = '';
  }
  async function runCheck() {
    await saveIfDirty();
    const c = await unwrap(S.check());
    renderCheck(c);
    showPanel('check');
    return c;
  }

  // ---------- account ----------
  async function refreshAuth() {
    try { state.auth = await unwrap(S.authStatus()); } catch { state.auth = { loggedIn: false }; }
    $('#account').textContent = state.auth.loggedIn ? `${state.auth.name || ''} ${state.auth.email}` : '';
    $('#btn-login').textContent = state.auth.loggedIn ? 'ログアウト' : 'ログイン';
  }
  function loginDialog(after) {
    const body = modal('dev.yein.jp にログイン', `
      <p class="muted">dev.yein.jp に登録したメールアドレスに 6 桁のコードを送ります(未登録なら先に dev.yein.jp で登録してください)。</p>
      <label for="login-email">メールアドレス</label><input id="login-email" type="email" value="${esc(state.auth.email || '')}">
      <div id="code-step" hidden><label for="login-code">6 桁コード</label><input id="login-code" type="text" inputmode="numeric" maxlength="6"></div>
      <p id="login-msg" class="muted"></p>`, [
      { label: 'キャンセル' },
      { label: 'コードを送る', id: 'login-send', onClick: async () => {
        const email = body.querySelector('#login-email').value.trim();
        const r = await unwrap(S.requestCode(email));
        if (!r.ok) { body.querySelector('#login-msg').textContent = apiMsg(r); return false; }
        body.querySelector('#code-step').hidden = false;
        body.querySelector('#login-msg').textContent = '登録済みのアドレスなら、コードを送りました(15 分有効)';
        body.querySelector('#login-code').focus();
        return false;
      } },
      { label: 'ログイン', primary: true, id: 'login-go', onClick: async () => {
        const email = body.querySelector('#login-email').value.trim();
        const code = body.querySelector('#login-code').value.trim();
        const r = await unwrap(S.loginWithCode(email, code));
        if (!r.ok) { body.querySelector('#login-msg').textContent = apiMsg(r); return false; }
        await refreshAuth();
        toast('ログインしました');
        if (after) setTimeout(after, 0);
        return true;
      } },
    ]);
  }

  // ---------- actions ----------
  async function newProjectDialog() {
    const tpls = state.info.templates;
    const body = modal('新規作成', `
      <div class="tpl">${tpls.map((t, i) => `<label><input type="radio" name="tpl" value="${esc(t.id)}" ${i === 0 ? 'checked' : ''}><span>${esc(t.name)}<small>${esc(t.description)}</small></span></label>`).join('')}</div>
      <label for="np-id">ゲーム ID(フォルダ名。英小文字・数字・ハイフン)</label><input id="np-id" type="text" value="my-game" maxlength="40">
      <label for="np-name">ゲーム名</label><input id="np-name" type="text" value="わたしのゲーム" maxlength="60">
      <p class="muted">次に「作る場所」のフォルダを選びます。そこに ID の名前でフォルダができます。</p>`, [
      { label: 'キャンセル' },
      { label: '作る', primary: true, id: 'np-create', onClick: async () => {
        const template = body.querySelector('input[name=tpl]:checked').value;
        const p = await unwrap(S.newProject({ template, folder: body.querySelector('#np-id').value.trim(), name: body.querySelector('#np-name').value.trim() }));
        if (p) await loadProject(p);
      } },
    ]);
  }

  async function newFileDialog() {
    const body = modal('新しいファイル', `<label for="nf-path">ファイル名(フォルダは / で区切る。例: js/main.js)</label><input id="nf-path" type="text">`, [
      { label: 'キャンセル' },
      { label: '作る', primary: true, id: 'nf-create', onClick: async () => {
        const rel = body.querySelector('#nf-path').value.trim();
        await unwrap(S.createFile(rel, ''));
        await refreshTree();
        await openFile(rel);
      } },
    ]);
  }

  function deleteFileDialog() {
    const rel = state.file;
    if (!rel) return;
    modal('ファイルを削除', `<p><code>${esc(rel)}</code> を削除します。元に戻せません。</p>`, [
      { label: 'キャンセル' },
      { label: '削除する', primary: true, id: 'df-go', onClick: async () => {
        await unwrap(S.deleteFile(rel));
        state.file = null;
        setDirty(false);
        state.editor.setValue('');
        $('#current-file').textContent = 'ファイルを選んでください';
        $('#btn-delfile').disabled = true;
        $('#btn-renfile').disabled = true;
        await refreshTree();
        toast(`削除しました: ${rel}`);
      } },
    ]);
  }

  function renameFileDialog() {
    const from = state.file;
    if (!from) return;
    const body = modal('名前を変える', `<label for="rf-path">新しい名前(フォルダは / で区切る。例: js/game.js)</label><input id="rf-path" type="text" value="${esc(from)}">`, [
      { label: 'キャンセル' },
      { label: '変える', primary: true, id: 'rf-go', onClick: async () => {
        const to = body.querySelector('#rf-path').value.trim();
        if (!to || to === from) return true;
        await saveIfDirty();
        await unwrap(S.renameFile(from, to));
        state.file = null; // the old path no longer exists; open the new one without saving
        await refreshTree();
        await openFile(to);
        toast(`名前を変えました: ${from} → ${to}`);
      } },
    ]);
  }

  async function phoneDialog() {
    await saveIfDirty();
    if (!state.auth.loggedIn) return loginDialog(phoneDialog);
    toast('送信中…');
    const r = await unwrap(S.publishPreview());
    if (!r.ok) {
      if (r.error === 'check_failed') { renderCheck(r.check); showPanel('check'); }
      if (r.status === 401) { await refreshAuth(); return loginDialog(phoneDialog); }
      toast(apiMsg(r));
      return;
    }
    modal('スマホで試す', `
      <p>スマホのカメラで読み取ると、24 時間だけ遊べる部屋が開きます(${esc(new Date(r.preview.expiresAt).toLocaleString())} まで)。</p>
      <div class="qr">${r.qrSvg}</div>
      <p style="word-break:break-all"><code>${esc(r.preview.url)}</code></p>
      <p class="muted">友達にも URL を送れば一緒に試せます。知らない人に URL を教えないでください。</p>`, [{ label: '閉じる', primary: true }]);
  }

  async function submitDialog() {
    await saveIfDirty();
    if (!state.auth.loggedIn) return loginDialog(submitDialog);
    const c = await runCheck();
    const rules = await unwrap(S.rulesText());
    const body = modal('提出', `
      <div class="rules" id="submit-rules">${esc(rules)}</div>
      <div class="check-row"><input type="checkbox" id="submit-agree"><label for="submit-agree" style="margin:0;color:var(--text)">投稿ルールを読み、同意します</label></div>
      <label for="submit-id">ゲーム ID</label><input id="submit-id" type="text" maxlength="40" value="${esc(c.gameId || (state.project ? state.project.name : ''))}">
      <p id="submit-msg" class="${c.canSubmit ? 'muted' : 'ng-text'}">${c.canSubmit ? '提出前チェック: 問題なし' : '提出前チェックに問題があるため提出できません(右の「チェック」を見てください)'}</p>`, [
      { label: 'キャンセル' },
      { label: '提出する', primary: true, id: 'submit-go', onClick: async () => {
        const r = await unwrap(S.submit({ gameId: body.querySelector('#submit-id').value.trim(), agree: body.querySelector('#submit-agree').checked }));
        if (!r.ok) {
          if (r.error === 'check_failed') renderCheck(r.check);
          body.querySelector('#submit-msg').textContent = apiMsg(r) + ((r.reasons || []).length ? ': ' + r.reasons.map((x) => x.message).join(' / ') : '');
          body.querySelector('#submit-msg').className = 'ng-text';
          return false;
        }
        toast(`提出しました: ${r.submission.gameId} v${r.submission.version}(審査中)`);
        return true;
      } },
    ]);
    const go = $('#submit-go');
    const agree = body.querySelector('#submit-agree');
    const sync = () => { go.disabled = !(agree.checked && c.canSubmit); };
    agree.addEventListener('change', sync);
    sync();
  }

  async function aiExport() {
    await saveIfDirty();
    const r = await unwrap(S.exportForAi());
    toast(`クリップボードにコピーしました(${Math.round(r.bytes / 1024)}KB、${r.included.length} ファイル${r.skipped.length ? `、${r.skipped.length} 件は大きすぎて省略` : ''})`);
    state.lastAiExport = r;
  }

  // ---------- wiring ----------
  const guardClick = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message); } };
  $('#btn-new').addEventListener('click', guardClick(newProjectDialog));
  $('#btn-open').addEventListener('click', guardClick(async () => { const p = await unwrap(S.openDialog()); if (p) await loadProject(p); }));
  $('#btn-save').addEventListener('click', guardClick(saveCurrent));
  $('#btn-newfile').addEventListener('click', guardClick(newFileDialog));
  $('#btn-delfile').addEventListener('click', guardClick(deleteFileDialog));
  $('#btn-renfile').addEventListener('click', guardClick(renameFileDialog));
  $('#btn-preview').addEventListener('click', guardClick(startPreview));
  $('#btn-phone').addEventListener('click', guardClick(phoneDialog));
  $('#btn-check').addEventListener('click', guardClick(runCheck));
  $('#btn-submit').addEventListener('click', guardClick(submitDialog));
  $('#btn-ai').addEventListener('click', guardClick(aiExport));
  $('#btn-login').addEventListener('click', guardClick(async () => {
    if (state.auth.loggedIn) { await unwrap(S.logout()); await refreshAuth(); toast('ログアウトしました'); } else loginDialog();
  }));
  document.querySelectorAll('#panel-tabs button').forEach((b) => b.addEventListener('click', () => showPanel(b.dataset.panel)));
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveCurrent().catch((err) => toast(err.message)); }
    if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
  });

  // ---------- auto update (packaged app; events come from electron-updater in main) ----------
  function renderUpdate(u) {
    state.update = u;
    const bar = $('#update-bar');
    if (!u || (u.state !== 'downloading' && u.state !== 'ready')) { bar.hidden = true; return; }
    bar.hidden = false;
    $('#update-text').textContent = u.state === 'ready'
      ? `新しい版 ${u.version} の準備ができました。再起動すると更新されます(閉じたときにも更新されます)。`
      : `新しい版 ${u.version} をダウンロードしています…${u.percent ? ` ${u.percent}%` : ''}`;
    $('#btn-update').hidden = u.state !== 'ready';
  }
  S.onUpdateStatus(renderUpdate);
  $('#btn-update').addEventListener('click', guardClick(async () => {
    await saveIfDirty();
    await unwrap(S.installUpdate());
  }));

  // Exposed for tests: open a project / start things without native dialogs.
  state.api = { loadProject, openFile, saveCurrent, startPreview, runCheck, refreshTree, unwrap };

  (async function init() {
    state.info = await unwrap(S.info());
    let dts = '';
    try { dts = await unwrap(S.sdkTypes()); } catch {}
    await initEditor(dts);
    document.body.dataset.ready = '1';
    S.updateStatus().then((r) => r && r.ok && renderUpdate(r.value)).catch(() => {});
    refreshAuth();
    if (state.info.project) {
      try { await loadProject({ ...state.info.project, tree: await unwrap(S.tree()) }); } catch (e) { toast(e.message); }
    }
  })().catch((e) => toast(e.message));
})();
