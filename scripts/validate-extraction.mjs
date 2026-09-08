// P2-4：抽取结果校验。
// 在原子替换之前对暂存产物做一致性检查；任何错误都会让正式抽取失败，
// 且不改动现有稳定数据。
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const EXTRACTION_SCHEMA_VERSION = 1;

function checkSchemaVersion(errors, data, label) {
  if (data.schemaVersion !== EXTRACTION_SCHEMA_VERSION) {
    errors.push(`${label}: schemaVersion 应为 ${EXTRACTION_SCHEMA_VERSION}（实际 ${JSON.stringify(data.schemaVersion)}）`);
  }
}

// catalog：记录完整性 + 图标/图片一致性（缺失图片必须在 allowlist 中）
export function validateCatalog(catalog, { allowlist = [], assetsDir = null, requireImages = false } = {}) {
  const errors = [];
  checkSchemaVersion(errors, catalog, "catalog");

  const records = catalog.records ?? [];
  if (!records.length) errors.push("catalog: 没有抽取到任何记录");

  const allowed = new Set((allowlist ?? []).map((entry) => entry.recordId));
  for (const record of records) {
    if (!record.id) errors.push("catalog: 存在缺少 id 的记录");
    if (!record.kind) errors.push(`catalog: ${record.id ?? "?"} 缺少 kind`);
    if (!record.nameKey) errors.push(`catalog: ${record.id ?? "?"} 缺少 nameKey`);
    if (record.iconResourcePath) {
      if (!record.imageAssetPath) {
        // requireImages：完整抽取（extract-all / assets 步骤）要求图标必须导出或白名单化
        if (requireImages && !allowed.has(record.id)) {
          errors.push(`catalog: ${record.id} 图标未能导出且不在缺失 allowlist 中`);
        }
      } else if (assetsDir) {
        // imageAssetPath 形如 data/assets/...；相对 assetsDir 校验文件存在
        const relative = record.imageAssetPath.replace(/^.*\/assets\//, "assets/");
        if (!existsSync(join(assetsDir, relative))) {
          errors.push(`catalog: ${record.id} 图片文件缺失：${record.imageAssetPath}`);
        }
      }
    }
  }
  return errors;
}

// localization：必须覆盖 catalog 的全部 nameKey，且关键翻译（简中）不能缺失
export function validateLocalization(localization, catalog, { requireCn = true } = {}) {
  const errors = [];
  checkSchemaVersion(errors, localization, "localization");

  const entries = localization.entries ?? {};
  if (!Object.keys(entries).length) errors.push("localization: 没有任何条目");

  const nameKeys = new Set(
    (catalog.records ?? [])
      .filter((record) => record.kind === "weapon" || record.kind === "item" || record.kind === "character")
      .map((record) => record.nameKey),
  );
  for (const nameKey of nameKeys) {
    if (!entries[nameKey]) {
      errors.push(`localization: catalog 的 ${nameKey} 没有对应条目`);
      continue;
    }
    if (!entries[nameKey].enName) errors.push(`localization: ${nameKey} 缺少英文名`);
    if (requireCn && !entries[nameKey].cnName) {
      errors.push(`localization: ${nameKey} 缺少关键翻译（简中名）`);
    }
  }
  return errors;
}

// unlocks：记录非空 + characterId 必须能在 catalog 中找到
export function validateUnlocks(unlocks, catalog) {
  const errors = [];
  checkSchemaVersion(errors, unlocks, "unlocks");

  const records = unlocks.records ?? [];
  if (!records.length) errors.push("unlocks: 没有抽取到任何解锁记录");

  const characterIds = new Set(
    (catalog.records ?? [])
      .filter((record) => record.kind === "character")
      .map((record) => record.id.replace(/^character_/, "").replace(/_([a-z])/g, (_, l) => l.toUpperCase())),
  );
  for (const record of records) {
    if (!record.characterId) {
      errors.push(`unlocks: ${record.challengeId ?? "?"} 缺少 characterId`);
    } else if (!characterIds.has(record.characterId)) {
      errors.push(`unlocks: ${record.challengeId} 引用的角色 ${record.characterId} 不在 catalog 中`);
    }
  }
  return errors;
}

// effect decoding：recordId 必须能在 catalog 中找到
export function validateEffectDecoding(effects, catalog) {
  const errors = [];
  checkSchemaVersion(errors, effects, "effect-decoding");

  const recordIds = new Set((catalog.records ?? []).map((record) => record.id));
  for (const record of effects.records ?? []) {
    if (!recordIds.has(record.recordId)) {
      errors.push(`effect-decoding: ${record.recordId ?? "?"} 不在 catalog 中`);
    }
  }
  return errors;
}

// 整套抽取产物的组合校验
export function validateExtractionSet({ catalog, localization, unlocks, effects, allowlist = [], assetsDir = null, requireImages = true }) {
  const errors = [
    ...validateCatalog(catalog, { allowlist, assetsDir, requireImages }),
  ];
  if (localization) errors.push(...validateLocalization(localization, catalog));
  if (unlocks) errors.push(...validateUnlocks(unlocks, catalog));
  if (effects) errors.push(...validateEffectDecoding(effects, catalog));
  return { ok: !errors.length, errors };
}

// 读取 image-missing-allowlist（不存在时返回空 allowlist）
export function readImageAllowlist(path) {
  if (!existsSync(path)) return { version: 1, allowlist: [] };
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  if (parsed.version !== 1 || !Array.isArray(parsed.allowlist)) {
    throw new Error(`image-missing-allowlist 格式错误：${path}`);
  }
  return parsed;
}

