import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { TextDecoder } from "node:util";
import { pathToFileURL } from "node:url";
import { atomicSwapDirectory, atomicWriteFile, makeStagingDir, removeStaging } from "./atomic-write.mjs";
import { hasBundledDlc } from "./extraction-metadata.mjs";
import { readImageAllowlist, validateCatalog } from "./validate-extraction.mjs";

const defaultInstallDir = join(
  homedir(),
  "Library/Application Support/Steam/steamapps/common/Brotato",
);

const installDir = process.env.BROTATO_INSTALL_DIR || defaultInstallDir;
const catalogPath = process.env.BROTATO_CATALOG_PATH || "data/official-catalog.json";

function readPackageResources(path) {
  if (!existsSync(path)) return null;

  const bytes = readFileSync(path);
  if (bytes.slice(0, 4).toString("ascii") !== "GDPC") return null;

  const fileCount = bytes.readUInt32LE(84);
  let position = 88;
  const resources = new Map();

  for (let index = 0; index < fileCount; index += 1) {
    const pathLength = bytes.readUInt32LE(position);
    position += 4;
    const resourcePath = bytes
      .slice(position, position + pathLength)
      .toString("utf8")
      .replace(/\0+$/, "");
    position += pathLength;

    const offset = Number(bytes.readBigUInt64LE(position));
    position += 8;
    const size = Number(bytes.readBigUInt64LE(position));
    position += 8;
    position += 16;

    resources.set(resourcePath, bytes.slice(offset, offset + size));
  }

  return resources;
}

function readText(buffer) {
  return new TextDecoder("utf-8", { fatal: false }).decode(buffer);
}

function extractImportedTexture(resources, iconResourcePath) {
  const importResource = resources.get(`${iconResourcePath}.import`);
  if (!importResource) return null;

  const importText = readText(importResource);
  const texturePath = importText.match(/path="([^"]+\.stex)"/)?.[1];
  if (!texturePath) return null;

  const texture = resources.get(texturePath);
  if (!texture) return null;

  const riffOffset = texture.indexOf(Buffer.from("RIFF"));
  const webpOffset = texture.indexOf(Buffer.from("WEBP"), riffOffset + 8);
  if (riffOffset >= 0 && webpOffset >= 0) {
    return {
      extension: "webp",
      bytes: texture.slice(riffOffset),
    };
  }

  const pngOffset = texture.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (pngOffset >= 0) {
    return {
      extension: "png",
      bytes: texture.slice(pngOffset),
    };
  }

  return null;
}

export function extractAssets({ installDir: dir, catalog, partial = false, assetsRoot = null } = {}) {
  const inputs = [
    { id: "base", path: join(dir, "Brotato.app/Contents/Resources/Brotato.pck") },
    { id: "abyssalTerrors", path: join(dir, "BrotatoAbyssalTerrors.pck") },
  ];
  const packages = new Map();
  for (const input of inputs) {
    const resources = readPackageResources(input.path);
    if (resources) packages.set(input.id, resources);
    if (hasBundledDlc(packages.get("base"))) break;
  }
  const bundled = hasBundledDlc(packages.get("base"));
  const missingPackages = bundled ? [] : inputs
    .filter((input) => !packages.has(input.id))
    .map((input) => input.id);

  if (!packages.size) {
    return {
      catalog: null,
      error: `No Brotato packages found under: ${dir}`,
      missingPackages,
    };
  }
  // 默认 base 与 DLC 包都必须存在：任一缺失时正式抽取失败
  if (!partial && missingPackages.length) {
    const missingInputs = inputs.filter((input) => missingPackages.includes(input.id));
    return {
      catalog: null,
      error: `缺少必需的输入包：${missingInputs.map((input) => input.path).join("、")}（使用 --partial 可仅用可用包抽取）`,
      missingPackages,
    };
  }

  let exported = 0;
  let missing = 0;
  const missingRecords = [];

  const records = catalog.records.map((record) => {
    if (!record.iconResourcePath || !record.expectedImageAssetPath) return record;

    const resources = packages.get(bundled ? "base" : record.sourcePackage);
    const extracted = resources
      ? extractImportedTexture(resources, record.iconResourcePath)
      : null;

    if (!extracted) {
      missing += 1;
      missingRecords.push(record.id);
      return {
        ...record,
        imageAssetPath: null,
      };
    }

    const assetPath = record.expectedImageAssetPath.replace(/\.[^.]+$/, `.${extracted.extension}`);
    // assetsRoot：暂存根目录（对应仓库 data/）；为 null 时直接写 cwd 相对路径
    const target = assetsRoot
      ? join(assetsRoot, assetPath.replace(/^data\//, ""))
      : assetPath;
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, extracted.bytes);
    exported += 1;

    return {
      ...record,
      expectedImageAssetPath: assetPath,
      imageAssetPath: assetPath,
    };
  });

  return {
    catalog: { ...catalog, records },
    exported,
    missing,
    missingRecords,
    error: null,
    missingPackages,
  };
}

function runCli() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const partial = args.includes("--partial");

  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const dataDir = dirname(catalogPath);
  const staging = makeStagingDir(dataDir, "assets");
  // process.exit() 不会执行 finally 块；注册 exit 兜底，保证任何退出路径都清理暂存目录。
  process.on("exit", () => {
    try {
      removeStaging(staging);
    } catch {
      // 忽略清理失败
    }
  });
  try {

    const result = extractAssets({ installDir, catalog, partial, assetsRoot: staging });
    if (result.error) {
      console.error(`抽取失败：${result.error}`);
      process.exit(1);
    }

    if (!write) {
      console.log(
        `Exported ${result.exported} image assets; ${result.missing} icons could not be extracted.（dry run，图片在暂存目录）`,
      );
      return;
    }

    // 校验：有图标的记录必须导出成功或在 allowlist 中
    const allowlist = readImageAllowlist(join(dataDir, "image-missing-allowlist.json"));
    const errors = validateCatalog(result.catalog, {
      allowlist: allowlist.allowlist,
      assetsDir: staging,
      requireImages: true,
    });
    if (errors.length) {
      errors.forEach((error) => console.error(`校验失败：${error}`));
      process.exit(1);
    }

    // 原子替换：assets 目录整体换入 + catalog JSON 原子写入
    const finalAssetsDir = join(dataDir, "assets");
    if (existsSync(join(staging, "assets"))) {
      atomicSwapDirectory(finalAssetsDir, join(staging, "assets"));
    }
    atomicWriteFile(catalogPath, `${JSON.stringify(result.catalog, null, 2)}\n`);
    console.log(
      `Exported ${result.exported} image assets; ${result.missing} icons could not be extracted.`,
    );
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
    console.error(`Asset extraction failed: ${error.message}`);
    process.exit(1);
  }
}
