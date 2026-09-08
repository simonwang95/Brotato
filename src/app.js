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
import { buildCompendium, formatSetBonusEffects } from "./compendium.js";
import {
  DECODE_STATUS_LABELS,
  EVIDENCE_LEVELS,
  TIER_LABELS,
  generateStrategyGuide,
  getAvailableCharacters,
  getAvailableDangerLevels,
  getAvailableDlcOptions,
  getAvailableModes,
  getAvailablePreferences,
  getAvailableUnlockOptions,
} from "./strategyGenerator.js";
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
import { escapeHtml, metric, metricDelta, renderList, renderPills } from "./renderUtils.js";
import { readImageDimensions } from "./imageValidation.js";
import {
  COMBAT_CONTEXT_FIELD_SCHEMAS,
  ITEM_DELTA_FIELD_SCHEMAS,
  SCALING_FIELD_SCHEMAS,
  STAT_FIELD_SCHEMAS,
  WEAPON_FIELD_SCHEMAS,
  labelMap,
  validateNumberValue,
} from "./fieldSchema.js";
import {
  validateOfficialCatalog,
  validateOfficialEffectDecoding,
  validateOfficialLocalization,
  validateOfficialUnlocks,
} from "./dataValidation.js";


// 标签统一来自 fieldSchema 注册表，保证 UI 文案与约束同源（P1-3）。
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
  // 从攻略/图鉴带入的官方武器来源说明
  simulatorWeaponSource: "",
  officialCatalog: null,
  catalogLoadState: "loading",
  catalogLoadError: "",
  officialLocalization: null,
  localizationLoadState: "loading",
  localizationLoadError: "",
  officialUnlocks: null,
  unlocksLoadState: "loading",
  unlocksLoadError: "",
  officialEffectDecoding: null,
  effectDecodingLoadState: "loading",
  effectDecodingLoadError: "",
  activePage: "guide",
  compendiumPage: "overview",
  compendiumTab: "characters",
  compendiumSearch: "",
  compendiumSearchDraft: "",
  // 图鉴分页：首批渲染数量，"加载更多"逐步增加
  compendiumVisibleCount: 24,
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

function formatNumber(value, digits = 2) {
  const number = Number(value);
  // 非有限值不再静默显示为 0：NaN 显示 “—”，±Infinity 显示 “±∞”（P1-3）。
  if (Number.isNaN(number)) return "—";
  if (!Number.isFinite(number)) return number > 0 ? "∞" : "-∞";
  return number.toLocaleString("zh-CN", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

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

  const existingError = state.invalidFields[fieldId];
  if (existingError) {
    input.classList.add("invalid");
    errorEl.textContent = existingError;
    errorEl.hidden = false;
  }

  input.addEventListener("input", () => {
    const result = validateNumberValue(input.value, schema);
    if (result.ok) {
      input.classList.remove("invalid");
      errorEl.hidden = true;
      errorEl.textContent = "";
      delete state.invalidFields[fieldId];
      onInput(result.value);
    } else {
      // 非法输入：保留原输入并明确报错，不写入 state，停止对应计算（P1-3）。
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
    const advDetail = document.createElement("details");
    advDetail.className = "sim-advanced-group";
    const summary = document.createElement("summary");
    summary.textContent = "高级武器参数（穿透 / 弹射 / 爆炸 / 缩放）";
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

    advDetail.append(summary, advFields);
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
  if (state.simulatorMode === "advanced") {
    clearInvalidFields("context:");
    COMBAT_CONTEXT_GROUPS.forEach((group) => {
      const detail = document.createElement("details");
      detail.className = "sim-advanced-group";
      const summary = document.createElement("summary");
      summary.textContent = `${group.title}（${group.keys.length} 项）`;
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
      detail.append(summary, fields);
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
  state.simulatorWeaponSource = "";
  state.invalidFields = {};
  announceTo("calc-live-status", "已恢复默认参数");
  renderSimulator();
}

// 显示从图鉴/攻略带入的官方武器来源说明
function renderWeaponSource() {
  const el = $("#sim-weapon-source");
  if (!el) return;
  if (state.simulatorWeaponSource) {
    el.textContent = state.simulatorWeaponSource;
    el.hidden = false;
  } else {
    el.hidden = true;
  }
}

// 渲染模拟器全部输入与结果（基础/高级模式切换、恢复默认、带入武器后调用）
function renderSimulator() {
  renderStatFields();
  renderWeaponFields();
  renderScenarioFields();
  renderItemFields();
  renderRoundingModeControl();
  renderWeaponSource();
  renderResults();
}

// 按 nameKey 查找官方目录武器记录（取最低阶级作为代表）
function findCatalogWeaponRecord(nameKey) {
  const records = state.officialCatalog?.records ?? [];
  const matches = records.filter((r) => r.kind === "weapon" && r.nameKey === nameKey);
  if (!matches.length) return null;
  matches.sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0));
  return matches[0];
}

// 从图鉴/攻略把官方武器带入模拟器，并显示来源
function importWeaponToSimulator(record) {
  if (!record || record.kind !== "weapon") return;
  pushUndo();
  const weapon = weaponRecordToSimulator(record);
  const locEntry = state.officialLocalization?.entries?.[record.nameKey];
  weapon.name = locEntry ? `${locEntry.cnName}（${locEntry.enName}）` : record.nameKey;
  state.weapon = weapon;
  state.simulatorWeaponSource = `已带入官方武器参数：${weapon.name}`;
  announceTo("calc-live-status", state.simulatorWeaponSource);
  // 高级武器参数（穿透/弹射/缩放）需要高级模式才可见
  if (state.simulatorMode !== "advanced") {
    state.simulatorMode = "advanced";
    document.querySelectorAll("[data-sim-mode]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.simMode === "advanced");
    });
  }
  window.location.hash = "#simulator";
  render();
}

// 切换基础 / 高级模式：只改变哪些高级输入可见，不改变当前值
function setSimulatorMode(mode) {
  state.simulatorMode = mode;
  document.querySelectorAll("[data-sim-mode]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.simMode === mode);
  });
  announceTo("calc-live-status", mode === "advanced" ? "已切换到高级模式" : "已切换到基础模式");
  const hint = $("#sim-mode-hint");
  if (hint) {
    hint.textContent =
      mode === "advanced"
        ? "高级模式显示高级武器参数与分组的高级场景参数（默认折叠，展开保留当前值）。"
        : "基础模式只保留核心输入；高级参数默认折叠，展开后保留当前值。";
  }
  renderSimulator();
}

function renderPriorityList(title, items) {
  return `
    <div class="priority-block">
      <h4>${escapeHtml(title)}</h4>
      ${renderList(items)}
    </div>
  `;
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

function renderCandidateBadges(candidate) {
  const tier = candidate.tier ?? "core";
  const evidence = candidate.evidenceLevel ?? "static-approx";
  const grade = candidate.grade ?? "C";
  const evidenceMeta = EVIDENCE_LEVELS[evidence] ?? EVIDENCE_LEVELS["static-approx"];
  const tierLabel = TIER_LABELS[tier] ?? tier;
  return `
    <span class="badge badge-tier tier-${tier}">${escapeHtml(tierLabel)}</span>
    <span class="badge badge-evidence evidence-${evidence}" title="${escapeHtml(evidenceMeta.hint)}">${escapeHtml(evidenceMeta.label)}</span>
    <span class="badge badge-grade grade-${grade}" title="相对等级：按当前候选池内排序，非跨角色绝对分">等级 ${escapeHtml(grade)}</span>
  `;
}

// P1-5：评分理由默认折叠，摘要只显示最重要的 2～3 条，其余按需展开（<details> 原生可键盘操作）。
// P1-9：展示候选的最差效果解码状态。待解码/部分解码时明确标注不确定性，
// 避免把未知命中率/触发率伪造成精确收益。
function renderDecodeStatus(candidate) {
  const status = candidate.decodeStatus;
  if (!status || status === "decoded-static-parameters") return "";
  const meta = DECODE_STATUS_LABELS[status];
  if (!meta) return "";
  return `<small class="decode-status decode-${status}" title="${escapeHtml(meta.hint)}">效果解码：${escapeHtml(meta.label)}（收益为近似，非精确 DPS）</small>`;
}

function renderRecommendationBreakdown(candidate) {
  const { rank, recommendationReasons } = candidate;
  const reasonList = Array.isArray(recommendationReasons) ? recommendationReasons.filter(Boolean) : [];
  const top = reasonList.slice(0, 3);
  const rest = reasonList.slice(3);
  return `
    <div class="recommendation-breakdown">
      <div class="breakdown-head">
        <span class="rank-label">候选排序 #${escapeHtml(String(rank ?? "-"))}</span>
        <span class="breakdown-hint">相对排序，仅在当前角色候选池内可比</span>
      </div>
      ${
        top.length
          ? `<ul class="reasons-top">${top.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>`
          : ""
      }
      ${
        rest.length
          ? `
          <details class="reasons-more">
            <summary>展开全部 ${escapeHtml(String(reasonList.length))} 条理由</summary>
            <ul class="reasons-rest">${rest.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>
          </details>`
          : ""
      }
    </div>
  `;
}

function renderCompendiumImage(entry, label) {
  if (entry.imageAssetPath) {
    return `
      <div class="compendium-thumb">
        <img src="${escapeHtml(entry.imageAssetPath)}" alt="" aria-hidden="true" loading="lazy" />
      </div>
    `;
  }

  const fallback = (entry.cnName || entry.name || entry.enName || "?").slice(0, 1);
  return `<div class="compendium-thumb compendium-thumb-placeholder" aria-hidden="true">${escapeHtml(fallback)}</div>`;
}

function firstOfficialImagePath(official) {
  return official?.records?.find((record) => record.imageAssetPath)?.imageAssetPath ?? null;
}

function compendiumDetailHref(kind, query) {
  const tab = kind === "weapon" ? "weapons" : kind === "character" ? "characters" : "items";
  return `#compendium/${tab}?q=${encodeURIComponent(query)}`;
}

function renderGuideEntryImage(kind, official, label, query = label) {
  const imagePath = firstOfficialImagePath(official);
  if (imagePath) {
    return `
      <a class="guide-entry-thumb" href="${escapeHtml(compendiumDetailHref(kind, query))}" aria-label="在图鉴中查看 ${escapeHtml(label)}">
        <img src="${escapeHtml(imagePath)}" alt="" aria-hidden="true" loading="lazy" />
      </a>
    `;
  }

  return `<span class="guide-entry-thumb guide-entry-thumb-placeholder" aria-hidden="true">${escapeHtml(label.slice(0, 1))}</span>`;
}

function renderGuideCatalogLink(kind, title, cnName, subtitle, official) {
  const query = cnName || title;
  const href = compendiumDetailHref(kind, query);
  return `
    <div class="guide-card-title">
      ${renderGuideEntryImage(kind, official, `${cnName || title} ${title}`, query)}
      <div>
        <span>${escapeHtml(subtitle.priority)}</span>
        <h4>
          <a href="${escapeHtml(href)}">${escapeHtml(title)}</a>
          <small>（${escapeHtml(cnName)}，${escapeHtml(subtitle.type)}）</small>
        </h4>
      </div>
    </div>
  `;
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

// 图鉴筛选：DLC / 阶级 / 解锁状态。仅对武器、物品生效（角色忽略）。
function matchesCompendiumFilters(row, kind) {
  if (kind === "characters") return true;
  const packages = row.sourcePackages ?? [];
  const isDlc = packages.some((pkg) => pkg !== "base");
  const dlc = state.compendiumDlcFilter;
  if (dlc === "dlc" && !isDlc) return false;
  if (dlc === "official" && isDlc) return false;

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

function renderCharacterCompendiumCard(character) {
  const evidenceBlock = character.unlockEvidenceLines?.length
    ? `<div><dt>静态证据</dt><dd>${renderList(character.unlockEvidenceLines, "compact-list")}</dd></div>`
    : "";

  return `
    <article class="compendium-card">
      <div class="compendium-card-top">
        ${renderCompendiumImage(character, `${character.cnName} ${character.name}`)}
        <div class="compendium-card-header">
          <span>${escapeHtml(`${character.unlockStatus} · ${character.sourceLabel}`)}</span>
          <h3>${escapeHtml(character.name)} <small>（${escapeHtml(character.cnName)}${character.archetype ? `，${escapeHtml(character.archetype)}` : ""}）</small></h3>
        </div>
      </div>
      <p>${escapeHtml(character.summary)}</p>
      <dl class="compendium-meta">
        <div><dt>角色特性</dt><dd>${character.traits.length ? renderList(character.traits, "compact-list") : "未匹配到官方数值特性"}</dd></div>
        <div><dt>解锁</dt><dd>${escapeHtml(character.unlock)}</dd></div>
        ${evidenceBlock}
      </dl>
    </article>
  `;
}

function renderWeaponTierTable(entry) {
  if (!entry.weaponTierRows?.length) {
    return renderList(entry.detailedAttributes, "compact-list");
  }

  return `
    <div class="weapon-tier-table-wrap" role="region" aria-label="${escapeHtml(`${entry.enName}（${entry.cnName}）武器等级表`)}" tabindex="0">
      <table class="weapon-tier-table">
        <thead>
          <tr>
            <th>等级</th>
            <th>价格</th>
            <th>伤害</th>
            <th>冷却</th>
            <th>暴击</th>
            <th>范围</th>
            <th>击退</th>
            <th>缩放</th>
            <th>投射</th>
            <th>穿透/保留</th>
            <th>弹射/保留</th>
          </tr>
        </thead>
        <tbody>
          ${entry.weaponTierRows
            .map(
              (row) => `
                <tr>
                  <th>${escapeHtml(row.tier)}</th>
                  <td>${escapeHtml(row.price || "-")}</td>
                  <td>${escapeHtml(row.damage || "-")}</td>
                  <td>${escapeHtml(row.cooldown || "-")}</td>
                  <td>${escapeHtml(row.crit || "-")}</td>
                  <td>${escapeHtml(row.range || "-")}</td>
                  <td>${escapeHtml(row.knockback || "-")}</td>
                  <td>${escapeHtml(row.scaling || "-")}</td>
                  <td>${escapeHtml(row.projectiles || "-")}</td>
                  <td>${escapeHtml(row.piercing || "-")}</td>
                  <td>${escapeHtml(row.bounce || "-")}</td>
                </tr>
              `,
            )
            .join("")}
        </tbody>
      </table>
    </div>
    ${
      entry.tierEffectLines?.length
        ? `<div class="tier-effect-block"><span>等级效果</span>${renderList(entry.tierEffectLines, "compact-list")}</div>`
        : ""
    }
  `;
}

function renderSetBonusBlock(entry) {
  const sets = entry.setBonuses ?? [];
  if (!sets.length) return "";
  return sets
    .map((set) => {
      const rows = (set.bonuses ?? [])
        .map((tier) => {
          const effects = formatSetBonusEffects(tier.effects);
          return `
            <li>
              <span class="set-bonus-count">持有 ${escapeHtml(String(tier.count))} 把</span>
              <span class="set-bonus-effects">${escapeHtml(effects || "无加成")}</span>
            </li>
          `;
        })
        .join("");
      return `
        <div class="set-bonus-block">
          <div class="set-bonus-title">${escapeHtml(set.label)}套装加成</div>
          <ul class="set-bonus-list">${rows}</ul>
        </div>
      `;
    })
    .join("");
}

function renderCatalogCompendiumCard(entry, kindLabel) {
  const tags = [
    entry.strategyType,
    ...entry.strategyTags,
    `${entry.effectCount} 个效果资源`,
    entry.isCursedLabel,
  ].filter(Boolean);

  return `
    <article class="compendium-card">
      <div class="compendium-card-top">
        ${renderCompendiumImage(entry, `${entry.cnName} ${entry.enName}`)}
        <div class="compendium-card-header">
          <span>${escapeHtml(kindLabel)} · ${escapeHtml(entry.sourceLabel)}</span>
          <h3>${escapeHtml(entry.enName)} <small>（${escapeHtml(entry.cnName)}）</small></h3>
        </div>
      </div>
      <div class="compendium-stats">
        <div><span>价格</span><strong>${escapeHtml(entry.valueLabel)}</strong></div>
        <div><span>阶级</span><strong>${escapeHtml(entry.tierLabel)}</strong></div>
        <div><span>记录</span><strong>${escapeHtml(String(entry.recordCount))}</strong></div>
      </div>
      <dl class="compendium-meta">
        <div><dt>官方状态</dt><dd>${escapeHtml(`${entry.unlockLabel}，${entry.lootLabel}`)}</dd></div>
        <div><dt>策略解锁</dt><dd>${escapeHtml(entry.strategyUnlock)}</dd></div>
        <div><dt>套装</dt><dd class="pill-list">${renderPills(entry.setLabels)}</dd></div>
        <div><dt>标签</dt><dd class="pill-list">${renderPills(tags)}</dd></div>
      </dl>
      <details class="compendium-card-detail" open>
        <summary>展开详细属性与功能说明</summary>
        <dl class="compendium-meta compendium-meta-detail">
          <div><dt>详细属性</dt><dd>${entry.weaponTierRows?.length ? renderWeaponTierTable(entry) : renderList(entry.detailedAttributes, "compact-list")}</dd></div>
          ${
            entry.setBonuses?.length
              ? `<div><dt>套装加成</dt><dd>${renderSetBonusBlock(entry)}</dd></div>`
              : ""
          }
          <div><dt>功能说明</dt><dd>${escapeHtml(entry.strategyStatNote || "待补策略说明")}</dd></div>
        </dl>
      </details>
      ${kindLabel === "武器" ? `<button type="button" class="compendium-import" data-import-weapon="${escapeHtml(entry.nameKey)}">带入模拟器</button>` : ""}
    </article>
  `;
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

function applyCompendiumSearch() {
  state.compendiumSearch = state.compendiumSearchDraft.trim();
  state.compendiumVisibleCount = 24;
  renderCompendium();
  syncCompendiumHash();
  scheduleDraftSave();
}

function clearCompendiumSearchState() {
  state.compendiumSearch = "";
  state.compendiumSearchDraft = "";
  const searchInput = $("#compendium-search");
  if (searchInput) searchInput.value = "";
}

// P2-3：把当前图鉴 tab + 搜索词写回 URL（可分享）。
// replaceState 不触发 hashchange，避免重渲染循环。
function syncCompendiumHash() {
  if (state.compendiumPage !== "detail") return;
  const query = state.compendiumSearch.trim();
  const next = query
    ? `#compendium/${state.compendiumTab}?q=${encodeURIComponent(query)}`
    : `#compendium/${state.compendiumTab}`;
  if (window.location.hash !== next) {
    window.history.replaceState(null, "", next);
  }
}

function parseCompendiumHash(hash) {
  // P2-1：用 URLSearchParams 解析图鉴 hash。
  // 旧实现直接对原始 query 调 decodeURIComponent，畸形百分号编码（如 #...?q=%E0%A4%A）
  // 会抛 URIError 并阻断初始化；URLSearchParams 按 form-urlencoded 规范把坏编码替换为
  // U+FFFD 而不抛错，外层再包 try/catch 回退到安全默认值。
  const match = hash.match(/^#compendium\/([^?]+)/);
  const tabId = match?.[1];
  let search;
  const queryIndex = hash.indexOf("?");
  if (queryIndex !== -1) {
    try {
      search = new URLSearchParams(hash.slice(queryIndex + 1)).get("q") ?? undefined;
    } catch {
      search = undefined;
    }
  }
  return { tabId, search };
}

function syncCompendiumRoute() {
  const previousTab = state.compendiumTab;
  let tabId;
  let search;
  try {
    ({ tabId, search } = parseCompendiumHash(window.location.hash));
  } catch {
    // 任何解析异常都回退到安全默认：总览页、无搜索词。
    tabId = undefined;
    search = undefined;
  }

  if (compendiumTabIds.includes(tabId)) {
    state.compendiumPage = "detail";
    const tabChanged = previousTab !== tabId;
    state.compendiumTab = tabId;
    if (tabChanged) state.compendiumVisibleCount = 24;
    if (search !== undefined) {
      state.compendiumSearch = search;
      state.compendiumSearchDraft = search;
      const searchInput = $("#compendium-search");
      if (searchInput) searchInput.value = search;
    } else {
      // URL 是搜索词的唯一事实源：URL 无 q 时清空内存搜索词（含 localStorage 草稿恢复的值）
      clearCompendiumSearchState();
    }
  } else if (window.location.hash === "#compendium") {
    state.compendiumPage = "overview";
  }
}

function syncAppRoute() {
  if (!window.location.hash) {
    window.history.replaceState(null, "", "#guide");
  }

  state.activePage = routePageFromHash(window.location.hash);
  if (!pageIds.includes(state.activePage)) state.activePage = "compendium";
  if (state.activePage === "compendium") {
    syncCompendiumRoute();
  }

  renderPageShell();
  renderActivePageContent();
  renderScreenshotParseOutput();
  scheduleDraftSave();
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
      <span>角色 ${escapeHtml(String(compendium.characters.length))}</span>
      <span>武器 ${escapeHtml(String(compendium.weapons.length))}</span>
      <span>物品 ${escapeHtml(String(compendium.items.length))}</span>
    </div>
    <div class="compendium-category-grid">${cards}</div>
  `;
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

  const compendium = buildCompendium(
    state.officialCatalog,
    state.officialLocalization,
    state.officialUnlocks,
  );
  const tabConfig = {
    characters: {
      title: compendiumTabs.characters.title,
      rows: compendium.characters,
      render: renderCharacterCompendiumCard,
    },
    weapons: {
      title: compendiumTabs.weapons.title,
      rows: compendium.weapons,
      render: (entry) => renderCatalogCompendiumCard(entry, "武器"),
    },
    items: {
      title: compendiumTabs.items.title,
      rows: compendium.items,
      render: (entry) => renderCatalogCompendiumCard(entry, "物品"),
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
    (row) => matchesCompendiumSearch(row, query) && matchesCompendiumFilters(row, kind),
  );
  const visible = filtered.slice(0, state.compendiumVisibleCount);
  const hasMore = filtered.length > visible.length;

  output.innerHTML = `
    ${degradedBanners}
    <div class="compendium-page-actions">
      <a class="button secondary" href="#compendium" data-compendium-home>返回总览</a>
    </div>
    <div class="compendium-summary">
      <strong>${escapeHtml(active.title)}图鉴</strong>
      <span>${escapeHtml(String(filtered.length))} / ${escapeHtml(String(active.rows.length))} 条</span>
      <span>武器 ${escapeHtml(String(compendium.weapons.length))}，物品 ${escapeHtml(String(compendium.items.length))}，角色 ${escapeHtml(String(compendium.characters.length))}</span>
    </div>
    ${kind !== "characters" ? renderCompendiumFilterBar() : ""}
    ${
      filtered.length
        ? `<div class="compendium-grid compendium-grid-${escapeHtml(kind)}">${visible.map((row) => active.render(row)).join("")}</div>
           ${
             hasMore
               ? `<div class="compendium-loadmore">
                    <button class="button" type="button" data-compendium-loadmore>加载更多（已显示 ${escapeHtml(String(visible.length))} / ${escapeHtml(String(filtered.length))}）</button>
                  </div>`
               : ""
           }`
        : `<div class="empty-state">没有匹配的图鉴条目。${activeCompendiumFilters() ? "可尝试清除筛选。" : ""}</div>`
    }
  `;

  announceTo(
    "compendium-live-status",
    `${active.title}图鉴：${filtered.length} / ${active.rows.length} 条`,
  );
}

function renderCompendiumFilterBar() {
  const sel = (id, value, options) =>
    `<select id="${id}" aria-label="${id}">` +
    options.map(([v, label]) => `<option value="${v}"${v === value ? " selected" : ""}>${label}</option>`).join("") +
    `</select>`;
  return `
    <div class="compendium-filters">
      ${sel("compendium-filter-dlc", state.compendiumDlcFilter, [
        ["all", "全部来源"],
        ["official", "仅官方"],
        ["dlc", "仅 DLC"],
      ])}
      ${sel("compendium-filter-tier", state.compendiumTierFilter, [
        ["all", "全部阶级"],
        ["0", "T1"],
        ["1", "T2"],
        ["2", "T3"],
        ["3", "T4"],
        ["4", "T5"],
      ])}
      ${sel("compendium-filter-unlock", state.compendiumUnlockFilter, [
        ["all", "全部解锁状态"],
        ["unlocked", "默认解锁"],
        ["locked", "需解锁"],
      ])}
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
      option.textContent = `${character.name}（${character.cnHint}）${character.catalogStatus === "audited-catalog-gap" ? " [待核验目录缺口]" : ""}`;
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
      option.textContent = `${character.name}（${character.cnHint}）${character.catalogStatus === "audited-catalog-gap" ? " [待核验目录缺口]" : ""}`;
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

function selectedCharacterCompendiumEntry(characterId) {
  if (state.catalogLoadState !== "loaded" || !state.officialCatalog) return null;
  const compendium = buildCompendium(
    state.officialCatalog,
    state.officialLocalization,
    state.officialUnlocks,
  );
  return compendium.characters.find((character) => character.id === characterId) ?? null;
}

function renderGuideCharacterPortrait(character) {
  const compendiumEntry = selectedCharacterCompendiumEntry(character.id);
  const label = `${character.name} ${compendiumEntry?.cnName ?? character.cnHint}`;
  const href = compendiumDetailHref("character", character.name);

  if (compendiumEntry?.imageAssetPath) {
    return `
      <a class="guide-character-portrait" href="${escapeHtml(href)}" aria-label="在图鉴中查看 ${escapeHtml(label)}">
        <img src="${escapeHtml(compendiumEntry.imageAssetPath)}" alt="" aria-hidden="true" loading="lazy" />
      </a>
    `;
  }

  const fallback = (compendiumEntry?.cnName || character.cnHint || character.name || "?").slice(0, 1);
  return `<a class="guide-character-portrait" href="${escapeHtml(href)}" aria-label="在图鉴中查看 ${escapeHtml(label)}"><span aria-hidden="true">${escapeHtml(fallback)}</span></a>`;
}

function renderWeaponCard(candidate) {
  const { priority, reason, weapon, official } = candidate;
  return `
    <article class="guide-card tier-${candidate.tier}">
      <div class="guide-card-head">
        ${renderGuideCatalogLink("weapon", weapon.name, weapon.cnName, {
          priority,
          type: weapon.type,
        }, official)}
        ${renderCandidateBadges(candidate)}
      </div>
      <p>${escapeHtml(reason)}</p>
      ${renderRecommendationBreakdown(candidate)}
      <small>属性：${escapeHtml(weapon.statNote)}</small>
      ${weapon.setNote ? `<small>套装：${escapeHtml(weapon.setNote)}</small>` : ""}
      <small>解锁：${escapeHtml(weapon.unlock)}</small>
      ${renderOfficialMeta(official)}
      ${renderDecodeStatus(candidate)}
      ${weapon.officialNameKey ? `<button type="button" class="guide-import" data-import-weapon="${escapeHtml(weapon.officialNameKey)}">带入模拟器</button>` : ""}
    </article>
  `;
}

function renderItemCard(candidate) {
  const { priority, reason, item, official } = candidate;
  return `
    <article class="guide-card tier-${candidate.tier}">
      <div class="guide-card-head">
        ${renderGuideCatalogLink("item", item.name, item.cnName, {
          priority,
          type: item.role,
        }, official)}
        ${renderCandidateBadges(candidate)}
      </div>
      <p>${escapeHtml(reason)}</p>
      ${renderRecommendationBreakdown(candidate)}
      <small>属性：${escapeHtml(item.statNote)}</small>
      <small>解锁：${escapeHtml(item.unlock)}</small>
      ${renderOfficialMeta(official)}
      ${renderDecodeStatus(candidate)}
    </article>
  `;
}

// P1-5：首屏只展示核心候选，替代/研究候选放入可键盘操作的“展开更多”。
function renderCandidateGroup(candidates, renderCard) {
  const core = candidates.filter((candidate) => candidate.tier === "core");
  const rest = candidates.filter((candidate) => candidate.tier !== "core");
  return `
    <div class="card-list">
      ${core.map(renderCard).join("")}
    </div>
    ${
      rest.length
        ? `
        <details class="expand-more">
          <summary>展开更多候选（替代 / 研究候选，共 ${escapeHtml(String(rest.length))} 个）</summary>
          <div class="card-list">
            ${rest.map(renderCard).join("")}
          </div>
        </details>`
        : ""
    }
  `;
}

function renderEvidenceLegend() {
  return `
    <div class="evidence-legend">
      <span class="legend-title">证据等级</span>
      ${Object.entries(EVIDENCE_LEVELS)
        .map(
          ([key, meta]) => `
        <span class="badge badge-evidence evidence-${key}" title="${escapeHtml(meta.hint)}">${escapeHtml(meta.label)}</span>`,
        )
        .join("")}
      <span class="legend-divider" aria-hidden="true">·</span>
      <span class="legend-title">候选分类</span>
      ${Object.entries(TIER_LABELS)
        .map(([key, label]) => `<span class="badge badge-tier tier-${key}">${escapeHtml(label)}</span>`)
        .join("")}
    </div>
  `;
}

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
    state.catalogLoadState === "loaded" && state.officialCatalog
      ? `官方目录已载入：${state.officialCatalog.summary.total} 条记录，原版 ${state.officialCatalog.summary.byPackage.base} 条，深海魔怪 ${state.officialCatalog.summary.byPackage.abyssalTerrors} 条。`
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
        <h3><a href="${escapeHtml(compendiumDetailHref("character", guide.character.name))}">${escapeHtml(guide.character.name)}</a> <span>${escapeHtml(guide.character.cnHint)}</span></h3>
        <p>${escapeHtml(guide.character.summary)}</p>
      </div>
      <div class="unlock-box">
        <span>角色解锁</span>
        <strong>${escapeHtml(guide.character.unlock)}</strong>
      </div>
    </section>

    ${renderEvidenceLegend()}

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
  scheduleDraftSave();
}

function breakdownRows(result) {
  const rows = [
    ["基础伤害", result.scaledDamage.baseDamage],
    ["近战缩放贡献", result.scaledDamage.scalingParts.meleeDamage],
    ["远程缩放贡献", result.scaledDamage.scalingParts.rangedDamage],
    ["元素缩放贡献", result.scaledDamage.scalingParts.elementalDamage],
    ["工程缩放贡献", result.scaledDamage.scalingParts.engineering],
    ["缩放后伤害", result.scaledDamage.raw],
    ["总伤害倍率", result.damageMultiplier],
    ["总暴击率", result.totalCritChance * 100],
    ["攻速倍率", result.speedMultiplier],
  ];

  return rows
    .map(
      ([label, value]) => `
        <tr>
          <th>${label}</th>
          <td>${formatNumber(value)}</td>
        </tr>
      `,
    )
    .join("");
}

function formatScenarioCell(value, kind = "number") {
  if (typeof value !== "number") return escapeHtml(value);
  if (kind === "percent") return `${formatNumber(value * 100)}%`;
  if (kind === "multiplier") return `${formatNumber(value)}x`;
  return formatNumber(value);
}

function scenarioRows(result) {
  const burning = result.burning ?? { dps: 0, uptime: 0 };
  const structures = result.structures ?? { dps: 0 };
  const curse = result.curse ?? { enemyPowerMultiplier: 1, rewardMultiplier: 1 };
  const survival = result.survival ?? {
    effectiveAvoidance: 0,
    incomingDamageMultiplier: 1,
  };
  const rows = [
    ["场景", result.scenario.name],
    ["原始武器 DPS", result.rawScenarioWeaponDps ?? result.scenarioWeaponDps],
    ["护甲后倍率", result.enemyArmorMultiplier ?? 1, "multiplier"],
    ["溢出伤害损失", result.overflowLoss ?? 0, "percent"],
    ["走位命中损失", result.positioningHitLoss ?? 0, "percent"],
    ["有效武器 DPS", result.scenarioWeaponDps],
    ["穿透贡献", result.piercingDps],
    ["弹射贡献", result.bounceDps],
    ["爆炸贡献", result.explosionDps],
    ["燃烧贡献", burning.dps],
    ["燃烧覆盖率", burning.uptime, "percent"],
    ["结构物贡献", structures.dps],
    [`${result.itemEffect.itemEffect.name} 贡献`, result.itemEffect.dps],
    ["诅咒敌人强度", curse.enemyPowerMultiplier, "multiplier"],
    ["诅咒奖励倍率", curse.rewardMultiplier, "multiplier"],
    ["有效规避率", survival.effectiveAvoidance, "percent"],
    ["承伤倍率", survival.incomingDamageMultiplier, "multiplier"],
    ["场景总 DPS", result.totalDps],
    ["奖励修正清场评分", result.effectiveClearScore ?? result.totalDps],
  ];

  return rows
    .map(
      ([label, value, kind]) => `
        <tr>
          <th>${escapeHtml(label)}</th>
          <td>${formatScenarioCell(value, kind)}</td>
        </tr>
      `,
    )
    .join("");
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

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(file);
  });
}

function parseJsonFromText(text) {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  const candidate = fenced ?? (start >= 0 && end > start ? text.slice(start, end + 1) : "");
  if (!candidate.trim()) return null;

  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function parseOcrStatsFromText(text) {
  if (!text) return null;

  const rows = [];
  const lines = text.split(/\r?\n/);
  const allAliases = {
    level: ["当前等级", "等级", "level"],
    curse: ["诅咒", "curse"],
    ...statAliases,
  };

  Object.entries(allAliases).forEach(([key, aliases]) => {
    const matchedLine = lines.find((line) =>
      aliases.some((alias) => line.toLowerCase().includes(String(alias).toLowerCase())),
    );
    if (!matchedLine) return;

    const quoted = [...matchedLine.matchAll(/["“”'](-?\d+(?:\.\d+)?)["“”']/g)].at(-1)?.[1];
    const numbers = [...matchedLine.matchAll(/(?<![A-Za-z])[-+]?\d+(?:\.\d+)?%?/g)]
      .map((match) => match[0])
      .filter((value) => !/^20\d{2}$/.test(value));
    const rawValue = quoted ?? numbers.at(-1);
    const number = numberOrExisting(rawValue, NaN);
    if (!Number.isFinite(number)) return;

    rows.push({
      key,
      label: aliases[0],
      value: number,
    });
  });

  if (!rows.length) return null;
  return {
    statsOcr: rows.filter((row) => row.key !== "level" && row.key !== "curse"),
    level: rows.find((row) => row.key === "level")?.value,
    curse: rows.find((row) => row.key === "curse")?.value,
  };
}

function numberOrExisting(value, current) {
  const number =
    typeof value === "string"
      ? Number(value.replace(/[%+，,\s]/g, "").match(/-?\d+(?:\.\d+)?/)?.[0])
      : Number(value);
  return Number.isFinite(number) ? number : current;
}

const statAliases = {
  maxHp: ["maxHp", "最大生命值", "最大生命", "生命值", "生命"],
  hpRegen: ["hpRegen", "生命再生", "生命恢复", "回血"],
  lifeSteal: ["lifeSteal", "%生命窃取", "生命窃取", "吸血"],
  armor: ["armor", "护甲"],
  dodge: ["dodge", "%闪避", "闪避"],
  damagePercent: ["damagePercent", "%伤害", "伤害", "总伤害"],
  attackSpeed: ["attackSpeed", "%攻击速度", "攻击速度", "攻速"],
  critChance: ["critChance", "%暴击率", "暴击率", "暴击"],
  meleeDamage: ["meleeDamage", "近战伤害"],
  rangedDamage: ["rangedDamage", "远程伤害"],
  elementalDamage: ["elementalDamage", "元素伤害"],
  engineering: ["engineering", "工程学"],
  speed: ["speed", "%速度", "速度", "移速"],
  harvesting: ["harvesting", "收获"],
  luck: ["luck", "幸运"],
};

const weaponAliases = {
  name: ["name", "武器名", "主要武器", "当前武器"],
  quantity: ["quantity", "数量", "武器数量"],
  baseDamage: ["baseDamage", "基础伤害", "伤害"],
  cooldown: ["cooldown", "冷却", "攻击间隔"],
  hitsPerAttack: ["hitsPerAttack", "每次命中数", "命中数"],
  piercing: ["piercing", "穿透次数", "穿透"],
  piercingDamageMultiplier: ["piercingDamageMultiplier", "穿透伤害保留"],
  bounces: ["bounces", "弹射次数", "弹射"],
  bounceDamageMultiplier: ["bounceDamageMultiplier", "弹射伤害保留"],
  explosionTargets: ["explosionTargets", "爆炸额外目标"],
  explosionDamageMultiplier: ["explosionDamageMultiplier", "爆炸伤害倍率"],
  critChance: ["critChance", "武器暴击率", "暴击率"],
  critMultiplier: ["critMultiplier", "暴击倍率"],
};

const scalingAliases = {
  meleeDamage: ["meleeDamage", "近战缩放", "近战伤害"],
  rangedDamage: ["rangedDamage", "远程缩放", "远程伤害"],
  elementalDamage: ["elementalDamage", "元素缩放", "元素伤害"],
  engineering: ["engineering", "工程缩放", "工程学"],
};

function valueByAliases(source, aliases) {
  if (!source || typeof source !== "object") return undefined;
  if (Array.isArray(source)) {
    const row = source.find((item) => {
      const label = item?.name ?? item?.label ?? item?.key ?? item?.stat ?? item?.["名称"];
      const normalizedLabel = String(label).toLowerCase().trim();
      return label && aliases.some((alias) => normalizedLabel === String(alias).toLowerCase());
    });
    return row?.value ?? row?.["值"] ?? row?.amount;
  }

  for (const alias of aliases) {
    if (source[alias] !== undefined) return source[alias];
  }
  return undefined;
}

function objectByAliases(source, aliases) {
  for (const alias of aliases) {
    const value = source?.[alias];
    if (value && typeof value === "object") return value;
  }
  return null;
}

function normalizeParsedSimulatorData(parsed) {
  if (!parsed || typeof parsed !== "object") return null;

  const statsSource =
    objectByAliases(parsed, [
      "statsOcr",
      "ocrStats",
      "rows",
      "stats",
      "属性",
      "主要属性",
      "attributes",
      "mainStats",
    ]) ?? parsed;
  const weaponSource = objectByAliases(parsed, ["weapon", "武器", "当前武器"]);
  const scalingSource =
    objectByAliases(weaponSource, ["scaling", "缩放", "属性缩放"]) ??
    objectByAliases(parsed, ["scaling", "缩放"]);

  const normalized = {
    ...parsed,
    stats: {},
  };

  Object.entries(statAliases).forEach(([key, aliases]) => {
    const value = valueByAliases(statsSource, aliases);
    if (value !== undefined) normalized.stats[key] = value;
  });

  if (weaponSource) {
    normalized.weapon = {
      scaling: {},
    };

    Object.entries(weaponAliases).forEach(([key, aliases]) => {
      const value = valueByAliases(weaponSource, aliases);
      if (value !== undefined) normalized.weapon[key] = value;
    });
  }

  if (scalingSource) {
    normalized.weapon ??= { scaling: {} };
    normalized.weapon.scaling ??= {};
    Object.entries(scalingAliases).forEach(([key, aliases]) => {
      const value = valueByAliases(scalingSource, aliases);
      if (value !== undefined) normalized.weapon.scaling[key] = value;
    });
  }

  normalized.characterName =
    parsed.characterName ?? parsed.character ?? parsed["角色"] ?? parsed["人物"] ?? null;
  normalized.characterId = parsed.characterId ?? parsed["角色ID"] ?? null;
  normalized.wave = parsed.wave ?? parsed["波次"] ?? parsed["当前波次"] ?? null;

  return normalized;
}

function findCharacterIdByName(name) {
  if (!name) return null;
  const query = String(name).toLowerCase();
  return (
    getAvailableCharacters().find((character) => {
      const text = `${character.id} ${character.name} ${character.cnHint}`.toLowerCase();
      return text.includes(query) || query.includes(character.name.toLowerCase());
    })?.id ?? null
  );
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
        const result = validateNumberValue(parsed.stats[key], STAT_FIELD_SCHEMAS[key]);
        if (result.ok) {
          state.stats[key] = result.value;
          changed = true;
        }
      }
    });
  }

  if (parsed.weapon && typeof parsed.weapon === "object") {
    if (parsed.weapon.name) {
      state.weapon.name = String(parsed.weapon.name);
      changed = true;
    }
    Object.keys(WEAPON_FIELD_SCHEMAS).forEach((key) => {
      if (parsed.weapon[key] !== undefined) {
        const result = validateNumberValue(parsed.weapon[key], WEAPON_FIELD_SCHEMAS[key]);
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
            parsed.weapon.scaling[key],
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
        const result = validateNumberValue(parsed.itemDelta[key], ITEM_DELTA_FIELD_SCHEMAS[key]);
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
          parsed.combatContext[key],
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

const OCR_ACCEPTED_FILE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const OCR_MAX_FILE_BYTES = 25 * 1024 * 1024;
// Vercel Functions 请求体上限 4.5 MB，data URL 限制在 4 MB 以内留出 JSON 开销余量。
const OCR_MAX_DATA_URL_CHARS = 4 * 1024 * 1024;
// 与服务端 OCR_MAX_IMAGE_DIMENSION 保持一致。
const OCR_MAX_IMAGE_DIMENSION = 12000;
const OCR_MAX_IMAGE_PIXELS = 20_000_000;

let ocrAbortController = null;

function fileLooksLikeAcceptedImage(file) {
  if (OCR_ACCEPTED_FILE_TYPES.includes(file.type)) return true;
  return /\.(png|jpe?g|webp)$/i.test(file.name || "");
}

function loadImageFromDataUrl(dataUrl) {
  return new Promise((resolveImage, rejectImage) => {
    const image = new Image();
    image.addEventListener("load", () => resolveImage(image));
    image.addEventListener("error", () => rejectImage(new Error("无法读取图片。")));
    image.src = dataUrl;
  });
}

// 裁剪右侧属性面板区域并压缩，限制上传体积。
// 横向截图（含 16:9、4:3、超宽屏，宽高比 >1.2）只保留右侧 40% 区域，
// 与隐私说明一致；竖版/方形图片视为已裁剪到面板，不再裁剪。
async function prepareScreenshot(file) {
  const subtype = file.type === "image/jpeg"
    ? "jpeg"
    : file.type === "image/webp"
      ? "webp"
      : /\.webp$/i.test(file.name || "")
        ? "webp"
        : /\.jpe?g$/i.test(file.name || "")
          ? "jpeg"
          : "png";
  const inspectedDimensions = readImageDimensions(new Uint8Array(await file.arrayBuffer()), subtype);
  if (!inspectedDimensions) throw new Error("图片内容损坏或与声明格式不符。");
  if (
    inspectedDimensions.width > OCR_MAX_IMAGE_DIMENSION ||
    inspectedDimensions.height > OCR_MAX_IMAGE_DIMENSION ||
    inspectedDimensions.width * inspectedDimensions.height > OCR_MAX_IMAGE_PIXELS
  ) {
    throw new Error("图片像素尺寸过大，请裁剪后再上传。");
  }

  const originalDataUrl = await fileToDataUrl(file);
  const image = await loadImageFromDataUrl(originalDataUrl);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) throw new Error("无法读取图片尺寸。");
  if (width > OCR_MAX_IMAGE_DIMENSION || height > OCR_MAX_IMAGE_DIMENSION) {
    throw new Error("图片尺寸过大，请裁剪后再上传。");
  }
  if (width * height > OCR_MAX_IMAGE_PIXELS) {
    throw new Error("图片像素尺寸过大，请裁剪后再上传。");
  }

  const isLandscape = width / height > 1.2;
  const sourceWidth = isLandscape ? Math.round(width * 0.4) : width;
  const sourceX = isLandscape ? width - sourceWidth : 0;
  const cropped = isLandscape;

  // 逐级降低分辨率和 JPEG 质量，直到 data URL 进入上限。
  const stages = [
    { maxDim: 1600, quality: 0.85 },
    { maxDim: 1120, quality: 0.8 },
    { maxDim: 784, quality: 0.75 },
    { maxDim: 512, quality: 0.6 },
  ];
  let canvasFailed = false;
  for (const { maxDim, quality } of stages) {
    try {
      const scale = Math.min(1, maxDim / Math.max(sourceWidth, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, sourceX, 0, sourceWidth, height, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= OCR_MAX_DATA_URL_CHARS) {
        return { dataUrl, cropped };
      }
    } catch {
      canvasFailed = true;
      break;
    }
  }

  if (canvasFailed) {
    // 画布处理失败：横向图片未裁剪不能发送（隐私承诺），直接拒绝；
    // 竖版图片（视为已裁剪）在上限内可退回原图。
    if (isLandscape) throw new Error("图片处理失败，请手动裁剪到属性面板区域后重试。");
    if (originalDataUrl.length <= OCR_MAX_DATA_URL_CHARS) {
      return { dataUrl: originalDataUrl, cropped: false };
    }
    throw new Error("图片过大，请裁剪或压缩后再上传。");
  }

  // 各阶段都成功但仍超限
  if (isLandscape) throw new Error("图片压缩后仍过大，请手动裁剪到属性面板区域后重试。");
  if (originalDataUrl.length <= OCR_MAX_DATA_URL_CHARS) {
    return { dataUrl: originalDataUrl, cropped: false };
  }
  throw new Error("图片过大，请裁剪或压缩后再上传。");
}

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

    if (applied) {
      renderStatFields();
      renderWeaponFields();
      renderScenarioFields();
      renderItemFields();
      renderResults();
    }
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

    if (event.target.closest("[data-compendium-loadmore]")) {
      state.compendiumVisibleCount += 24;
      renderCompendium();
      const newBtn = document.querySelector("[data-compendium-loadmore]");
      if (newBtn) newBtn.focus();
      return;
    }

    if (event.target.closest("[data-compendium-clear-filters]")) {
      state.compendiumDlcFilter = "all";
      state.compendiumTierFilter = "all";
      state.compendiumUnlockFilter = "all";
      state.compendiumVisibleCount = 24;
      renderCompendium();
      scheduleDraftSave();
    }
  });

  // 从攻略/图鉴“带入模拟器”（文档级委托，攻略与图鉴卡片通用）
  document.addEventListener("click", (event) => {
    const importBtn = event.target.closest("[data-import-weapon]");
    if (!importBtn) return;
    const record = findCatalogWeaponRecord(importBtn.dataset.importWeapon);
    if (record) importWeaponToSimulator(record);
  });

  $(".compendium-panel").addEventListener("change", (event) => {
    const target = event.target;
    if (target.id === "compendium-filter-dlc") {
      state.compendiumDlcFilter = target.value;
      state.compendiumVisibleCount = 24;
      renderCompendium();
    } else if (target.id === "compendium-filter-tier") {
      state.compendiumTierFilter = target.value;
      state.compendiumVisibleCount = 24;
      renderCompendium();
    } else if (target.id === "compendium-filter-unlock") {
      state.compendiumUnlockFilter = target.value;
      state.compendiumVisibleCount = 24;
      renderCompendium();
    }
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

  window.addEventListener("hashchange", syncAppRoute);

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
      maxHp: 65,
      hpRegen: 0,
      lifeSteal: 8,
      armor: 8,
      dodge: 15,
      damagePercent: 40,
      attackSpeed: 60,
      critChance: 15,
      meleeDamage: 0,
      rangedDamage: 45,
      elementalDamage: 0,
      engineering: 0,
      speed: 18,
      harvesting: 80,
      luck: 180,
    };
    state.weapon = {
      name: "Slingshot 示例",
      quantity: 6,
      baseDamage: 18,
      cooldown: 0.85,
      hitsPerAttack: 1,
      piercing: 0,
      piercingDamageMultiplier: 0.5,
      bounces: 2,
      bounceDamageMultiplier: 0.5,
      explosionTargets: 0,
      explosionDamageMultiplier: 1,
      critChance: 3,
      critMultiplier: 2,
      scaling: {
        meleeDamage: 0,
        rangedDamage: 80,
        elementalDamage: 0,
        engineering: 0,
      },
    };
    state.itemDelta = {
      maxHp: 0,
      hpRegen: 0,
      lifeSteal: 0,
      armor: 0,
      dodge: 0,
      damagePercent: 0,
      attackSpeed: 0,
      critChance: 0,
      meleeDamage: 0,
      rangedDamage: 0,
      elementalDamage: 0,
      engineering: 0,
      speed: 0,
      harvesting: 0,
      luck: 50,
    };
    state.combatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      averageEnemyHp: 120,
      positioningHitLoss: 12,
      burnApplicationChance: 0,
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
      pushUndo();
      clearDraft();
      resetStateToDefaults();
      // 用 replaceState 而非 hash 赋值：赋值会异步触发 hashchange → syncAppRoute
      // 重新排入防抖保存，导致「清除」后存储又被写入默认草稿。
      window.history.replaceState(null, "", "#simulator");
      syncAppRoute();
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
  renderStrategyControls();
  renderSimulatorCharacterControl();
  renderRoundingModeControl();
  renderActivePageContent();
  renderStatFields();
  renderWeaponFields();
  renderScenarioFields();
  renderItemFields();
  renderWeaponSource();
  renderScreenshotParseOutput();
  renderResults();
  scheduleDraftSave();
}

// 构建产物会生成 data/manifest.json（逻辑名 -> 内容哈希路径）。
// 本地 dev-server 直接服务源码、无 manifest，回退到稳定文件名。
// 两者都不再用 no-store：哈希资源走浏览器长期缓存，manifest 走短缓存。
let manifestPromise = null;
function loadManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch("/data/manifest.json")
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
  }
  return manifestPromise;
}

// P2-1：四个官方数据文件载入后先做 schema 校验（validateOfficial*），
// 通过才写入 state；校验失败按加载失败处理（降级/错误态），避免畸形数据进入页面。
const DATASET_VALIDATORS = {
  catalog: validateOfficialCatalog,
  localization: validateOfficialLocalization,
  unlocks: validateOfficialUnlocks,
  // 键名必须与 loadDataFile 的派生规则一致（"official-effect-decoding.json" → "effect-decoding"）。
  "effect-decoding": validateOfficialEffectDecoding,
};

async function loadDataFile(logicalName, fallbackPath) {
  const manifest = await loadManifest();
  const path = manifest?.files?.[logicalName] ?? fallbackPath;
  const response = await fetch(path);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
  const data = await response.json();
  const dataset = logicalName.replace("official-", "").replace(".json", "");
  const validation = DATASET_VALIDATORS[dataset](data);
  if (!validation.ok) {
    throw new Error(`数据校验失败：${validation.errors.slice(0, 3).join("；")}`);
  }
  return data;
}

// P2-1：把加载异常转成用户可读的错误说明（用于错误态 / 降级横幅展示）。
function describeLoadError(error) {
  if (error instanceof TypeError) return "网络错误";
  if (error instanceof SyntaxError) return "数据格式错误";
  if (error instanceof Error && error.message) return error.message;
  return "未知错误";
}

async function loadOfficialCatalog() {
  state.catalogLoadState = "loading";
  state.catalogLoadError = "";
  try {
    state.officialCatalog = await loadDataFile("official-catalog.json", "/data/official-catalog.json");
    state.catalogLoadState = "loaded";
  } catch (error) {
    console.warn("Failed to load official catalog", error);
    state.officialCatalog = null;
    state.catalogLoadState = "error";
    state.catalogLoadError = describeLoadError(error);
  }

  renderActivePageContent();
}

async function loadOfficialLocalization() {
  state.localizationLoadState = "loading";
  state.localizationLoadError = "";
  try {
    state.officialLocalization = await loadDataFile("official-localization.json", "/data/official-localization.json");
    state.localizationLoadState = "loaded";
  } catch (error) {
    console.warn("Failed to load official localization", error);
    state.officialLocalization = null;
    state.localizationLoadState = "error";
    state.localizationLoadError = describeLoadError(error);
  }

  renderActivePageContent();
}

async function loadOfficialUnlocks() {
  state.unlocksLoadState = "loading";
  state.unlocksLoadError = "";
  try {
    state.officialUnlocks = await loadDataFile("official-unlocks.json", "/data/official-unlocks.json");
    state.unlocksLoadState = "loaded";
  } catch (error) {
    console.warn("Failed to load official unlocks", error);
    state.officialUnlocks = null;
    state.unlocksLoadState = "error";
    state.unlocksLoadError = describeLoadError(error);
  }

  if (state.activePage === "compendium") renderCompendium();
}

async function loadOfficialEffectDecoding() {
  state.effectDecodingLoadState = "loading";
  state.effectDecodingLoadError = "";
  try {
    state.officialEffectDecoding = await loadDataFile("official-effect-decoding.json", "/data/official-effect-decoding.json");
    state.effectDecodingLoadState = "loaded";
  } catch (error) {
    console.warn("Failed to load official effect decoding", error);
    state.officialEffectDecoding = null;
    state.effectDecodingLoadState = "error";
    state.effectDecodingLoadError = describeLoadError(error);
  }

  renderActivePageContent();
}

// P2-1：重试入口 —— 加载失败后重新执行对应数据集的加载（成功后自动重渲染）。
const dataLoaders = {
  catalog: loadOfficialCatalog,
  localization: loadOfficialLocalization,
  unlocks: loadOfficialUnlocks,
  effectDecoding: loadOfficialEffectDecoding,
};

function retryDataLoad(dataset) {
  const loader = dataLoaders[dataset];
  if (loader) loader();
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

// P2-3：初始状态恢复——URL 分享参数 > localStorage 草稿 > 默认值。
function restoreInitialState(hashWins = false) {
  const shared = parseShareHash(window.location.hash);
  if (shared.ok && shared.draft) {
    applyDraft(state, shared.draft);
    return;
  }
  const saved = loadDraft();
  if (!saved.ok || !saved.draft) return;
  applyDraft(state, saved.draft);
  if (hashWins) {
    // URL 明确指示页面时：页面跟随 URL，草稿只提供数值
    state.activePage = routePageFromHash(window.location.hash);
    if (!pageIds.includes(state.activePage)) state.activePage = "compendium";
    // URL 的图鉴 tab/搜索词优先于本地草稿（上面的 applyDraft 可能已覆盖它们）
    if (state.activePage === "compendium") syncCompendiumRoute();
  } else if (state.activePage !== "guide") {
    // 首次打开无 hash：把 hash 同步为草稿所在页面
    window.history.replaceState(null, "", `#${state.activePage}`);
  }
}

// P2-3：防抖草稿保存——render 后 500ms 写入 localStorage。
let draftSaveTimer = 0;
function scheduleDraftSave() {
  if (draftSaveTimer) return;
  draftSaveTimer = setTimeout(() => {
    draftSaveTimer = 0;
    saveDraft(state);
  }, 500);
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
  undoStack.push(collectDraft(state));
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  updateUndoButton();
}

function updateUndoButton() {
  const button = $("#sim-undo");
  if (button) button.disabled = undoStack.length === 0;
}

function undoLast() {
  const previous = undoStack.pop();
  if (!previous) return;
  applyDraft(state, previous);
  updateUndoButton();
  render();
}

// P2-3：一键恢复默认——清除草稿并把模拟器相关状态全部重置为默认值。
function resetStateToDefaults() {
  state.activePage = "simulator";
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
  state.simulatorWeaponSource = "";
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
const hadHash = Boolean(window.location.hash);
syncAppRoute();
restoreInitialState(hadHash);
render();
loadOfficialCatalog();
loadOfficialLocalization();
loadOfficialUnlocks();
loadOfficialEffectDecoding();
checkOcrAvailability();
