# TASKS(セッションの範囲外に気づいた残タスク)
- `studio/` に中身の無いフォルダ `-Force` `cd` `studio` がある(セッション1 の mkdir の失敗の跡。git には入っていない)。`rmdir` が禁止なので人が消す。
- 本番の `tools/smoke.js` を ID 分離後の形に直す(PORTAL_PATCH §7)。本番に入れるときに。
- Studio のアプリアイコンは仮(`Tools/make-icon.mjs` の図形)。本物のデザインに差し替えるなら `studio/build/icon.ico` を置き換える(人)。
