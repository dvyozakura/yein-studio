(async function () {
  const user = await Dev.navInit();
  if (!user) { document.getElementById('need-login').hidden = false; return; }
  document.getElementById('info').hidden = false;
  document.getElementById('me-name').textContent = user.name;
  document.getElementById('me-email').textContent = user.email;
  document.getElementById('me-admin').hidden = !user.isAdmin;

  async function loadTokens() {
    const r = await Dev.api('GET', '/api/tokens');
    if (!r.ok) return;
    document.getElementById('tokens-box').hidden = false;
    const tb = document.getElementById('tokens');
    tb.innerHTML = '';
    for (const t of r.tokens) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${Dev.esc(t.name)}</td><td>${Dev.fmtDate(t.createdAt)}</td><td>${t.lastUsedAt ? Dev.fmtDate(t.lastUsedAt) : '-'}</td><td></td>`;
      const b = document.createElement('button');
      b.className = 'secondary';
      b.textContent = t.revokedAt ? '削除' : '失効';
      b.addEventListener('click', async () => {
        await Dev.api(t.revokedAt ? 'DELETE' : 'POST', t.revokedAt ? `/api/tokens/${t.id}` : `/api/tokens/${t.id}/revoke`, t.revokedAt ? undefined : {});
        loadTokens();
      });
      if (t.revokedAt) tr.children[0].append(' (失効済み)');
      tr.lastChild.append(b);
      tb.append(tr);
    }
  }
  loadTokens();
})();
