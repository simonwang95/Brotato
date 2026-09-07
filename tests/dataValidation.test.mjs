import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  OFFICIAL_DATA_SCHEMA_VERSION,
  validateOfficialCatalog,
  validateOfficialLocalization,
  validateOfficialUnlocks,
  validateOfficialEffectDecoding,
} from "../src/dataValidation.js";

assert.equal(OFFICIAL_DATA_SCHEMA_VERSION, 1);

// —— 正常路径：仓库内真实数据文件必须全部通过 ——
{
  const catalog = JSON.parse(readFileSync("data/official-catalog.json", "utf8"));
  const result = validateOfficialCatalog(catalog);
  assert.equal(result.ok, true, `catalog 校验应通过，实际错误：${result.errors.join("；")}`);
  assert.equal(result.errors.length, 0);
}
{
  const localization = JSON.parse(readFileSync("data/official-localization.json", "utf8"));
  const result = validateOfficialLocalization(localization);
  assert.equal(result.ok, true, `localization 校验应通过，实际错误：${result.errors.join("；")}`);
}
{
  const unlocks = JSON.parse(readFileSync("data/official-unlocks.json", "utf8"));
  const result = validateOfficialUnlocks(unlocks);
  assert.equal(result.ok, true, `unlocks 校验应通过，实际错误：${result.errors.join("；")}`);
}
{
  const effectDecoding = JSON.parse(readFileSync("data/official-effect-decoding.json", "utf8"));
  const result = validateOfficialEffectDecoding(effectDecoding);
  assert.equal(result.ok, true, `effect-decoding 校验应通过，实际错误：${result.errors.join("；")}`);
}

// —— 失败路径：catalog ——
{
  const result = validateOfficialCatalog(null);
  assert.equal(result.ok, false);
  assert.match(result.errors[0], /不是 JSON 对象/);
}
{
  const result = validateOfficialCatalog([1, 2, 3]);
  assert.equal(result.ok, false);
}
{
  const result = validateOfficialCatalog({ schemaVersion: 2 });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("schemaVersion")));
}
{
  const base = {
    schemaVersion: 1,
    sourceMetadata: { productVersion: "x" },
    summary: { total: 2 },
    records: [
      { id: "CHARACTER_BABY", kind: "character", nameKey: "CHARACTER_BABY" },
      { id: "WEAPON_RAIL_GUN", kind: "weapon", nameKey: "WEAPON_RAIL_GUN" },
    ],
    sets: [],
  };
  assert.equal(validateOfficialCatalog(base).ok, true);

  const missingRecords = { ...base };
  delete missingRecords.records;
  assert.equal(validateOfficialCatalog(missingRecords).ok, false);

  const countMismatch = {
    ...base,
    summary: { total: 3 },
  };
  assert.equal(validateOfficialCatalog(countMismatch).ok, false);
  assert.ok(validateOfficialCatalog(countMismatch).errors.some((e) => e.includes("不一致")));

  const duplicateId = {
    ...base,
    summary: { total: 3 },
    records: [
      ...base.records,
      { id: "CHARACTER_BABY", kind: "character", nameKey: "CHARACTER_BABY" },
    ],
  };
  assert.equal(validateOfficialCatalog(duplicateId).ok, false);
  assert.ok(validateOfficialCatalog(duplicateId).errors.some((e) => e.includes("重复")));

  const badKind = {
    ...base,
    records: [
      { id: "WEAPON_RAIL_GUN", kind: "vehicle", nameKey: "WEAPON_RAIL_GUN" },
      base.records[1],
    ],
  };
  assert.equal(validateOfficialCatalog(badKind).ok, false);
  assert.ok(validateOfficialCatalog(badKind).errors.some((e) => e.includes("kind 非法")));

  const missingNameKey = {
    ...base,
    records: [
      { id: "CHARACTER_BABY", kind: "character" },
      base.records[1],
    ],
  };
  assert.equal(validateOfficialCatalog(missingNameKey).ok, false);
  assert.ok(validateOfficialCatalog(missingNameKey).errors.some((e) => e.includes("nameKey")));

  const missingSets = { ...base };
  delete missingSets.sets;
  assert.equal(validateOfficialCatalog(missingSets).ok, false);
}
// 错误上限：大量坏记录时 errors 被截断且带省略提示
{
  const records = [];
  for (let i = 0; i < 30; i++) {
    records.push({ id: "DUP", kind: "bad", nameKey: "" });
  }
  const result = validateOfficialCatalog({
    schemaVersion: 1,
    sourceMetadata: {},
    summary: { total: 30 },
    records,
    sets: [],
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.length <= 21, `errors 应被截断，实际 ${result.errors.length}`);
  assert.match(result.errors[result.errors.length - 1], /省略/);
}

// —— 失败路径：localization ——
{
  assert.equal(validateOfficialLocalization(undefined).ok, false);
}
{
  const base = {
    schemaVersion: 1,
    sourceMetadata: {},
    summary: { total: 2 },
    entries: {
      CHARACTER_BABY: { kind: "character", enName: "Baby", cnName: "宝宝" },
      WEAPON_RAIL_GUN: { kind: "weapon", enName: "Rail Gun", cnName: "磁轨炮" },
    },
  };
  assert.equal(validateOfficialLocalization(base).ok, true);

  const entriesNotObject = { ...base, entries: [] };
  assert.equal(validateOfficialLocalization(entriesNotObject).ok, false);
  assert.ok(validateOfficialLocalization(entriesNotObject).errors.some((e) => e.includes("entries")));

  const countMismatch = { ...base, summary: { total: 5 } };
  assert.equal(validateOfficialLocalization(countMismatch).ok, false);

  const missingCnName = {
    ...base,
    entries: {
      CHARACTER_BABY: { kind: "character", enName: "Baby" },
      WEAPON_RAIL_GUN: base.entries.WEAPON_RAIL_GUN,
    },
  };
  assert.equal(validateOfficialLocalization(missingCnName).ok, false);
  assert.ok(validateOfficialLocalization(missingCnName).errors.some((e) => e.includes("cnName")));

  const badKind = {
    ...base,
    entries: {
      CHARACTER_BABY: { kind: "monster", enName: "Baby", cnName: "宝宝" },
      WEAPON_RAIL_GUN: base.entries.WEAPON_RAIL_GUN,
    },
  };
  assert.equal(validateOfficialLocalization(badKind).ok, false);
}

// —— 失败路径：unlocks ——
{
  assert.equal(validateOfficialUnlocks("not an object").ok, false);
}
{
  const base = {
    schemaVersion: 1,
    sourceMetadata: {},
    summary: { total: 2 },
    records: [
      { characterId: "CHARACTER_BABY", challengeId: "C1", extractionStatus: "verified-static-text" },
      { characterId: "CHARACTER_BEAST_MASTER", challengeId: "C2", extractionStatus: "pending-translation" },
    ],
  };
  assert.equal(validateOfficialUnlocks(base).ok, true);

  const missingRecords = { ...base };
  delete missingRecords.records;
  assert.equal(validateOfficialUnlocks(missingRecords).ok, false);

  const badStatus = {
    ...base,
    records: [
      { characterId: "CHARACTER_BABY", challengeId: "C1", extractionStatus: "unknown" },
      base.records[1],
    ],
  };
  assert.equal(validateOfficialUnlocks(badStatus).ok, false);
  assert.ok(validateOfficialUnlocks(badStatus).errors.some((e) => e.includes("extractionStatus")));

  const countMismatch = { ...base, summary: { total: 9 } };
  assert.equal(validateOfficialUnlocks(countMismatch).ok, false);
}

// —— 失败路径：effect-decoding ——
{
  assert.equal(validateOfficialEffectDecoding([]).ok, false);
}
{
  const base = {
    schemaVersion: 1,
    sourceMetadata: {},
    summary: { total: 2 },
    records: [{ id: "E1" }, { id: "E2" }],
  };
  assert.equal(validateOfficialEffectDecoding(base).ok, true);

  const missingRecords = { ...base };
  delete missingRecords.records;
  assert.equal(validateOfficialEffectDecoding(missingRecords).ok, false);

  const countMismatch = { ...base, summary: { total: 1 } };
  assert.equal(validateOfficialEffectDecoding(countMismatch).ok, false);
}

console.log("dataValidation tests passed");
