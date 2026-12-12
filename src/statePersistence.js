import {
  STAT_FIELD_SCHEMAS,
  WEAPON_FIELD_SCHEMAS,
  SCALING_FIELD_SCHEMAS,
  ITEM_DELTA_FIELD_SCHEMAS,
  COMBAT_CONTEXT_FIELD_SCHEMAS,
  validateNumberValue,
} from "./fieldSchema.js";
import { DEFAULT_STATS, DEFAULT_WEAPON, DEFAULT_ITEM_DELTA } from "./calculator.js";
import {
  DEFAULT_COMBAT_CONTEXT,
  getAvailableScenarios,
  getAvailableItemEffects,
} from "./scenarioData.js";
import {
  getAvailableCharacters,
  getAvailableModes,
  getAvailableDangerLevels,
  getAvailableDlcOptions,
  getAvailableUnlockOptions,
  getAvailablePreferences,
} from "./strategyGenerator/index.js";

import { COMPENDIUM_DLC_FILTERS, COMPENDIUM_TIER_FILTERS, COMPENDIUM_UNLOCK_FILTERS } from "./ui/compendiumRoute.js";

// P2-3：草稿 / 分享链接的持久化层。
// 所有写入 localStorage 或分享 URL 的数值都先经过 fieldSchema 的
// validateNumberValue 校验；非法值回退默认值，坏数据不会污染运行状态。
export const DRAFT_STORAGE_KEY = "brotato-lab-draft-v1";
export const DRAFT_VERSION = 1;

const ROUNDING_MODES = ["none", "floor", "round", "ceil"];
const SIMULATOR_MODES = ["basic", "advanced"];
const PAGE_IDS = ["guide", "compendium", "simulator"];
const COMPENDIUM_TAB_IDS = ["characters", "weapons", "items"];

const SCENARIO_IDS = getAvailableScenarios().map((entry) => entry.id);
const ITEM_EFFECT_IDS = getAvailableItemEffects().map((entry) => entry.id);
const CHARACTER_IDS = getAvailableCharacters().map((entry) => entry.id);
const MODE_IDS = getAvailableModes().map((entry) => entry.id);
const DANGER_IDS = getAvailableDangerLevels().map((entry) => entry.id);
const DLC_IDS = getAvailableDlcOptions().map((entry) => entry.id);
const UNLOCK_IDS = getAvailableUnlockOptions().map((entry) => entry.id);
const PREFERENCE_IDS = getAvailablePreferences().map((entry) => entry.id);

const NUMERIC_GROUPS = {
  stats: { schemas: STAT_FIELD_SCHEMAS, defaults: DEFAULT_STATS },
  weapon: { schemas: WEAPON_FIELD_SCHEMAS, defaults: DEFAULT_WEAPON },
  scaling: { schemas: SCALING_FIELD_SCHEMAS, defaults: DEFAULT_WEAPON.scaling },
  itemDelta: { schemas: ITEM_DELTA_FIELD_SCHEMAS, defaults: DEFAULT_ITEM_DELTA },
  combatContext: { schemas: COMBAT_CONTEXT_FIELD_SCHEMAS, defaults: DEFAULT_COMBAT_CONTEXT },
};

function defaultDraft() {
  const weaponNumbers = {};
  for (const [key, schema] of Object.entries(WEAPON_FIELD_SCHEMAS)) {
    weaponNumbers[key] = DEFAULT_WEAPON[schema.key];
  }
  return {
    version: DRAFT_VERSION,
    savedAt: new Date().toISOString(),
    page: "guide",
    compendium: { tab: "characters", search: "", dlc: "all", tier: "all", unlock: "all" },
    stats: { ...DEFAULT_STATS },
    weapon: {
      name: DEFAULT_WEAPON.name,
      ...weaponNumbers,
      scaling: { ...DEFAULT_WEAPON.scaling },
    },
    itemDelta: { ...DEFAULT_ITEM_DELTA },
    combatContext: { ...DEFAULT_COMBAT_CONTEXT },
    roundingMode: "none",
    scenarioId: "normalWave",
    itemEffectId: "none",
    strategy: {
      character: "ranger",
      mode: "normal20",
      danger: "danger0",
      dlc: "allowDlc",
      unlock: "allowUnlocks",
      preference: "stable",
    },
    simulator: { character: "ranger", mode: "basic" },
  };
}

// 从运行状态收集一份草稿（collectDraft 不做校验，校验在 validateDraft / 读取侧）。
export function collectDraft(state) {
  return {
    version: DRAFT_VERSION,
    savedAt: new Date().toISOString(),
    page: state.activePage,
    compendium: {
      view: state.compendiumPage,
      page: state.compendiumPageNumber ?? 1,
      expanded: Boolean(state.compendiumExpanded),
      tab: state.compendiumTab,
      search: state.compendiumSearch,
      dlc: state.compendiumDlcFilter,
      tier: state.compendiumTierFilter,
      unlock: state.compendiumUnlockFilter,
    },
    stats: { ...state.stats },
    weapon: { ...state.weapon, scaling: { ...state.weapon.scaling } },
    itemDelta: { ...state.itemDelta },
    combatContext: { ...state.combatContext },
    roundingMode: state.roundingMode,
    scenarioId: state.scenarioId,
    itemEffectId: state.itemEffectId,
    strategy: {
      character: state.strategyCharacter,
      mode: state.strategyMode,
      danger: state.strategyDanger,
      dlc: state.strategyDlc,
      unlock: state.strategyUnlock,
      preference: state.strategyPreference,
    },
    simulator: {
      character: state.simulatorCharacter,
      mode: state.simulatorMode,
    },
  };
}

function pickEnum(value, allowed, fallback, errors, label) {
  if (typeof value === "string" && allowed.includes(value)) return value;
  errors.push(`${label} 无效，已回退默认值`);
  return fallback;
}

function sanitizeSearch(value) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, 100);
}

function sanitizeWeaponName(value) {
  if (typeof value !== "string") return DEFAULT_WEAPON.name;
  const trimmed = value.trim().slice(0, 80);
  return trimmed || DEFAULT_WEAPON.name;
}

function recordId(value) {
  return typeof value === "string" && /^weapon_[a-z0-9_]{1,96}$/.test(value) ? value : "";
}

// v1 旧数字组的顺序固定，新字段只能从末尾追加。
const LEGACY_LENGTHS = { n: 15, w: 12, sc: 4, d: 15, x: 22 };

function validateNumericGroup(rawGroup, { schemas, defaults }, errors, label) {
  const source = rawGroup && typeof rawGroup === "object" ? rawGroup : {};
  const out = {};
  const group = { stats: "n", itemDelta: "d", weapon: "w", "weapon.scaling": "sc", combatContext: "x" }[label];
  for (const [index, schema] of Object.values(schemas).entries()) {
    // 本地旧草稿按字段名存储，新字段缺失时直接补默认值。
    if (index >= LEGACY_LENGTHS[group] && !Object.hasOwn(source, schema.key)) {
      out[schema.key] = defaults[schema.key];
      continue;
    }
    const result = validateNumberValue(source[schema.key], schema);
    if (result.ok) {
      out[schema.key] = result.value;
    } else {
      out[schema.key] = defaults[schema.key];
      errors.push(`${label}.${schema.key} 无效，已回退默认值`);
    }
  }
  return out;
}

// 校验一份草稿（来自 localStorage 或分享链接）。
// 版本不匹配（含未来版本）整体拒绝；单字段非法只回退该字段默认值。
export function validateDraft(raw) {
  const errors = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, draft: null, errors: ["草稿不是有效对象"] };
  }
  if (raw.version !== DRAFT_VERSION) {
    return {
      ok: false,
      draft: null,
      errors: [`不支持的草稿版本：${String(raw.version)}`],
    };
  }
  const draft = {
    version: DRAFT_VERSION,
    savedAt: typeof raw.savedAt === "string" ? raw.savedAt : new Date().toISOString(),
    page: pickEnum(raw.page, PAGE_IDS, "guide", errors, "page"),
    compendium: {
      view: raw.compendium?.view === "detail" ? "detail" : "overview",
      page: Number.isSafeInteger(raw.compendium?.page) && raw.compendium.page > 0 ? raw.compendium.page : 1,
      expanded: raw.compendium?.expanded === true,
      tab: pickEnum(raw.compendium?.tab, COMPENDIUM_TAB_IDS, "characters", errors, "compendium.tab"),
      search: sanitizeSearch(raw.compendium?.search),
      dlc: pickEnum(raw.compendium?.dlc, COMPENDIUM_DLC_FILTERS, "all", errors, "compendium.dlc"),
      tier: pickEnum(raw.compendium?.tier, COMPENDIUM_TIER_FILTERS, "all", errors, "compendium.tier"),
      unlock: pickEnum(raw.compendium?.unlock, COMPENDIUM_UNLOCK_FILTERS, "all", errors, "compendium.unlock"),
    },
    stats: validateNumericGroup(raw.stats, NUMERIC_GROUPS.stats, errors, "stats"),
    itemDelta: validateNumericGroup(raw.itemDelta, NUMERIC_GROUPS.itemDelta, errors, "itemDelta"),
    combatContext: validateNumericGroup(raw.combatContext, NUMERIC_GROUPS.combatContext, errors, "combatContext"),
    roundingMode: pickEnum(raw.roundingMode, ROUNDING_MODES, "none", errors, "roundingMode"),
    scenarioId: pickEnum(raw.scenarioId, SCENARIO_IDS, "normalWave", errors, "scenarioId"),
    itemEffectId: pickEnum(raw.itemEffectId, ITEM_EFFECT_IDS, "none", errors, "itemEffectId"),
    strategy: {
      character: pickEnum(raw.strategy?.character, CHARACTER_IDS, "ranger", errors, "strategy.character"),
      mode: pickEnum(raw.strategy?.mode, MODE_IDS, "normal20", errors, "strategy.mode"),
      danger: pickEnum(raw.strategy?.danger, DANGER_IDS, "danger0", errors, "strategy.danger"),
      dlc: pickEnum(raw.strategy?.dlc, DLC_IDS, "allowDlc", errors, "strategy.dlc"),
      unlock: pickEnum(raw.strategy?.unlock, UNLOCK_IDS, "allowUnlocks", errors, "strategy.unlock"),
      preference: pickEnum(raw.strategy?.preference, PREFERENCE_IDS, "stable", errors, "strategy.preference"),
    },
    simulator: {
      character: pickEnum(raw.simulator?.character, CHARACTER_IDS, "ranger", errors, "simulator.character"),
      mode: pickEnum(raw.simulator?.mode, SIMULATOR_MODES, "basic", errors, "simulator.mode"),
    },
  };
  draft.weapon = {
    name: sanitizeWeaponName(raw.weapon?.name),
    recordId: recordId(raw.weapon?.recordId),
    ...validateNumericGroup(raw.weapon, NUMERIC_GROUPS.weapon, errors, "weapon"),
    scaling: validateNumericGroup(raw.weapon?.scaling, NUMERIC_GROUPS.scaling, errors, "weapon.scaling"),
  };
  return { ok: true, draft, errors };
}

// 把校验通过的草稿写回运行状态。
export function applyDraft(state, draft) {
  state.activePage = draft.page;
  state.compendiumTab = draft.compendium.tab;
  state.compendiumPage = draft.compendium.view ?? "overview";
  state.compendiumPageNumber = draft.compendium.page ?? 1;
  state.compendiumExpanded = draft.compendium.expanded ?? false;
  state.compendiumTarget = "";
  state.compendiumSearch = draft.compendium.search;
  state.compendiumSearchDraft = draft.compendium.search;
  state.compendiumDlcFilter = draft.compendium.dlc;
  state.compendiumTierFilter = draft.compendium.tier;
  state.compendiumUnlockFilter = draft.compendium.unlock;
  state.stats = { ...draft.stats };
  state.weapon = {
    ...structuredClone(DEFAULT_WEAPON),
    ...draft.weapon,
    scaling: { ...DEFAULT_WEAPON.scaling, ...draft.weapon.scaling },
  };
  state.itemDelta = { ...draft.itemDelta };
  state.combatContext = { ...draft.combatContext };
  state.roundingMode = draft.roundingMode;
  state.scenarioId = draft.scenarioId;
  state.itemEffectId = draft.itemEffectId;
  state.strategyCharacter = draft.strategy.character;
  state.strategyMode = draft.strategy.mode;
  state.strategyDanger = draft.strategy.danger;
  state.strategyDlc = draft.strategy.dlc;
  state.strategyUnlock = draft.strategy.unlock;
  state.strategyPreference = draft.strategy.preference;
  state.simulatorCharacter = draft.simulator.character;
  state.simulatorMode = draft.simulator.mode;
}

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function saveDraft(state) {
  const store = storage();
  if (!store) return false;
  try {
    store.setItem(DRAFT_STORAGE_KEY, JSON.stringify(collectDraft(state)));
    return true;
  } catch {
    return false;
  }
}

export function loadDraft() {
  const store = storage();
  if (!store) return { ok: false, draft: null, errors: ["本地存储不可用"] };
  let text = null;
  try {
    text = store.getItem(DRAFT_STORAGE_KEY);
  } catch {
    return { ok: false, draft: null, errors: ["本地存储不可用"] };
  }
  if (!text) return { ok: false, draft: null, errors: ["没有已保存的草稿"] };
  let raw = null;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { ok: false, draft: null, errors: [`草稿解析失败：${error.message}`] };
  }
  return validateDraft(raw);
}

export function clearDraft() {
  const store = storage();
  if (!store) return false;
  try {
    store.removeItem(DRAFT_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

// 分享链接：URL 命名参数 + 数值组紧凑编码（按 Schema 顺序以 "," 连接；
// 不能用 "."，小数本身含点，会产生歧义）。
const SHARE_PREFIX = "#simulator?";

function encodeNumericGroup(source, schemas) {
  return Object.values(schemas)
    .map((schema) => {
      const result = validateNumberValue(source?.[schema.key], schema);
      return String(result.ok ? result.value : schema.default);
    })
    .join(",");
}

export function buildShareHash(state) {
  const params = new URLSearchParams();
  params.set("v", "2");
  params.set("name", sanitizeWeaponName(state.weapon.name));
  params.set("id", recordId(state.weapon.recordId));
  params.set("c", state.simulatorCharacter);
  params.set("m", state.simulatorMode);
  params.set("n", encodeNumericGroup(state.stats, STAT_FIELD_SCHEMAS));
  params.set("w", encodeNumericGroup(state.weapon, WEAPON_FIELD_SCHEMAS));
  params.set("sc", encodeNumericGroup(state.weapon.scaling, SCALING_FIELD_SCHEMAS));
  params.set("d", encodeNumericGroup(state.itemDelta, ITEM_DELTA_FIELD_SCHEMAS));
  params.set("x", encodeNumericGroup(state.combatContext, COMBAT_CONTEXT_FIELD_SCHEMAS));
  params.set("r", state.roundingMode);
  params.set("s", state.scenarioId);
  params.set("e", state.itemEffectId);
  params.set("p", state.strategyCharacter);
  params.set("q", state.strategyMode);
  params.set("fl", state.strategyDanger);
  params.set("dl", state.strategyDlc);
  params.set("ul", state.strategyUnlock);
  params.set("pf", state.strategyPreference);
  return `${SHARE_PREFIX}${params.toString()}`;
}

// 解析分享链接：永不抛异常；非法参数忽略或回退默认值，并在 errors 中说明。
export function parseShareHash(hash, base = defaultDraft()) {
  if (typeof hash !== "string" || !hash.startsWith(SHARE_PREFIX)) {
    return { ok: false, draft: null, errors: ["不是模拟器分享链接"] };
  }
  let params;
  try {
    params = new URLSearchParams(hash.slice(SHARE_PREFIX.length));
  } catch (error) {
    return { ok: false, draft: null, errors: [`分享链接解析失败：${error.message}`] };
  }
  const errors = [];
  const legacy = !params.has("v");
  if (!legacy && params.get("v") !== "2") {
    return { ok: false, draft: null, errors: ["不支持的分享版本"] };
  }
  let applied = 0;
  const draft = structuredClone(base);
  draft.page = "simulator";

  const getEnum = (key, allowed) => {
    const value = params.get(key);
    if (value === null || value === "") return null;
    if (allowed.includes(value)) {
      applied++;
      return value;
    }
    errors.push(`参数 ${key} 无效，已忽略`);
    return null;
  };

  const getGroup = (key, schemas, defaults, target) => {
    const value = params.get(key);
    if (value === null || value === "") return;
    const entries = Object.values(schemas);
    const parts = value.split(",");
    // 1.2.0.6 在 v2 分享链接的第 16 位追加生命再生缩放。
    const oldGroup = legacy ? parts.length === LEGACY_LENGTHS[key] : key === "sc" && parts.length === 15;
    if (!oldGroup && parts.length !== entries.length) {
      errors.push(`参数 ${key} 有 ${parts.length} 个值，期望 ${entries.length} 个，已忽略`);
      return;
    }
    const previous = applied;
    entries.forEach((schema, index) => {
      if (index >= parts.length) {
        if (applied > previous) target[schema.key] = defaults[schema.key];
        return;
      }
      const result = validateNumberValue(parts[index], schema);
      if (result.ok) {
        applied++;
        target[schema.key] = result.value;
      } else {
        errors.push(`参数 ${key} 的 ${schema.key} 无效，已保留原值`);
      }
    });
  };

  const simulatorCharacter = getEnum("c", CHARACTER_IDS);
  if (simulatorCharacter) draft.simulator.character = simulatorCharacter;
  const simulatorMode = getEnum("m", SIMULATOR_MODES);
  if (simulatorMode) draft.simulator.mode = simulatorMode;
  getGroup("n", STAT_FIELD_SCHEMAS, DEFAULT_STATS, draft.stats);
  const beforeWeapon = applied;
  getGroup("w", WEAPON_FIELD_SCHEMAS, DEFAULT_WEAPON, draft.weapon);
  getGroup("sc", SCALING_FIELD_SCHEMAS, DEFAULT_WEAPON.scaling, draft.weapon.scaling);
  if (applied > beforeWeapon) {
    if (params.has("name") || legacy) draft.weapon.name = sanitizeWeaponName(params.get("name"));
    draft.weapon.recordId = recordId(params.get("id"));
  }
  getGroup("d", ITEM_DELTA_FIELD_SCHEMAS, DEFAULT_ITEM_DELTA, draft.itemDelta);
  getGroup("x", COMBAT_CONTEXT_FIELD_SCHEMAS, DEFAULT_COMBAT_CONTEXT, draft.combatContext);
  const roundingMode = getEnum("r", ROUNDING_MODES);
  if (roundingMode) draft.roundingMode = roundingMode;
  const scenarioId = getEnum("s", SCENARIO_IDS);
  if (scenarioId) draft.scenarioId = scenarioId;
  const itemEffectId = getEnum("e", ITEM_EFFECT_IDS);
  if (itemEffectId) draft.itemEffectId = itemEffectId;
  const strategyCharacter = getEnum("p", CHARACTER_IDS);
  if (strategyCharacter) draft.strategy.character = strategyCharacter;
  const strategyMode = getEnum("q", MODE_IDS);
  if (strategyMode) draft.strategy.mode = strategyMode;
  const strategyDanger = getEnum("fl", DANGER_IDS);
  if (strategyDanger) draft.strategy.danger = strategyDanger;
  const strategyDlc = getEnum("dl", DLC_IDS);
  if (strategyDlc) draft.strategy.dlc = strategyDlc;
  const strategyUnlock = getEnum("ul", UNLOCK_IDS);
  if (strategyUnlock) draft.strategy.unlock = strategyUnlock;
  const strategyPreference = getEnum("pf", PREFERENCE_IDS);
  if (strategyPreference) draft.strategy.preference = strategyPreference;

  if (!applied) return { ok: false, draft: null, errors: [...errors, "没有有效分享参数"] };
  return { ok: true, draft, errors };
}
