// P2-5 评审修复负例：verify-build 必须能发现拆分后的间接依赖缺失（不 fail-open）。
// 旧实现只解析 app.js 的直接导入，子模块（strategyData/、strategyGenerator/、
// compendium/、ui/）之间缺失的 import / export … from / 跨目录引用会漏过门禁，
// 但会阻断应用加载。
//
// 自包含：在临时目录构造最小、确定性的静态产物（与构建输出同构），
// 复制 scripts/verify-build.mjs + package.json（脚本按自身位置定位 public/ 与版本来源），
// 通过子进程运行并断言退出码。可在干净检出运行（不依赖 public/，
// CI 在 npm run build 之前运行 npm test）。
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, copyFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const packageVersion = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8")).version;

// 与 scripts/build-static.mjs 的 BROWSER_SRC_FILES 一致（34 个模块，含子目录）。
const JS_MODULES = [
  "app.js", "ui/simulatorParse.js", "ui/ocrAdapter.js", "ui/render.js", "calculator.js", "fieldSchema.js", "scenarioCalculator.js", "compendium/labels.js", "compendium/format.js", "compendium/build.js", "compendium/index.js",
  "scenarioData.js", "officialCatalog.js", "officialUnlocks.js",
  "renderUtils.js", "imageValidation.js", "weaponImport.js", "textParse.js",
  "dataValidation.js", "statePersistence.js",
  "strategyData/options.js", "strategyData/weapons.js", "strategyData/items.js",
  "strategyData/seedPlans.js", "strategyData/characterGuides.js", "strategyData/index.js",
  "strategyGenerator/access.js", "strategyGenerator/resolution.js", "strategyGenerator/tags.js",
  "strategyGenerator/effects.js", "strategyGenerator/scoring.js", "strategyGenerator/evidence.js",
  "strategyGenerator/format.js", "strategyGenerator/index.js",
];

// 与 scripts/verify-build.mjs 的 EXPECTED_JSON 顶层结构一致（最小 JSON 用 null 占位，
// 不含图片引用字符串，使图片解析检查以 0 条引用通过）。
const EXPECTED_JSON = {
  "official-catalog.json": ["sourceMetadata", "packages", "summary", "records"],
  "official-localization.json": ["sourceMetadata", "packages", "summary", "entries"],
  "official-unlocks.json": ["sourceMetadata", "generatedFrom", "note", "summary", "records"],
  "official-effect-decoding.json": ["generatedFrom", "sourceMetadata", "note", "summary", "records"],
  "official-character-catalog-gaps.json": ["summary", "records"],
  "official-unlock-pending.json": ["generatedFrom", "note", "summary", "records"],
};
function minimalJson(logical) {
  const out = {};
  for (const key of EXPECTED_JSON[logical]) out[key] = null;
  return out;
}

// 固定假哈希保证最小产物确定、可复现。
const FAKE = {
  css: "styles.aaaaaaaaaa.css",
  jsDir: "src/vbbbbbbbbbb",
  data: {
    "official-catalog.json": "data/official-catalog.cccccccccc.json",
    "official-localization.json": "data/official-localization.dddddddddd.json",
    "official-unlocks.json": "data/official-unlocks.eeeeeeeeee.json",
    "official-effect-decoding.json": "data/official-effect-decoding.ffffffffff.json",
  },
};

// 带真实引用形式的模块 stub（其余模块为无依赖单行 stub）：
//   app.js：直接 import 两个桶文件 + 字面量 fetch（/data/manifest.json）。
//   strategyData/index.js、strategyGenerator/index.js：桶文件 export … from（间接依赖主形式）。
//   compendium/build.js：跨目录 ../ 相对引用。
const STUBS = {
  "app.js": [
    'import { WEAPONS } from "./strategyData/index.js";',
    'import { getAvailableCharacters } from "./strategyGenerator/index.js";',
    'const manifestPromise = fetch("/data/manifest.json").then((response) => response.json());',
    'export const NAME = "app.js";',
    "",
  ].join("\n"),
  "strategyData/index.js": [
    'export { WEAPONS } from "./weapons.js";',
    'export { ITEMS } from "./items.js";',
    'export { CHARACTER_GUIDES } from "./characterGuides.js";',
    'export const NAME = "strategyData/index.js";',
    "",
  ].join("\n"),
  "strategyGenerator/index.js": [
    'export { generateStrategyGuide } from "./scoring.js";',
    'export { EVIDENCE_LEVELS } from "./evidence.js";',
    'export const NAME = "strategyGenerator/index.js";',
    "",
  ].join("\n"),
  "compendium/build.js": [
    'import { WEAPON_SET_LABELS } from "../officialCatalog.js";',
    'import { statLabel } from "./labels.js";',
    'import { formatEffectDetail } from "./format.js";',
    'export const NAME = "compendium/build.js";',
    "",
  ].join("\n"),
  "officialCatalog.js": [
    "export const WEAPON_SET_LABELS = {};",
    'export const NAME = "officialCatalog.js";',
    "",
  ].join("\n"),
  "compendium/labels.js": [
    'export function statLabel() { return ""; }',
    'export const NAME = "compendium/labels.js";',
    "",
  ].join("\n"),
  "compendium/format.js": [
    'export function formatEffectDetail() { return ""; }',
    'export const NAME = "compendium/format.js";',
    "",
  ].join("\n"),
};

// 构造最小、确定性的静态产物（结构与 scripts/build-static.mjs 的构建输出同构）。
function buildMinimalArtifact(pub) {
  writeFileSync(
    join(pub, "index.html"),
    `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>Brotato 策略助手</title>
  <link rel="stylesheet" href="./${FAKE.css}">
</head>
<body>
  <h1>Brotato 策略助手 v${packageVersion}</h1>
  <script type="module" src="./${FAKE.jsDir}/app.js"></script>
</body>
</html>
`,
  );
  writeFileSync(join(pub, FAKE.css), "body { margin: 0; }\n");
  const jsDir = join(pub, FAKE.jsDir);
  for (const module of JS_MODULES) {
    const filePath = join(jsDir, module);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, STUBS[module] ?? `export const NAME = "${module}";\n`);
  }
  mkdirSync(join(pub, "data"), { recursive: true });
  writeFileSync(
    join(pub, "data", "manifest.json"),
    JSON.stringify({ version: packageVersion, dataVersion: "testdata", files: FAKE.data }, null, 2),
  );
  for (const [logical, hashed] of Object.entries(FAKE.data)) {
    writeFileSync(join(pub, hashed), JSON.stringify(minimalJson(logical), null, 2));
  }
  // 稳定数据文件（不内容哈希、不在 manifest 中）。
  writeFileSync(join(pub, "data", "official-character-catalog-gaps.json"), JSON.stringify(minimalJson("official-character-catalog-gaps.json"), null, 2));
  writeFileSync(join(pub, "data", "official-unlock-pending.json"), JSON.stringify(minimalJson("official-unlock-pending.json"), null, 2));
}

// 在临时目录构造产物（含脚本与 package.json 副本）并应用变更，返回 { dir, pub }。
function tempArtifact(mutate) {
  const dir = mkdtempSync(join(tmpdir(), "verify-build-"));
  mkdirSync(join(dir, "scripts"), { recursive: true });
  copyFileSync(join(rootDir, "scripts", "verify-build.mjs"), join(dir, "scripts", "verify-build.mjs"));
  copyFileSync(join(rootDir, "package.json"), join(dir, "package.json"));
  const pub = join(dir, "public");
  mkdirSync(pub, { recursive: true });
  buildMinimalArtifact(pub);
  mutate(pub);
  return { dir, pub };
}

function runVerifyBuild(dir) {
  return new Promise((resolve) => {
    execFile("node", [join(dir, "scripts", "verify-build.mjs")], { timeout: 30000 }, (error, stdout, stderr) => {
      if (!error) resolve({ code: 0, output: "" });
      else resolve({ code: error.killed ? 124 : (error.code ?? 1), output: `${stdout ?? ""}${stderr ?? ""}` });
    });
  });
}

let failures = 0;
function expectFail(name, result) {
  if (result.code !== 0) console.log(`  ✓ ${name}（退出码 ${result.code}，如预期失败）`);
  else {
    failures += 1;
    console.error(`  ✗ ${name}：应失败但退出码 0（fail-open）`);
  }
}
function expectPass(name, result) {
  if (result.code === 0) console.log(`  ✓ ${name}（退出码 0，如预期通过）`);
  else {
    failures += 1;
    console.error(`  ✗ ${name}：应通过但退出码 ${result.code}\n${result.output.slice(-400)}`);
  }
}

console.log("[verify-build 负例测试（自包含最小产物，P2-5 间接依赖门禁）]\n");

const dirs = [];

// 1) 完整最小产物应通过（基线）。
{
  const { dir } = tempArtifact(() => {});
  dirs.push(dir);
  expectPass("完整最小产物应通过", await runVerifyBuild(dir));
}

// 2) 缺失桶文件 export … from 引用的子模块（strategyGenerator/scoring.js）应失败。
{
  const { dir } = tempArtifact((p) => rmSync(join(p, FAKE.jsDir, "strategyGenerator", "scoring.js"), { force: true }));
  dirs.push(dir);
  expectFail("缺失 scoring.js（桶文件 export … from 引用）应失败", await runVerifyBuild(dir));
}

// 3) 缺失桶文件 export … from 引用的子模块（strategyData/weapons.js）应失败。
{
  const { dir } = tempArtifact((p) => rmSync(join(p, FAKE.jsDir, "strategyData", "weapons.js"), { force: true }));
  dirs.push(dir);
  expectFail("缺失 weapons.js（桶文件 export … from 引用）应失败", await runVerifyBuild(dir));
}

// 4) 缺失跨目录 ../ 引用的模块（officialCatalog.js，compendium/build.js 引用）应失败。
{
  const { dir } = tempArtifact((p) => rmSync(join(p, FAKE.jsDir, "officialCatalog.js"), { force: true }));
  dirs.push(dir);
  expectFail("缺失 officialCatalog.js（跨目录 ../ 引用）应失败", await runVerifyBuild(dir));
}

// 清理：删除临时目录。
for (const dir of dirs) {
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
}
console.log(`\n[verify-build 负例测试] ${failures === 0 ? "全部通过" : `${failures} 项失败`}`);
process.exit(failures > 0 ? 1 : 0);
