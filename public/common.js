// Shared helpers for dev.yein.jp pages (no build step).
(function () {
  async function api(method, path, body, headers = {}) {
    const opt = { method, headers: { ...headers }, credentials: 'same-origin' };
    if (body instanceof Blob || body instanceof ArrayBuffer) {
      opt.body = body;
    } else if (body !== undefined) {
      opt.body = JSON.stringify(body);
      opt.headers['Content-Type'] = 'application/json';
    }
    let res;
    try { res = await fetch(path, opt); } catch { return { ok: false, error: 'network' , status: 0 }; }
    let json = {};
    try { json = await res.json(); } catch {}
    json.status = res.status;
    return json;
  }
  const MESSAGES = {
    bad_email: 'メールアドレスの形が正しくありません',
    bad_name: '表示名は 1〜30 文字で入力してください',
    rate_limited: '回数が多すぎます。しばらく待ってからもう一度お試しください',
    invalid_code: 'コードが正しくないか、期限切れです。メールをもう一度送ってください',
    invalid_link: 'このリンクは使えません(期限切れ・使用済み)。もう一度ログインしてください',
    login_required: 'ログインしてください',
    forbidden: 'この操作はできません',
    bad_origin: '不正なリクエストです(ページを開き直してください)',
    network: '通信できませんでした',
    too_large: 'ファイルが大きすぎます(10MB まで)',
    must_agree: '投稿ルールへの同意が必要です',
    daily_limit: '今日の投稿数の上限(20)に達しました',
    storage_limit: '保存容量の上限(300MB)を超えます。古い版を削除してください',
    invalid_zip: 'zip の中身に問題があります',
    bad_game_id: 'ゲーム ID は英小文字・数字・ハイフンで 2〜40 文字です',
    preview_limit: '一時公開は同時に 3 件までです',
    not_found: '見つかりません',
  };
  function msg(r) {
    if (!r) return '';
    return MESSAGES[r.error] || r.error || 'エラーが発生しました';
  }
  function show(el, text, ok) {
    if (typeof el === 'string') el = document.querySelector(el);
    if (!el) return;
    el.textContent = text;
    el.className = 'msg ' + (ok ? 'ok' : 'ng');
  }
  async function me() {
    const r = await api('GET', '/api/me');
    return r.ok ? r.user : null;
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const STATUS_LABEL = { review: '審査中', debug: 'デバッグ中', published: '掲載', rejected: '見送り', withdrawn: '取り下げ' };
  function fmtDate(t) {
    const d = new Date(t);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function fmtSize(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  async function navInit() {
    const user = await me();
    document.querySelectorAll('[data-auth=in]').forEach((e) => { e.hidden = !user; });
    document.querySelectorAll('[data-auth=out]').forEach((e) => { e.hidden = !!user; });
    document.querySelectorAll('[data-auth=admin]').forEach((e) => { e.hidden = !(user && user.isAdmin); });
    const lo = document.getElementById('logout');
    if (lo) lo.addEventListener('click', async (ev) => {
      ev.preventDefault();
      await api('POST', '/api/auth/logout', {});
      location.href = '/';
    });
    return user;
  }
  window.Dev = { api, msg, show, me, esc, STATUS_LABEL, fmtDate, fmtSize, navInit };
})();
