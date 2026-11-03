(async function () {
  const user = await Dev.navInit();
  if (!user) { document.getElementById('need-login').hidden = false; return; }
  const list = document.getElementById('list');

  async function load() {
    const r = await Dev.api('GET', '/api/submissions/mine');
    if (!r.ok) { Dev.show('#msg', Dev.msg(r), false); return; }
    const u = r.usage;
    document.getElementById('usage').textContent =
      `保存容量 ${Dev.fmtSize(u.used)} / ${Dev.fmtSize(u.limit)} ・ 24 時間の投稿 ${u.today} / ${u.dailyLimit}` +
      (u.used > u.limit * 0.8 ? '(容量が残り少ないので、古い版を削除してください)' : '');
    list.innerHTML = '';
    if (!r.submissions.length) list.innerHTML = '<p class="muted">まだ投稿がありません。<a href="/submit.html">投稿する</a></p>';
    for (const s of r.submissions) {
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = `
        <div class="row"><strong>${Dev.esc(s.name || s.gameId)}</strong> <code>${Dev.esc(s.gameId)}</code>
          <span class="badge ${Dev.esc(s.status)}">${Dev.esc(Dev.STATUS_LABEL[s.status] || s.status)}</span></div>
        ${s.note ? `<p class="muted">管理者メモ: ${Dev.esc(s.note)}</p>` : ''}
        <div class="table-wrap"><table><thead><tr><th>版</th><th>日時</th><th>サイズ</th><th>注意</th><th></th></tr></thead><tbody></tbody></table></div>
        <div class="row" style="margin-top:8px"></div>`;
      const tb = card.querySelector('tbody');
      for (const v of s.versions) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>v${v.version}</td><td>${Dev.fmtDate(v.createdAt)}</td><td>${Dev.fmtSize(v.unpackedSize)}</td><td>${v.warnings.length ? Dev.esc(v.warnings.map((w) => w.message).join(' / ')) : '-'}</td><td></td>`;
        const del = document.createElement('button');
        del.className = 'secondary';
        del.textContent = '削除';
        del.addEventListener('click', async () => {
          if (!confirm(`v${v.version} を削除しますか?(元に戻せません)`)) return;
          const d = await Dev.api('DELETE', `/api/submissions/${s.id}/versions/${v.version}`);
          if (!d.ok) Dev.show('#msg', Dev.msg(d), false);
          load();
        });
        tr.lastChild.append(del);
        tb.append(tr);
      }
      if (s.status !== 'withdrawn') {
        const wd = document.createElement('button');
        wd.className = 'danger';
        wd.textContent = '取り下げる';
        wd.addEventListener('click', async () => {
          if (!confirm('このゲームを取り下げますか?(掲載済みのときは管理者が yein.jp から外します)')) return;
          const d = await Dev.api('POST', `/api/submissions/${s.id}/withdraw`, {});
          if (!d.ok) Dev.show('#msg', Dev.msg(d), false);
          load();
        });
        card.querySelector('.row:last-child').append(wd);
      }
      list.append(card);
    }
  }
  load();
})();
