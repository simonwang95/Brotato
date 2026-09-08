import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CHARACTER_NAME_KEY_OVERRIDES,
  WEAPON_SET_LABELS,
  displayNameFromNameKey,
  normalizeTag,
  setIdFromPath,
} from "../src/officialCatalog.js";

// ---------------------------------------------------------------------------
// displayNameFromNameKey：统一前缀剥离 + 缩写保留
// ---------------------------------------------------------------------------
assert.equal(displayNameFromNameKey("WEAPON_SMG"), "SMG", "weapon SMG keeps acronym");
assert.equal(displayNameFromNameKey("WEAPON_DEX_PISTOL"), "DEX Pistol", "weapon DEX keeps acronym");
assert.equal(displayNameFromNameKey("ITEM_HEALING_POTION"), "Healing Potion", "item prefix stripped");
assert.equal(displayNameFromNameKey("CHARACTER_ONE_ARM"), "One Arm", "character prefix stripped");
assert.equal(displayNameFromNameKey("CHARACTER_TECHNOMAGE"), "Technomage", "character name capitalized");

// ---------------------------------------------------------------------------
// setIdFromPath：锚定匹配优先，通用匹配回退
// ---------------------------------------------------------------------------
assert.equal(
  setIdFromPath("res://items/sets/blade/blade_set_data.tres"),
  "blade",
  "anchored set path should resolve",
);
assert.equal(
  setIdFromPath("res://dlcs/dlc_1/sets/musical/musical_set_data.tres"),
  "musical",
  "DLC set path should resolve",
);
assert.equal(setIdFromPath("res://items/sets/fire/"), "fire", "generic /sets/<id>/ fallback");
assert.equal(setIdFromPath("res://items/other/thing.tres"), null, "non-set path should return null");
assert.equal(setIdFromPath(null), null, "null should return null");
assert.equal(setIdFromPath(""), null, "empty string should return null");

// ---------------------------------------------------------------------------
// WEAPON_SET_LABELS：17 个套装，统一命名（刀刃 / 火焰 / 辅助）
// ---------------------------------------------------------------------------
assert.equal(Object.keys(WEAPON_SET_LABELS).length, 17, "17 weapon sets expected");
assert.equal(WEAPON_SET_LABELS.blade, "刀刃");
assert.equal(WEAPON_SET_LABELS.fire, "火焰");
assert.equal(WEAPON_SET_LABELS.support, "辅助");
assert.equal(WEAPON_SET_LABELS.medieval, "中世纪");
for (const [setId, label] of Object.entries(WEAPON_SET_LABELS)) {
  assert.equal(typeof label, "string", `label for ${setId} should be a string`);
  assert.ok(label.length > 0, `label for ${setId} should not be empty`);
}

// ---------------------------------------------------------------------------
// CHARACTER_NAME_KEY_OVERRIDES / normalizeTag
// ---------------------------------------------------------------------------
assert.equal(CHARACTER_NAME_KEY_OVERRIDES.oneArmed, "CHARACTER_ONE_ARM");
assert.equal(normalizeTag("Blade"), "blade");
assert.equal(normalizeTag("SUPPORT"), "support");

// ---------------------------------------------------------------------------
// 单一来源回归：重复实现不得复活（P2-5 验收：关键 Schema 只有一个来源）
// ---------------------------------------------------------------------------
const STRATEGY_GENERATOR_MODULES = [
  "src/strategyGenerator/access.js", "src/strategyGenerator/resolution.js", "src/strategyGenerator/tags.js",
  "src/strategyGenerator/effects.js", "src/strategyGenerator/scoring.js", "src/strategyGenerator/evidence.js",
  "src/strategyGenerator/format.js", "src/strategyGenerator/index.js",
];
const REGISTRY_PATTERNS = ["const WEAPON_SET_LABELS", "const CHARACTER_NAME_KEY_OVERRIDES", "function displayNameFromNameKey", "function setIdFromPath", "function normalizeTag"];
const COMPENDIUM_MODULES = [
  "src/compendium/labels.js", "src/compendium/format.js", "src/compendium/build.js", "src/compendium/index.js",
];
const COMPENDIUM_PATTERNS = ["const SET_LABELS", "const CHARACTER_NAME_KEY_OVERRIDES", "function displayNameFromNameKey", "function setIdFromPath"];
const SINGLE_SOURCE_RULES = [
  ...STRATEGY_GENERATOR_MODULES.map((file) => [file, REGISTRY_PATTERNS]),
  ...COMPENDIUM_MODULES.map((file) => [file, COMPENDIUM_PATTERNS]),
  ["src/app.js", ["function parseJsonFromText"]],
  ["src/ocrService.js", ["export function parseJsonFromText"]],
];
for (const [file, forbidden] of SINGLE_SOURCE_RULES) {
  const source = readFileSync(file, "utf8");
  for (const pattern of forbidden) {
    assert.ok(
      !source.includes(pattern),
      `${file} 不应再定义 ${pattern}（应引用 officialCatalog / textParse 单一来源）`,
    );
  }
}

console.log("registry tests passed");
