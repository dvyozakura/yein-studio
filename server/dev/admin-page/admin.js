(function () {
  const $ = (s) => document.querySelector(s);
  let current = null;
  const TEXT_RE = /\.(html|js|css|json|svg|txt|md)$/i;

  document.querySelectorAll('[data-tab]').forEach((a) => a.addEventListener('click', (ev) => {
    ev.preventDefault();
    const tab = a.dataset.tab;
    $('#tab-subs').hidden = tab !== 'subs';
    $('#tab-audit').hidden = tab !== 'audit';
    $('#tab-rooms').hidden = tab !== 'rooms';
    if (tab === 'audit') loadAudit();
    if (tab === 'rooms') loadRooms();
  }));

  async function loadList() {
    const st = $('#filter').value;
    const r = await Dev.api('GET', '/api/admin/submissions' + (st ? `?status=${encodeURIComponent(st)}` : ''));
    const tb = $('#subs');
    tb.innerHTML = '';
    if (!r.ok) { tb.innerHTML = `<tr><td colspan="5">${Dev.esc(Dev.msg(r))}</td></tr>`; return; }
    for (const s of r.submissions) {
      const tr = document.createElement('tr');
      tr.style.cursor = 'pointer';
      tr.innerHTML = `<td>${Dev.fmtDate(s.updatedAt)}</td><td><strong>${Dev.esc(s.name)}</strong><br><code>${Dev.esc(s.gameId)}</code></td>
        <td>${Dev.esc(s.author.name)}<br><span class="muted">${Dev.esc(s.author.email)}</span></td>
        <td>v${s.latestVersion ?? '-'} (${s.versionCount})</td>
        <td><span class="badge ${Dev.esc(s.status)}">${Dev.esc(Dev.STATUS_LABEL[s.status] || s.status)}</span></td>`;
      tr.addEventListener('click', () => openDetail(s.id));
      tb.append(tr);
    }
    if (!r.submissions.length) tb.innerHTML = '<tr><td colspan="5" class="muted">投稿はありません</td></tr>';
  }

  async function openDetail(id) {
    const r = await Dev.api('GET', `/api/admin/submissions/${id}`);
    if (!r.ok) return;
    current = r.submission;
    location.hash = `s=${id}`;
    $('#detail').hidden = false;
    $('#room').hidden = true;
    $('#d-title').textContent = `${current.name} (${current.gameId})`;
    $('#d-meta').textContent = `作者: ${current.author.name} <${current.author.email}> ・ 投稿 ${Dev.fmtDate(current.createdAt)}`;
    $('#d-status').value = current.status;
    $('#d-note').value = current.note || '';
    $('#d-msg').textContent = '';
    const box = $('#versions');
    box.innerHTML = '';
    for (const v of r.versions) {
      const card = document.createElement('div');
      card.className = 'card';
      const errs = (v.check.errors || []).map((e) => `<li class="msg ng">${Dev.esc(e.message)} ${e.path ? `<code>${Dev.esc(e.path)}</code>` : ''}</li>`).join('');
      const warns = (v.check.warnings || []).map((e) => `<li>${Dev.esc(e.message)} ${e.path ? `<code>${Dev.esc(e.path)}</code>` : ''}</li>`).join('');
      card.innerHTML = `
        <h2>v${v.version} ${v.deleted ? '<span class="badge rejected">削除済み</span>' : ''}</h2>
        <p class="muted">${Dev.fmtDate(v.createdAt)} ・ zip ${Dev.fmtSize(v.zipSize)} ・ 展開後 ${Dev.fmtSize(v.unpackedSize)} ・ ${v.fileCount} ファイル</p>
        <div class="row actions"></div>
        <h3>チェック結果</h3>
        ${errs || warns ? `<ul class="list">${errs}${warns}</ul>` : '<p class="msg ok">問題なし</p>'}
        <h3>game.json</h3><pre>${Dev.esc(JSON.stringify(v.game, null, 2))}</pre>
        <details><summary>ファイル一覧 (${v.files.length})</summary>
          <div class="table-wrap"><table><tbody>${v.files.map((f) => `<tr><td>${TEXT_RE.test(f.path) && !v.deleted
            ? `<button type="button" class="link view-file" data-path="${Dev.esc(f.path)}"><code>${Dev.esc(f.path)}</code></button>`
            : `<code>${Dev.esc(f.path)}</code>`}</td><td>${Dev.fmtSize(f.size)}</td></tr>`).join('')}</tbody></table></div>
          <div class="file-view" hidden><h3 class="file-view-name"></h3><p class="muted file-view-note"></p><pre class="file-view-text"></pre></div>
        </details>`;
      card.querySelectorAll('.view-file').forEach((b) => b.addEventListener('click', () => viewFile(card, v, b.dataset.path)));
      if (!v.deleted) {
        const room = document.createElement('button');
        room.textContent = 'デバッグ部屋を作る';
        room.addEventListener('click', () => makeRoom(v));
        const pub = document.createElement('button');
        pub.className = 'secondary';
        pub.textContent = 'この版を掲載する';
        pub.addEventListener('click', () => publish(v));
        card.querySelector('.actions').append(room, pub);
      }
      box.append(card);
    }
    loadBackups(current.gameId);
  }

  // 掲載の取り消し: restore a copy from backups/ or take the game out of the games folder.
  async function loadBackups(gameId) {
    const r = await Dev.api('GET', `/api/admin/games/${encodeURIComponent(gameId)}/backups`);
    const box = $('#undo');
    if (!r.ok || !r.enabled) { box.hidden = true; return; }
    box.hidden = !(r.published || r.backups.length);
    $('#undo-state').textContent = r.published ? `${gameId} は今 yein の games フォルダにあります。` : `${gameId} は今 yein の games フォルダにありません。`;
    $('#unpublish').hidden = !r.published;
    const tb = $('#backups');
    tb.innerHTML = r.backups.length ? '' : '<tr><td colspan="3" class="muted">退避した版はありません</td></tr>';
    for (const b of r.backups) {
      const tr = document.createElement('tr');
      tr.dataset.backup = b.name;
      tr.innerHTML = `<td>${Dev.esc(b.at)}</td><td>${Dev.esc(b.gameName)} <code>${Dev.esc(b.name)}</code></td><td></td>`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'secondary restore';
      btn.textContent = 'この版に戻す';
      btn.addEventListener('click', async () => {
        if (!confirm(`${gameId} を ${b.at} に退避した版に戻します。\n今の版は backups に退避します。\nよろしいですか?`)) return;
        const x = await Dev.api('POST', `/api/admin/games/${encodeURIComponent(gameId)}/restore`, { confirm: true, backup: b.name });
        if (x.ok) Dev.show('#undo-msg', `戻しました${x.backup ? `(今までの版は ${x.backup} に退避)` : ''}`, true);
        else Dev.show('#undo-msg', Dev.msg(x) + ((x.reasons || []).length ? ': ' + x.reasons.map((e) => e.message).join(' / ') : ''), false);
        loadBackups(gameId);
      });
      tr.lastElementChild.append(btn);
      tb.append(tr);
    }
  }
  $('#unpublish').addEventListener('click', async () => {
    const gameId = current.gameId;
    if (!confirm(`${gameId} を yein の games フォルダから外します(backups に退避します)。\nよろしいですか?`)) return;
    const x = await Dev.api('POST', `/api/admin/games/${encodeURIComponent(gameId)}/unpublish`, { confirm: true });
    Dev.show('#undo-msg', x.ok ? `外しました(${x.backup} に退避)。必要なら状態も変えてください` : Dev.msg(x), x.ok);
    loadBackups(gameId);
  });

  // Shown as plain text only (textContent): the submission's code never runs on dev.yein.jp.
  async function viewFile(card, v, p) {
    const r = await Dev.api('GET', `/api/admin/versions/${v.id}/file?path=${encodeURIComponent(p)}`);
    const box = card.querySelector('.file-view');
    box.hidden = false;
    card.querySelector('.file-view-name').textContent = p;
    card.querySelector('.file-view-note').textContent = r.ok ? `${Dev.fmtSize(r.size)}${r.truncated ? '(長いので先頭 512KB だけ表示)' : ''}` : Dev.msg(r);
    card.querySelector('.file-view-text').textContent = r.ok ? r.text : '';
  }

  async function makeRoom(v) {
    const r = await Dev.api('POST', `/api/admin/versions/${v.id}/debug-room`, {});
    if (!r.ok) { Dev.show('#d-msg', Dev.msg(r), false); return; }
    $('#room').hidden = false;
    $('#room-code').textContent = r.code;
    $('#room-url').textContent = r.url;
    $('#room-url').href = r.url;
    $('#room-qr').innerHTML = r.qrSvg; // server-generated SVG (no user input inside)
    $('#room').scrollIntoView({ behavior: 'smooth' });
  }

  async function publish(v) {
    const ok = confirm(`${current.gameId} v${v.version} を yein.jp の games フォルダにコピーして掲載します。\n既に同じ ID があれば backups に退避します。\nよろしいですか?`);
    if (!ok) return;
    const r = await Dev.api('POST', `/api/admin/versions/${v.id}/publish`, { confirm: true });
    if (r.ok) {
      await openDetail(current.id); // (clears #d-msg, so show the result after)
      Dev.show('#d-msg', `掲載しました: ${r.target}${r.backup ? `(旧版を ${r.backup} に退避)` : ''}`, true);
      loadList();
    } else {
      Dev.show('#d-msg', `掲載できませんでした: ${Dev.msg(r)} ${(r.reasons || []).map((e) => e.message + (e.path ? `(${e.path})` : '')).join(' / ')}`, false);
    }
  }

  $('#status-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!current) return;
    const r = await Dev.api('POST', `/api/admin/submissions/${current.id}/status`, { status: $('#d-status').value, note: $('#d-note').value });
    Dev.show('#d-msg', r.ok ? '保存しました' : Dev.msg(r), r.ok);
    loadList();
  });

  async function loadAudit() {
    const r = await Dev.api('GET', '/api/admin/audit?limit=300');
    const tb = $('#audit');
    tb.innerHTML = '';
    for (const l of r.log || []) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${Dev.fmtDate(l.at)}</td><td>${Dev.esc(l.actor)}</td><td>${Dev.esc(l.action)}</td><td>${Dev.esc(l.target)}</td><td><code>${Dev.esc(l.detail)}</code></td>`;
      tb.append(tr);
    }
  }

  async function loadRooms() {
    const r = await Dev.api('GET', '/api/admin/rooms');
    const tb = $('#rooms');
    tb.innerHTML = '';
    if (!r.ok) { Dev.show('#rooms-msg', Dev.msg(r), false); return; }
    if (!r.rooms.length) tb.innerHTML = '<tr><td colspan="6" class="muted">デバッグ部屋はありません</td></tr>';
    for (const x of r.rooms) {
      const tr = document.createElement('tr');
      tr.dataset.code = x.code;
      tr.innerHTML = `<td><a href="${Dev.esc(x.url)}" target="_blank" rel="noopener"><strong>${Dev.esc(x.code)}</strong></a></td>
        <td>${Dev.esc(x.name)}${x.gameId ? ` <span class="muted">${Dev.esc(x.gameId)} v${Dev.esc(x.version)}</span>` : ''}</td>
        <td>${x.online} / ${x.players}</td><td>${x.phase === 'playing' ? 'プレイ中' : 'ロビー'}</td><td>${Dev.fmtDate(x.createdAt)}</td><td></td>`;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'danger close-room';
      b.textContent = '閉じる';
      b.addEventListener('click', async () => {
        if (!confirm(`部屋 ${x.code} を閉じます。中にいる人(${x.online} 人)は部屋から出されます。よろしいですか?`)) return;
        const c = await Dev.api('POST', `/api/admin/rooms/${encodeURIComponent(x.code)}/close`, {});
        Dev.show('#rooms-msg', c.ok ? `部屋 ${x.code} を閉じました` : Dev.msg(c), c.ok);
        loadRooms();
      });
      tr.lastElementChild.append(b);
      tb.append(tr);
    }
  }
  $('#rooms-reload').addEventListener('click', loadRooms);

  $('#filter').addEventListener('change', loadList);
  $('#reload').addEventListener('click', loadList);
  loadList();
  const m = location.hash.match(/s=(\d+)/);
  if (m) openDetail(Number(m[1]));
})();
