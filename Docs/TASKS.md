# TASKS(セッションの範囲外に気づいた残タスク)
- 管理画面: デバッグ部屋の一覧と手動削除(今は誰もいない状態が 1 時間続くと自動削除のみ)。
- 掲載の取り消し(backups から戻す)ボタン。今は手作業。
- dev のアクセスログ(秘密情報を含めない形)を `Logs/` にローテーション付きで。
- `studio/` に中身の無いフォルダ `-Force` `cd` `studio` がある(セッション1 の mkdir の失敗の跡。git には入っていない)。`rmdir` が禁止なので人が消す。
- 本番の `tools/smoke.js` を ID 分離後の形に直す(PORTAL_PATCH §7)。本番に入れるときに。
- Studio のアプリアイコン(`studio/build/icon.ico`)。今は Electron の既定アイコン。
- Studio: ファイルの名前変更の UI(削除は 🗑 ボタンで済み)。
- Studio: 自動アップデートの「更新があります」表示(今は electron-updater の OS 通知だけ)。
