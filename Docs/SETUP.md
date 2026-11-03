# SETUP: 人がやる手順(dev.yein.jp / play-dev.yein.jp)

## 1. 最初に一度だけ
1. Node 24 以上(`node -v`)。サーバーは依存パッケージなし(`npm install` 不要)。
2. 動作確認(どれもランダムポート・一時フォルダで動き、本物のデータやポートには触りません):
   ```
   node Tools/lint.mjs
   node Tools/test.mjs
   node Tools/smoke.mjs
   node Tools/check-ports.mjs
   node Tools/e2e.mjs        (Chromium が無ければ skip。入れるなら: cd studio && npx playwright install chromium)
   ```
3. `.env.example` を `.env` にコピーして埋める。
   | キー | 値 |
   |---|---|
   | `RESEND_API_KEY` | Resend の API キー(mail.yein.jp をドメイン認証しておく)。`DEV_MAIL=1` の間は空でよい |
   | `MAIL_FROM` | 例 `yein dev <noreply@mail.yein.jp>` |
   | `APP_URL` | `https://dev.yein.jp` |
   | `PLAY_URL` | `https://play-dev.yein.jp` |
   | `ADMIN_EMAIL` | 管理者のメールアドレス(このアドレスでログインした人だけが管理者) |
   | `DEV_MAIL` | 最初は `1`(メールを送らず `Logs/mail.log` に書く)。本番運用で `0` |
   | `YEIN_GAMES_DIR` | 掲載先。`C:\Users\izumi shota\Documents\yein\games`。**空なら掲載ボタンは拒否される** |
   | `YOZAKURA_DICT` | 夜桜の辞書(無ければ辞書 API は `{ok:false}`) |
   | `DATA_DIR` | `data`(DB)。`submissions/ previews/ backups/` はその隣にできる |
   `PORT_DEV` / `PORT_PLAY` は start.bat が 1001 / 1002 に固定します。

## 2. Cloudflare Tunnel
既存のトンネル設定(`config.yml`)に 2 つ追加:
```yaml
ingress:
  - hostname: dev.yein.jp
    service: http://127.0.0.1:1001
  - hostname: play-dev.yein.jp
    service: http://127.0.0.1:1002
  # ...既存の yein.jp の行...
```
`cloudflared tunnel route dns <トンネル名> play-dev.yein.jp` で DNS を追加(dev.yein.jp も未設定なら同様)。
- **play-dev は必ず別のホスト名**にする(dev の Cookie をゲームに渡さないため)。
- サーバーは `CF-Connecting-IP` を信頼して回数制限に使います(127.0.0.1 から来たリクエストのときだけ)。

## 3. 起動
`start.bat` をダブルクリック(`.env` を読んで 1001/1002 で起動、Ctrl+C で停止)。
`https://dev.yein.jp/health` と `https://play-dev.yein.jp/health` が `{"ok":true}` を返せば OK。

## 4. 初回ログイン = 管理者になる
1. `https://dev.yein.jp/` で `ADMIN_EMAIL` のアドレスと表示名を入れて登録。
2. `DEV_MAIL=1` の間は `Logs/mail.log` の最後の行にリンクとコードが出る(リンクを開いて「ログインする」)。
3. ヘッダーに「管理」が出れば管理者。管理画面は `https://dev.yein.jp/admin/`。
4. メールを実際に送るには `.env` を `DEV_MAIL=0` + `RESEND_API_KEY` にして start.bat を再起動。

## 5. 投稿 → 確認 → 掲載の流れ
1. 作者が `submit.html`(またはStudio)から zip を投稿 → 管理者にメール通知(DEV_MAIL=1 なら mail.log)。
2. 管理画面で投稿を開く → ファイル一覧・game.json・チェック結果(警告: 外部 URL・SDK 未使用など)を確認。
3. 「デバッグ部屋を作る」→ 部屋コード + QR。友達はアカウント無しで `https://play-dev.yein.jp/r/<コード>` から参加。最初に入った人がホスト。
4. 状態を「デバッグ中」「見送り」などに変更(メモは作者にも見える)。
5. 良ければ「この版を掲載する」→ 確認ダイアログ → サーバーが**もう一度チェック**してから `YEIN_GAMES_DIR\<id>\` にコピー。
   同じ ID が既にあれば `backups\<id>-<yyyyMMdd-HHmmss>\` に退避。本番 yein は 2 秒でゲーム一覧に反映。
   - 投稿ゲームは `server.mjs` を持てません。共通API(辞書・乱数・部屋 KV)を使うゲームを本番で動かすには、
     本番に `Docs/PORTAL_PATCH.md` の変更が必要です(まだ適用していません)。
6. すべての操作は管理画面の「操作ログ」に残ります。

## 6. Studio の配布
`releases/` に `latest.json` とインストーラー(.exe)を置くと `/download` に出ます(手順は夜間セッション2 で `Docs/RELEASE.md` に書く予定)。
```json
{ "version": "0.1.0", "file": "yein-Studio-Setup-0.1.0.exe", "sha512": "<base64>", "date": "2026-11-04", "notes": ["最初の版"] }
```
`/download/update/latest.yml` は `releases/latest.yml` があればそれを、無ければ `latest.json` から作って返します。

## 7. 上限(暫定。Docs/DECISIONS.md)
- 投稿: 1 日 20 件 / 保存 300MB / zip 10MB / 展開後 50MB・500 ファイル・1 ファイル 10MB
- 一時公開: 作者ごと同時 3 件、24 時間で自動削除
- ログイン: メール 5 回/時、IP 20 回/時、コード 5 回失敗で無効、リンク・コードは 15 分・1 回限り
- 部屋: 200 部屋、1 部屋 16 人、1 接続 60 メッセージ/秒、state 256KB、1 メッセージ 300KB
