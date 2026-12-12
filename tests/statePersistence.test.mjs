import assert from "node:assert/strict";
import {
  DRAFT_STORAGE_KEY,
  DRAFT_VERSION,
  collectDraft,
  validateDraft,
  applyDraft,
  saveDraft,
  loadDraft,
  clearDraft,
  buildShareHash,
  parseShareHash,
} from "../src/statePersistence.js";
import { DEFAULT_STATS, DEFAULT_WEAPON, DEFAULT_ITEM_DELTA } from "../src/calculator.js";
import { DEFAULT_COMBAT_CONTEXT } from "../src/scenarioData.js";

import { compendiumHash, compendiumWindow, parseCompendiumHash } from "../src/ui/compendiumRoute.js";

// 首屏预览与展开后的分页必须覆盖所有条目，不重复也不遗漏。
for (const total of [0, 1, 24, 25, 48, 49, 96, 288]) {
  const first = compendiumWindow(total, 1, false);
  assert.equal(first.end, Math.min(24, total));
  assert.equal(first.canExpand, total > 24);
  let cursor = 0;
  for (let n = 1; n <= first.pages; n++) {
    const page = compendiumWindow(total, n, true);
    assert.equal(page.start, cursor);
    assert.ok(page.end - page.start <= 48);
    cursor = page.end;
  }
  assert.equal(cursor, total);
  assert.equal(compendiumWindow(total, 999, true).page, first.pages);
}
{
  const restored = {};
  const state = makeState({
    activePage: "compendium", compendiumPage: "detail", compendiumPageNumber: 2,
    compendiumSearch: "A+B ? & 中文", compendiumDlcFilter: "primalDread",
  });
  applyDraft(restored, validateDraft(collectDraft(state)).draft);
  const { tabId, ...route } = parseCompendiumHash(compendiumHash(restored));
  assert.equal(tabId, "weapons");
  for (const key of Object.keys(route)) assert.equal(route[key], restored[key], key);
  const direct = parseCompendiumHash("#compendium/weapons?id=WEAPON_SHOVEL&dlc=official&tier=2&page=6");
  assert.equal(direct.compendiumDlcFilter, "all");
  assert.equal(direct.compendiumTierFilter, "all");
  assert.equal(direct.compendiumPageNumber, 1);
  const invalid = parseCompendiumHash("#compendium/items?id=WEAPON_SHOVEL&dlc=other&tier=-1&unlock=x&page=-2");
  assert.equal(invalid.compendiumTarget, "");
  assert.equal(invalid.compendiumDlcFilter, "all");
  assert.equal(invalid.compendiumTierFilter, "all");
  assert.equal(invalid.compendiumUnlockFilter, "all");
  assert.equal(invalid.compendiumPageNumber, 1);
}

// 第 16 个缩放字段追加后，原 15 位 v2 链接保留护甲并清零生命再生。
{
  const sc = [...Array(14).fill(0), 47];
  for (const extra of [[], [125]]) {
    const parsed = parseShareHash("#simulator?v=2&sc=" + [...sc, ...extra].join(","));
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.draft.weapon.scaling.armor, 47);
    assert.equal(parsed.draft.weapon.scaling.hpRegen, extra[0] ?? 0);
  }
}

// Node 没有 localStorage：用 Map 打桩（模块只在函数内访问存储）。
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => void store.set(key, String(value)),
  removeItem: (key) => void store.delete(key),
};

function makeState(overrides = {}) {
  return {
    activePage: "simulator",
    compendiumPage: "overview",
    compendiumTab: "weapons",
    compendiumSearch: "slingshot",
    compendiumSearchDraft: "slingshot",
    compendiumDlcFilter: "dlc",
    compendiumTierFilter: "2",
    compendiumUnlockFilter: "locked",
    stats: { ...DEFAULT_STATS, maxHp: 150, luck: 180 },
    weapon: {
      ...structuredClone(DEFAULT_WEAPON),
      name: "Slingshot 示例",
      quantity: 6,
      cooldown: 0.85,
      scaling: { ...DEFAULT_WEAPON.scaling, rangedDamage: 80 },
    },
    itemDelta: { ...DEFAULT_ITEM_DELTA, luck: 50 },
    combatContext: { ...DEFAULT_COMBAT_CONTEXT, averageEnemyHp: 120, curseIntensity: 20 },
    roundingMode: "floor",
    scenarioId: "swarm",
    itemEffectId: "babyWithABeard",
    strategyCharacter: "lucky",
    strategyMode: "endless",
    strategyDanger: "danger5",
    strategyDlc: "allowDlc",
    strategyUnlock: "allowUnlocks",
    strategyPreference: "ranged",
    simulatorCharacter: "lucky",
    simulatorMode: "basic",
    ...overrides,
  };
}

assert.equal(DRAFT_VERSION, 1);
assert.equal(DRAFT_STORAGE_KEY, "brotato-lab-draft-v1");

// —— 正常路径：collectDraft / validateDraft 往返 ——
{
  const state = makeState();
  const draft = collectDraft(state);
  const result = validateDraft(draft);
  assert.equal(result.ok, true, `草稿校验应通过：${result.errors.join("；")}`);
  assert.equal(result.errors.length, 0);
  assert.equal(result.draft.page, "simulator");
  assert.equal(result.draft.compendium.tab, "weapons");
  assert.equal(result.draft.compendium.search, "slingshot");
  assert.equal(result.draft.compendium.dlc, "dlc");
  assert.equal(result.draft.compendium.tier, "2");
  assert.equal(result.draft.compendium.unlock, "locked");
  assert.equal(result.draft.stats.maxHp, 150);
  assert.equal(result.draft.stats.luck, 180);
  assert.equal(result.draft.weapon.name, "Slingshot 示例");
  assert.equal(result.draft.weapon.quantity, 6);
  assert.equal(result.draft.weapon.cooldown, 0.85);
  assert.equal(result.draft.weapon.scaling.rangedDamage, 80);
  assert.equal(result.draft.itemDelta.luck, 50);
  assert.equal(result.draft.combatContext.averageEnemyHp, 120);
  assert.equal(result.draft.combatContext.curseIntensity, 20);
  assert.equal(result.draft.roundingMode, "floor");
  assert.equal(result.draft.scenarioId, "swarm");
  assert.equal(result.draft.itemEffectId, "babyWithABeard");
  assert.equal(result.draft.strategy.character, "lucky");
  assert.equal(result.draft.strategy.mode, "endless");
  assert.equal(result.draft.strategy.danger, "danger5");
  assert.equal(result.draft.strategy.preference, "ranged");
  assert.equal(result.draft.simulator.character, "lucky");
  assert.equal(result.draft.simulator.mode, "basic");
}

// —— 失败路径：整体拒绝 ——
{
  assert.equal(validateDraft(null).ok, false);
  assert.equal(validateDraft("draft").ok, false);
  assert.equal(validateDraft([1, 2]).ok, false);
  // 未来版本同样拒绝，避免旧客户端误读新结构
  assert.equal(validateDraft({ version: 2 }).ok, false);
  assert.equal(validateDraft({ version: 0 }).ok, false);
  assert.equal(validateDraft({ version: "1" }).ok, false);
}

// —— 失败路径：单字段非法只回退该字段 ——
{
  const draft = collectDraft(makeState());
  draft.stats.maxHp = "abc";
  draft.stats.luck = 1e12; // 超出上限
  draft.page = "bogus";
  draft.roundingMode = 42;
  draft.scenarioId = "nope";
  draft.strategy.mode = "bogus";
  draft.compendium.search = 123;
  draft.weapon.name = 42;
  draft.weapon.cooldown = -1;
  draft.weapon.scaling = "broken";
  const result = validateDraft(draft);
  assert.equal(result.ok, true);
  assert.ok(result.errors.length >= 8, `应记录多个回退错误，实际 ${result.errors.length}`);
  assert.equal(result.draft.stats.maxHp, DEFAULT_STATS.maxHp);
  assert.equal(result.draft.stats.luck, DEFAULT_STATS.luck);
  assert.equal(result.draft.page, "guide");
  assert.equal(result.draft.roundingMode, "none");
  assert.equal(result.draft.scenarioId, "normalWave");
  assert.equal(result.draft.strategy.mode, "normal20");
  assert.equal(result.draft.compendium.search, "");
  assert.equal(result.draft.weapon.name, DEFAULT_WEAPON.name);
  assert.equal(result.draft.weapon.cooldown, DEFAULT_WEAPON.cooldown);
  assert.equal(result.draft.weapon.scaling.rangedDamage, DEFAULT_WEAPON.scaling.rangedDamage);
  // 合法字段不受影响
  assert.equal(result.draft.stats.hpRegen, DEFAULT_STATS.hpRegen);
  assert.equal(result.draft.simulator.character, "lucky");
}

// —— applyDraft：写回状态并保留 UI 未暴露的 weapon 字段 ——
{
  const state = makeState();
  state.weapon.bossDamagePercent = 50;
  const draft = validateDraft(collectDraft(state)).draft;
  applyDraft(state, draft);
  assert.equal(state.activePage, "simulator");
  assert.equal(state.stats.maxHp, 150);
  assert.equal(state.weapon.name, "Slingshot 示例");
  assert.equal(state.weapon.bossDamagePercent, 50, "条件伤害应随草稿持久化");
  assert.equal(state.weapon.highHealthDamagePercent, DEFAULT_WEAPON.highHealthDamagePercent);
  assert.equal(state.weapon.scaling.rangedDamage, 80);
  assert.equal(state.compendiumSearchDraft, "slingshot");
  assert.equal(state.strategyCharacter, "lucky");
  assert.equal(state.simulatorCharacter, "lucky");
}

// —— localStorage 存取 ——
{
  store.clear();
  assert.equal(loadDraft().ok, false, "空存储不应有草稿");

  const state = makeState();
  assert.equal(saveDraft(state), true);
  assert.ok(store.has(DRAFT_STORAGE_KEY));

  const loaded = loadDraft();
  assert.equal(loaded.ok, true, `草稿读取应成功：${loaded.errors.join("；")}`);
  assert.equal(loaded.draft.stats.maxHp, 150);
  assert.equal(loaded.draft.weapon.cooldown, 0.85);

  assert.equal(clearDraft(), true);
  assert.equal(store.has(DRAFT_STORAGE_KEY), false);
  assert.equal(loadDraft().ok, false);
}

// —— 失败路径：损坏的存储内容 ——
{
  store.clear();
  store.set(DRAFT_STORAGE_KEY, "{ not json");
  const result = loadDraft();
  assert.equal(result.ok, false);
  assert.match(result.errors[0], /解析失败/);

  store.set(DRAFT_STORAGE_KEY, JSON.stringify({ version: 99 }));
  assert.equal(loadDraft().ok, false, "未来版本草稿应整体拒绝");
  store.clear();
}

// —— 分享链接：往返 ——
{
  const state = makeState();
  const hash = buildShareHash(state);
  assert.ok(hash.startsWith("#simulator?"), hash);
  const parsed = parseShareHash(hash);
  assert.equal(parsed.ok, true, `分享链接解析应成功：${parsed.errors.join("；")}`);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.draft.page, "simulator");
  assert.equal(parsed.draft.simulator.character, "lucky");
  assert.equal(parsed.draft.simulator.mode, "basic");
  assert.equal(parsed.draft.stats.maxHp, 150);
  assert.equal(parsed.draft.stats.luck, 180);
  assert.equal(parsed.draft.weapon.quantity, 6);
  assert.equal(parsed.draft.weapon.cooldown, 0.85);
  assert.equal(parsed.draft.weapon.scaling.rangedDamage, 80, "分享链接应保留武器缩放参数");
  assert.equal(parsed.draft.weapon.scaling.meleeDamage, DEFAULT_WEAPON.scaling.meleeDamage);
  assert.equal(parsed.draft.itemDelta.luck, 50);
  assert.equal(parsed.draft.combatContext.averageEnemyHp, 120);
  assert.equal(parsed.draft.combatContext.curseRewardPerPoint, 0.5);
  assert.equal(parsed.draft.roundingMode, "floor");
  assert.equal(parsed.draft.scenarioId, "swarm");
  assert.equal(parsed.draft.itemEffectId, "babyWithABeard");
  assert.equal(parsed.draft.strategy.character, "lucky");
  assert.equal(parsed.draft.strategy.mode, "endless");
  assert.equal(parsed.draft.strategy.danger, "danger5");
  assert.equal(parsed.draft.strategy.preference, "ranged");
}

// —— 分享链接：非分享 hash 拒绝 ——
{
  assert.equal(parseShareHash("#guide").ok, false);
  assert.equal(parseShareHash("#compendium/characters").ok, false);
  assert.equal(parseShareHash("#simulator").ok, false, "缺少 ? 参数不算分享链接");
  assert.equal(parseShareHash("").ok, false);
  assert.equal(parseShareHash(123).ok, false);
  assert.equal(parseShareHash(null).ok, false);
}

// —— 分享链接：坏参数不污染状态 ——
{
  const parsed = parseShareHash("#simulator?c=bogus&m=basic");
  assert.equal(parsed.ok, true, "单个坏参数不应整体失败");
  assert.ok(parsed.errors.length >= 1);
  assert.equal(parsed.draft.simulator.character, "ranger", "非法角色回退默认");
  assert.equal(parsed.draft.simulator.mode, "basic", "合法参数保留");
  assert.equal(parsed.draft.stats.maxHp, DEFAULT_STATS.maxHp);

  // 数值组长度不符：整组忽略
  const wrongCount = parseShareHash("#simulator?n=1,2,3");
  assert.equal(wrongCount.ok, false);
  assert.ok(wrongCount.errors.some((error) => error.includes("n")));
  assert.equal(wrongCount.draft, null);

  // 数值组内单个坏值：只回退该字段
  const state = makeState();
  const hash = buildShareHash(state);
  const [prefix, query] = hash.split("?");
  const params = new URLSearchParams(query);
  const parts = params.get("n").split(",");
  parts[0] = "abc";
  params.set("n", parts.join(","));
  const oneBad = parseShareHash(`${prefix}?${params.toString()}`);
  assert.equal(oneBad.ok, true);
  assert.equal(oneBad.draft.stats.maxHp, DEFAULT_STATS.maxHp, "坏值回退默认");
  assert.equal(oneBad.draft.stats.luck, 180, "其余合法值保留");
}

{
  const state = makeState();
  state.weapon.recordId = "weapon_spiky_shield_1";
  state.weapon.scaling.armor = 100;
  state.weapon.highHealthDamagePercent = 30;
  state.stats.level = 21;
  state.itemDelta.curse = 3;
  const draft = collectDraft(state);
  const roundTrip = parseShareHash(buildShareHash(state));
  assert.deepEqual(roundTrip.draft.weapon, draft.weapon);
  assert.equal(roundTrip.draft.stats.level, 21);
  assert.equal(roundTrip.draft.itemDelta.curse, 3);
  const params = new URLSearchParams(buildShareHash(state).split("?")[1]);
  params.delete("v");
  params.delete("id");
  params.delete("name");
  for (const [k, n] of Object.entries({ w: 12, sc: 4, n: 15, d: 15 })) {
    params.set(k, params.get(k).split(",").slice(0, n).join(","));
  }
  const old = parseShareHash("#simulator?" + params, draft);
  assert.deepEqual(old.errors, []);
  assert.equal(old.draft.weapon.scaling.armor, 0);
  assert.equal(old.draft.stats.level, 0);
  assert.equal(old.draft.stats.maxHp, 150);
  assert.equal(old.draft.weapon.cooldown, 0.85);
  assert.equal(old.draft.weapon.highHealthDamagePercent, 0);
  for (const hash of ["?c=bad&m=bad", "?v=99&c=knight", "?", "?unknown=123"]) {
    assert.equal(parseShareHash("#simulator" + hash, draft).ok, false);
  }
  const noStats = parseShareHash("#simulator?m=advanced&n=" + Array(15).fill("bad").join(","), draft);
  assert.deepEqual(noStats.draft.stats, draft.stats);
  const legacy = structuredClone(draft);
  for (const group of [legacy.stats, legacy.itemDelta]) {
    for (const key of ["range", "curse", "level"]) delete group[key];
  }
  legacy.weapon.scaling = { meleeDamage: 0, rangedDamage: 80, elementalDamage: 0, engineering: 0 };
  delete legacy.weapon.lowHealthDamagePercent;
  delete legacy.weapon.lowHealthUptimePercent;
  const migrated = validateDraft(legacy);
  assert.deepEqual(migrated.errors, []);
  assert.equal(migrated.draft.weapon.scaling.rangedDamage, 80);
  assert.equal(migrated.draft.weapon.scaling.armor, 0);
  const partial = parseShareHash("#simulator?m=advanced&c=bad", draft);
  assert.equal(partial.draft.simulator.mode, "advanced");
  assert.equal(partial.draft.simulator.character, "lucky");
  assert.equal(partial.draft.stats.maxHp, 150);
  assert.equal(draft.simulator.mode, "basic");
}

console.log("statePersistence.test.mjs: all assertions passed");
