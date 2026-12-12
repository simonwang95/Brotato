import {
  DEFAULT_ITEM_DELTA,
  DEFAULT_STATS,
  DEFAULT_WEAPON,
  DAMAGE_TYPES,
  compareItem,
} from "./calculator.js";
import { calculateScenarioDps } from "./scenarioCalculator.js";
import {
  DEFAULT_COMBAT_CONTEXT,
  getAvailableItemEffects,
  getAvailableScenarios,
} from "./scenarioData.js";
import { buildCompendium, characterNameKey, findCharacterRecord } from "./compendium/index.js";
import {
  generateStrategyGuide,
  getAvailableCharacters,
  getAvailableDangerLevels,
  getAvailableDlcOptions,
  getAvailableModes,
  getAvailablePreferences,
  getAvailableUnlockOptions,
} from "./strategyGenerator/index.js";
import { weaponRecordToSimulator } from "./weaponImport.js";
import {
  saveDraft,
  loadDraft,
  clearDraft,
  applyDraft,
  collectDraft,
  buildShareHash,
  parseShareHash,
} from "./statePersistence.js";
import { escapeHtml, metric, metricDelta, renderList } from "./renderUtils.js";
import { readImageDimensions } from "./imageValidation.js";
import {
  COMBAT_CONTEXT_FIELD_SCHEMAS,
  ITEM_DELTA_FIELD_SCHEMAS,
  SCALING_FIELD_SCHEMAS,
  STAT_FIELD_SCHEMAS,
  WEAPON_FIELD_SCHEMAS,
  labelMap,
  validateNumberValue,
  toNumeric,
} from "./fieldSchema.js";
import { compendiumHash, parseCompendiumHash, compendiumWindow } from "./ui/compendiumRoute.js";
import { DATASETS, pageDatasets, loadDataFile, describeLoadError, invalidateManifest } from "./dataLoader.js";
import { parseJsonFromText } from "./textParse.js";


// 标签统一来自 fieldSchema 注册表，保证 UI 文案与约束同源（P1-3）。
import { findCharacterIdByName, normalizeParsedSimulatorData, parseOcrStatsFromText } from "./ui/simulatorParse.js";
import { OCR_MAX_FILE_BYTES, fileLooksLikeAcceptedImage, prepareScreenshot } from "./ui/ocrAdapter.js";
import { breakdownRows, compendiumDetailHref, formatNumber, renderCandidateBadges, renderCandidateGroup, renderCatalogCompendiumCard, renderCharacterCompendiumCard, renderDecodeStatus, renderEvidenceLegend, renderGuideCatalogLink, renderPriorityList, renderRecommendationBreakdown, renderWeaponImport, scenarioRows } from "./ui/render.js";

const statLabels = labelMap(STAT_FIELD_SCHEMAS);
const combatContextLabels = labelMap(COMBAT_CONTEXT_FIELD_SCHEMAS);
const scalingLabels = labelMap(SCALING_FIELD_SCHEMAS);
const itemDeltaLabels = labelMap(ITEM_DELTA_FIELD_SCHEMAS);
const weaponLabels = { name: "武器名", ...labelMap(WEAPON_FIELD_SCHEMAS) };

// 高级武器参数（基础模式隐藏，高级模式折叠展示）：穿透 / 弹射 / 爆炸 / 缩放
const ADVANCED_WEAPON_KEYS = [
  "piercing",
  "piercingDamageMultiplier",
  "bounces",
  "bounceDamageMultiplier",
  "explosionTargets",
  "explosionDamageMultiplier",
  "bossDamagePercent",
  "highHealthDamagePercent",
  "lowHealthDamagePercent",
  "lowHealthUptimePercent",
];

// 高级场景参数分组（基础模式隐藏，高级模式按组折叠展示）
const COMBAT_CONTEXT_GROUPS = [
  { id: "base", title: "基础场景", keys: ["enemyArmor", "averageEnemyHp", "positioningHitLoss"] },
  { id: "burn", title: "燃烧", keys: ["burnBaseDamage", "burnElementalScaling", "burnApplicationChance", "burnDuration", "burnTickRate", "burnSpreadChance", "burnSpreadTargets"] },
  { id: "curse", title: "诅咒", keys: ["curseIntensity", "curseEnemyPowerPerPoint", "curseRewardPerPoint"] },
  { id: "structure", title: "结构物", keys: ["structureCount", "structureBaseDamage", "structureCooldown", "structureEngineeringScaling", "structureUptime", "structureHitChance", "structureTargets"] },
  { id: "speed", title: "移速规避", keys: ["speedAvoidancePerPoint", "speedAvoidanceCap"] },
];

// fieldId -> 中文标签，供结果区提示“哪个字段无法计算”（P1-3）。
const FIELD_LABEL_BY_ID = {};
Object.values(STAT_FIELD_SCHEMAS).forEach((s) => (FIELD_LABEL_BY_ID[`stats:${s.key}`] = s.label));
Object.values(WEAPON_FIELD_SCHEMAS).forEach((s) => (FIELD_LABEL_BY_ID[`weapon:${s.key}`] = s.label));
Object.values(SCALING_FIELD_SCHEMAS).forEach((s) => (FIELD_LABEL_BY_ID[`scaling:${s.key}`] = s.label));
Object.values(ITEM_DELTA_FIELD_SCHEMAS).forEach((s) => (FIELD_LABEL_BY_ID[`itemDelta:${s.key}`] = s.label));
Object.values(COMBAT_CONTEXT_FIELD_SCHEMAS).forEach((s) => (FIELD_LABEL_BY_ID[`context:${s.key}`] = s.label));

function fieldLabelFor(fieldId) {
  return FIELD_LABEL_BY_ID[fieldId] ?? fieldId;
}

const state = {
  stats: { ...DEFAULT_STATS },
  weapon: structuredClone(DEFAULT_WEAPON),
  itemDelta: { ...DEFAULT_ITEM_DELTA },
  roundingMode: "none",
  // 当前被标记为非法的数字字段：fieldId -> 中文错误说明（P1-3）。
  // 非法输入不会写入 state.stats/weapon/itemDelta/combatContext，
  // 计算继续使用最近一次有效值，结果区会明确提示哪些字段无法计算。
  invalidFields: {},
  scenarioId: "normalWave",
  itemEffectId: "none",
  combatContext: { ...DEFAULT_COMBAT_CONTEXT },
  strategyCharacter: "ranger",
  strategyMode: "normal20",
  strategyDanger: "danger0",
  strategyDlc: "allowDlc",
  strategyUnlock: "allowUnlocks",
  strategyPreference: "stable",
  simulatorCharacter: "ranger",
  // 模拟器基础/高级模式：基础模式隐藏高级武器参数与高级场景参数
  simulatorMode: "basic",
  officialCatalog: null,
  catalogLoadState: "idle",
  catalogLoadError: "",
  officialLocalization: null,
  localizationLoadState: "idle",
  localizationLoadError: "",
  officialUnlocks: null,
  unlocksLoadState: "idle",
  unlocksLoadError: "",
  officialEffectDecoding: null,
  effectDecodingLoadState: "idle",
  effectDecodingLoadError: "",
  activePage: "guide",
  compendiumPage: "overview",
  compendiumTab: "characters",
  compendiumSearch: "",
  compendiumTarget: "",
  compendiumSearchDraft: "",
  compendiumPageNumber: 1,
  compendiumExpanded: false,
  // 图鉴筛选（武器/物品）
  compendiumDlcFilter: "all",
  compendiumTierFilter: "all",
  compendiumUnlockFilter: "all",
  screenshotParse: {
    status: "idle",
    message: "",
    rawText: "",
    parsed: null,
  },
  ocr: {
    // checking | available | unavailable
    status: "checking",
    // local | production
    mode: null,
    // 请求序号：过期响应不能覆盖当前状态
    requestSeq: 0,
    inFlight: false,
  },
};

const compendiumTabs = {
  characters: {
    title: "角色",
    description: "查看全角色中文名、流派定位、攻略摘要和解锁条件维护状态。",
  },
  weapons: {
    title: "武器",
    description: "查看全武器中文名、价格区间、阶级、套装、掉落状态和策略属性说明。",
  },
  items: {
    title: "物品",
    description: "查看全物品中文名、价格、阶级、掉落/解锁状态和策略属性说明。",
  },
};

const compendiumTabIds = Object.keys(compendiumTabs);
const pageIds = ["compendium", "guide", "simulator"];

const $ = (selector) => document.querySelector(selector);

function createNumberField({ label, value, schema, fieldId, onInput }) {
  const wrapper = document.createElement("label");
  wrapper.className = "field";

  const span = document.createElement("span");
  span.textContent = label;

  const input = document.createElement("input");
  input.type = "number";
  input.step = String(schema.step);
  input.min = String(schema.min);
  input.max = String(schema.max);
  // 显示值必须与传入计算器的值一致（fieldSchema 约定）：不做展示层舍入。
  // 完整精度直接显示（如 2 帧武器冷却 0.03333333333333333 秒），
  // 用户重新输入所见值时计算结果不变。
  input.value = value;
  input.setAttribute("aria-label", label);

  const errorEl = document.createElement("small");
  errorEl.className = "field-error";
  errorEl.hidden = true;

  input.dataset.field = fieldId;
  errorEl.id = "field-error-" + fieldId;
  input.setAttribute("aria-describedby", errorEl.id);
  const existingError = state.invalidFields[fieldId];
  if (existingError) {
    input.setAttribute("aria-invalid", "true");
    input.classList.add("invalid");
    errorEl.textContent = existingError;
    errorEl.hidden = false;
  }

  input.addEventListener("input", () => {
    const result = validateNumberValue(input.value === "" ? "" : input.valueAsNumber, schema);
    if (result.ok) {
      input.removeAttribute("aria-invalid");
      input.classList.remove("invalid");
      errorEl.hidden = true;
      errorEl.textContent = "";
      delete state.invalidFields[fieldId];
      if (fieldId.startsWith("weapon:") || fieldId.startsWith("scaling:")) clearWeaponSource();
      onInput(result.value);
    } else {
      // 非法输入：保留原输入并明确报错，不写入 state，停止对应计算（P1-3）。
      input.setAttribute("aria-invalid", "true");
      input.classList.add("invalid");
      errorEl.textContent = result.error;
      errorEl.hidden = false;
      state.invalidFields[fieldId] = result.error;
      renderResults();
    }
  });

  wrapper.append(span, input, errorEl);
  return wrapper;
}

// 重建某组字段前，清掉该组遗留的非法标记，避免“输入显示有效值却挂着错误”。
function clearInvalidFields(prefix) {
  Object.keys(state.invalidFields).forEach((key) => {
    if (key.startsWith(prefix)) delete state.invalidFields[key];
  });
}

function createTextField({ label, value, onInput }) {
  const wrapper = document.createElement("label");
  wrapper.className = "field";

  const span = document.createElement("span");
  span.textContent = label;

  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  input.addEventListener("input", () => onInput(input.value));

  wrapper.append(span, input);
  return wrapper;
}

function renderStatFields() {
  const root = $("#stats-fields");
  root.replaceChildren();
  clearInvalidFields("stats:");

  Object.entries(statLabels).forEach(([key, label]) => {
    root.append(
      createNumberField({
        label,
        value: state.stats[key],
        schema: STAT_FIELD_SCHEMAS[key],
        fieldId: `stats:${key}`,
        onInput: (value) => {
          state.stats[key] = value;
          renderResults();
        },
      }),
    );
  });
}

// 展开状态是临时界面偏好，不写入分享参数，也不会把预览提交成草稿。
const openAdvancedGroups = new Set();
function advancedGroup(id, title) {
  const detail = document.createElement("details");
  detail.className = "sim-advanced-group";
  detail.open = openAdvancedGroups.has(id);
  detail.addEventListener("toggle", () => {
    if (!detail.isConnected) return;
    if (detail.open) openAdvancedGroups.add(id);
    else openAdvancedGroups.delete(id);
  });
  const summary = document.createElement("summary");
  summary.textContent = title;
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "secondary reset-group";
  reset.textContent = "恢复本组默认值";
  reset.setAttribute("aria-label", "恢复本组默认值，" + title);
  reset.addEventListener("click", () => {
    pushUndo();
    for (const input of detail.querySelectorAll("input[data-field]")) {
      const [group, key] = input.dataset.field.split(":");
      const [values, defaults] = group === "context" ? [state.combatContext, DEFAULT_COMBAT_CONTEXT]
        : group === "scaling" ? [state.weapon.scaling, DEFAULT_WEAPON.scaling] : [state.weapon, DEFAULT_WEAPON];
      values[key] = defaults[key];
      input.value = String(values[key]);
      input.removeAttribute("aria-invalid");
      input.classList.remove("invalid");
      input.nextElementSibling.hidden = true;
      input.nextElementSibling.textContent = "";
      delete state.invalidFields[input.dataset.field];
    }
    renderWeaponSource();
    renderResults();
    announceTo("calc-live-status", title + "已恢复默认值，可撤销");
  });
  detail.append(summary, reset);
  return detail;
}

function advancedChangeCount() {
  return ADVANCED_WEAPON_KEYS.filter((key) => state.weapon[key] !== DEFAULT_WEAPON[key]).length
    + DAMAGE_TYPES.filter((key) => state.weapon.scaling[key] !== DEFAULT_WEAPON.scaling[key]).length
    + Object.keys(DEFAULT_COMBAT_CONTEXT).filter((key) => state.combatContext[key] !== DEFAULT_COMBAT_CONTEXT[key]).length;
}

function renderWeaponFields() {
  const root = $("#weapon-fields");
  root.replaceChildren();
  clearInvalidFields("weapon:");
  clearInvalidFields("scaling:");

  const advanced = state.simulatorMode === "advanced";

  root.append(
    createTextField({
      label: weaponLabels.name,
      value: state.weapon.name,
      onInput: (value) => {
        clearWeaponSource();
        state.weapon.name = value;
        renderResults();
      },
    }),
  );

  // 核心武器字段（基础 + 高级模式都显示）
  const coreKeys = ["quantity", "baseDamage", "cooldown", "hitsPerAttack", "critChance", "critMultiplier"];
  coreKeys.forEach((key) => {
    root.append(
      createNumberField({
        label: weaponLabels[key],
        value: state.weapon[key],
        schema: WEAPON_FIELD_SCHEMAS[key],
        fieldId: `weapon:${key}`,
        onInput: (value) => {
          state.weapon[key] = value;
          renderResults();
        },
      }),
    );
  });

  // 高级武器参数（仅高级模式，折叠展示）：穿透 / 弹射 / 爆炸 / 缩放
  if (advanced) {
    const advDetail = advancedGroup("weapon", "高级武器参数（穿透 / 弹射 / 爆炸 / 条件伤害 / 缩放）");
    const advFields = document.createElement("div");
    advFields.className = "fields";

    ADVANCED_WEAPON_KEYS.forEach((key) => {
      advFields.append(
        createNumberField({
          label: weaponLabels[key],
          value: state.weapon[key],
          schema: WEAPON_FIELD_SCHEMAS[key],
          fieldId: `weapon:${key}`,
          onInput: (value) => {
            state.weapon[key] = value;
            renderResults();
          },
        }),
      );
    });

    DAMAGE_TYPES.forEach((key) => {
      advFields.append(
        createNumberField({
          label: scalingLabels[key],
          value: state.weapon.scaling[key],
          schema: SCALING_FIELD_SCHEMAS[key],
          fieldId: `scaling:${key}`,
          onInput: (value) => {
            state.weapon.scaling[key] = value;
            renderResults();
          },
        }),
      );
    });

    advDetail.append(advFields);
    root.append(advDetail);
  }
}

function renderScenarioFields() {
  const root = $("#scenario-fields");
  root.replaceChildren();

  const scenarioField = document.createElement("label");
  scenarioField.className = "field";
  const scenarioLabel = document.createElement("span");
  scenarioLabel.textContent = "场景预设";
  const scenarioSelect = document.createElement("select");
  scenarioSelect.id = "scenario-select";
  scenarioSelect.append(
    ...getAvailableScenarios().map((scenario) => {
      const option = document.createElement("option");
      option.value = scenario.id;
      option.textContent = `${scenario.name}（${scenario.densityLabel}）`;
      return option;
    }),
  );
  scenarioSelect.value = state.scenarioId;
  scenarioSelect.addEventListener("change", () => {
    state.scenarioId = scenarioSelect.value;
    renderResults();
  });
  scenarioField.append(scenarioLabel, scenarioSelect);

  const itemEffectField = document.createElement("label");
  itemEffectField.className = "field";
  const itemEffectLabel = document.createElement("span");
  itemEffectLabel.textContent = "特殊道具触发";
  const itemEffectSelect = document.createElement("select");
  itemEffectSelect.id = "item-effect-select";
  itemEffectSelect.append(
    ...getAvailableItemEffects().map((itemEffect) => {
      const option = document.createElement("option");
      option.value = itemEffect.id;
      option.textContent = `${itemEffect.name}（${itemEffect.cnName}）`;
      return option;
    }),
  );
  itemEffectSelect.value = state.itemEffectId;
  itemEffectSelect.addEventListener("change", () => {
    state.itemEffectId = itemEffectSelect.value;
    renderResults();
  });
  itemEffectField.append(itemEffectLabel, itemEffectSelect);

  root.append(scenarioField, itemEffectField);

  // 高级场景参数：基础模式隐藏；高级模式按燃烧 / 诅咒 / 结构物等分组折叠展示
  clearInvalidFields("context:");
  if (state.simulatorMode === "advanced") {
    COMBAT_CONTEXT_GROUPS.forEach((group) => {
      const detail = advancedGroup(group.id, `${group.title}（${group.keys.length} 项）`);
      const fields = document.createElement("div");
      fields.className = "fields context-fields";
      group.keys.forEach((key) => {
        fields.append(
          createNumberField({
            label: combatContextLabels[key],
            value: state.combatContext[key],
            schema: COMBAT_CONTEXT_FIELD_SCHEMAS[key],
            fieldId: `context:${key}`,
            onInput: (value) => {
              state.combatContext[key] = value;
              renderResults();
            },
          }),
        );
      });
      detail.append(fields);
      root.append(detail);
    });
  }
}

function renderItemFields() {
  const root = $("#item-fields");
  root.replaceChildren();
  clearInvalidFields("itemDelta:");

  Object.entries(itemDeltaLabels).forEach(([key, label]) => {
    root.append(
      createNumberField({
        label,
        value: state.itemDelta[key],
        schema: ITEM_DELTA_FIELD_SCHEMAS[key],
        fieldId: `itemDelta:${key}`,
        onInput: (value) => {
          state.itemDelta[key] = value;
          renderResults();
        },
      }),
    );
  });
}

// 恢复模拟器默认值（角色属性 / 武器 / 道具变化 / 场景 / 战斗上下文 / 取整模式）
function restoreSimulatorDefaults() {
  pushUndo();
  state.stats = { ...DEFAULT_STATS };
  state.weapon = structuredClone(DEFAULT_WEAPON);
  state.itemDelta = { ...DEFAULT_ITEM_DELTA };
  state.roundingMode = "none";
  state.scenarioId = "normalWave";
  state.itemEffectId = "none";
  state.combatContext = { ...DEFAULT_COMBAT_CONTEXT };
  state.invalidFields = {};
  announceTo("calc-live-status", "已恢复默认参数");
  renderSimulator();
}

function clearWeaponSource() {
  delete state.weapon.recordId;
  renderWeaponSource();
}

function renderWeaponSource() {
  const el = $("#sim-weapon-source");
  const record = state.officialCatalog?.records.find((r) =>
    r.kind === "weapon" && r.id === state.weapon.recordId);
  let message = "";
  if (record) {
    const original = weaponRecordToSimulator(record);
    const changed = [...Object.keys(WEAPON_FIELD_SCHEMAS)].some((k) => original[k] !== state.weapon[k])
      || DAMAGE_TYPES.some((k) => original.scaling[k] !== state.weapon.scaling[k]);
    const loc = state.officialLocalization?.entries?.[record.nameKey];
    const name = loc ? `${loc.cnName}（${loc.enName}）` : record.nameKey;
    const missing = original.unsupportedScaling?.length ? `，未计入的缩放项有 ${original.unsupportedScaling.join("、")}` : "";
    const estimate = original.lowHealthDamagePercent ? "，低生命命中占比默认按阈值估计，可在高级参数调整" : "";
    const secondary = record.effects?.some((e) => e.relatedResources?.weapon_stats || e.relatedResources?.burning_data || e.relatedResources?.structure_effect || ["EFFECT_BOOMERANG_RETURN", "EFFECT_WEAPON_DOUBLE_DAMAGE_IF_STAT", "EFFECT_CRIT_ON_WHIP_TIP"].includes(e.textKey) || e.key === "bonus_current_health_damage")
      ? "，未自动计入附带触发伤害" : "";
    message = `${changed ? "参数已修改，原始武器" : "已带入官方武器参数"}：${name} T${record.tier + 1}${missing}${estimate}${secondary}`;
  }
  el.textContent = message;
  el.hidden = !message;
}

function renderMode() {
  document.querySelectorAll("[data-sim-mode]").forEach((btn) => {
    const active = btn.dataset.simMode === state.simulatorMode;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  const changes = advancedChangeCount();
  $("#sim-mode-hint").textContent = state.simulatorMode === "advanced"
    ? "高级模式可调整武器缩放、条件伤害和战斗场景参数。"
    : changes
      ? `有 ${changes} 项高级参数与默认值不同，仍参与计算。切换到高级模式可查看。`
      : "基础模式隐藏高级输入，已设置的参数仍参与计算。";
}

// 渲染模拟器全部输入与结果（基础/高级模式切换、恢复默认、带入武器后调用）
function renderSimulator() {
  renderMode();
  renderStatFields();
  renderWeaponFields();
  renderScenarioFields();
  renderItemFields();
  renderRoundingModeControl();
  renderWeaponSource();
  renderResults();
}

// 从图鉴/攻略把官方武器带入模拟器，并显示来源
function importWeaponToSimulator(record) {
  if (!record || record.kind !== "weapon") return;
  pushUndo();
  const weapon = weaponRecordToSimulator(record);
  const locEntry = state.officialLocalization?.entries?.[record.nameKey];
  weapon.name = locEntry ? `${locEntry.cnName}（${locEntry.enName}）` : record.nameKey;
  state.weapon = weapon;
  weapon.recordId = record.id;
  state.simulatorMode = "advanced";
  state.activePage = "simulator";
  window.location.hash = "#simulator";
  render();
  announceTo("calc-live-status", $("#sim-weapon-source").textContent);
}

function setSimulatorMode(mode) {
  state.simulatorMode = mode;
  announceTo("calc-live-status", mode === "advanced" ? "已切换到高级模式" : "已切换到基础模式");
  renderSimulator();
}

function renderOfficialMeta(official) {
  if (state.catalogLoadState === "loading") {
    return `<small class="official-meta">官方目录：加载中</small>`;
  }

  if (state.catalogLoadState === "error") {
    return `<small class="official-meta">官方目录：未载入，本地静态文件可继续使用手写资料</small>`;
  }

  return `<small class="official-meta">官方目录：${escapeHtml(official.display)}</small>`;
}

function renderPageShell() {
  document.querySelectorAll("[data-page]").forEach((section) => {
    section.hidden = section.dataset.page !== state.activePage;
  });

  document.querySelectorAll("[data-page-link]").forEach((link) => {
    const isActive = link.dataset.pageLink === state.activePage;
    link.classList.toggle("active", isActive);
    link.setAttribute("aria-current", isActive ? "page" : "false");
  });
}

function routePageFromHash(hash) {
  if (hash.startsWith("#guide")) return "guide";
  if (hash.startsWith("#simulator")) return "simulator";
  return "compendium";
}

function matchesCompendiumSearch(row, query) {
  if (!query) return true;
  const haystack = [
    row.name,
    row.enName,
    row.cnName,
    row.alias,
    row.strategyEntry?.cnName,
    row.archetype,
    row.nameKey,
    row.summary,
    row.unlock,
    ...(row.traits ?? []),
    row.strategyUnlock,
    row.strategyStatNote,
    row.strategyType,
    ...(row.detailedAttributes ?? []),
    ...(row.weaponTierRows ?? []).flatMap((tier) => Object.values(tier)),
    ...(row.tierEffectLines ?? []),
    ...(row.strategyTags ?? []),
    ...(row.setLabels ?? []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
}

// 角色只筛选来源，武器和道具还可按阶级和解锁状态过滤。
function matchesCompendiumFilters(row, kind) {
  const packages = row.sourcePackages ?? [];
  const isDlc = packages.some((pkg) => pkg !== "base");
  const dlc = state.compendiumDlcFilter;
  if (dlc === "dlc" && !isDlc) return false;
  if (dlc === "official" && !packages.includes("base")) return false;
  if (["abyssalTerrors", "primalDread"].includes(dlc) && !packages.includes(dlc)) return false;

  if (kind === "characters") return true;
  const tier = state.compendiumTierFilter;
  if (tier !== "all") {
    const tiers = row.tiers ?? [];
    if (!tiers.includes(Number(tier))) return false;
  }

  const unlock = state.compendiumUnlockFilter;
  if (unlock === "unlocked" && row.unlockLabel !== "默认解锁") return false;
  if (unlock === "locked" && row.unlockLabel !== "需解锁") return false;

  return true;
}

function activeCompendiumFilters() {
  return [
    state.compendiumDlcFilter !== "all",
    state.compendiumTierFilter !== "all",
    state.compendiumUnlockFilter !== "all",
  ].some(Boolean);
}

function renderCompendiumTabs() {
  $(".compendium-panel")?.classList.toggle(
    "compendium-overview-mode",
    state.compendiumPage === "overview",
  );

  // P2-2：这些是导航链接而非切换按钮，用 aria-current 表达当前项（aria-pressed 语义不匹配）。
  document.querySelectorAll("[data-compendium-home]").forEach((button) => {
    const isActive = state.compendiumPage === "overview";
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-current", isActive ? "true" : "false");
  });

  document.querySelectorAll("[data-compendium-tab]").forEach((button) => {
    const isActive =
      state.compendiumPage === "detail" && button.dataset.compendiumTab === state.compendiumTab;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-current", isActive ? "true" : "false");
  });
}

function firstCompendiumPage() {
  state.compendiumPageNumber = 1;
  state.compendiumExpanded = false;
}

function applyCompendiumSearch() {
  state.compendiumTarget = "";
  state.compendiumSearch = state.compendiumSearchDraft.trim();
  firstCompendiumPage();
  renderCompendium();
  syncCompendiumHash();
  scheduleDraftSave();
}

function clearCompendiumSearchState() {
  firstCompendiumPage();
  state.compendiumTarget = "";
  state.compendiumSearch = "";
  state.compendiumSearchDraft = "";
  const searchInput = $("#compendium-search");
  if (searchInput) searchInput.value = "";
}

function syncCompendiumHash() {
  const next = compendiumHash(state);
  if (location.hash !== next) history.replaceState(null, "", next);
}

function syncCompendiumRoute() {
  const { tabId, ...route } = parseCompendiumHash(location.hash);
  if (compendiumTabIds.includes(tabId)) {
    Object.assign(state, route, { compendiumPage: "detail", compendiumTab: tabId });
    state.compendiumSearchDraft = state.compendiumSearch;
    $("#compendium-search").value = state.compendiumSearch;
  } else {
    state.compendiumPage = "overview";
  }
}

function renderCompendiumOverview(compendium) {
  const cards = compendiumTabIds
    .map((tabId) => {
      const tab = compendiumTabs[tabId];
      const count = compendium[tabId].length;
      return `
        <article class="compendium-category-card">
          <span>${escapeHtml(String(count))} 条</span>
          <h3>${escapeHtml(tab.title)}图鉴</h3>
          <p>${escapeHtml(tab.description)}</p>
          <a class="button" href="#compendium/${escapeHtml(tabId)}" data-compendium-tab="${escapeHtml(tabId)}">查看全部${escapeHtml(tab.title)}</a>
        </article>
      `;
    })
    .join("");

  return `
    <div class="compendium-summary">
      <strong>图鉴总览</strong>
      <span>版本 ${escapeHtml(state.officialCatalog.sourceMetadata?.productVersion ?? "待核对")}</span>
      <span>角色 ${escapeHtml(String(compendium.characters.length))}</span>
      <span>武器 ${escapeHtml(String(compendium.weapons.length))}</span>
      <span>物品 ${escapeHtml(String(compendium.items.length))}</span>
    </div>
    <div class="compendium-category-grid">${cards}</div>
  `;
}

let compendiumCache;
function currentCompendium() {
  const { officialCatalog, officialLocalization, officialUnlocks } = state;
  const sources = [officialCatalog, officialLocalization, officialUnlocks];
  if (!compendiumCache || sources.some((source, i) => source !== compendiumCache.sources[i])) {
    compendiumCache = { sources, data: buildCompendium(...sources) };
  }
  return compendiumCache.data;
}

function renderCompendium() {
  const output = $("#compendium-output");
  if (!output) return;

  renderCompendiumTabs();

  // P2-1：按数据集区分加载状态。
  // catalog 为必需数据：失败时展示带「重试」按钮的错误态；
  // localization/unlocks 可降级：失败时展示降级横幅（暂以英文名展示 / 解锁状态可能不完整），页面仍可用。
  const loadingNames = failedDatasetNames(["catalog", "localization", "unlocks"], "loading");
  const degradedBanners = renderDataStatusBanners(["localization", "unlocks"]);

  if (loadingNames.length) {
    output.innerHTML = renderDataLoadingState(loadingNames);
    return;
  }

  if (state.catalogLoadState === "error") {
    output.innerHTML = renderDataErrorState("catalog", state.catalogLoadError);
    return;
  }

  const compendium = currentCompendium();
  const tabConfig = {
    characters: {
      title: compendiumTabs.characters.title,
      rows: compendium.characters,
      render: renderCharacterCompendiumCard,
    },
    weapons: {
      title: compendiumTabs.weapons.title,
      rows: compendium.weapons,
      render: (entry, single) => renderCatalogCompendiumCard(entry, "武器", Number(state.compendiumTierFilter), single),
    },
    items: {
      title: compendiumTabs.items.title,
      rows: compendium.items,
      render: (entry, single) => renderCatalogCompendiumCard(entry, "物品", undefined, single),
    },
  };

  if (state.compendiumPage === "overview") {
    output.innerHTML = `
      ${degradedBanners}
      ${renderCompendiumOverview(compendium)}
    `;
    return;
  }

  const active = tabConfig[state.compendiumTab] ?? tabConfig.characters;
  const kind = state.compendiumTab;
  const query = state.compendiumSearch.trim();
  const filtered = active.rows.filter(
    (row) => (state.compendiumTarget ? row.nameKey === state.compendiumTarget : matchesCompendiumSearch(row, query))
      && matchesCompendiumFilters(row, kind),
  );
  const { start, end, page, pages, canExpand } = compendiumWindow(
    filtered.length, state.compendiumPageNumber, state.compendiumExpanded,
  );
  if (page !== state.compendiumPageNumber) {
    state.compendiumPageNumber = page;
    syncCompendiumHash();
  }
  const visible = filtered.slice(start, end);
  const range = filtered.length ? `第 ${start + 1}–${end} 条，共 ${filtered.length} 条` : "无匹配结果";
  const pager = pages > 1 && !canExpand ? `
    <div class="compendium-pager">
      <button type="button" class="secondary" data-compendium-page="${page - 1}" ${page === 1 ? "disabled" : ""}>上一页</button>
      <span>第 ${page} / ${pages} 页</span>
      <button type="button" class="secondary" data-compendium-page="${page + 1}" ${page === pages ? "disabled" : ""}>下一页</button>
    </div>` : "";

  output.innerHTML = `
    ${degradedBanners}
    <div class="compendium-page-actions">
      <a class="button secondary" href="#compendium" data-compendium-home>返回总览</a>
    </div>
    <div class="compendium-summary">
      <strong>${escapeHtml(active.title)}图鉴</strong>
      <span data-compendium-count>${escapeHtml(String(filtered.length))} / ${escapeHtml(String(active.rows.length))} 条</span>
      <span>版本 ${escapeHtml(state.officialCatalog.sourceMetadata?.productVersion ?? "待核对")}</span>
      <span>武器 ${escapeHtml(String(compendium.weapons.length))}，物品 ${escapeHtml(String(compendium.items.length))}，角色 ${escapeHtml(String(compendium.characters.length))}</span>
    </div>
    ${renderCompendiumFilterBar(kind)}
    ${pager}
    ${
      filtered.length
        ? `<div class="compendium-grid compendium-grid-${escapeHtml(kind)}">${visible.map((row) => active.render(row, filtered.length === 1)).join("")}</div>
           ${canExpand
             ? `<div class="compendium-loadmore">
                  <button class="button" type="button" data-compendium-loadmore>加载更多（已显示 ${end} / ${filtered.length}）</button>
                </div>`
             : pager}`
        : `<div class="empty-state">没有匹配的图鉴条目。${activeCompendiumFilters() ? "可尝试清除筛选。" : ""}</div>`
    }
  `;

  announceTo(
    "compendium-live-status",
    `${active.title}图鉴，${range}`,
  );
}

function renderCompendiumFilterBar(kind) {
  const sel = (id, value, options) =>
    `<select id="${id}" aria-label="${options[0][1]}">` +
    options.map(([v, label]) => `<option value="${v}"${v === value ? " selected" : ""}>${label}</option>`).join("") +
    `</select>`;
  return `
    <div class="compendium-filters">
      ${sel("compendium-filter-dlc", state.compendiumDlcFilter, [
        ["all", "全部来源"],
        ["official", "仅原版"],
        ["dlc", "仅 DLC"],
        ["abyssalTerrors", "深海魔怪"],
        ["primalDread", "Primal Dread"],
      ])}
      ${kind === "characters" ? "" : `${sel("compendium-filter-tier", state.compendiumTierFilter, [
        ["all", "全部阶级"],
        ["0", "T1"],
        ["1", "T2"],
        ["2", "T3"],
        ["3", "T4"],
      ])}
      ${sel("compendium-filter-unlock", state.compendiumUnlockFilter, [
        ["all", "全部解锁状态"],
        ["unlocked", "默认解锁"],
        ["locked", "需解锁"],
      ])}`}
      ${activeCompendiumFilters() ? `<button class="button secondary" type="button" data-compendium-clear-filters>清除筛选</button>` : ""}
    </div>
  `;
}

function renderStrategyControls() {
  const characterSelect = $("#strategy-character");
  const modeSelect = $("#strategy-mode");
  const dangerSelect = $("#strategy-danger");
  const dlcSelect = $("#strategy-dlc");
  const unlockSelect = $("#strategy-unlock");
  const preferenceSelect = $("#strategy-preference");

  characterSelect.replaceChildren(
    ...getAvailableCharacters().map((character) => {
      const option = document.createElement("option");
      option.value = character.id;
      option.textContent = `${character.name}（${localizedHint(character)}）${character.catalogStatus === "audited-catalog-gap" ? " [待核验目录缺口]" : ""}`;
      return option;
    }),
  );
  characterSelect.value = state.strategyCharacter;

  modeSelect.replaceChildren(
    ...getAvailableModes().map((mode) => {
      const option = document.createElement("option");
      option.value = mode.id;
      option.textContent = mode.label;
      return option;
    }),
  );
  modeSelect.value = state.strategyMode;

  dangerSelect.replaceChildren(
    ...getAvailableDangerLevels().map((danger) => {
      const option = document.createElement("option");
      option.value = danger.id;
      option.textContent = danger.label;
      return option;
    }),
  );
  dangerSelect.value = state.strategyDanger;

  dlcSelect.replaceChildren(
    ...getAvailableDlcOptions().map((dlc) => {
      const option = document.createElement("option");
      option.value = dlc.id;
      option.textContent = dlc.label;
      return option;
    }),
  );
  dlcSelect.value = state.strategyDlc;

  unlockSelect.replaceChildren(
    ...getAvailableUnlockOptions().map((unlock) => {
      const option = document.createElement("option");
      option.value = unlock.id;
      option.textContent = unlock.label;
      return option;
    }),
  );
  unlockSelect.value = state.strategyUnlock;

  preferenceSelect.replaceChildren(
    ...getAvailablePreferences().map((preference) => {
      const option = document.createElement("option");
      option.value = preference.id;
      option.textContent = preference.label;
      return option;
    }),
  );
  preferenceSelect.value = state.strategyPreference;
}

function renderSimulatorCharacterControl() {
  const characterSelect = $("#simulator-character");
  if (!characterSelect) return;

  characterSelect.replaceChildren(
    ...getAvailableCharacters().map((character) => {
      const option = document.createElement("option");
      option.value = character.id;
      option.textContent = `${character.name}（${localizedHint(character)}）${character.catalogStatus === "audited-catalog-gap" ? " [待核验目录缺口]" : ""}`;
      return option;
    }),
  );
  characterSelect.value = state.simulatorCharacter;
}

// 同步「伤害取整」下拉框（静态控件，恢复草稿/撤销/恢复默认后需要与状态一致）
function renderRoundingModeControl() {
  const roundingSelect = $("#rounding-mode");
  if (!roundingSelect) return;
  roundingSelect.value = state.roundingMode;
}

function localizedName(nameKey, fallback) {
  return state.officialLocalization?.entries?.[nameKey]?.cnName?.trim() || fallback;
}

function localizedHint(character) {
  const [alias, ...rest] = character.cnHint.split("，");
  return [localizedName(characterNameKey(character), alias), ...rest].join("，");
}

function renderGuideCharacterPortrait(character) {
  const compendiumEntry = findCharacterRecord(state.officialCatalog, character);
  const label = `${character.name} ${localizedHint(character)}`;
  const href = compendiumDetailHref("character", character.name, characterNameKey(character));

  if (compendiumEntry?.imageAssetPath) {
    return `
      <a class="guide-character-portrait" href="${escapeHtml(href)}" aria-label="在图鉴中查看 ${escapeHtml(label)}">
        <img src="${escapeHtml(compendiumEntry.imageAssetPath)}" alt="" aria-hidden="true" loading="lazy" />
      </a>
    `;
  }

  const fallback = (localizedHint(character) || character.name || "?").slice(0, 1);
  return `<a class="guide-character-portrait" href="${escapeHtml(href)}" aria-label="在图鉴中查看 ${escapeHtml(label)}"><span aria-hidden="true">${escapeHtml(fallback)}</span></a>`;
}

function renderWeaponCard(candidate) {
  const { priority, reason, weapon, official } = candidate;
  return `
    <article class="guide-card tier-${candidate.tier}">
      <div class="guide-card-head">
        ${renderGuideCatalogLink("weapon", weapon.name, localizedName(official?.nameKey, weapon.cnName), {
          priority,
          type: weapon.type,
        }, official)}
        ${renderCandidateBadges(candidate)}
      </div>
      <p>${escapeHtml(reason)}</p>
      ${renderRecommendationBreakdown(candidate)}
      <details class="guide-meta"><summary>属性、套装与获取条件</summary>
      <small>属性：${escapeHtml(weapon.statNote)}</small>
      ${weapon.setNote ? `<small>套装：${escapeHtml(weapon.setNote)}</small>` : ""}
      <small>解锁：${escapeHtml(weapon.unlock)}</small>
      ${renderOfficialMeta(official)}
      </details>
      ${renderDecodeStatus(candidate)}
      ${renderWeaponImport(official?.records, "guide", candidate.scoredRecord?.tier)}
    </article>
  `;
}

function renderItemCard(candidate) {
  const { priority, reason, item, official } = candidate;
  return `
    <article class="guide-card tier-${candidate.tier}">
      <div class="guide-card-head">
        ${renderGuideCatalogLink("item", item.name, localizedName(official?.nameKey, item.cnName), {
          priority,
          type: item.role,
        }, official)}
        ${renderCandidateBadges(candidate)}
      </div>
      <p>${escapeHtml(reason)}</p>
      ${renderRecommendationBreakdown(candidate)}
      <details class="guide-meta"><summary>属性与获取条件</summary>
      <small>属性：${escapeHtml(item.statNote)}</small>
      <small>解锁：${escapeHtml(item.unlock)}</small>
      ${renderOfficialMeta(official)}
      </details>
      ${renderDecodeStatus(candidate)}
    </article>
  `;
}

// P1-5：首屏只展示核心候选，替代/研究候选放入可键盘操作的“展开更多”。
function renderStrategyGuide() {
  const guide = generateStrategyGuide(state.strategyCharacter, state.strategyMode, {
    officialCatalog: state.officialCatalog,
    officialLocalization: state.officialLocalization,
    effectDecoding: state.officialEffectDecoding,
    dangerLevelId: state.strategyDanger,
    dlcOptionId: state.strategyDlc,
    unlockOptionId: state.strategyUnlock,
    preferenceId: state.strategyPreference,
  });
  const output = $("#strategy-output");
  // P2-1：各官方数据文件的载入状态以纯文本展示（renderList 会转义，不能内嵌按钮 HTML）。
  const dataStatusNotes = [
    "场景评分取角色目标区间中点，未给目标的属性按 0 计算。带入武器时保留模拟器当前面板与场景。",
    state.catalogLoadState === "loaded" && state.officialCatalog
      ? `官方目录已载入（${state.officialCatalog.sourceMetadata?.productVersion ?? "版本待核对"}）：${state.officialCatalog.summary.total} 条记录，原版 ${state.officialCatalog.summary.byPackage.base} 条，深海魔怪 ${state.officialCatalog.summary.byPackage.abyssalTerrors ?? 0} 条，Primal Dread ${state.officialCatalog.summary.byPackage.primalDread ?? 0} 条。`
      : state.catalogLoadState === "error"
        ? `官方目录未载入${state.catalogLoadError ? `（${state.catalogLoadError}）` : ""}：攻略使用手写数据。`
        : "官方目录载入中；未载入时，攻略仍使用手写数据。",
    state.localizationLoadState === "error"
      ? `中文本地化未载入${state.localizationLoadError ? `（${state.localizationLoadError}）` : ""}：暂以英文名展示。`
      : null,
    state.effectDecodingLoadState === "error"
      ? `效果解码清单未载入${state.effectDecodingLoadError ? `（${state.effectDecodingLoadError}）` : ""}：部分效果说明可能缺失。`
      : null,
  ].filter(Boolean);

  output.innerHTML = `
    <section class="guide-hero">
      ${renderGuideCharacterPortrait(guide.character)}
      <div>
        <p class="eyebrow">${escapeHtml(guide.mode.label)}</p>
        <h3><a href="${escapeHtml(compendiumDetailHref("character", guide.character.name, characterNameKey(guide.character)))}">${escapeHtml(guide.character.name)}</a> <span>${escapeHtml(localizedHint(guide.character))}</span></h3>
        <p>${escapeHtml(guide.character.summary)}</p>
      </div>
      <div class="unlock-box">
        <span>角色解锁</span>
        <strong>${escapeHtml(guide.character.unlock)}</strong>
      </div>
    </section>

    <section class="guide-brief" aria-label="路线速览">
      <div>
        <strong>${escapeHtml(guide.mode.label)}路线</strong>
        <p>${escapeHtml(guide.stance)}</p>
      </div>
      <div>
        <strong>主武器 / 关键道具</strong>
        <p>${escapeHtml(guide.recommendedWeapons[0]?.weapon.cnName || "无可用武器")} · ${escapeHtml(guide.keyItems[0]?.item.cnName || "无可用道具")}</p>
      </div>
      <div>
        <strong>前期优先</strong>
        <p>${escapeHtml(guide.statPriority.early.slice(0, 3).join(" · "))}</p>
      </div>
    </section>
    <details class="guide-legend">
      <summary>如何看推荐等级和证据</summary>
      ${renderEvidenceLegend()}
    </details>

    <section class="guide-grid">
      <div class="guide-section">
        <h3>推荐武器</h3>
        ${renderCandidateGroup(guide.recommendedWeapons, renderWeaponCard)}
        <p class="route-note">${escapeHtml(guide.weaponRouteNote)}</p>
        <p class="avoid-line"><strong>避免：</strong>${escapeHtml(guide.avoid)}</p>
      </div>

      <div class="guide-section">
        <h3>关键道具</h3>
        ${renderCandidateGroup(guide.keyItems, renderItemCard)}
      </div>

      <div class="guide-section">
        <h3>属性优先级</h3>
        <div class="priority-grid">
          ${renderPriorityList("前期", guide.statPriority.early)}
          ${renderPriorityList("中期", guide.statPriority.mid)}
          ${renderPriorityList("后期", guide.statPriority.late)}
        </div>
      </div>

      <div class="guide-section">
        <h3>购物和升级节奏</h3>
        ${renderList(guide.rhythm)}
      </div>
    </section>

    <section class="target-section">
      <h3>推荐第 20 关目标面板</h3>
      <div class="target-grid">
        ${guide.wave20Targets
          .map(
            ({ label, value }) => `
              <div class="target-chip">
                <span>${escapeHtml(label)}</span>
                <strong>${escapeHtml(value)}</strong>
              </div>
            `,
          )
          .join("")}
      </div>
    </section>

    <section class="source-section">
      <h3>资料状态</h3>
      ${renderList([...guide.optionNotes, ...guide.sourceNotes, ...dataStatusNotes])}
      ${renderDataRetryRow(["catalog", "localization", "effectDecoding"])}

    </section>
  `;
  announceTo("guide-live-status", `${localizedHint(guide.character)}，${guide.mode.label}，推荐武器 ${guide.recommendedWeapons.length} 件，道具 ${guide.keyItems.length} 件`);
  scheduleDraftSave();
}

function renderResults() {
  const comparison = compareItem(state.stats, state.weapon, state.itemDelta, {
    roundingMode: state.roundingMode,
  });
  const { before, after } = comparison;
  const scenarioBefore = calculateScenarioDps(
    state.stats,
    state.weapon,
    state.scenarioId,
    state.itemEffectId,
    {
      roundingMode: state.roundingMode,
      combatContext: state.combatContext,
    },
  );
  const scenarioAfter = calculateScenarioDps(
    comparison.afterStats,
    state.weapon,
    state.scenarioId,
    state.itemEffectId,
    {
      roundingMode: state.roundingMode,
      combatContext: state.combatContext,
    },
  );
  const scenarioDelta = scenarioAfter.totalDps - scenarioBefore.totalDps;
  const scenarioDeltaPercent =
    scenarioBefore.totalDps === 0
      ? 0
      : (scenarioDelta / scenarioBefore.totalDps) * 100;

  // 存在非法输入时，结果区明确说明哪些字段无法计算（P1-3）。
  const invalidEntries = Object.entries(state.invalidFields);
  const invalidBanner = invalidEntries.length
    ? `<div class="input-warning" role="alert">
        <strong>${invalidEntries.length} 个输入不合法，结果基于最近一次有效值</strong>
        <span>${invalidEntries
          .map(([id, error]) => `${escapeHtml(fieldLabelFor(id))}：${escapeHtml(error)}`)
          .join("；")}</span>
      </div>`
    : "";

  $("#summary").innerHTML = `
    ${invalidBanner}
    ${metric("当前 DPS", formatNumber(before.dps), `${before.weapon.quantity} 把 ${before.weapon.name}`)}
    ${metric("当前场景 DPS", formatNumber(scenarioBefore.totalDps), scenarioBefore.scenario.name)}
    ${metricDelta(
      "DPS 变化",
      `${comparison.dpsDelta >= 0 ? "+" : ""}${formatNumber(comparison.dpsDelta)}`,
      `${comparison.dpsDelta >= 0 ? "+" : ""}${formatNumber(comparison.dpsDeltaPercent)}%`,
      { positive: comparison.dpsDelta >= 0 },
    )}
    ${metric("购买后 DPS", formatNumber(after.dps), "只含基础命中模型")}
    ${metric("购买后场景 DPS", formatNumber(scenarioAfter.totalDps), "应用候选道具变化")}
    ${metricDelta(
      "场景 DPS 变化",
      `${scenarioDelta >= 0 ? "+" : ""}${formatNumber(scenarioDelta)}`,
      `${scenarioDelta >= 0 ? "+" : ""}${formatNumber(scenarioDeltaPercent)}%`,
      { positive: scenarioDelta >= 0 },
    )}
  `;

  $("#details").innerHTML = `
    <section>
      <h3>购买前</h3>
      <div class="mini-grid">
        ${metric("非暴击", formatNumber(before.nonCritDamage))}
        ${metric("暴击", formatNumber(before.critDamage))}
        ${metric("单次期望", formatNumber(before.expectedDamage))}
        ${metric("攻击间隔", `${formatNumber(before.attackInterval, 3)}s`)}
      </div>
      <table>
        <tbody>${breakdownRows(before)}</tbody>
      </table>
    </section>
    <section>
      <h3>购买后</h3>
      <div class="mini-grid">
        ${metric("非暴击", formatNumber(after.nonCritDamage))}
        ${metric("暴击", formatNumber(after.critDamage))}
        ${metric("单次期望", formatNumber(after.expectedDamage))}
        ${metric("攻击间隔", `${formatNumber(after.attackInterval, 3)}s`)}
      </div>
      <table>
        <tbody>${breakdownRows(after)}</tbody>
      </table>
    </section>
    <section>
      <h3>场景拆分：购买前</h3>
      <table>
        <tbody>${scenarioRows(scenarioBefore)}</tbody>
      </table>
    </section>
    <section>
      <h3>场景拆分：购买后</h3>
      <table>
        <tbody>${scenarioRows(scenarioAfter)}</tbody>
      </table>
    </section>
  `;

  // 移动端吸底结果摘要：修改输入后无需滚动到底部即可看到关键结果变化（P1-7）
  const sticky = $("#sim-sticky-summary");
  if (sticky) {
    const sign = (n) => (n >= 0 ? "+" : "");
    sticky.innerHTML = `
      <span class="sim-sticky-item">当前 <strong>${formatNumber(scenarioBefore.totalDps)}</strong></span>
      <span class="sim-sticky-item">购买后 <strong>${formatNumber(scenarioAfter.totalDps)}</strong></span>
      <span class="sim-sticky-item ${scenarioDelta >= 0 ? "pos" : "neg"}">场景 ${sign(scenarioDelta)}${formatNumber(scenarioDeltaPercent)}%</span>
    `;
  }
  scheduleDraftSave();
}

function renderScreenshotParseOutput() {
  const output = $("#screenshot-parse-output");
  if (!output) return;

  if (state.ocr.status === "unavailable") {
    output.classList.add("empty-state");
    output.textContent =
      "当前环境未启用 OCR。本地开发：使用 npm run start 启动本地服务并配置 env.local；线上环境：需要显式启用 OCR_ENABLED 后才能使用截图解析。";
    return;
  }

  const { status, message, rawText, parsed } = state.screenshotParse;
  const statusLabel = {
    idle: "尚未解析",
    loading: "解析中",
    success: "解析完成",
    error: "解析失败",
  }[status];
  const detail = parsed ? JSON.stringify(parsed, null, 2) : rawText;

  output.classList.toggle("empty-state", status === "idle" || status === "error");
  output.innerHTML = `
    <strong>${escapeHtml(statusLabel)}</strong>
    <span>${escapeHtml(message || "上传 Brotato 截图后，会只识别右侧属性栏的属性名和数字。")}</span>
    ${detail ? `<pre>${escapeHtml(detail)}</pre>` : ""}
  `;
}

function applyParsedSimulatorData(parsed) {
  parsed = normalizeParsedSimulatorData(parsed);
  if (!parsed || typeof parsed !== "object") return false;
  pushUndo();
  let changed = false;

  const matchedCharacterId =
    getAvailableCharacters().some((character) => character.id === parsed.characterId)
      ? parsed.characterId
      : findCharacterIdByName(parsed.characterName);
  if (matchedCharacterId && matchedCharacterId !== state.simulatorCharacter) {
    state.simulatorCharacter = matchedCharacterId;
    const characterSelect = $("#simulator-character");
    if (characterSelect) characterSelect.value = matchedCharacterId;
    changed = true;
  }

  // OCR / 导入与手动输入复用同一套 Schema 校验（P1-3）：
  // 非法值不写入 state，保留最近一次有效值。
  if (parsed.stats && typeof parsed.stats === "object") {
    Object.keys(STAT_FIELD_SCHEMAS).forEach((key) => {
      if (parsed.stats[key] !== undefined) {
        const result = validateNumberValue(toNumeric(parsed.stats[key]), STAT_FIELD_SCHEMAS[key]);
        if (result.ok) {
          state.stats[key] = result.value;
          changed = true;
        }
      }
    });
  }

  if (parsed.weapon && typeof parsed.weapon === "object") {
    clearWeaponSource();
    if (parsed.weapon.name) {
      state.weapon.name = String(parsed.weapon.name);
      changed = true;
    }
    Object.keys(WEAPON_FIELD_SCHEMAS).forEach((key) => {
      if (parsed.weapon[key] !== undefined) {
        const result = validateNumberValue(toNumeric(parsed.weapon[key]), WEAPON_FIELD_SCHEMAS[key]);
        if (result.ok) {
          state.weapon[key] = result.value;
          changed = true;
        }
      }
    });

    if (parsed.weapon.scaling && typeof parsed.weapon.scaling === "object") {
      DAMAGE_TYPES.forEach((key) => {
        if (parsed.weapon.scaling[key] !== undefined) {
          const result = validateNumberValue(
            toNumeric(parsed.weapon.scaling[key]),
            SCALING_FIELD_SCHEMAS[key],
          );
          if (result.ok) {
            state.weapon.scaling[key] = result.value;
            changed = true;
          }
        }
      });
    }
  }

  if (parsed.itemDelta && typeof parsed.itemDelta === "object") {
    Object.keys(ITEM_DELTA_FIELD_SCHEMAS).forEach((key) => {
      if (parsed.itemDelta[key] !== undefined) {
        const result = validateNumberValue(toNumeric(parsed.itemDelta[key]), ITEM_DELTA_FIELD_SCHEMAS[key]);
        if (result.ok) {
          state.itemDelta[key] = result.value;
          changed = true;
        }
      }
    });
  }

  if (parsed.combatContext && typeof parsed.combatContext === "object") {
    Object.keys(COMBAT_CONTEXT_FIELD_SCHEMAS).forEach((key) => {
      if (parsed.combatContext[key] !== undefined) {
        const result = validateNumberValue(
          toNumeric(parsed.combatContext[key]),
          COMBAT_CONTEXT_FIELD_SCHEMAS[key],
        );
        if (result.ok) {
          state.combatContext[key] = result.value;
          changed = true;
        }
      }
    });
  }

  if (parsed.scenarioId && getAvailableScenarios().some((scenario) => scenario.id === parsed.scenarioId)) {
    state.scenarioId = parsed.scenarioId;
    changed = true;
  }

  if (
    parsed.itemEffectId &&
    getAvailableItemEffects().some((itemEffect) => itemEffect.id === parsed.itemEffectId)
  ) {
    state.itemEffectId = parsed.itemEffectId;
    changed = true;
  }

  if (parsed.roundingMode && ["none", "floor", "round", "ceil"].includes(parsed.roundingMode)) {
    state.roundingMode = parsed.roundingMode;
    const roundingSelect = $("#rounding-mode");
    if (roundingSelect) roundingSelect.value = state.roundingMode;
    changed = true;
  }

  return changed;
}

let ocrAbortController = null;

async function checkOcrAvailability() {
  try {
    const response = await fetch("/api/parse-screenshot", { method: "GET" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json().catch(() => ({}));
    if (payload && payload.enabled === true) {
      state.ocr.status = "available";
      state.ocr.mode = payload.mode === "production" ? "production" : "local";
    } else {
      state.ocr.status = "unavailable";
      state.ocr.mode = payload?.mode === "production" ? "production" : "local";
    }
  } catch {
    state.ocr.status = "unavailable";
    state.ocr.mode = null;
  }
  renderScreenshotPanel();
}

function renderScreenshotPanel() {
  const uploader = $("#screenshot-uploader");
  const privacy = $("#screenshot-privacy");
  if (!uploader) return;

  if (state.ocr.status === "unavailable") {
    uploader.hidden = true;
    if (privacy) privacy.textContent = "";
    renderScreenshotParseOutput();
    return;
  }

  uploader.hidden = false;
  if (privacy) {
    privacy.textContent =
      state.ocr.mode === "production"
        ? "线上代理模式：横向截图会先裁剪为右侧属性面板区域并压缩，然后发送到线上服务，由线上服务转发给外部模型 API 识别。请注意隐私与成本。"
        : "本地模式：横向截图会先裁剪为右侧属性面板区域并压缩，然后只发送到 env.local 配置的本地服务（如 LM Studio），不会上传到任何线上服务。";
  }
  renderScreenshotParseOutput();
}

function setScreenshotParseError(message) {
  state.screenshotParse = {
    status: "error",
    message,
    rawText: "",
    parsed: null,
  };
  renderScreenshotParseOutput();
}

async function parseScreenshotUpload() {
  const input = $("#screenshot-file");
  const parseButton = $("#parse-screenshot");
  const file = input?.files?.[0];

  if (state.ocr.status !== "available") {
    setScreenshotParseError("当前环境未启用 OCR，请检查服务状态后重试。");
    return;
  }

  if (state.ocr.inFlight) {
    // 请求进行中：按钮已禁用，这里是重复触发的兜底，直接忽略。
    return;
  }

  if (!file) {
    setScreenshotParseError("请先选择一张截图或照片。");
    return;
  }

  if (!fileLooksLikeAcceptedImage(file)) {
    setScreenshotParseError("只支持 PNG、JPEG 和 WebP 图片。");
    return;
  }

  if (file.size > OCR_MAX_FILE_BYTES) {
    setScreenshotParseError("图片过大，请裁剪或压缩后再上传。");
    return;
  }

  state.ocr.inFlight = true;
  state.ocr.requestSeq += 1;
  const requestSeq = state.ocr.requestSeq;
  ocrAbortController?.abort();
  ocrAbortController = new AbortController();
  parseButton.disabled = true;

  state.screenshotParse = {
    status: "loading",
    message:
      state.ocr.mode === "production" ? "正在发送到线上解析服务…" : "正在发送到本地解析服务…",
    rawText: "",
    parsed: null,
  };
  renderScreenshotParseOutput();

  try {
    const { dataUrl, cropped } = await prepareScreenshot(file);
    if (state.ocr.requestSeq !== requestSeq) return;

    const selectedCharacter = getAvailableCharacters().find(
      (character) => character.id === state.simulatorCharacter,
    );
    const response = await fetch("/api/parse-screenshot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageDataUrl: dataUrl,
        // 只提交角色 id，服务端从内部表查名称，不接受客户端文本。
        selectedCharacter: selectedCharacter ? { id: selectedCharacter.id } : null,
        cropped,
      }),
      signal: ocrAbortController?.signal,
    });
    if (state.ocr.requestSeq !== requestSeq) return;

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload.error || `HTTP ${response.status}`);
    }

    const parsed =
      payload.parsed ?? parseJsonFromText(payload.text) ?? parseOcrStatsFromText(payload.text);
    const applied = applyParsedSimulatorData(parsed);
    state.screenshotParse = {
      status: "success",
      message: applied
        ? "已解析并将可识别字段填入模拟器。请核对数值，截图识别仍可能有误。"
        : "已解析，但没有找到可直接填入模拟器的字段。",
      rawText: payload.text ?? "",
      parsed,
    };

    if (applied) renderSimulator();
  } catch (error) {
    if (error?.name === "AbortError") {
      // 请求被取消（用户清空或发起了新请求），不覆盖当前状态。
    } else if (state.ocr.requestSeq === requestSeq) {
      state.screenshotParse = {
        status: "error",
        message:
          state.ocr.mode === "production"
            ? `解析失败：${error.message}。请检查线上服务状态后重试。`
            : `解析失败：${error.message}。请确认使用 npm run start 启动本地服务，并且 env.local 指向可用的本地模型服务。`,
        rawText: "",
        parsed: null,
      };
    }
  } finally {
    if (state.ocr.requestSeq === requestSeq) {
      state.ocr.inFlight = false;
      ocrAbortController = null;
      parseButton.disabled = false;
    }
    renderScreenshotParseOutput();
  }
}

function bindControls() {
  $("#strategy-character").addEventListener("change", (event) => {
    state.strategyCharacter = event.target.value;
    renderStrategyGuide();
  });

  $("#strategy-mode").addEventListener("change", (event) => {
    state.strategyMode = event.target.value;
    renderStrategyGuide();
  });

  $("#strategy-danger").addEventListener("change", (event) => {
    state.strategyDanger = event.target.value;
    renderStrategyGuide();
  });

  $("#strategy-dlc").addEventListener("change", (event) => {
    state.strategyDlc = event.target.value;
    renderStrategyGuide();
  });

  $("#strategy-unlock").addEventListener("change", (event) => {
    state.strategyUnlock = event.target.value;
    renderStrategyGuide();
  });

  $("#strategy-preference").addEventListener("change", (event) => {
    state.strategyPreference = event.target.value;
    renderStrategyGuide();
  });

  $("#simulator-character").addEventListener("change", (event) => {
    state.simulatorCharacter = event.target.value;
    scheduleDraftSave();
  });

  $(".compendium-panel").addEventListener("click", (event) => {
    if (event.target.closest("#compendium-search-button")) {
      applyCompendiumSearch();
      return;
    }

    if (event.target.closest("#compendium-clear-search")) {
      clearCompendiumSearchState();
      renderCompendium();
      syncCompendiumHash();
      scheduleDraftSave();
      return;
    }

    const turn = event.target.closest("[data-compendium-page]");
    if (turn || event.target.closest("[data-compendium-loadmore]")) {
      const offset = turn ? 0 : document.querySelectorAll(".compendium-card").length;
      state.compendiumExpanded = true;
      if (turn) state.compendiumPageNumber = Number(turn.dataset.compendiumPage);
      renderCompendium();
      syncCompendiumHash();
      scheduleDraftSave();
      const first = document.querySelectorAll(".compendium-card")[offset];
      if (first) {
        first.tabIndex = -1;
        first.focus({ preventScroll: true });
        first.scrollIntoView({ block: "start" });
      }
      return;
    }

    if (event.target.closest("[data-compendium-clear-filters]")) {
      state.compendiumDlcFilter = "all";
      state.compendiumTierFilter = "all";
      state.compendiumUnlockFilter = "all";
      firstCompendiumPage();
      renderCompendium();
      syncCompendiumHash();
      $("#compendium-filter-dlc").focus();
      scheduleDraftSave();
    }
  });

  // 从攻略/图鉴“带入模拟器”（文档级委托，攻略与图鉴卡片通用）
  document.addEventListener("click", (event) => {
    const importBtn = event.target.closest("[data-import-weapon]");
    if (!importBtn) return;
    const id = importBtn.closest(".weapon-import")?.querySelector("select")?.value;
    const record = state.officialCatalog?.records.find((r) =>
      r.kind === "weapon" && r.nameKey === importBtn.dataset.importWeapon && r.id === id);
    if (record) importWeaponToSimulator(record);
  });

  $(".compendium-panel").addEventListener("change", (event) => {
    const target = event.target;
    if (target.matches(".weapon-import select")) {
      const tier = target.selectedOptions[0]?.text;
      for (const row of target.closest(".compendium-card").querySelectorAll("tr[data-tier]")) {
        if (row.dataset.tier === tier) row.setAttribute("aria-current", "true");
        else row.removeAttribute("aria-current");
      }
      return;
    }
    if (!target.id.startsWith("compendium-filter-")) return;
    state.compendiumTarget = "";
    if (target.id === "compendium-filter-dlc") state.compendiumDlcFilter = target.value;
    if (target.id === "compendium-filter-tier") state.compendiumTierFilter = target.value;
    if (target.id === "compendium-filter-unlock") state.compendiumUnlockFilter = target.value;
    firstCompendiumPage();
    renderCompendium();
    syncCompendiumHash();
    document.getElementById(target.id)?.focus({ preventScroll: true });
    scheduleDraftSave();
  });

  $("#compendium-search").addEventListener("input", (event) => {
    state.compendiumSearchDraft = event.target.value;
  });

  $("#compendium-search").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      applyCompendiumSearch();
    }
  });

  window.addEventListener("hashchange", navigate);
  window.addEventListener("pagehide", flushDraftSave);
  $("#sim-apply-share").addEventListener("click", () => {
    if (!preview || $("#sim-apply-share").hidden) return;
    if (!saveDraft(state)) {
      $("#sim-share-message").textContent = "本地存储不可用，未能保存。";
      return;
    }
    finishPreview();
    announceTo("calc-live-status", "已保存分享配置");
  });

  $("#rounding-mode").addEventListener("change", (event) => {
    state.roundingMode = event.target.value;
    renderResults();
  });

  $("#reset-item").addEventListener("click", () => {
    pushUndo();
    state.itemDelta = { ...DEFAULT_ITEM_DELTA };
    renderItemFields();
    renderResults();
  });

  $("#parse-screenshot").addEventListener("click", () => {
    parseScreenshotUpload();
  });

  $("#clear-screenshot-parse").addEventListener("click", () => {
    // 取消进行中的请求，使过期响应无法覆盖当前状态。
    ocrAbortController?.abort();
    ocrAbortController = null;
    state.ocr.requestSeq += 1;
    state.ocr.inFlight = false;
    state.screenshotParse = {
      status: "idle",
      message: "",
      rawText: "",
      parsed: null,
    };
    const input = $("#screenshot-file");
    if (input) input.value = "";
    const parseButton = $("#parse-screenshot");
    if (parseButton) parseButton.disabled = false;
    renderScreenshotParseOutput();
  });

  $("#load-example").addEventListener("click", () => {
    pushUndo();
    state.stats = {
      ...DEFAULT_STATS,
      maxHp: 65, lifeSteal: 8, armor: 8, dodge: 15, damagePercent: 40,
      attackSpeed: 60, critChance: 15, rangedDamage: 45, speed: 18, harvesting: 80, luck: 180,
    };
    state.weapon = {
      ...DEFAULT_WEAPON,
      name: "Slingshot 示例",
      quantity: 6,
      baseDamage: 18,
      cooldown: 0.85,
      bounces: 2,
      critChance: 3,
      scaling: { ...DEFAULT_WEAPON.scaling, meleeDamage: 0, rangedDamage: 80 },
    };
    state.itemDelta = { ...DEFAULT_ITEM_DELTA, luck: 50 };
    state.combatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      averageEnemyHp: 120,
      positioningHitLoss: 12,
      curseIntensity: 20,
    };
    state.scenarioId = "swarm";
    state.itemEffectId = "babyWithABeard";
    state.strategyCharacter = "lucky";
    state.strategyMode = "endless";
    state.strategyDanger = "danger5";
    state.strategyDlc = "allowDlc";
    state.strategyUnlock = "allowUnlocks";
    state.strategyPreference = "ranged";
    state.simulatorCharacter = "lucky";
    render();
  });

  // 模拟器基础 / 高级模式切换
  document.querySelectorAll("[data-sim-mode]").forEach((btn) => {
    btn.addEventListener("click", () => setSimulatorMode(btn.dataset.simMode));
  });

  // 恢复默认
  const restoreBtn = $("#sim-restore-defaults");
  if (restoreBtn) restoreBtn.addEventListener("click", () => restoreSimulatorDefaults());

  // P2-3：撤销 / 分享链接 / 清除数据
  const undoBtn = $("#sim-undo");
  if (undoBtn) undoBtn.addEventListener("click", () => undoLast());

  const shareBtn = $("#sim-share");
  if (shareBtn)
    shareBtn.addEventListener("click", async () => {
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}${buildShareHash(state)}`;
      const copied = await copyTextToClipboard(url);
      shareBtn.textContent = copied ? "已复制分享链接" : "复制失败，请手动复制";
      setTimeout(() => {
        shareBtn.textContent = "分享链接";
      }, 2000);
    });

  const clearDataBtn = $("#sim-clear-data");
  if (clearDataBtn)
    clearDataBtn.addEventListener("click", () => {
      finishPreview();
      pushUndo();
      clearDraft();
      resetStateToDefaults();
      // 用 replaceState 避免触发 hashchange，防止清除后
      // 又把默认草稿写回本地存储。
      window.history.replaceState(null, "", "#simulator");
      render();
      // 取消 render 排入的防抖保存，让「清除」后存储真正为空。
      cancelDraftSave();
      clearDataBtn.textContent = "已清除";
      setTimeout(() => {
        clearDataBtn.textContent = "清除数据";
      }, 2000);
    });

  // P2-1：数据加载失败 / 页面渲染失败的重试入口（事件委托，按钮为动态生成）。
  document.addEventListener("click", (event) => {
    const retryDataBtn = event.target.closest("[data-retry-data]");
    if (retryDataBtn) {
      retryDataLoad(retryDataBtn.dataset.retryData);
      const section = document.querySelector(`[data-page="${state.activePage}"]`);
      if (section) section.focus();
      return;
    }
    if (event.target.closest("[data-retry-render]")) {
      render();
    }
  });
}

// 按需渲染：只渲染当前激活页面的重内容（攻略 / 图鉴），避免构建隐藏页面 DOM。
// P2-1：某个页面渲染抛异常时，展示带「重试」按钮的错误态，
// 避免整个应用白屏或残留上一个页面的内容。
function renderPageFailure(target, error) {
  if (!target) return;
  const detail = error?.message ? `：${escapeHtml(error.message)}` : "";
  target.innerHTML = `
    <div class="empty-state data-error" role="alert">
      <p>页面渲染失败${detail}。</p>
      <button class="button" type="button" data-retry-render>重试渲染</button>
    </div>
  `;
}

function renderActivePageContent() {
  if (state.activePage === "guide") {
    try {
      renderStrategyGuide();
    } catch (error) {
      console.error("Failed to render strategy guide", error);
      renderPageFailure($("#strategy-output"), error);
    }
  } else if (state.activePage === "compendium") {
    try {
      renderCompendium();
    } catch (error) {
      console.error("Failed to render compendium", error);
      renderPageFailure($("#compendium-output"), error);
    }
  }
}

function render() {
  renderPageShell();
  ensurePageData();
  renderStrategyControls();
  renderSimulatorCharacterControl();
  renderActivePageContent();
  if (state.activePage === "simulator") {
    renderSimulator();
    renderScreenshotParseOutput();
  } else {
    scheduleDraftSave();
  }
}

async function loadDataset(key) {
  const [field, file] = DATASETS[key];
  state[`${key}LoadState`] = "loading";
  state[`${key}LoadError`] = "";
  try {
    state[field] = await loadDataFile(file);
    state[`${key}LoadState`] = "loaded";
  } catch (error) {
    console.warn(`Failed to load ${file}`, error);
    state[field] = null;
    state[`${key}LoadState`] = "error";
    state[`${key}LoadError`] = describeLoadError(error);
  }
  if (key === "localization") {
    renderStrategyControls();
    renderSimulatorCharacterControl();
  }
  if (state.activePage === "simulator") {
    renderWeaponSource();
    return;
  }
  const needed = pageDatasets(state);
  if (needed.includes(key) && !failedDatasetNames(needed, "loading").length) renderActivePageContent();
}

function ensurePageData() {
  for (const key of pageDatasets(state)) {
    if (state[`${key}LoadState`] === "idle") loadDataset(key);
  }
}

function retryDataLoad(dataset) {
  if (state[`${dataset}LoadState`] !== "error") return;
  invalidateManifest();
  for (const key of Object.keys(DATASETS)) {
    if (state[`${key}LoadState`] === "error") loadDataset(key);
  }
  renderActivePageContent();
}

// P2-2：屏幕阅读器播报 —— 仅在文本真正变化时更新 live region。
// render() 在每次输入时都会执行，若直接写 live region 会重复播报相同内容；
// 这里按区域记录上次文本，相同则跳过。
const liveRegionLastText = new Map();
function announceTo(regionId, text) {
  const region = document.getElementById(regionId);
  if (!region || !text) return;
  if (liveRegionLastText.get(regionId) === text) return;
  liveRegionLastText.set(regionId, text);
  region.textContent = text;
}

const DATASET_LABELS = {
  catalog: "官方目录",
  localization: "中文本地化",
  unlocks: "解锁证据",
  effectDecoding: "效果解码清单",
};

function failedDatasetNames(datasets, status) {
  return datasets
    .filter((dataset) => state[`${dataset}LoadState`] === status)
    .map((dataset) => DATASET_LABELS[dataset]);
}

function renderDataLoadingState(loadingNames) {
  const text = `正在载入${loadingNames.join("、")}。`;
  return `<div class="empty-state data-loading" role="status">${escapeHtml(text)}</div>`;
}

function renderDataErrorState(dataset, error) {
  const label = DATASET_LABELS[dataset];
  const detail = error ? `（${escapeHtml(error)}）` : "";
  return `
    <div class="empty-state data-error" role="alert">
      <p>${label}载入失败${detail}，暂时无法展示完整图鉴。</p>
      <button class="button" type="button" data-retry-data="${dataset}">重试载入${label}</button>
    </div>
  `;
}

function renderDataStatusBanners(datasets) {
  return datasets
    .filter((dataset) => state[`${dataset}LoadState`] === "error")
    .map((dataset) => {
      const label = DATASET_LABELS[dataset];
      const error = state[`${dataset}LoadError`];
      const detail = error ? `（${escapeHtml(error)}）` : "";
      const degradedNote =
        dataset === "localization"
          ? "，暂以英文名展示"
          : dataset === "unlocks"
            ? "，解锁状态可能不完整"
            : "";
      return `
        <div class="data-degraded" role="status">
          <p>${label}未载入${detail}${degradedNote}。</p>
          <button class="button secondary" type="button" data-retry-data="${dataset}">重试</button>
        </div>
      `;
    })
    .join("");
}

function renderDataRetryRow(datasets) {
  const failed = datasets.filter((dataset) => state[`${dataset}LoadState`] === "error");
  if (!failed.length) return "";
  return `
    <div class="data-retry-row">
      ${failed
        .map(
          (dataset) =>
            `<button class="button secondary" type="button" data-retry-data="${dataset}">重试载入${DATASET_LABELS[dataset]}</button>`,
        )
        .join("")}
    </div>
  `;
}

// 分享预览隔离本地草稿。普通渲染、切换链接、后退均不能提交预览。
let preview = null;
let draftSaveTimer = 0;
function draftContent() {
  const { savedAt, ...draft } = collectDraft(state);
  return JSON.stringify(draft);
}

function finishPreview() {
  if (!preview) return;
  preview = null;
  $("#sim-share-preview").hidden = true;
  if (location.hash.startsWith("#simulator?")) history.replaceState(null, "", "#simulator");
}

function navigate() {
  const hash = location.hash;
  const sharing = hash.startsWith("#simulator?");
  const leaving = Boolean(preview);
  if (sharing || leaving) {
    flushDraftSave();
    if (preview) {
      applyDraft(state, preview.base);
      undoStack.length = preview.undoDepth;
      preview = null;
      $("#sim-share-preview").hidden = true;
    }
    state.invalidFields = {};
    if (sharing) {
      const base = collectDraft(state);
      const shared = parseShareHash(hash, base);
      if (shared.ok) applyDraft(state, shared.draft);
      state.activePage = "simulator";
      preview = { base, content: draftContent(), undoDepth: undoStack.length };
      $("#sim-share-preview").hidden = false;
      $("#sim-apply-share").hidden = !shared.ok;
      $("#sim-share-message").textContent = !shared.ok
        ? "分享链接无效，已保留你的配置。"
        : (shared.errors.length ? "部分参数无效，已保留原值。" : "") +
          "正在预览分享配置。修改参数或点击保存后会更新本地草稿。";
    }
    updateUndoButton();
  }
  if (!hash) history.replaceState(null, "", "#guide");
  state.activePage = routePageFromHash(location.hash);
  if (state.activePage === "compendium") syncCompendiumRoute();
  render();
}

function flushDraftSave() {
  if (!draftSaveTimer) return;
  cancelDraftSave();
  if (!preview) saveDraft(state);
}

function scheduleDraftSave() {
  if (preview) {
    if (draftContent() === preview.content) return;
    finishPreview();
  }
  cancelDraftSave();
  draftSaveTimer = setTimeout(flushDraftSave, 500);
}

function cancelDraftSave() {
  if (draftSaveTimer) {
    clearTimeout(draftSaveTimer);
    draftSaveTimer = 0;
  }
}

// P2-3：撤销栈——离散操作（载入示例 / 恢复默认 / 清除 / 带入武器 / OCR 填入）
// 前压入当前草稿，最多保留 20 步。
const undoStack = [];
const UNDO_LIMIT = 20;

function pushUndo() {
  undoStack.push({ draft: collectDraft(state), hash: location.hash });
  if (undoStack.length > UNDO_LIMIT) {
    undoStack.shift();
    if (preview) preview.undoDepth = Math.max(0, preview.undoDepth - 1);
  }
  updateUndoButton();
}

function updateUndoButton() {
  const button = $("#sim-undo");
  if (button) button.disabled = undoStack.length <= (preview?.undoDepth ?? 0);
}

function undoLast() {
  const previous = undoStack.pop();
  if (!previous) return;
  applyDraft(state, previous.draft);
  const hash = previous.hash.startsWith("#simulator?") ? "#simulator" : previous.hash;
  history.replaceState(null, "", hash);
  if (state.activePage === "compendium") syncCompendiumRoute();
  updateUndoButton();
  render();
}

// P2-3：一键恢复默认——清除草稿并把模拟器相关状态全部重置为默认值。
function resetStateToDefaults() {
  state.activePage = "simulator";
  firstCompendiumPage();
  state.compendiumTarget = "";
  state.compendiumPage = "overview";
  state.compendiumTab = "characters";
  state.compendiumSearch = "";
  state.compendiumSearchDraft = "";
  state.compendiumDlcFilter = "all";
  state.compendiumTierFilter = "all";
  state.compendiumUnlockFilter = "all";
  state.stats = { ...DEFAULT_STATS };
  state.weapon = structuredClone(DEFAULT_WEAPON);
  state.itemDelta = { ...DEFAULT_ITEM_DELTA };
  state.combatContext = { ...DEFAULT_COMBAT_CONTEXT };
  state.roundingMode = "none";
  state.scenarioId = "normalWave";
  state.itemEffectId = "none";
  state.strategyCharacter = "ranger";
  state.strategyMode = "normal20";
  state.strategyDanger = "danger0";
  state.strategyDlc = "allowDlc";
  state.strategyUnlock = "allowUnlocks";
  state.strategyPreference = "stable";
  state.simulatorCharacter = "ranger";
  state.simulatorMode = "basic";
  openAdvancedGroups.clear();
  state.invalidFields = {};
}

// P2-3：剪贴板写入，Clipboard API 不可用时回退 execCommand。
async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 回退到下方 execCommand 方案
    }
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  textarea.remove();
  return copied;
}

bindControls();
const saved = loadDraft();
if (saved.ok) {
  applyDraft(state, saved.draft);
  if (!location.hash) history.replaceState(null, "", state.activePage === "compendium" ? compendiumHash(state) : `#${state.activePage}`);
}
navigate();
checkOcrAvailability();
