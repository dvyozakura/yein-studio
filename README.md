# yein-dev

dev.yein.jp(ゲーム投稿サイト)と yein Studio(ゲーム制作アプリ)。
仕様と作業ルールは CLAUDE.md、夜間の指示書は Docs/NEXT_SESSION.md。

夜間の自動開発: `powershell -ExecutionPolicy Bypass -File .\overnight.ps1 -Hours 8`
本番起動(人が行う): `start.bat`(.env を読んで 1001/1002 で起動)
