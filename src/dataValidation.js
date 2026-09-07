// P2-1：官方数据文件的运行时校验。
// 浏览器 loader 在 response.json() 之后、数据进入 state 之前调用这里的校验器：
// schemaVersion 不匹配或结构异常时，按“加载失败”处理（降级展示 + 重试），
// 而不是把坏数据混进页面渲染。
// 这些校验只检查结构与一致性，不替代抽取器侧的完整校验（scripts/validate-extraction.mjs）。

export const OFFICIAL_DATA_SCHEMA_VERSION = 1;

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireVersion(errors, data) {
  if (data.schemaVersion !== OFFICIAL_DATA_SCHEMA_VERSION) {
    errors.push(
      `schemaVersion 应为 ${OFFICIAL_DATA_SCHEMA_VERSION}，实际为 ${String(data.schemaVersion)}`,
    );
  }
}

const CATALOG_KINDS = new Set(["character", "weapon", "item"]);

export function validateOfficialCatalog(data) {
  const errors = [];
  if (!isPlainObject(data)) return { ok: false, errors: ["数据不是 JSON 对象"] };
  requireVersion(errors, data);

  if (!isPlainObject(data.sourceMetadata)) errors.push("缺少 sourceMetadata");
  if (!isPlainObject(data.summary)) errors.push("缺少 summary");
  else if (Array.isArray(data.records) && data.summary.total !== data.records.length) {
    errors.push(`summary.total（${data.summary.total}）与 records 数量（${data.records.length}）不一致`);
  }
  if (!Array.isArray(data.records)) {
    errors.push("records 缺失或不是数组");
  } else {
    const seenIds = new Set();
    for (let i = 0; i < data.records.length; i++) {
      const record = data.records[i];
      if (!isPlainObject(record)) {
        errors.push(`records[${i}] 不是对象`);
        continue;
      }
      if (!record.id) errors.push(`records[${i}] 缺少 id`);
      else if (seenIds.has(record.id)) errors.push(`records[${i}] id 重复：${record.id}`);
      else seenIds.add(record.id);
      if (!CATALOG_KINDS.has(record.kind)) errors.push(`records[${i}] kind 非法：${String(record.kind)}`);
      if (!record.nameKey) errors.push(`records[${i}] 缺少 nameKey`);
    }
    if (errors.length > 20) {
      errors.length = 20;
      errors.push("（其余错误已省略）");
    }
  }
  if (!Array.isArray(data.sets)) errors.push("sets 缺失或不是数组");

  return { ok: errors.length === 0, errors };
}

const LOCALIZATION_KINDS = new Set(["character", "weapon", "item"]);

export function validateOfficialLocalization(data) {
  const errors = [];
  if (!isPlainObject(data)) return { ok: false, errors: ["数据不是 JSON 对象"] };
  requireVersion(errors, data);

  if (!isPlainObject(data.sourceMetadata)) errors.push("缺少 sourceMetadata");
  if (!isPlainObject(data.summary)) errors.push("缺少 summary");
  if (!isPlainObject(data.entries)) {
    errors.push("entries 缺失或不是对象");
  } else {
    const keys = Object.keys(data.entries);
    if (isPlainObject(data.summary) && typeof data.summary.total === "number" && data.summary.total !== keys.length) {
      errors.push(`summary.total（${data.summary.total}）与 entries 数量（${keys.length}）不一致`);
    }
    for (const key of keys) {
      const entry = data.entries[key];
      if (!isPlainObject(entry)) {
        errors.push(`entries.${key} 不是对象`);
        continue;
      }
      if (!LOCALIZATION_KINDS.has(entry.kind)) errors.push(`entries.${key} kind 非法：${String(entry.kind)}`);
      if (!entry.enName) errors.push(`entries.${key} 缺少 enName`);
      if (!entry.cnName) errors.push(`entries.${key} 缺少 cnName`);
      if (errors.length > 20) break;
    }
  }

  return { ok: errors.length === 0, errors };
}

const UNLOCK_STATUSES = new Set(["verified-static-text", "pending-text", "pending-translation"]);

export function validateOfficialUnlocks(data) {
  const errors = [];
  if (!isPlainObject(data)) return { ok: false, errors: ["数据不是 JSON 对象"] };
  requireVersion(errors, data);

  if (!isPlainObject(data.sourceMetadata)) errors.push("缺少 sourceMetadata");
  if (!isPlainObject(data.summary)) errors.push("缺少 summary");
  if (!Array.isArray(data.records)) {
    errors.push("records 缺失或不是数组");
  } else {
    const seenCharacters = new Set();
    for (let i = 0; i < data.records.length; i++) {
      const record = data.records[i];
      if (!isPlainObject(record)) {
        errors.push(`records[${i}] 不是对象`);
        continue;
      }
      if (!record.characterId) errors.push(`records[${i}] 缺少 characterId`);
      else seenCharacters.add(record.characterId);
      if (!record.challengeId) errors.push(`records[${i}] 缺少 challengeId`);
      if (!UNLOCK_STATUSES.has(record.extractionStatus)) {
        errors.push(`records[${i}] extractionStatus 非法：${String(record.extractionStatus)}`);
      }
      if (errors.length > 20) break;
    }
    if (isPlainObject(data.summary) && typeof data.summary.total === "number" && data.summary.total !== data.records.length) {
      errors.push(`summary.total（${data.summary.total}）与 records 数量（${data.records.length}）不一致`);
    }
  }

  return { ok: errors.length === 0, errors };
}

export function validateOfficialEffectDecoding(data) {
  const errors = [];
  if (!isPlainObject(data)) return { ok: false, errors: ["数据不是 JSON 对象"] };
  requireVersion(errors, data);

  if (!isPlainObject(data.sourceMetadata)) errors.push("缺少 sourceMetadata");
  if (!isPlainObject(data.summary)) errors.push("缺少 summary");
  if (!Array.isArray(data.records)) {
    errors.push("records 缺失或不是数组");
  } else if (isPlainObject(data.summary) && typeof data.summary.total === "number" && data.summary.total !== data.records.length) {
    errors.push(`summary.total（${data.summary.total}）与 records 数量（${data.records.length}）不一致`);
  }

  return { ok: errors.length === 0, errors };
}
