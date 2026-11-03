Dev.navInit();
document.getElementById('reg').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const email = document.getElementById('reg-email').value;
  const name = document.getElementById('reg-name').value;
  const btn = ev.target.querySelector('button');
  btn.disabled = true;
  const r = await Dev.api('POST', '/api/auth/register', { email, name });
  btn.disabled = false;
  if (r.ok) {
    Dev.show('#reg-msg', 'メールを送りました。届いたリンクを開いてください(届かないときは迷惑メールも確認)', true);
    sessionStorage.setItem('loginEmail', email);
  } else Dev.show('#reg-msg', Dev.msg(r), false);
});
