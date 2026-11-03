# TASKS(セッションの範囲外に気づいた残タスク)
- 管理画面: 版のファイルの中身(テキスト)をその場で見るビューア(今はファイル一覧と game.json だけ)。
- 管理画面: デバッグ部屋の一覧と手動削除(今は誰もいない状態が 1 時間続くと自動削除のみ)。
- 掲載の取り消し(backups から戻す)ボタン。今は手作業。
- dev のアクセスログ(秘密情報を含めない形)を `Logs/` にローテーション付きで。
- `studio/` に中身の無いフォルダ `-Force` `cd` `studio` がある(セッション1 の mkdir の失敗の跡。git には入っていない)。`rmdir` が禁止なので人が消す。
- 本番の `tools/smoke.js` を ID 分離後の形に直す(PORTAL_PATCH §7)。本番に入れるときに。
- Studio のアプリアイコン(`studio/build/icon.ico`)。今は Electron の既定アイコン。
- Studio: ファイルの削除・名前変更の UI(IPC の `file:delete` はあるが画面にボタンが無い)。
- Studio: 自動アップデートの「更新があります」表示(今は electron-updater の OS 通知だけ)。
