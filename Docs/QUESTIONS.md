# QUESTIONS(人に聞きたいこと。止まらずに進める)
返事は Docs/ANSWERS.md に「Q番号: 答え」で書いてください。次の呼び出しで反映します。

- **Q1. 本番 yein に PORTAL_PATCH(公開 ID + 秘密トークン)を入れますか?**
  本番は今、部屋の一覧に出ている他人の playerId を名乗るとその人になれます。`Docs/PORTAL_PATCH.md` に差分と手順。
  入れるなら、本番の `tools/smoke.js` を ID 分離後の形に直した版も用意します(本番には書き込まず、yein-dev に置く)。
- **Q2. 本番の seed がロビーで待っていた人に届かない件(PORTAL_PATCH §1.3)も直しますか?**(Q1 と一緒に入れるかどうか)
- **Q3. play-dev のゲーム iframe は仕様どおり `sandbox="allow-scripts"` だけです。`alert` / `confirm` を使うゲームは play-dev では動きません(本番は allow-modals 付き)。**
  (a) このまま(投稿ルールで「alert/confirm は使えない」とする。提出前チェックで警告を出す)
  (b) play-dev も `allow-modals` を足す
  何も指定がなければ (a) で、提出前チェックに警告を足します。
- **Q4. Studio の仮アイコン(`studio/build/icon.png`)でよいですか?** 本物を作るなら `studio/build/icon.ico` を差し替えてください。
- **Q5. 投稿の上限値(1 日 20 件・300MB・一時公開 3 件・ログイン回数制限)は DECISIONS.md の暫定値のままでよいですか?**
