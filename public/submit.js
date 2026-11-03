(async function () {
  const user = await Dev.navInit();
  if (!user) { document.getElementById('need-login').hidden = false; return; }
  const form = document.getElementById('form');
  form.hidden = false;
  const agree = document.getElementById('agree');
  const file = document.getElementById('file');
  const send = document.getElementById('send');
  const update = () => { send.disabled = !(agree.checked && file.files.length); };
  agree.addEventListener('change', update);
  file.addEventListener('change', update);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const reasons = document.getElementById('reasons');
    reasons.innerHTML = '';
    const f = file.files[0];
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) { Dev.show('#msg', Dev.msg({ error: 'too_large' }), false); return; }
    send.disabled = true;
    Dev.show('#msg', '送信中…', true);
    const headers = { 'Content-Type': 'application/zip', 'X-Agree-Rules': agree.checked ? '1' : '0' };
    const id = document.getElementById('game-id').value.trim();
    if (id) headers['X-Game-Id'] = id;
    const r = await Dev.api('POST', '/api/submissions', f, headers);
    update();
    if (r.ok) {
      Dev.show('#msg', `投稿しました: ${r.submission.gameId} v${r.submission.version}(審査中)`, true);
      for (const w of r.warnings || []) {
        const li = document.createElement('li');
        li.textContent = `注意: ${w.message}${w.path ? `(${w.path})` : ''}`;
        reasons.append(li);
      }
      return;
    }
    Dev.show('#msg', Dev.msg(r), false);
    for (const e of r.reasons || []) {
      const li = document.createElement('li');
      li.textContent = `${e.message}${e.path ? `(${e.path})` : ''}`;
      reasons.append(li);
    }
  });
})();
