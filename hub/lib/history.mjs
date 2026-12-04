// リリース（v1.0.0 のような、投稿する版）と、バックアップ（「この時点に戻す」ための写し）。
// どちらも作者の PC の、プロジェクトの中の .yein フォルダに zip で置く。サーバーには預けない。
//   <project>/.yein/releases/v1.2.0.zip + index.json
//   <project>/.yein/backups/<日時>.zip   + index.json
// .yein はゲームの一部ではない（配らない・リリースに入れない・一覧に出さない）。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { zipFiles, unzip } from "./zip.mjs";
import { checkDir } from "./checks.mjs";

export const KEEP = { autoBackups: 20, manualBackups: 40, autoGapMs: 10 * 60 * 1000 };
const VER_RE = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
const BUMPS = ["major", "minor", "patch"];
const notShipped = (rel) => /\.yein\.json$/.test(rel); // Hub だけが使う下書き（遊び方ページのブロックなど）

export function createHistory({ projects }) {
  const metaDir = (id, kind) => path.join(projects.dirOf(id), ".yein", kind);
  const readIndex = (id, kind) => { try { const j = JSON.parse(fs.readFileSync(path.join(metaDir(id, kind), "index.json"), "utf8")); return Array.isArray(j) ? j : []; } catch { return []; } };
  const writeIndex = (id, kind, list) => { fs.mkdirSync(metaDir(id, kind), { recursive: true }); const f = path.join(metaDir(id, kind), "index.json"); fs.writeFileSync(f + "~", JSON.stringify(list, null, 2) + "\n"); fs.renameSync(f + "~", f); };
  const filesOf = (id) => projects.files(id).filter((f) => !f.dir);
  const readAll = (id, files) => files.map((f) => ({ name: f.path, data: fs.readFileSync(path.join(projects.dirOf(id), ...f.path.split("/"))), mtime: f.mtime }));
  const signature = (files) => crypto.createHash("sha1").update(files.map((f) => `${f.path}\n${f.size}\n${Math.round(f.mtime)}`).join("\n")).digest("hex");

  // ---- リリース ----
  function nextVersions(id) {
    const last = readIndex(id, "releases").at(-1)?.version;
    const m = VER_RE.exec(last || "");
    if (!m) return { first: true, last: null, major: "1.0.0", minor: "1.0.0", patch: "1.0.0" };
    const [a, b, c] = m.slice(1).map(Number);
    return { first: false, last, major: `${a + 1}.0.0`, minor: `${a}.${b + 1}.0`, patch: `${a}.${b}.${c + 1}` };
  }
  function listReleases(id) { return readIndex(id, "releases").slice().reverse(); }
  function createRelease(id, { bump = "patch", note = "" } = {}) {
    if (!BUMPS.includes(bump)) return { ok: false, error: "変化の大きさを選んでください" };
    const all = filesOf(id), ship = all.filter((f) => !notShipped(f.path));
    const problems = checkDir(projects.dirOf(id), ship, projects.limitOf(id));
    const errors = problems.filter((p) => p.level === "error");
    if (errors.length) return { ok: false, error: "提出前チェックで止まりました。先に直してください", problems };
    const version = nextVersions(id)[bump];
    const list = readIndex(id, "releases");
    if (list.some((r) => r.version === version)) return { ok: false, error: "同じ番号のリリースがもうあります" };
    backup(id, { label: `リリース v${version} の前`, auto: true, force: false });
    const zip = zipFiles(readAll(id, ship));
    fs.mkdirSync(metaDir(id, "releases"), { recursive: true });
    fs.writeFileSync(path.join(metaDir(id, "releases"), `v${version}.zip`), zip);
    const rel = { version, bump, note: String(note ?? "").replace(/\r/g, "").trim().slice(0, 500), at: Date.now(), files: ship.length, bytes: ship.reduce((a, f) => a + f.size, 0), zipBytes: zip.length, sha256: crypto.createHash("sha256").update(zip).digest("hex"), warnings: problems.length };
    list.push(rel); writeIndex(id, "releases", list);
    return { ok: true, release: rel };
  }
  function releaseZipPath(id, version) {
    if (!VER_RE.test(version) || !readIndex(id, "releases").some((r) => r.version === version)) return null;
    const f = path.join(metaDir(id, "releases"), `v${version}.zip`);
    return fs.existsSync(f) ? f : null;
  }
  function deleteRelease(id, version) {
    const list = readIndex(id, "releases");
    if (!list.some((r) => r.version === version)) return { ok: false, error: "そのリリースはありません" };
    if (list.at(-1).version !== version) return { ok: false, error: "消せるのは、いちばん新しいリリースだけです（番号が飛ばないように）" };
    try { fs.rmSync(path.join(metaDir(id, "releases"), `v${version}.zip`), { force: true }); } catch {}
    writeIndex(id, "releases", list.slice(0, -1));
    return { ok: true };
  }

  // ---- バックアップ ----
  function listBackups(id) { return readIndex(id, "backups").slice().reverse(); }
  function backup(id, { label = "", auto = false, force = true } = {}) {
    const files = filesOf(id);
    if (!files.length) return { ok: false, error: "残すファイルがありません" };
    const sig = signature(files);
    let list = readIndex(id, "backups");
    const last = list.at(-1);
    if (!force && last && last.sig === sig) return { ok: true, skipped: true, backup: last }; // 前の写しから変わっていない
    const at = Date.now(), d = new Date(at), p2 = (n) => String(n).padStart(2, "0");
    let name = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
    while (list.some((b) => b.id === name)) name += "x";
    const zip = zipFiles(readAll(id, files));
    fs.mkdirSync(metaDir(id, "backups"), { recursive: true });
    fs.writeFileSync(path.join(metaDir(id, "backups"), name + ".zip"), zip);
    const b = { id: name, at, label: String(label ?? "").trim().slice(0, 80), auto: !!auto, files: files.length, bytes: files.reduce((a, f) => a + f.size, 0), zipBytes: zip.length, sig };
    list.push(b);
    // 古いものを消す（自動は直近 20、手動は直近 40）
    const drop = [...list.filter((x) => x.auto).slice(0, -KEEP.autoBackups), ...list.filter((x) => !x.auto).slice(0, -KEEP.manualBackups)];
    for (const x of drop) { try { fs.rmSync(path.join(metaDir(id, "backups"), x.id + ".zip"), { force: true }); } catch {} }
    list = list.filter((x) => !drop.includes(x));
    writeIndex(id, "backups", list);
    return { ok: true, backup: b };
  }
  // プレビューを始めるときなどに呼ぶ。変わっていて、前の自動の写しから時間がたっていれば残す
  function autoBackup(id, label = "自動") {
    const last = readIndex(id, "backups").at(-1);
    if (last && last.auto && Date.now() - last.at < KEEP.autoGapMs) return { ok: true, skipped: true };
    return backup(id, { label, auto: true, force: false });
  }
  // zip の中身で、プロジェクトのフォルダを置きかえる（.yein と、かくしファイルはそのまま）
  function replaceWith(id, zipPath, why) {
    let entries;
    try { entries = unzip(fs.readFileSync(zipPath)); } catch (e) { return { ok: false, error: "写しを開けませんでした（" + e.message + "）" }; }
    if (!entries.some((e) => e.name === "game.json")) return { ok: false, error: "写しの中に game.json がありません" };
    for (const e of entries) if (e.name.split("/").some((p) => p.startsWith("."))) return { ok: false, error: "写しの中に、使えない名前があります" };
    const saved = backup(id, { label: why, auto: true, force: false }); // 戻す前の状態も残す（やり直せるように）
    if (!saved.ok) return saved;
    const dir = projects.dirOf(id);
    const keep = new Set(entries.map((e) => e.name));
    for (const f of filesOf(id)) if (!keep.has(f.path)) fs.rmSync(path.join(dir, ...f.path.split("/")), { force: true });
    for (const e of entries) { const fp = path.join(dir, ...e.name.split("/")); fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, e.data); }
    // 空になったフォルダを片づける
    for (const d of projects.files(id).filter((f) => f.dir).map((f) => f.path).sort((a, b) => b.length - a.length)) { try { fs.rmdirSync(path.join(dir, ...d.split("/"))); } catch {} }
    return { ok: true, files: entries.length };
  }
  function restoreBackup(id, name) {
    const b = readIndex(id, "backups").find((x) => x.id === name);
    const f = b ? path.join(metaDir(id, "backups"), b.id + ".zip") : null;
    if (!f || !fs.existsSync(f)) return { ok: false, error: "そのバックアップはありません" };
    return replaceWith(id, f, "バックアップに戻す前");
  }
  function restoreRelease(id, version) {
    const f = releaseZipPath(id, version);
    if (!f) return { ok: false, error: "そのリリースはありません" };
    // リリースには下書き（*.yein.json）が入っていないので、今あるものは残す
    const drafts = filesOf(id).filter((x) => notShipped(x.path)).map((x) => ({ p: x.path, data: fs.readFileSync(path.join(projects.dirOf(id), ...x.path.split("/"))) }));
    const r = replaceWith(id, f, `リリース v${version} に戻す前`);
    if (r.ok) for (const d of drafts) { const fp = path.join(projects.dirOf(id), ...d.p.split("/")); fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, d.data); }
    return r;
  }
  function deleteBackup(id, name) {
    const list = readIndex(id, "backups");
    if (!list.some((x) => x.id === name)) return { ok: false, error: "そのバックアップはありません" };
    try { fs.rmSync(path.join(metaDir(id, "backups"), name + ".zip"), { force: true }); } catch {}
    writeIndex(id, "backups", list.filter((x) => x.id !== name));
    return { ok: true };
  }
  return { nextVersions, listReleases, createRelease, releaseZipPath, deleteRelease, listBackups, backup, autoBackup, restoreBackup, restoreRelease, deleteBackup, notShipped };
}
