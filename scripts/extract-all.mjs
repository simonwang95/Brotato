// P2-4：一次性完整抽取。
// 顺序：catalog → assets → localization → unlocks → effect-decoding。
// 全部产物先写入同一个暂存目录，组合校验（validateExtractionSet）通过后，
// 把整个 data/ 目录（现有非抽取文件 + 4 个新 JSON + assets）整套原子换入；
// 任何一步失败都不会改动现有稳定数据，也不会留下暂存目录。
// 包要求：默认 base 与 DLC 包都必须存在（缺一即失败）；--partial 容忍缺失包，仅用可用包抽取。
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { extractCatalog } from "./extract-official-catalog.mjs";
import { extractAssets } from "./extract-official-assets.mjs";
import { extractLocalization } from "./extract-official-localization.mjs";
import { extractUnlocks } from "./extract-official-unlocks.mjs";
import { reportEffectDecoding } from "./report-effect-decoding.mjs";
import { atomicSwapDirectory, atomicWriteFile, makeStagingDir, removeStaging } from "./atomic-write.mjs";
import { readImageAllowlist, validateExtractionSet } from "./validate-extraction.mjs";

const defaultInstallDir = join(
  homedir(),
  "Library/Application Support/Steam/steamapps/common/Brotato",
);
const installDir = process.env.BROTATO_INSTALL_DIR || defaultInstallDir;
const dataDir = process.env.BROTATO_DATA_DIR || "data";

const OUTPUTS = [
  "official-catalog.json",
  "official-localization.json",
  "official-unlocks.json",
  "official-effect-decoding.json",
];

function runCli() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const partial = args.includes("--partial");

  const staging = makeStagingDir(process.cwd(), "extract-all");
  const stagedDataDir = join(staging, "data");
  mkdirSync(stagedDataDir, { recursive: true });
  // process.exit() 不会执行 finally 块；注册 exit 兜底，保证任何退出路径都清理暂存目录。
  process.on("exit", () => {
    try {
      removeStaging(staging);
    } catch {
      // 忽略清理失败
    }
  });
  try {
    // 1. catalog
    const catalogResult = extractCatalog({ installDir, partial });
    if (catalogResult.error) {
      console.error(`[catalog] ${catalogResult.error}`);
      process.exit(1);
    }
    const catalog = catalogResult.catalog;

    // 2. assets（图片写入暂存 data 目录）
    const assetsResult = extractAssets({ installDir, catalog, assetsRoot: stagedDataDir, partial });
    if (assetsResult.error) {
      console.error(`[assets] ${assetsResult.error}`);
      process.exit(1);
    }
    const catalogWithImages = assetsResult.catalog;

    // 3. localization
    const localizationResult = extractLocalization({ installDir, catalog: catalogWithImages, partial });
    if (localizationResult.error) {
      console.error(`[localization] ${localizationResult.error}`);
      process.exit(1);
    }

    // 4. unlocks
    const unlocksResult = extractUnlocks({ installDir, partial });
    if (unlocksResult.error) {
      console.error(`[unlocks] ${unlocksResult.error}`);
      process.exit(1);
    }

    // 5. effect-decoding
    const effectsResult = reportEffectDecoding({
      catalog: catalogWithImages,
      catalogPath: join(dataDir, "official-catalog.json"),
    });
    if (effectsResult.error) {
      console.error(`[effect-decoding] ${effectsResult.error}`);
      process.exit(1);
    }

    // 组合校验：目录、本地化、解锁、图片与复杂效果清单必须互相一致
    const allowlist = readImageAllowlist(join(dataDir, "image-missing-allowlist.json"));
    const report = validateExtractionSet({
      catalog: catalogWithImages,
      localization: localizationResult.localization,
      unlocks: unlocksResult.unlocks,
      effects: effectsResult.effects,
      allowlist: allowlist.allowlist,
      assetsDir: stagedDataDir,
    });
    if (!report.ok) {
      report.errors.forEach((error) => console.error(`校验失败：${error}`));
      process.exit(1);
    }

    // 4 个 JSON 写入暂存目录
    const stagedFiles = {
      "official-catalog.json": catalogWithImages,
      "official-localization.json": localizationResult.localization,
      "official-unlocks.json": unlocksResult.unlocks,
      "official-effect-decoding.json": effectsResult.effects,
    };
    for (const [name, value] of Object.entries(stagedFiles)) {
      atomicWriteFile(join(stagedDataDir, name), `${JSON.stringify(value, null, 2)}\n`);
    }

    if (!write) {
      console.log("完整抽取成功（dry run；产物在暂存目录，未写入 data/）：");
      console.log(`- catalog: ${catalogWithImages.records.length} records, ${catalogWithImages.sets.length} sets`);
      console.log(`- assets: ${assetsResult.exported} exported, ${assetsResult.missing} missing`);
      console.log(`- localization: ${localizationResult.localization.summary.localized}/${localizationResult.localization.summary.total}`);
      console.log(`- unlocks: ${unlocksResult.unlocks.summary.total}`);
      console.log(`- effect-decoding: ${effectsResult.effects.summary.total}`);
      return;
    }

    // 原子换入：把整个 data/ 目录暂存后一次 rename 换入。
    // 现有 data/ 中的非抽取产物（白名单等）原样带入暂存目录；
    // 若新抽取没有生成 assets（如全部缺失），保留旧 assets 避免误删。
    if (existsSync(dataDir)) {
      for (const name of readdirSync(dataDir)) {
        if (OUTPUTS.includes(name)) continue; // 由新产物覆盖
        if (name === "assets" && existsSync(join(stagedDataDir, "assets"))) continue; // 由新抽取的 assets 覆盖
        cpSync(join(dataDir, name), join(stagedDataDir, name), { recursive: true });
      }
    }
    atomicSwapDirectory(dataDir, stagedDataDir);
    console.log("完整抽取完成，data/ 已整套原子更新。");
  } finally {
    removeStaging(staging);
  }
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainModule) {
  try {
    runCli();
  } catch (error) {
    console.error(`Extract-all failed: ${error.message}`);
    process.exit(1);
  }
}
