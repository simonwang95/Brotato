// P2-5：strategyGenerator 按域拆分 —— 官方记录解析与候选构建（武器 / 道具解析、套装与属性标签、候选构建、选项 / 角色过滤）。

import {
  ITEMS,
  STAT_LABELS,
  WEAPONS,
} from "../strategyData/index.js";
import {
  WEAPON_SET_LABELS,
  displayNameFromNameKey,
  setIdFromPath,
  summarizeOfficialRecords,
} from "../officialCatalog.js";
import {
  groupTagSet,
  itemInBannedGroups,
} from "./tags.js";
import {
  collectOfficialStats,
  collectSynergisticOfficialStats,
  officialCharacterEffects,
} from "./effects.js";

export function resolveWeapon(entry, officialCatalog) {
  const weapon = WEAPONS[entry.weaponId];
  if (!weapon) {
    throw new Error(`Unknown weapon id: ${entry.weaponId}`);
  }
  const official = summarizeOfficialRecords(officialCatalog, "weapon", weapon);

  return {
    ...entry,
    weapon: {
      ...weapon,
      statNote: weapon.statNote ?? inferWeaponStatNote(weapon),
      setNote: weapon.setNote ?? inferWeaponSetNote(weapon, official),
    },
    official,
  };
}

export function resolveItem(entry, officialCatalog) {
  const item = ITEMS[entry.itemId];
  if (!item) {
    throw new Error(`Unknown item id: ${entry.itemId}`);
  }

  return {
    ...entry,
    item: {
      ...item,
      statNote: item.statNote ?? inferItemStatNote(item),
    },
    official: summarizeOfficialRecords(officialCatalog, "item", item),
  };
}

export function localizationForNameKey(localization, nameKey) {
  return localization?.entries?.[nameKey] ?? null;
}

export function uniqueOfficialNameKeys(catalog, kind) {
  return [
    ...new Set(
      (catalog?.records ?? [])
        .filter((record) => record.kind === kind && record.nameKey)
        .map((record) => record.nameKey),
    ),
  ];
}

export function officialSetTags(official) {
  return [
    ...new Set(
      (official?.records ?? [])
        .flatMap((record) => record.setPaths ?? [])
        .map(setIdFromPath)
        .filter(Boolean)
        .map((setId) => {
          if (setId === "gun") return "Gun";
          if (setId === "tool") return "Engineering";
          return setId.charAt(0).toUpperCase() + setId.slice(1);
        }),
    ),
  ];
}

export function officialStatTags(official) {
  const stats = collectSynergisticOfficialStats(official);
  const tags = [];
  if (stats.includes("meleeDamage")) tags.push("Melee");
  if (stats.includes("rangedDamage")) tags.push("Ranged");
  if (stats.includes("elementalDamage")) tags.push("Elemental");
  if (stats.includes("engineering")) tags.push("Engineering");
  if (stats.includes("critChance")) tags.push("Precise");
  if (stats.includes("luck")) tags.push("Luck");
  if (stats.includes("harvesting")) tags.push("Economy");
  if (stats.includes("curse")) tags.push("Curse");
  return tags;
}

export function buildOfficialWeaponCandidate(nameKey, options, plan, routeTags) {
  const enName = localizationForNameKey(options.officialLocalization, nameKey)?.enName ?? displayNameFromNameKey(nameKey);
  const cnName = localizationForNameKey(options.officialLocalization, nameKey)?.cnName ?? "";
  const official = summarizeOfficialRecords(options.officialCatalog, "weapon", {
    name: enName,
    officialNameKey: nameKey,
  });
  const tags = [...new Set([...officialSetTags(official), ...officialStatTags(official)])];
  const weapon = {
    id: `official:${nameKey}`,
    name: enName,
    cnName,
    type: tags.length ? tags.join(" / ") : "官方武器候选",
    tags,
    unlock: official.display,
    statNote: `官方图鉴候选；${collectOfficialStats(official)
      .map((statId) => STAT_LABELS[statId] ?? statId)
      .join(" / ") || "详细数值见图鉴"}`,
    setNote: inferWeaponSetNote({ id: nameKey, tags }, official),
  };

  return {
    officialCandidate: true,
    priority: "官方候选",
    reason: "由官方图鉴补入候选池，按角色目标数值、套装和获取状态参与评分。",
    routeTags,
    weapon,
    official,
  };
}

export function buildOfficialItemCandidate(nameKey, options, plan, routeTags) {
  const enName = localizationForNameKey(options.officialLocalization, nameKey)?.enName ?? displayNameFromNameKey(nameKey);
  const cnName = localizationForNameKey(options.officialLocalization, nameKey)?.cnName ?? "";
  const official = summarizeOfficialRecords(options.officialCatalog, "item", {
    name: enName,
    officialNameKey: nameKey,
  });
  const statLabels = collectOfficialStats(official).map((statId) => STAT_LABELS[statId] ?? statId);
  const item = {
    id: `official:${nameKey}`,
    name: enName,
    cnName,
    role: statLabels.length ? statLabels.join(" / ") : "官方道具候选",
    tags: officialStatTags(official),
    unlock: official.display,
    statNote: statLabels.length
      ? `官方图鉴候选；影响 ${statLabels.join(" / ")}。`
      : "官方图鉴候选；详细属性见图鉴。",
  };

  return {
    officialCandidate: true,
    priority: "官方候选",
    reason: "由官方图鉴补入候选池，按角色目标数值、稀有度和获取状态参与评分。",
    routeTags,
    item,
    official,
  };
}

export function inferWeaponStatNote(weapon) {
  const tags = new Set(weapon.tags ?? []);
  const parts = [];

  if (tags.has("Engineering")) parts.push("工程学");
  if (tags.has("Elemental")) parts.push("元素伤害");
  if (tags.has("Ranged") || tags.has("Gun")) parts.push("远程伤害");
  if (tags.has("Melee") || tags.has("Unarmed")) parts.push("近战伤害");
  if (tags.has("Precise")) parts.push("暴击率");
  if (tags.has("Luck")) parts.push("幸运");
  if (weapon.id === "slingshot") parts.push("弹射收益");
  if (weapon.id === "pruner") parts.push("收获和续航");

  if (!parts.length) parts.push(weapon.type);
  return `主要看 ${parts.join(" / ")}；攻速、总伤害和生存阈值仍需按角色补齐。`;
}

export function weaponTagSets(weapon) {
  return (weapon.tags ?? [])
    .map((tag) => tag.toLowerCase())
    .filter((tag) => WEAPON_SET_LABELS[tag]);
}

export function inferWeaponSetIds(weapon, official) {
  const officialSetIds =
    official?.records
      ?.flatMap((record) => record.setPaths ?? [])
      .map(setIdFromPath)
      .filter(Boolean) ?? [];

  return [...new Set([...officialSetIds, ...weaponTagSets(weapon)])];
}

export function inferWeaponSetNote(weapon, official) {
  const setIds = inferWeaponSetIds(weapon, official);
  if (!setIds.length) return "";

  const labels = setIds.map((setId) => WEAPON_SET_LABELS[setId] ?? setId);
  const joinedLabels = labels.join(" / ");

  if (setIds.includes("ethereal")) {
    return `${joinedLabels}套装；幽魂系列偏击杀成长，适合闪避和后期属性滚雪球路线。`;
  }
  if (setIds.includes("blade") && setIds.includes("medieval")) {
    return `${joinedLabels}套装；同时吃剑类和中世纪套装，适合骑士等护甲近战路线。`;
  }
  return `${joinedLabels}套装；同套装武器越集中，前期成型和属性收益越稳定。`;
}

export function inferItemStatNote(item) {
  const role = item.role ?? "";
  if (/幸运|拾取/.test(role)) return "重点影响幸运、拾取频率或触发类伤害。";
  if (/工程|结构/.test(role)) return "重点影响工程学、结构物密度或结构物输出。";
  if (/诅咒/.test(role)) return "重点影响诅咒敌人、诅咒道具或以风险换取奖励的收益。";
  if (/海军/.test(role)) return "重点影响海军路线的套装集中度、材料节奏或输出质量。";
  if (/弹射/.test(role)) return "重点影响弹射次数、怪群覆盖和远程弹体的二次命中。";
  if (/贯通/.test(role)) return "重点影响贯通、穿透怪群后的实际命中数和远程覆盖。";
  if (/范围/.test(role)) return "重点影响范围、先手输出距离和走位安全窗口。";
  if (/远程/.test(role)) return "重点影响远程伤害、命中窗口和枪械路线输出质量。";
  if (/暴击/.test(role)) return "重点影响暴击率、暴击收益或暴击经济。";
  if (/总伤害|输出/.test(role)) return "重点影响伤害百分比、击杀速度和精英/Boss 输出压力。";
  if (/移速/.test(role)) return "重点影响移速、走位空间和生存容错。";
  if (/经济|折扣|收获/.test(role)) return "重点影响经济、商店效率或收获成长。";
  if (/回复|续航|消耗品/.test(role)) return "重点影响回复、续航或容错。";
  if (/燃烧|点燃/.test(role)) return "重点影响元素伤害、燃烧覆盖和传播。";
  return `定位：${role || "通用补强"}。`;
}

export function entryAllowedByOptions(entry, options) {
  const { official } = entry;
  if (!official?.found) return true;

  if (!options.dlc.allowDlc && official.sources?.some((source) => source !== "base")) {
    return false;
  }

  if (
    !options.unlock.allowRareUnlocks &&
    official.records.some((record) => record.unlockedByDefault === false)
  ) {
    return false;
  }

  return true;
}

// 已知禁用组（角色 bannedItemGroups 短名）→ 道具标签集合的显式映射。
// 组名是短名，部分与 stat 标签并不一一对应：
// - consumable_heal → 裸标签 "consumable"（无 stat_ 前缀）；
// - melee_and_ranged_damage 的 "melee" 部分是 "melee_damage" 的简写 → stat_melee_damage。
// 游戏商店按「道具标签集合 == 组标签集合」（精确相等）过滤该角色可购买的道具。
// 依据：wiki Restricted Items 页记录了游戏实际禁用清单（lifesteal=6、
// lifesteal_and_hp_regeneration=1、harvesting=5、dodge=4 等），与「标签集合精确相等」
// 规则逐组吻合；而「含效果键」规则会显著过度禁用（lifesteal 会命中 18 条，
// 且把仅带负值 hp_regeneration 效果的 Fruit Basket 误判进 HP 再生组）。
export function entryAllowedByCharacter(entry, plan) {
  if (!plan?.officialCharacter) return true;
  const characterEffects = officialCharacterEffects(plan);
  if (entry.item) {
    const bannedItems = new Set(plan.officialCharacter.bannedItems ?? []);
    const isBanned = entry.official.records.some((record) => bannedItems.has(record.id));
    if (isBanned) return false;
    // 禁用物品组：游戏商店不会向该角色出售属于这些组的道具（标签集合精确相等，
    // 见 groupTagSet），推荐它们等于推荐买不到的东西（第三轮 P1-B）。
    const inBannedGroup = entry.official.records.some((record) =>
      itemInBannedGroups(record, plan.officialCharacter),
    );
    if (inBannedGroup) return false;
    return true;
  }
  if (!entry.weapon) return true;

  const cannotUseWeapons = characterEffects.some(
    (effect) => effect.key === "weapon_slot" && Number(effect.value) === 0,
  );
  if (cannotUseWeapons) return false;

  const noRangedWeapons = officialCharacterEffects(plan).some(
    (effect) => effect.key === "no_ranged_weapons" && Number(effect.value) > 0,
  );
  if (!noRangedWeapons) return true;

  const weaponTypes = entry.official.records
    .map((record) => record.weaponType)
    .filter((weaponType) => Number.isFinite(weaponType));
  if (weaponTypes.length && !weaponTypes.some((weaponType) => weaponType === 0)) return false;

  return true;
}

export function entryText(entry, target) {
  return [
    target.name,
    target.cnName,
    target.type,
    target.role,
    entry.priority,
    entry.reason,
  ]
    .join(" ")
    .toLowerCase();
}

