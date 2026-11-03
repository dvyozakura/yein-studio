# BLOCKERS(許可や環境の問題でできなかったこと)
- 2026-11-03 夜間セッション1: 本番フォルダ `C:\Users\izumi shota\Documents\yein\` を読む許可が無かった(Read / cat / node -e すべて「作業ディレクトリ外」で拒否)。
  そのため `server.js` / `room.html` / `yein-sdk.js` / `wsmini.js` / `game-base.css` / `games/yozakura/server.mjs` を**コピーできず**、
  yein-game スキル(SKILL.md 相当、SDK の API 表)を手がかりに**同じ API で自作**した。
  - 部屋のプロトコル(WS メッセージ形式)は本番と違う可能性が高い。PORTAL_PATCH.md は「本番に入れるなら差し替える範囲」で書いた。
  - 辞書 `dictionary.sqlite` のテーブル構造も見られないため、`shared/common-api.mjs` はテーブル/列を自動判定する実装にした(後述 DECISIONS)。
  - 人がやること: `.claude/settings.json` か起動時の追加ディレクトリで `..\yein` の読み取りを許可すれば、次回以降に本番と突き合わせられる。
- 2026-11-03 夜間セッション1: このセッションでは settings.json の allow にある `node Tools/test.mjs` / `node Tools/lint.mjs` / `node Tools/check-ports.mjs` /
  `node --test ...` / `node -e ...` / `npm test` が**すべて「承認が必要」で拒否**された(`node --version` と `git` は通る)。
  - そのためテストを**実行できないまま**コードとテストを書き、コミットしている。各項目で再試行し、通ったら PROGRESS に書く。
  - 人がやること: 朝に `node Tools/lint.mjs` → `node Tools/test.mjs` → `node Tools/smoke.mjs` → `node Tools/check-ports.mjs` を実行して結果を確認。
  - `git add` / `git commit` も「承認が必要」で拒否された(`git status` は通る)。**コミットできていない。** 朝に人が内容を確認してコミットしてください。
    非対話モード(`claude -p`)で allow ルールが効いていない可能性あり(`--permission-mode` や `--allowedTools` の指定を overnight.ps1 に足すと解決するかも。settings.json は変更していない)。
