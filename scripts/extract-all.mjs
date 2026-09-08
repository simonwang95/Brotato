// P2-4：一次性完整抽取。
// 顺序：catalog → assets → localization → unlocks → effect-decoding。
// 全部产物先写入同一个暂存目录，组合校验（validateExtractionSet）通过后才原子换入 data/；
// 任何一步失败都不会改动现有稳定数据。
import { existsSync, mkdirSync, readFileSync } from "node:fs";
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

  const staging = makeStagingDir(process.cwd(), "extract-all");
  const stagedDataDir = join(staging, "data");
  mkdirSync(stagedDataDir, { recursive: true });
  try {
    // 1. catalog
    const catalogResult = extractCatalog({ installDir });
    if (catalogResult.error) {
      console.error(`[catalog] ${catalogResult.error}`);
      process.exit(1);
    }
    const catalog = catalogResult.catalog;

    // 2. assets（图片写入暂存 data 目录）
    const assetsResult = extractAssets({ installDir, catalog, assetsRoot: stagedDataDir });
    if (assetsResult.error) {
      console.error(`[assets] ${assetsResult.error}`);
      process.exit(1);
    }
    const catalogWithImages = assetsResult.catalog;

    // 3. localization
    const localizationResult = extractLocalization({ installDir, catalog: catalogWithImages });
    if (localizationResult.error) {
      console.error(`[localization] ${localizationResult.error}`);
      process.exit(1);
    }

    // 4. unlocks
    const unlocksResult = extractUnlocks({ installDir });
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

    // 原子换入：4 个 JSON + assets 目录
    for (const name of OUTPUTS) {
      atomicWriteFile(join(dataDir, name), readFileSync(join(stagedDataDir, name)));
    }
    if (existsSync(join(stagedDataDir, "assets"))) {
      atomicSwapDirectory(join(dataDir, "assets"), join(stagedDataDir, "assets"));
    }
    console.log("完整抽取完成，data/ 已原子更新。");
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
