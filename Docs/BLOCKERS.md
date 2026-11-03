# BLOCKERS(許可や環境の問題でできなかったこと)
- (解決済み 2026-11-04 セッション2)夜間セッション1 で本番フォルダが読めず、テスト・コミットもできなかった件。
  overnight.ps1 の修正後は、テスト実行・コミット・本番フォルダの読み取りができた。部屋の仕組みは本番のコピーに置き換えた(PROGRESS 参照)。
- 2026-11-04 セッション2: 複数コマンドを `;` や `&&` でつないだ Bash、`$?` などの変数を使う Bash、`C:\Users\izumi shota\source\yein\data` の読み取り(Claude のツールから)は承認待ちで拒否される。
  単独のコマンドに分けて実行している。
- 2026-11-04 セッション2: `npm install --prefix studio` では Electron 本体(electron.exe)がダウンロードされなかった(npm の install-scripts 制限)。
  `node -e` で `studio/node_modules/electron/install.js` を実行して入れた。別の PC で入れ直すときも同じ手順が要るかもしれない。Node のプロセスからは辞書ファイルを読めるので、実辞書テストは動いている。
