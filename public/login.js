(function () {
  const emailEl = document.getElementById('email');
  emailEl.value = sessionStorage.getItem('loginEmail') || '';
  const m = location.hash.match(/[#&]t=([A-Za-z0-9_-]{20,200})/);
  if (m) {
    const token = m[1];
    history.replaceState(null, '', location.pathname); // drop the token from the address bar
    document.getElementById('form-box').hidden = true;
    document.getElementById('link-box').hidden = false;
    document.getElementById('link-btn').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      const r = await Dev.api('POST', '/api/auth/link', { token });
      if (r.ok) { location.href = '/me.html'; return; }
      Dev.show('#link-msg', Dev.msg(r), false);
      document.getElementById('form-box').hidden = false;
    });
  }
  document.getElementById('send').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const r = await Dev.api('POST', '/api/auth/login', { email: emailEl.value });
    if (r.ok) {
      sessionStorage.setItem('loginEmail', emailEl.value);
      Dev.show('#send-msg', '登録されているアドレスなら、メールを送りました', true);
    } else Dev.show('#send-msg', Dev.msg(r), false);
  });
  document.getElementById('code-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const r = await Dev.api('POST', '/api/auth/code', { email: emailEl.value, code: document.getElementById('code').value });
    if (r.ok) location.href = '/me.html';
    else Dev.show('#code-msg', emailEl.value ? Dev.msg(r) : 'メールアドレスも入力してください', false);
  });
})();
