# TASKS(セッションの範囲外に気づいた残タスク)
- 本番フォルダの読み取り許可をもらったら: 本番 `server.js` / `room.html` / `yein-sdk.js` と自作版を突き合わせ、PORTAL_PATCH.md を行単位の差分に書き直す(BLOCKERS)。
- 夜桜の `dictionary.sqlite` で `tests/common.test.mjs` の実辞書テストを走らせ、列の自動判定が合っているか確認。合わなければ `createDictionary(path, {table, wordCol, readingCol, difficultyCol})` で明示。
- 管理画面: 版のファイルの中身(テキスト)をその場で見るビューア(今はファイル一覧と game.json だけ)。
- 管理画面: デバッグ部屋の一覧と手動削除(今は誰もいない状態が 1 時間続くと自動削除のみ)。
- 掲載の取り消し(backups から戻す)ボタン。今は手作業。
- dev のアクセスログ(秘密情報を含めない形)を `Logs/` にローテーション付きで。
