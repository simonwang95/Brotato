// P2-5：strategyGenerator 按域拆分 —— 评分与排序（多维契合评分、场景模型、推荐排序、攻略生成、权重变化报告）。

import {
  CHARACTER_GUIDES,
  MODES,
  STAT_LABELS,
} from "../strategyData/index.js";
import {
  WEAPON_SET_LABELS,
  normalizeTag,
} from "../officialCatalog.js";
import {
  calculateItemEffectDps,
  calculatePickupTriggerInteraction,
  calculateScenarioDps,
} from "../scenarioCalculator.js";
import {
  framesToSeconds,
} from "../calculator.js";
import {
  findOfficialCharacterRecord,
  getAvailableCharacters,
  resolveOptions,
} from "./access.js";
import {
  buildOfficialItemCandidate,
  buildOfficialWeaponCandidate,
  entryAllowedByCharacter,
  entryAllowedByOptions,
  entryText,
  inferWeaponSetIds,
  resolveItem,
  resolveWeapon,
  uniqueOfficialNameKeys,
} from "./resolution.js";
import {
  FOCUS_ROUTE_TAGS,
  manualRouteTags,
} from "./tags.js";
import {
  OFFICIAL_STAT_TO_PLAN_STAT,
  collectCustomGrowthEffects,
  collectPlanPriorityStats,
  collectPlanStats,
  collectSynergisticOfficialStats,
  isCustomGrowthRelevant,
  itemEffectForEntry,
  killGrowthOpportunity,
  officialCharacterEffects,
  representativeStats,
  sumStaticItemEffect,
} from "./effects.js";
import {
  annotateCandidates,
  buildDecodeStatusMap,
} from "./evidence.js";
import {
  adjustWave20Targets,
  formatStatPriorities,
} from "./format.js";

export function priorityScore(priority) {
  if (/主推荐|核心/.test(priority)) return 14;
  if (/替代|高|条件核心/.test(priority)) return 7;
  if (/补充|中/.test(priority)) return 2;
  return 0;
}

export function officialNumericValues(official, field) {
  return (official?.records ?? [])
    .map((record) => record[field])
    .filter((value) => Number.isFinite(value));
}

export function scoreAvailabilityFit(official) {
  if (!official?.found) return { score: 0, reasons: [] };

  const defaultUnlocked = official.records.some((record) => record.unlockedByDefault === true);
  const lockedOnly = official.records.every((record) => record.unlockedByDefault === false);
  const canBeLooted = official.records.some((record) => record.canBeLooted === true);
  const unlootableOnly =
    official.records.length > 0 && official.records.every((record) => record.canBeLooted === false);
  const reasons = [];
  let score = 0;

  if (defaultUnlocked) {
    score += 1;
    reasons.push("解锁修正：默认池更容易纳入路线");
  } else if (lockedOnly) {
    score -= 1;
    reasons.push("解锁修正：需解锁，评分保守");
  }

  if (canBeLooted) {
    score += 1;
    reasons.push("掉落修正：官方目录显示可掉落");
  } else if (unlootableOnly) {
    score -= 1;
    reasons.push("掉落修正：不进掉落池，依赖固定来源");
  }

  return { score, reasons };
}

export function scoreRarityFit(official, mode) {
  if (!official?.found) return { score: 0, reasons: [] };

  const tiers = officialNumericValues(official, "tier");
  const values = officialNumericValues(official, "value");
  if (!tiers.length && !values.length) return { score: 0, reasons: [] };

  const minTier = tiers.length ? Math.min(...tiers) : null;
  const minValue = values.length ? Math.min(...values) : null;
  const reasons = [];
  let score = 0;

  if (minTier !== null && minTier <= 1) {
    score += 2;
    reasons.push(`稀有度修正：最低 T${minTier + 1}，前中期更容易成型`);
  } else if (minTier !== null && minTier >= 3) {
    const endlessBonus = mode?.id === "endless" ? 1 : -1;
    score += endlessBonus;
    reasons.push(
      mode?.id === "endless"
        ? `稀有度修正：T${minTier + 1} 高阶收益适合无尽后期`
        : `稀有度修正：最低 T${minTier + 1}，通关局评分保守`,
    );
  }

  if (minValue !== null && minValue <= 35) {
    score += 1;
    reasons.push(`价格修正：最低价格 ${minValue}，前期试错成本低`);
  } else if (minValue !== null && minValue >= 100 && mode?.id !== "endless") {
    score -= 1;
    reasons.push(`价格修正：最低价格 ${minValue}，需要更强经济支撑`);
  }

  return { score, reasons };
}

export function scoreSetFit(entry) {
  if (!entry.weapon || !entry.official?.found) return { score: 0, reasons: [] };

  const routeTags = new Set((entry.routeTags ?? []).map(normalizeTag));
  const matchedSetIds = inferWeaponSetIds(entry.weapon, entry.official).filter((setId) =>
    routeTags.has(normalizeTag(setId)),
  );
  if (!matchedSetIds.length) return { score: 0, reasons: [] };

  const labels = matchedSetIds.map((setId) => WEAPON_SET_LABELS[setId] ?? setId);
  return {
    score: Math.min(4, matchedSetIds.length * 2),
    reasons: [`套装修正：${labels.join(" / ")}与角色路线集中度匹配`],
  };
}

export function scoreOfficialStatSynergy(entry, plan) {
  if (!plan || !entry.official?.found) return { score: 0, reasons: [] };

  const planStats = collectPlanStats(plan);
  const matchedStats = collectSynergisticOfficialStats(entry.official).filter((statId) =>
    planStats.has(statId),
  );
  if (!matchedStats.length) return { score: 0, reasons: [] };

  const labels = matchedStats.map((statId) => STAT_LABELS[statId] ?? statId);
  return {
    score: Math.min(8, matchedStats.length * 2),
    reasons: [`官方数值匹配角色目标：${labels.join(" / ")}`],
  };
}

export function scoreMechanicFit(entry, plan) {
  if (!entry.official?.found) return { score: 0, reasons: [] };

  const planStats = collectPlanStats(plan);
  const planPriorityStats = collectPlanPriorityStats(plan);
  const planText = [plan.stance, plan.avoid, ...(plan.rhythm ?? [])].join(" ");
  const officialStats = collectSynergisticOfficialStats(entry.official);
  const customGrowthEffects = collectCustomGrowthEffects(entry.official);
  const routeTags = new Set((entry.routeTags ?? []).map(normalizeTag));
  const weaponSetIds = new Set(
    entry.weapon ? inferWeaponSetIds(entry.weapon, entry.official).map(normalizeTag) : [],
  );
  const hasPickupAttraction = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) => effect.key === "instant_gold_attracting"),
  );
  const hasPickupMaterialBonus = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) => effect.key === "chance_double_gold" && effect.value > 0),
  );
  const hasHarvestingGrowth = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) => effect.key === "harvesting_growth"),
  );
  const hasStartWaveSavings = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some(
      (effect) => effect.textKey === "effect_gain_pct_gold_start_wave_limited",
    ),
  );
  const hasCrateEconomy = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) => effect.key === "item_box_gold" && effect.value > 0),
  );
  const hasRecycleEconomy = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) => effect.key === "recycling_gains" && effect.value > 0),
  );
  const hasCrateItemOpportunity = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some(
      (effect) => effect.customKey === "extra_item_in_crate" && effect.value > 0,
    ),
  );
  const hasLootAlienOpportunity = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) =>
      ["loot_alien_chance", "extra_loot_aliens_next_wave"].includes(effect.key),
    ),
  );
  const hasShopEfficiency = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) =>
      ["free_rerolls", "items_price", "reroll_price"].includes(effect.key),
    ),
  );
  const killGrowth = killGrowthOpportunity(entry);
  const hasArmorScaling = (entry.official.records ?? []).some((record) =>
    (record.stats?.scalingStats ?? []).some((scaling) => scaling.stat === "stat_armor"),
  );
  const hasLuckScaling = (entry.official.records ?? []).some((record) =>
    (record.stats?.scalingStats ?? []).some((scaling) => scaling.stat === "stat_luck"),
  );
  const hasPickupHealing = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) => effect.key === "heal_when_pickup_gold"),
  );
  const hasSustainTrigger = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) =>
      [
        "consumable_heal",
        "consumable_heal_over_time",
        "heal_on_kill",
        "heal_on_crit_kill",
      ].includes(effect.key) ||
      effect.customKey === "heal_on_dodge",
    ),
  );
  const hasCritKillHealing = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) => effect.key === "heal_on_crit_kill" && effect.value > 0),
  );
  const hasFruitDropBonus = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) => effect.key === "enemy_fruit_drops" && effect.value > 0),
  );
  const hasCurseEconomy = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) =>
      ["gold_on_cursed_enemy_kill", "enemy_gold_drops", "curse_locked_items"].includes(effect.key),
    ),
  );
  const hasCurseGain = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) => effect.key === "stat_curse" && effect.value > 0),
  );
  const hasExplosionSupport = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) =>
      ["explosion_damage", "explosion_size", "explode_on_hit"].includes(effect.key),
    ),
  );
  const hasBurningSupport = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some((effect) =>
      [
        "burning_spread",
        "burning_enemy_hp_percent_damage",
        "burning_cooldown_reduction",
      ].includes(effect.key),
    ),
  );
  const hasStructureSupport = (entry.official.records ?? []).some((record) =>
    (record.effects ?? []).some(
      (effect) =>
        ["structure_attack_speed", "tree_turrets", "structures_can_crit"].includes(effect.key) ||
        effect.customKey === "structures_cooldown_reduction" ||
        /turret_effect|structure_effect|builder_turret_effect/.test(effect.scriptPath ?? ""),
    ),
  );
  const reasons = [];
  let score = 0;

  if (planStats.has("luck") && officialStats.includes("luck")) {
    score += 3;
    reasons.push("机制修正：幸运缩放贴合触发伤害路线");
  }
  if (planStats.has("luck") && hasLuckScaling) {
    score += 3;
    reasons.push("机制修正：官方幸运缩放武器适合 Lucky 高幸运路线");
  }
  if (planStats.has("damagePercent") && officialStats.includes("damagePercent")) {
    score += 2;
    reasons.push("机制修正：百分比伤害可放大触发收益");
  }
  if (planStats.has("luck") && hasPickupAttraction) {
    score += 3;
    reasons.push("机制修正：拾取吸附提高拾取触发频率");
  }
  if ((planStats.has("luck") || planStats.has("harvesting")) && hasPickupMaterialBonus) {
    score += 2;
    reasons.push("机制修正：拾取双倍材料贴合幸运或经济路线");
  }
  if (planStats.has("harvesting") && hasHarvestingGrowth) {
    score += 3;
    reasons.push("机制修正：收获成长加速经济滚雪球");
  }
  if (planStats.has("harvesting") && hasStartWaveSavings) {
    score += 3;
    reasons.push("机制修正：波次存钱放大经济滚动");
  }
  if ((routeTags.has("economy") || planStats.has("harvesting")) && hasCrateEconomy) {
    score += 2;
    reasons.push("机制修正：箱子材料奖励贴合经济路线");
  }
  if ((routeTags.has("economy") || planStats.has("harvesting")) && hasRecycleEconomy) {
    score += 3;
    reasons.push("机制修正：单次回收额外材料贴合经济路线");
  }
  if ((routeTags.has("economy") || planStats.has("harvesting")) && hasCrateItemOpportunity) {
    score += 3;
    reasons.push("机制修正：箱子额外道具机会贴合经济路线");
  }
  if (
    (routeTags.has("economy") || planStats.has("harvesting") || planStats.has("luck")) &&
    hasLootAlienOpportunity
  ) {
    score += 3;
    reasons.push("机制修正：战利品外星人提高额外资源机会");
  }
  if ((routeTags.has("economy") || planStats.has("harvesting")) && hasShopEfficiency) {
    score += 2;
    reasons.push("机制修正：官方商店效率降低成型成本");
  }
  if ((routeTags.has("ethereal") || weaponSetIds.has("ethereal")) && killGrowth) {
    const growthScore = Math.min(8, Math.max(3, Math.round(killGrowth.minGainPer100Kills)));
    const stat = STAT_LABELS[OFFICIAL_STAT_TO_PLAN_STAT[killGrowth.stat]] ?? killGrowth.stat;
    score += growthScore;
    reasons.push(
      `幽魂击杀成长：每 100 次该武器击杀约 +${killGrowth.minGainPer100Kills.toFixed(
        1,
      )}-${killGrowth.maxGainPer100Kills.toFixed(1)} ${stat}（逐阶每 ${
        killGrowth.maxKillsRequired
      }-${killGrowth.minKillsRequired} 杀 +${killGrowth.statGain}）`,
    );
  }
  if (planStats.has("armor") && hasArmorScaling) {
    score += 3;
    reasons.push("机制修正：官方护甲缩放适合骑士防御转输出");
  }
  if (
    (planStats.has("hpRegen") || planStats.has("lifeSteal") || planStats.has("maxHp")) &&
    hasSustainTrigger
  ) {
    score += 2;
    reasons.push("机制修正：官方续航触发补足生存阈值");
  }
  if (planStats.has("critChance") && hasCritKillHealing) {
    score += 3;
    reasons.push("机制修正：暴击击杀治疗跟随高暴击路线");
  }
  if ((planStats.has("harvesting") || planStats.has("luck")) && hasFruitDropBonus) {
    const explicitConsumableRoute = /消耗品|水果/.test(planText);
    score += explicitConsumableRoute
      ? 7
      : planStats.has("harvesting") && planStats.has("luck")
        ? 3
        : 2;
    reasons.push(
      explicitConsumableRoute
        ? "机制修正：额外水果掉落贴合明确消耗品路线"
        : "机制修正：额外水果掉落贴合经济路线",
    );
  }
  if (planStats.has("luck") && hasPickupHealing) {
    score += 3;
    reasons.push("机制修正：拾取治疗跟随高拾取路线");
  }
  if ((routeTags.has("economy") || planStats.has("harvesting")) && hasCurseEconomy) {
    score += 3;
    reasons.push("机制修正：诅咒经济把风险换成材料收益");
  }
  if (modeSupportsCurseRisk(planStats, routeTags) && hasCurseGain) {
    score += 2;
    reasons.push("机制修正：诅咒收益适合高输出或无尽路线");
  }
  if ((routeTags.has("explosive") || planStats.has("damagePercent")) && hasExplosionSupport) {
    score += 3;
    reasons.push("机制修正：官方爆炸强化适合高密度清怪");
  }
  if ((routeTags.has("elemental") || planStats.has("elementalDamage")) && hasBurningSupport) {
    score += 3;
    reasons.push("机制修正：官方燃烧效果强化元素覆盖");
  }
  if (
    (routeTags.has("engineering") || routeTags.has("tool") || planStats.has("engineering")) &&
    hasStructureSupport
  ) {
    score += 3;
    reasons.push("机制修正：官方结构物效果强化工程输出");
  }

  const customGrowthMatches = customGrowthEffects.filter(
    (customGrowth) =>
      planPriorityStats.has(customGrowth.planStat) && isCustomGrowthRelevant(customGrowth, plan),
  );
  if (customGrowthMatches.length) {
    const labels = [
      ...new Set(customGrowthMatches.map(({ sourceLabel }) => sourceLabel)),
    ];
    score += Math.min(4, 2 + customGrowthMatches.length);
    reasons.push(`机制修正：官方自定义成长随${labels.join(" / ")}放大`);
  }

  return { score, reasons };
}

export function scoreCharacterInteraction(entry, plan, mode) {
  const characterEffects = officialCharacterEffects(plan);
  if (!characterEffects.length) return { score: 0, reasons: [] };

  if (entry.weapon) {
    const armorConversion = characterEffects.find(
      (effect) =>
        effect.textKey === "EFFECT_GAIN_STAT_FOR_EVERY_STAT" &&
        effect.key === "stat_melee_damage" &&
        effect.statScaled === "stat_armor" &&
        Number(effect.value) > 0 &&
        Number(effect.nbStatScaled) > 0,
    );
    const isMeleeWeapon = entry.official.records.some((record) => record.weaponType === 0);
    if (armorConversion && isMeleeWeapon) {
      const armor = Math.max(0, representativeStats(plan).armor ?? 0);
      const convertedMeleeDamage =
        Math.floor(armor / armorConversion.nbStatScaled) * armorConversion.value;
      return {
        score: Math.min(6, Math.max(1, Math.round(convertedMeleeDamage / 10))),
        reasons: [
          `角色联动：目标护甲 ${armor.toFixed(0)} 按官方每 ${
            armorConversion.nbStatScaled
          } 护甲 +${armorConversion.value} 近战伤害，约 +${convertedMeleeDamage.toFixed(0)}`,
        ],
      };
    }
    return { score: 0, reasons: [] };
  }

  if (!entry.item) return { score: 0, reasons: [] };
  const pickupDamage = characterEffects.find(
    (effect) =>
      effect.customKey === "dmg_when_pickup_gold" &&
      /chance_stat_damage_effect\.gd$/.test(effect.scriptPath ?? "") &&
      Number(effect.value) > 0,
  );
  if (!pickupDamage) return { score: 0, reasons: [] };

  const luck = sumStaticItemEffect(entry, "stat_luck");
  const damagePercent = sumStaticItemEffect(entry, "stat_percent_damage");
  const pickupAttraction = Math.max(0, sumStaticItemEffect(entry, "instant_gold_attracting"));
  if (!luck && !damagePercent && !pickupAttraction) return { score: 0, reasons: [] };

  const luckGainPercent = characterEffects
    .filter(
      (effect) =>
        effect.key === "effect_increase_stat_gains" &&
        effect.statsModified?.includes("stat_luck") &&
        Number(effect.value) > 0,
    )
    .reduce((sum, effect) => sum + Number(effect.value), 0);
  const interaction = calculatePickupTriggerInteraction(
    representativeStats(plan),
    mode?.id === "endless" ? "swarm" : "normalWave",
    {
      id: `character:${plan.characterId}:pickup-damage`,
      trigger: "onPickup",
      chance: pickupDamage.chance ?? 100,
      baseDamage: 0,
      luckScaling: Number(pickupDamage.value) / 100,
      statScaling: {},
    },
    {
      luck,
      luckGainPercent,
      damagePercent,
      pickupAttraction,
    },
  );
  if (Math.abs(interaction.incrementalDps) < 0.05) return { score: 0, reasons: [] };

  const detail = [
    luck ? `幸运 ${luck > 0 ? "+" : ""}${luck} × ${(1 + luckGainPercent / 100).toFixed(2)}` : "",
    damagePercent
      ? `总伤害 ${damagePercent > 0 ? "+" : ""}${damagePercent}%`
      : "",
    pickupAttraction ? `拾取吸附 +${pickupAttraction}%` : "",
  ]
    .filter(Boolean)
    .join(" / ");
  const rawScore = interaction.incrementalDps / 8;
  const score =
    interaction.incrementalDps > 0
      ? Math.min(8, Math.max(1, Math.round(rawScore)))
      : Math.max(-4, Math.min(-1, Math.round(rawScore)));

  return {
    score,
    reasons: [
      `角色联动：幸运星官方拾取伤害 ${
        interaction.incrementalDps > 0 ? "+" : ""
      }${interaction.incrementalDps.toFixed(1)} DPS（${detail}）`,
    ],
  };
}

export function modeSupportsCurseRisk(planStats, routeTags) {
  return (
    planStats.has("damagePercent") ||
    planStats.has("armor") ||
    routeTags.has("economy") ||
    routeTags.has("ranged") ||
    routeTags.has("naval")
  );
}

export function scoreModeFit(entry, mode) {
  const target = entry.weapon ?? entry.item;
  const text = entryText(entry, target);

  if (mode?.id === "endless" && /经济|成长|拾取|幸运|收获|弹射|贯通|范围|诅咒/.test(text)) {
    return {
      score: 2,
      reasons: ["无尽模式偏好成长、拾取或覆盖收益"],
    };
  }

  if (mode?.id === "normal20" && /稳定|生存|护甲|生命|回复|续航|攻速|伤害/.test(text)) {
    return {
      score: 1,
      reasons: ["20 关通关偏好稳定阈值"],
    };
  }

  return { score: 0, reasons: [] };
}

export function scenarioIdForEntry(entry, mode) {
  const text = entryText(entry, entry.weapon ?? entry.item);
  if (mode?.id === "endless" || /弹射|贯通|爆炸|拾取|幸运|清怪|覆盖|无尽/.test(text)) {
    return "swarm";
  }
  if (/Boss|精英|头目|高生命/.test(text)) return "boss";
  return "normalWave";
}

// F5：导出以便测试直接对比“攻略模型”与“模拟器带入”两条路径的冷却精度
// （两者都应保留完整帧精度，避免展示层舍入污染计算）。
export function calculatorWeaponFromRecord(record) {
  const stats = record?.stats;
  if (!stats?.damage || !stats?.cooldown) return null;

  const scaling = Object.fromEntries(
    Object.entries(OFFICIAL_STAT_TO_PLAN_STAT)
      .filter(([, statId]) =>
        ["meleeDamage", "rangedDamage", "elementalDamage", "engineering"].includes(statId),
      )
      .map(([, statId]) => [statId, 0]),
  );
  (stats.scalingStats ?? []).forEach((scalingStat) => {
    const statId = OFFICIAL_STAT_TO_PLAN_STAT[scalingStat.stat];
    if (scaling[statId] !== undefined) {
      scaling[statId] += Number(scalingStat.value) * 100;
    }
  });
  const effectValue = (key) =>
    (record.effects ?? [])
      .filter((effect) => effect.key === key && effect.value > 0)
      .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);

  return {
    name: record.nameKey,
    baseDamage: stats.damage,
    // R1：冷却单位统一用 framesToSeconds（帧 → 秒），与图鉴显示和模拟器带入同源。
    cooldown: framesToSeconds(stats.cooldown),
    hitsPerAttack: Math.max(1, stats.nb_projectiles ?? 1),
    piercing: stats.piercing ?? 0,
    piercingDamageMultiplier:
      stats.piercing_dmg_reduction === undefined
        ? 0.5
        : Math.max(0, 1 - stats.piercing_dmg_reduction),
    bounces: stats.bounce ?? 0,
    bounceDamageMultiplier:
      stats.bounce_dmg_reduction === undefined
        ? 0.5
        : Math.max(0, 1 - stats.bounce_dmg_reduction),
    explosionTargets: stats.explosion_targets ?? 0,
    explosionDamageMultiplier: stats.explosion_damage_multiplier ?? 1,
    bossDamagePercent: effectValue("damage_against_bosses"),
    highHealthDamagePercent: effectValue("bonus_damage_against_targets_above_hp"),
    critChance: (stats.crit_chance ?? 0) * 100,
    critMultiplier: stats.crit_damage ?? 2,
    scaling,
  };
}

export function bestWeaponScenarioModel(entry, plan, mode) {
  if (!entry.weapon || !entry.official?.found) return null;

  const scenarioId = scenarioIdForEntry(entry, mode);
  const stats = representativeStats(plan);
  const results = (entry.official.records ?? [])
    .map((record) => {
      const weapon = calculatorWeaponFromRecord(record);
      if (!weapon) return null;
      return {
        record,
        result: calculateScenarioDps(stats, weapon, scenarioId),
      };
    })
    .filter(Boolean)
    .sort((left, right) => right.result.effectiveClearScore - left.result.effectiveClearScore);

  return results[0] ? { scenarioId, ...results[0] } : null;
}

export function itemScenarioModel(entry, plan, mode) {
  if (!entry.item || !entry.official?.found) return null;

  const itemEffect = itemEffectForEntry({ ...entry, plan });
  if (!itemEffect) return null;
  if (
    itemEffect.trigger === "customGrowthPotential" &&
    !isCustomGrowthRelevant(
      {
        planStat: itemEffect.scaledPlanStat,
        positiveScaling: true,
      },
      plan,
    )
  ) {
    return null;
  }

  if (itemEffect.trigger === "petStaticDamage") {
    const stats = representativeStats(plan);
    const petSources = itemEffect.petSources.map(({ label, stats: source, cooldownFrames }) => {
      const scaledDamage =
        Number(source.damage ?? 0) +
        (source.scalingStats ?? []).reduce((sum, scaling) => {
          const planStat = OFFICIAL_STAT_TO_PLAN_STAT[scaling.stat];
          return sum + (planStat ? Number(stats[planStat] ?? 0) * Number(scaling.value ?? 0) : 0);
        }, 0);
      return {
        label,
        dps:
          (scaledDamage * Math.max(1, Number(source.nb_projectiles ?? 1)) * 60) /
          Number(cooldownFrames),
      };
    });
    return {
      scenarioId: "normalWave",
      itemEffectId: itemEffect.id,
      result: {
        itemEffect,
        petStaticDps: petSources.reduce((sum, source) => sum + source.dps, 0),
        petSources,
      },
    };
  }

  const scenarioId =
    itemEffect.trigger === "conditionalDamageSupport" ? "boss" : scenarioIdForEntry(entry, mode);
  const result = calculateItemEffectDps(representativeStats(plan), scenarioId, itemEffect);
  return {
    scenarioId,
    itemEffectId: typeof itemEffect === "string" ? itemEffect : itemEffect.id,
    result,
  };
}

export function scoreScenarioModel(entry, plan, mode) {
  const weaponModel = bestWeaponScenarioModel(entry, plan, mode);
  if (weaponModel) {
    const score = Math.min(10, Math.max(0, Math.round(weaponModel.result.effectiveClearScore / 60)));
    const scenarioName = weaponModel.result.scenario.name;
    const reasons = [
      `场景模型：${scenarioName}有效清场 ${Math.round(
        weaponModel.result.effectiveClearScore,
      )}`,
    ];
    if (weaponModel.result.conditionalDamageBonusPercent > 0) {
      reasons.push(
        `条件伤害修正：${scenarioName}期望 +${weaponModel.result.conditionalDamageBonusPercent.toFixed(
          1,
        )}%`,
      );
    }
    return {
      score,
      reasons,
    };
  }

  const itemModel = itemScenarioModel(entry, plan, mode);
  if (itemModel) {
    if (Number.isFinite(itemModel.result.petStaticDps)) {
      const score = Math.min(8, Math.max(0, Math.round(itemModel.result.petStaticDps / 20)));
      return {
        score,
        reasons: [
          `场景模型：单宠物静态攻击参数约 ${itemModel.result.petStaticDps.toFixed(
            1,
          )} DPS；不计触发次数、命中率、宠物数量和存活时间`,
        ],
      };
    }

    if (itemModel.result.pickupUtilityScore) {
      const score = Math.min(8, Math.max(0, Math.round(itemModel.result.pickupUtilityScore)));
      return {
        score,
        reasons: [
          `场景模型：${itemModel.result.scenario.name}拾取频率 +${itemModel.result.extraPickupRate.toFixed(
            2,
          )}/秒`,
        ],
      };
    }

    if (itemModel.result.economyUtilityScore) {
      const score = Math.min(8, Math.max(0, Math.round(itemModel.result.economyUtilityScore)));
      const economyLabel = itemModel.result.economyLabel ?? "经济收益";
      const value = formatEconomyUtilityValue(itemModel.result, score);
      return {
        score,
        reasons: [`场景模型：${itemModel.result.scenario.name}${economyLabel} ${value}`],
      };
    }

    if (itemModel.result.sustainUtilityScore) {
      const score = Math.min(8, Math.max(0, Math.round(itemModel.result.sustainUtilityScore)));
      const sustainLabel = itemModel.result.sustainLabel ?? "续航潜力";
      return {
        score,
        reasons: [
          `场景模型：${itemModel.result.scenario.name}${sustainLabel} +${itemModel.result.healingPerSecond.toFixed(
            2,
          )} 生命/秒`,
        ],
      };
    }

    if (itemModel.result.consumableOpportunityScore) {
      const score = Math.min(
        8,
        Math.max(0, Math.round(itemModel.result.consumableOpportunityScore)),
      );
      return {
        score,
        reasons: [
          `场景模型：${itemModel.result.scenario.name}${itemModel.result.utilityLabel} +${itemModel.result.extraConsumablesPerSecond.toFixed(
            2,
          )}/秒`,
        ],
      };
    }

    if (itemModel.result.itemEffect.trigger === "conditionalDamageSupport") {
      const result = itemModel.result;
      const score =
        result.conditionalDamageUtilityScore > 0
          ? Math.min(8, Math.max(1, Math.round(result.conditionalDamageUtilityScore)))
          : 0;
      const detail = result.giantCritNormalHpPercent
        ? `普通目标当前生命 ${result.giantCritNormalHpPercent.toFixed(
            0,
          )}% / Boss 与精英 ${result.giantCritBossEliteHpPercent.toFixed(0)}% × 目标面板 ${(
            result.critChance * 100
          ).toFixed(0)}% 暴击率`
        : result.bossDamagePercent
          ? `+${result.bossDamagePercent.toFixed(0)}% 对 Boss`
          : `+${result.highHealthDamagePercent.toFixed(0)}% 高生命条件`;
      return {
        score,
        reasons: [
          `场景模型：${result.scenario.name} · ${result.utilityLabel}（${detail}） ${
            score > 0 ? `+${score}` : "当前目标面板未加分"
          }`,
        ],
      };
    }

    if (itemModel.result.explosionUtilityScore) {
      const score = Math.min(8, Math.max(0, Math.round(itemModel.result.explosionUtilityScore)));
      const utilityLabel = itemModel.result.utilityLabel ?? "爆炸潜力";
      return {
        score,
        reasons: [`场景模型：${itemModel.result.scenario.name}${utilityLabel} +${score}`],
      };
    }

    if (itemModel.result.burningUtilityScore) {
      const score = Math.min(8, Math.max(0, Math.round(itemModel.result.burningUtilityScore)));
      const utilityLabel = itemModel.result.utilityLabel ?? "燃烧潜力";
      return {
        score,
        reasons: [`场景模型：${itemModel.result.scenario.name}${utilityLabel} +${score}`],
      };
    }

    if (itemModel.result.structureUtilityScore) {
      const score = Math.min(8, Math.max(0, Math.round(itemModel.result.structureUtilityScore / 2)));
      const utilityLabel = itemModel.result.utilityLabel ?? "结构物潜力";
      const critDetail = itemModel.result.structuresCanCrit
        ? `（${(itemModel.result.structureCritChance * 100).toFixed(0)}% 暴击率）`
        : "";
      return {
        score,
        reasons: [`场景模型：${itemModel.result.scenario.name}${utilityLabel}${critDetail} +${score}`],
      };
    }

    if (itemModel.result.piercingUtilityScore) {
      const score = Math.min(8, Math.max(0, Math.round(itemModel.result.piercingUtilityScore)));
      const utilityLabel = itemModel.result.utilityLabel ?? "贯通覆盖潜力";
      return {
        score,
        reasons: [
          `场景模型：${itemModel.result.scenario.name}${utilityLabel} +${itemModel.result.effectivePiercing.toFixed(
            1,
          )} 贯通`,
        ],
      };
    }

    if (itemModel.result.customGrowthUtilityScore) {
      const score = Math.min(
        8,
        Math.max(
          0,
          Math.round(
            itemModel.result.customGrowthUtilityScore +
              (itemModel.result.crateItemUtilityScore ?? 0),
          ),
        ),
      );
      const utilityLabel = itemModel.result.utilityLabel ?? "官方自定义成长潜力";
      const sourceLabel = itemModel.result.itemEffect.sourceLabel ?? itemModel.result.scaledPlanStat;
      const reasons = [
        `场景模型：${itemModel.result.scenario.name}${utilityLabel} 随${sourceLabel} ${itemModel.result.sourceStatValue.toFixed(
          0,
        )} 放大`,
      ];
      if (itemModel.result.expectedExtraItemsPerCrate > 0) {
        reasons.push(
          `场景模型：每箱 ${itemModel.result.expectedExtraItemsPerCrate.toFixed(2)} 个${itemModel.result.extraItemKind}期望`,
        );
      }
      return {
        score,
        reasons,
      };
    }

    if (itemModel.result.endWaveGrowthUtilityScore) {
      const score = Math.min(8, Math.max(0, Math.round(itemModel.result.endWaveGrowthUtilityScore)));
      const labels = [
        ...new Set(
          (itemModel.result.statGains ?? []).map((gain) => STAT_LABELS[gain.statId] ?? gain.statId),
        ),
      ];
      return {
        score,
        reasons: [
          `场景模型：${itemModel.result.scenario.name}每波成长 ${labels.join(" / ")} +${itemModel.result.totalPerWaveGain.toFixed(
            0,
          )}/波`,
        ],
      };
    }

    const score = Math.min(8, Math.max(0, Math.round(itemModel.result.dps / 12)));
    if (!(itemModel.result.dps > 0)) return { score: 0, reasons: [] };
    const dpsLabel = itemModel.result.dps < 1 ? "<1" : String(Math.round(itemModel.result.dps));
    return {
      score,
      reasons: [
        `场景模型：${itemModel.result.scenario.name}触发伤害 ${dpsLabel} DPS`,
      ],
    };
  }

  return { score: 0, reasons: [] };
}

export function formatEconomyUtilityValue(result, fallbackScore) {
  if (Number.isFinite(result.extraMaterialRate)) {
    return `+${result.extraMaterialRate.toFixed(2)}/秒`;
  }
  if (Number.isFinite(result.extraHarvesting)) {
    return `+${result.extraHarvesting.toFixed(1)} 收获`;
  }
  if (Number.isFinite(result.extraMaterialPerCrate)) {
    return `+${result.extraMaterialPerCrate.toFixed(0)}/箱`;
  }
  if (Number.isFinite(result.extraMaterialPerRecycle)) {
    return `+${result.extraMaterialPerRecycle.toFixed(0)}/次`;
  }
  if (Number.isFinite(result.expectedExtraItemsPerCrate)) {
    return `+${result.expectedExtraItemsPerCrate.toFixed(2)} ${result.extraItemKind}/箱`;
  }
  if (Number.isFinite(result.lootAlienChancePercent)) {
    const speedRisk = result.lootAlienSpeedPercent
      ? ` / 移速 +${result.lootAlienSpeedPercent.toFixed(0)}%`
      : "";
    return `+${result.lootAlienChancePercent.toFixed(0)}%${speedRisk}`;
  }
  if (Number.isFinite(result.extraLootAliensNextWave)) {
    return `+${result.extraLootAliensNextWave.toFixed(0)}`;
  }
  if (Number.isFinite(result.savingsPercent)) {
    return `+${result.savingsPercent.toFixed(0)}%/波`;
  }
  if (Number.isFinite(result.xpGainPercent)) {
    const risks = [
      result.enemyHealthPercent ? `敌人生命 +${result.enemyHealthPercent.toFixed(0)}%` : "",
      result.enemyDamagePercent ? `敌人伤害 +${result.enemyDamagePercent.toFixed(0)}%` : "",
      result.enemySpeedPercent ? `敌人速度 +${result.enemySpeedPercent.toFixed(0)}%` : "",
    ].filter(Boolean);
    return [`XP +${result.xpGainPercent.toFixed(0)}%`, ...risks].join(" / ");
  }
  if (
    Number.isFinite(result.itemDiscountPercent) ||
    Number.isFinite(result.rerollDiscountPercent) ||
    Number.isFinite(result.freeRerolls)
  ) {
    return [
      result.itemDiscountPercent ? `物品折扣 ${result.itemDiscountPercent.toFixed(0)}%` : "",
      result.rerollDiscountPercent ? `刷新折扣 ${result.rerollDiscountPercent.toFixed(0)}%` : "",
      result.freeRerolls ? `免费刷新 +${result.freeRerolls.toFixed(0)}` : "",
    ]
      .filter(Boolean)
      .join(" / ");
  }
  return `+${fallbackScore}`;
}

export function scoreRecommendation(entry, preference, plan, mode) {
  const target = entry.weapon ?? entry.item;
  const targetTags = (target.tags ?? []).map(normalizeTag);
  const routeTags = (entry.routeTags ?? []).map(normalizeTag);
  const targetRouteMatches = targetTags.filter((tag) => routeTags.includes(tag));
  const text = entryText(entry, target);
  const reasons = [];

  const keywordScore = preference.keywords.reduce(
    (score, keyword) => {
      if (!text.includes(keyword.toLowerCase())) return score;
      reasons.push(`匹配偏好关键词：${keyword}`);
      return score + 3;
    },
    0,
  );
  const targetTagScore = preference.tags.reduce((score, tag) => {
    if (!targetTags.includes(normalizeTag(tag))) return score;
    reasons.push(`候选标签贴合偏好：${tag}`);
    return score + 5;
  }, 0);
  const routeTagScore = preference.tags.reduce((score, tag) => {
    if (!routeTags.includes(normalizeTag(tag))) return score;
    reasons.push(`路线标签贴合偏好：${tag}`);
    return score + 2;
  }, 0);
  const routeFitScore = targetRouteMatches.length * 2;
  if (targetRouteMatches.length) {
    reasons.push(`候选自身贴合路线：${targetRouteMatches.join(" / ")}`);
  }

  const planScore = priorityScore(entry.priority);
  if (planScore) reasons.push(`手写优先级：${entry.priority}`);
  const manualRouteScore = entry.officialCandidate ? 0 : 20;
  if (manualRouteScore) reasons.push("手写路线候选");

  const availabilityFit = scoreAvailabilityFit(entry.official);
  reasons.push(...availabilityFit.reasons);

  const rarityFit = scoreRarityFit(entry.official, mode);
  reasons.push(...rarityFit.reasons);

  const setFit = scoreSetFit(entry);
  reasons.push(...setFit.reasons);

  const officialStatSynergy = scoreOfficialStatSynergy(entry, plan);
  reasons.push(...officialStatSynergy.reasons);

  const mechanicFit = scoreMechanicFit(entry, plan);
  reasons.push(...mechanicFit.reasons);

  const characterInteraction = scoreCharacterInteraction(entry, plan, mode);
  reasons.push(...characterInteraction.reasons);

  const modeFit = scoreModeFit(entry, mode);
  reasons.push(...modeFit.reasons);

  const scenarioModel = scoreScenarioModel(entry, plan, mode);
  reasons.push(...scenarioModel.reasons);

  // P1-9：结构化评分分解，让权重变化时能定位到具体贡献项与受影响角色。
  const breakdown = {
    keyword: keywordScore,
    targetTag: targetTagScore,
    routeTag: routeTagScore,
    routeFit: routeFitScore,
    plan: planScore,
    manualRoute: manualRouteScore,
    availability: availabilityFit.score,
    rarity: rarityFit.score,
    set: setFit.score,
    statSynergy: officialStatSynergy.score,
    mechanic: mechanicFit.score,
    characterInteraction: characterInteraction.score,
    mode: modeFit.score,
    scenario: scenarioModel.score,
  };
  const score = Object.values(breakdown).reduce((sum, value) => sum + value, 0);
  return { score, reasons, breakdown };
}

export function sortByRecommendationScore(entries, preference, plan, mode) {
  return entries
    .map((entry, index) => ({
      entry,
      index,
      scoring: scoreRecommendation(entry, preference, plan, mode),
    }))
    .sort((a, b) => b.scoring.score - a.scoring.score || a.index - b.index)
    .map(({ entry, scoring }) => ({
      ...entry,
      recommendationScore: scoring.score,
      recommendationReasons: scoring.reasons.slice(0, 12),
      // P1-9：结构化评分分解，供权重变化影响报告使用。
      scoreBreakdown: scoring.breakdown,
    }));
}

export function filterAndSort(entries, options, plan, mode) {
  return sortByRecommendationScore(
    entries.filter(
      (entry) => entryAllowedByOptions(entry, options) && entryAllowedByCharacter(entry, plan),
    ),
    options.preference,
    plan,
    mode,
  );
}

export function routeOrStatMatchesPlan(entry, plan, routeTags) {
  const target = entry.weapon ?? entry.item;
  const targetTags = (target.tags ?? []).map(normalizeTag);
  const normalizedRouteTags = routeTags.map(normalizeTag);
  const focusTags = normalizedRouteTags.filter((tag) => FOCUS_ROUTE_TAGS.has(tag));
  const tagMatch = targetTags.some((tag) => normalizedRouteTags.includes(tag));
  const statMatch = scoreOfficialStatSynergy(entry, plan).score > 0;
  if (focusTags.length) {
    return targetTags.some((tag) => focusTags.includes(tag)) || (!entry.weapon && statMatch);
  }

  return tagMatch || statMatch;
}

export function expandOfficialWeaponPool(manualEntries, options, plan) {
  const manualNameKeys = new Set(manualEntries.map((entry) => entry.official.nameKey));
  const routeTags = manualRouteTags(manualEntries);
  const officialEntries = uniqueOfficialNameKeys(options.officialCatalog, "weapon")
    .filter((nameKey) => !manualNameKeys.has(nameKey))
    .map((nameKey) => buildOfficialWeaponCandidate(nameKey, options, plan, routeTags))
    .filter((entry) => routeOrStatMatchesPlan(entry, plan, routeTags));

  return [...manualEntries, ...officialEntries];
}

export function expandOfficialItemPool(manualEntries, options, plan) {
  const manualNameKeys = new Set(manualEntries.map((entry) => entry.official.nameKey));
  const routeTags = manualRouteTags(manualEntries);
  const officialEntries = uniqueOfficialNameKeys(options.officialCatalog, "item")
    .filter((nameKey) => !manualNameKeys.has(nameKey))
    .map((nameKey) => buildOfficialItemCandidate(nameKey, options, plan, routeTags))
    .filter((entry) => routeOrStatMatchesPlan(entry, plan, routeTags));

  return [...manualEntries, ...officialEntries];
}

export function visibleRecommendationLimit(entries, manualCount, extraCount) {
  return Math.min(entries.length, Math.max(manualCount, manualCount + extraCount));
}

export function generateStrategyGuide(characterId, modeId = "normal20", options = {}) {
  const resolvedOptions = resolveOptions(options);
  const character = CHARACTER_GUIDES[characterId];
  if (!character) {
    throw new Error(`Unknown character id: ${characterId}`);
  }

  const mode = MODES[modeId];
  if (!mode) {
    throw new Error(`Unknown mode id: ${modeId}`);
  }

  const plan = character.plans[modeId];
  if (!plan) {
    throw new Error(`Missing ${modeId} plan for ${character.name}`);
  }
  const scoringPlan = {
    ...plan,
    characterId,
    officialCharacter: findOfficialCharacterRecord(options.officialCatalog, character),
  };

  const manualWeapons = plan.recommendedWeapons.map((entry) =>
    resolveWeapon(entry, options.officialCatalog),
  );
  const manualItems = plan.keyItems.map((entry) => resolveItem(entry, options.officialCatalog));
  const weaponPool = options.officialCatalog
    ? expandOfficialWeaponPool(manualWeapons, options, scoringPlan)
    : manualWeapons;
  const itemPool = options.officialCatalog
    ? expandOfficialItemPool(manualItems, options, scoringPlan)
    : manualItems;
  // P1-9：从效果解码 manifest 构建 nameKey -> 最差解码状态 映射，
  // 让待解码/部分解码的候选被标注不确定性，而非展示为精确收益。
  const decodeMap = buildDecodeStatusMap(options.effectDecoding);
  const sortedWeaponPool = filterAndSort(weaponPool, resolvedOptions, scoringPlan, mode);
  const sortedItemPool = filterAndSort(itemPool, resolvedOptions, scoringPlan, mode);
  const recommendedWeapons = annotateCandidates(
    sortedWeaponPool.slice(0, visibleRecommendationLimit(weaponPool, manualWeapons.length, 5)),
    "weapon",
    decodeMap,
  );
  const keyItems = annotateCandidates(
    sortedItemPool.slice(0, visibleRecommendationLimit(itemPool, manualItems.length, 24)),
    "item",
    decodeMap,
  );

  return {
    character,
    mode,
    options: resolvedOptions,
    optionNotes: [
      resolvedOptions.danger.note,
      resolvedOptions.dlc.note,
      resolvedOptions.unlock.note,
      `偏好：${resolvedOptions.preference.label}。推荐顺序会优先贴合该路线。`,
    ],
    stance: plan.stance,
    recommendedWeapons,
    // R4：暴露完整候选池（截断前），供权重变化报告覆盖全池而非仅 Top-N。
    allWeaponCandidates: sortedWeaponPool,
    weaponRouteNote:
      plan.weaponRouteNote ??
      "按官方目录中的角色限制选择武器；如果候选为空，说明该角色的核心路线不依赖武器栏。",
    avoid: plan.avoid,
    keyItems,
    allItemCandidates: sortedItemPool,
    statPriority: formatStatPriorities(plan.statPriority),
    wave20Targets: adjustWave20Targets(plan.wave20Targets, resolvedOptions.danger),
    rhythm: plan.rhythm,
    sourceNotes: character.sourceNotes,
  };
}

export function reportWeightChange(overrides, options = {}) {
  const { officialCatalog } = options;
  const characters = getAvailableCharacters();
  const modes = ["normal20", "endless"];
  const affected = [];
  for (const character of characters) {
    for (const modeId of modes) {
      const guide = generateStrategyGuide(character.id, modeId, { officialCatalog });
      // R4：覆盖武器 + 道具，且用完整候选池（截断前）而非仅 Top-N。
      const pools = [
        { kind: "weapon", pool: guide.allWeaponCandidates, topN: 5 },
        { kind: "item", pool: guide.allItemCandidates, topN: 8 },
      ];
      const before = {};
      const after = {};
      const reasons = {};
      let changed = false;
      for (const { kind, pool, topN } of pools) {
        const resorted = [...pool]
          .map((candidate) => ({ candidate, newScore: recomputeScore(candidate.scoreBreakdown, overrides) }))
          .sort((a, b) => b.newScore - a.newScore);
        before[kind] = pool.slice(0, topN).map(candidateKeyOf);
        after[kind] = resorted.slice(0, topN).map(({ candidate }) => candidateKeyOf(candidate));
        reasons[kind] = resorted.slice(0, topN).map(({ candidate, newScore }) => ({
          key: candidateKeyOf(candidate),
          score: Math.round(newScore * 100) / 100,
          topComponents: topComponents(candidate.scoreBreakdown, overrides),
        }));
        if (JSON.stringify(before[kind]) !== JSON.stringify(after[kind])) changed = true;
      }
      if (changed) {
        affected.push({
          character: character.id,
          mode: modeId,
          before,
          after,
          reasons,
        });
      }
    }
  }
  return affected;
}

export function candidateKeyOf(candidate) {
  return candidate.weaponId ?? candidate.itemId ?? candidate.official?.nameKey;
}

export function recomputeScore(breakdown, overrides) {
  if (!breakdown) return 0;
  return Object.entries(breakdown).reduce((sum, [component, value]) => {
    const scale = overrides[component] ?? 1;
    return sum + value * scale;
  }, 0);
}

export function topComponents(breakdown, overrides, count = 3) {
  if (!breakdown) return [];
  return Object.entries(breakdown)
    .map(([component, value]) => ({ component, value: value * (overrides[component] ?? 1) }))
    .filter((entry) => entry.value !== 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, count);
}
