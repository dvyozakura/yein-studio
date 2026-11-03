// play-public/ のうち、部屋ページとゲームに配る公開ファイル(本番 public/ のコピー + room.js)。
// ゲームの iframe(opaque origin)からも読むので、配るときは CORS を許可する。play-dev と Studio の内蔵サーバーで共有。
export const PUBLIC_FILES = new Set(['yein-sdk.js', 'game-base.css', 'room.js', 'app.js', 'style.css', 'icon.svg']);
