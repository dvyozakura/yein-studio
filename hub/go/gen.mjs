// Go 版の Hub に埋めこむデータを、Node.js 版のコードから書き出す（移している間だけ使う道具）。
//   node hub/go/gen.mjs  → hub/go/data/*.json
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { TEMPLATES } from "../lib/projects.mjs";
import { STARTERS } from "../lib/engine.mjs";
import { SCRIPT_STARTERS } from "../lib/starters.mjs";
import { createMcp } from "../mcp.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const out = (name, v) => fs.writeFileSync(path.join(HERE, "data", name), JSON.stringify(v, null, 1) + "\n");
out("templates.json", TEMPLATES);
const starters = {};
for (const [id, make] of Object.entries(STARTERS)) starters[id] = { project: make(), files: {}, rule: null };
for (const [id, s] of Object.entries(SCRIPT_STARTERS)) starters[id] = { project: s.project, files: s.files || {}, rule: s.rule || null };
out("starters.json", starters);
const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || "/tmp"), "gen-"));
const mcp = createMcp({ home: tmp });
const src = fs.readFileSync(path.join(HERE, "..", "mcp.mjs"), "utf8");
const pick = (re) => { const m = re.exec(src); if (!m) throw new Error("見つかりません: " + re); return JSON.parse('"' + m[1] + '"'); };
out("mcp.json", {
  tools: mcp.tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
  instructions: pick(/instructions: "((?:[^"\\]|\\.)*)"/),
  guidePrefix: pick(/run: \(\) => "((?:[^"\\]|\\.)*)" \+ fs\.readFileSync/),
});
fs.rmSync(tmp, { recursive: true, force: true });
console.log("書き出しました:", fs.readdirSync(path.join(HERE, "data")).join(", "));
