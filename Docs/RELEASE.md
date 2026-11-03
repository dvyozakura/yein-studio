# yein Studio のリリース手順

インストーラーを作って `releases/` に置くと、dev.yein.jp の `/download`(人向け)と `/download/update/`(自動アップデート)から配信されます。
アップロード作業はありません(`releases/` はこの PC 上のフォルダで、dev サーバーがそのまま配信します)。

## 1. バージョンを上げる
`studio/package.json` の `"version"` を上げる(例: `0.1.0` → `0.2.0`)。
**上げないと自動アップデートが動きません**(electron-updater は今の版より新しいときだけ更新します。古い版には戻しません)。

## 2. ビルドして releases/ に置く(1 コマンド)
```
node Tools/release.mjs --notes "変更点1|変更点2"
```
やること:
1. `studio` で `npm run dist`(= `node scripts/sync.mjs` で共有コードを `studio/app-shared/` にコピー → `electron-builder --win nsis`)
2. `studio/dist/yein-Studio-Setup-<版>.exe`(と `.blockmap`)を `releases/` にコピー
3. `releases/latest.json` を更新(`version` / `file` / `sha512` / `date` / `notes`。前の版は `history` に移る → `/download` の「更新履歴」)
4. `releases/latest.yml` を更新(electron-updater 用。sha512 と size 入り)

オプション: `--no-build`(`studio/dist/` にある既存のビルドを使う)、`--out <フォルダ>`(`releases/` 以外に出す。試すとき用)。

ビルドだけしたいときは `npm run dist --prefix studio`(`studio/dist/` に `.exe` ができる)。

## 3. 確かめる
- `node Tools/e2e.mjs --studio` — `studio-packaged.e2e.mjs` が `studio/dist/win-unpacked` のパッケージ版を起動して、Monaco・プレビュー・チェックが動くことを確認する
- dev サーバーを起動中なら https://dev.yein.jp/download に新しい版が出る。`https://dev.yein.jp/download/update/latest.yml` の `version` が新しい版になっている

## 自動アップデートのしくみ
- Studio(インストール版)は起動時に `https://dev.yein.jp/download/update/latest.yml` を見て、新しい版があればダウンロードし、**sha512 が一致したときだけ**終了時にインストールします。
- 接続先は `https://dev.yein.jp/download/update/` に固定(`studio/main.mjs` の `UPDATE_URL` と `package.json` の `build.publish`。テストで https であることを確認)。
- 開発中(`npx electron .`)や `YEIN_STUDIO_NO_UPDATE=1` のときは確認しません。

## 注意
- **署名していません。** 初回は Windows の「WindowsによってPCが保護されました」が出ます(「詳細情報」→「実行」。`/download` に注意文あり)。
  インストーラーが Defender に止められたら、Defender の保護の履歴から許可する。
- `releases/*.exe` と `*.blockmap` は git に入りません(.gitignore)。`latest.json` / `latest.yml` は入れても入れなくてもよい。
- 古い版の `.exe` は `releases/` に残ります。容量が気になったら手で消してください(`latest.json` が指している版は消さない)。
