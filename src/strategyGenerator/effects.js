// P2-5：strategyGenerator 按域拆分 —— 效果解码与属性模型（自定义成长、属性收集、道具效果 DPS 分解）。

import {
  STAT_LABELS,
} from "../strategyData/index.js";
import {
  calculateKillGrowthPer100Kills,
} from "../scenarioCalculator.js";

export const OFFICIAL_STAT_TO_PLAN_STAT = {
  stat_max_hp: "maxHp",
  stat_hp_regeneration: "hpRegen",
  stat_lifesteal: "lifeSteal",
  stat_armor: "armor",
  stat_dodge: "dodge",
  stat_percent_damage: "damagePercent",
  stat_attack_speed: "attackSpeed",
  stat_crit_chance: "critChance",
  stat_melee_damage: "meleeDamage",
  stat_ranged_damage: "rangedDamage",
  stat_elemental_damage: "elementalDamage",
  stat_engineering: "engineering",
  stat_range: "range",
  stat_speed: "speed",
  stat_harvesting: "harvesting",
  harvesting_growth: "harvesting",
  item_box_gold: "harvesting",
  recycling_gains: "harvesting",
  extra_item_in_crate: "harvesting",
  loot_alien_chance: "harvesting",
  extra_loot_aliens_next_wave: "harvesting",
  effect_gain_pct_gold_start_wave_limited: "harvesting",
  stat_luck: "luck",
  consumable_heal: "hpRegen",
  consumable_heal_over_time: "hpRegen",
  heal_when_pickup_gold: "hpRegen",
  heal_on_dodge: "hpRegen",
  heal_on_kill: "hpRegen",
  heal_on_crit_kill: "hpRegen",
  enemy_fruit_drops: "harvesting",
  stat_curse: "curse",
  gold_on_cursed_enemy_kill: "harvesting",
  enemy_gold_drops: "harvesting",
  curse_locked_items: "curse",
  number_of_enemies: "harvesting",
  stat_all: "damagePercent",
  stat_damage: "damagePercent",
  enemy_percent_damage_taken: "damagePercent",
  explosion_damage: "damagePercent",
  explosion_size: "damagePercent",
  damage_against_bosses: "damagePercent",
  bonus_damage_against_targets_above_hp: "damagePercent",
  giant_crit_damage: "critChance",
  burning_spread: "elementalDamage",
  burning_enemy_hp_percent_damage: "elementalDamage",
  burning_cooldown_reduction: "elementalDamage",
  tree_turrets: "engineering",
  structure_attack_speed: "engineering",
  structures_cooldown_reduction: "engineering",
  structures_can_crit: "engineering",
  xp_gain: "harvesting",
  free_rerolls: "harvesting",
  items_price: "harvesting",
  materials: "harvesting",
  reroll_price: "harvesting",
  structure: "engineering",
  burning_enemy: "elementalDamage",
};

export const ITEM_EFFECT_NAME_KEYS = {
  ITEM_CYBERBALL: "cyberball",
  ITEM_BABY_ELEPHANT: "babyElephant",
  ITEM_BABY_WITH_A_BEARD: "babyWithABeard",
  ITEM_HUNTING_TROPHY: "huntingTrophy",
  ITEM_METAL_DETECTOR: "metalDetector",
  ITEM_CROWN: "crown",
  ITEM_BAG: "bag",
  ITEM_PIGGY_BANK: "piggyBank",
  ITEM_BABY_GECKO: "babyGecko",
  ITEM_SIFDS_RELIC: "sifdsRelic",
};

export const CUSTOM_GROWTH_TEXT_KEYS = new Set([
  "EFFECT_GAIN_STAT_FOR_EVERY_STAT",
  "EFFECT_GAIN_STAT_FOR_EVERY_PERM_STAT",
  "EFFECT_GAIN_STAT_FOR_EVERY_PERCENT_PLAYER_MISSING_HEALTH",
  "EFFECT_GAIN_STAT_FOR_EVERY_TREE",
  "EFFECT_GAIN_STAT_FOR_EVERY_DIFFERENT_STAT",
]);

export const CUSTOM_GROWTH_SOURCE_LABELS = {
  materials: "材料持有量",
  structure: "结构物数量",
  knockback: "击退",
  burning_enemy: "燃烧敌人数量",
  living_enemy: "存活敌人数量",
  common_item: "不同普通道具数量",
  legendary_item: "不同传奇道具数量",
};

export const CUSTOM_GROWTH_MIN_SOURCE_VALUE = {
  maxHp: 70,
  hpRegen: 8,
  lifeSteal: 12,
  armor: 8,
  dodge: 30,
  damagePercent: 40,
  attackSpeed: 40,
  critChance: 25,
  meleeDamage: 25,
  rangedDamage: 25,
  elementalDamage: 25,
  engineering: 25,
  range: 80,
  speed: 25,
  harvesting: 60,
  luck: 80,
  curse: 10,
};

export function expandPlanPriority(priority) {
  return String(priority)
    .split(/或|\/|、|,|，|\s+/)
    .map((part) => part.trim())
    .filter((part) => STAT_LABELS[part]);
}

export function collectPlanStats(plan) {
  const priorityStats = Object.values(plan.statPriority ?? {}).flatMap((priorities) =>
    priorities.flatMap(expandPlanPriority),
  );
  const targetStats = Object.keys(plan.wave20Targets ?? {}).filter((statId) => STAT_LABELS[statId]);
  return new Set([...priorityStats, ...targetStats]);
}

export function collectPlanPriorityStats(plan) {
  return new Set(
    Object.values(plan?.statPriority ?? {}).flatMap((priorities) =>
      priorities.flatMap(expandPlanPriority),
    ),
  );
}

export function collectOfficialStatKeys(official, positiveOnly = false) {
  return (official?.records ?? []).flatMap((record) => [
    ...(record.effects ?? []).flatMap((effect) => {
      if (positiveOnly && Number.isFinite(effect.value) && effect.value < 0) return [];
      const statKeys = [
        effect.key,
        effect.statDisplayed,
        effect.statDisplayedName,
        effect.statName,
        effect.stat,
        effect.textKey,
        effect.customKey,
        ...(effect.statsModified ?? []),
      ];
      if (!isCustomGrowthEffect(effect)) statKeys.push(effect.statScaled);
      return statKeys;
    }),
    ...(record.stats?.scalingStats ?? [])
      .filter((scaling) => !positiveOnly || Number(scaling.value) > 0)
      .map((scaling) => scaling.stat),
  ]);
}

export function planStatsFromOfficialKeys(officialStatKeys) {
  return [
    ...new Set(
      officialStatKeys.map((statKey) => OFFICIAL_STAT_TO_PLAN_STAT[statKey]).filter(Boolean),
    ),
  ];
}

export function collectOfficialStats(official) {
  return planStatsFromOfficialKeys(collectOfficialStatKeys(official));
}

export function collectSynergisticOfficialStats(official) {
  return planStatsFromOfficialKeys(collectOfficialStatKeys(official, true));
}

export function isCustomGrowthEffect(effect) {
  return (
    Boolean(effect?.statScaled) &&
    (CUSTOM_GROWTH_TEXT_KEYS.has(effect.textKey) ||
      /\/custom_arg\.gd$/.test(effect.scriptPath ?? ""))
  );
}

export function customGrowthSourceLabel(effect, planStat) {
  return String(
    CUSTOM_GROWTH_SOURCE_LABELS[effect.statScaled] ??
    STAT_LABELS[planStat] ??
    effect.statScaled,
  ).replace(/\s+%/g, "%");
}

export function resolveCustomGrowthEffect(effect) {
  if (!isCustomGrowthEffect(effect)) return null;

  const planStat = OFFICIAL_STAT_TO_PLAN_STAT[effect.statScaled] ?? null;
  const nbStatScaled = Number(effect.nbStatScaled ?? 1);
  return {
    effect,
    planStat,
    nbStatScaled,
    positiveScaling: nbStatScaled > 0,
    sourceLabel: customGrowthSourceLabel(effect, planStat),
  };
}

export function collectCustomGrowthEffects(official) {
  return officialEffects(official).map(resolveCustomGrowthEffect).filter(Boolean);
}

export function officialCharacterEffects(plan) {
  return plan?.officialCharacter?.effects ?? [];
}

export function killGrowthOpportunity(entry) {
  const effects = officialEffects(entry.official).filter(
    (effect) =>
      effect.key === "effect_gain_stat_every_killed_enemies" &&
      Number(effect.value) > 0 &&
      effect.stat,
  );
  if (!effects.length) return null;

  const stat = effects[0].stat;
  const statGain = Math.max(0, ...effects.map((effect) => Number(effect.statNb ?? 1)));
  const gainsPer100Kills = effects.map((effect) =>
    calculateKillGrowthPer100Kills(effect.value, effect.statNb ?? 1),
  );

  return {
    stat,
    statGain,
    minKillsRequired: Math.min(...effects.map((effect) => Number(effect.value))),
    maxKillsRequired: Math.max(...effects.map((effect) => Number(effect.value))),
    minGainPer100Kills: Math.min(...gainsPer100Kills),
    maxGainPer100Kills: Math.max(...gainsPer100Kills),
  };
}

export function isCustomGrowthRelevant(customGrowth, plan) {
  if (!customGrowth?.positiveScaling || !customGrowth.planStat) return false;
  if (!collectPlanPriorityStats(plan).has(customGrowth.planStat)) return false;

  const stats = representativeStats(plan);
  const sourceValue = Math.max(0, stats[customGrowth.planStat] ?? 0);
  const minValue = CUSTOM_GROWTH_MIN_SOURCE_VALUE[customGrowth.planStat] ?? 20;
  return sourceValue >= minValue;
}

export function sumStaticItemEffect(entry, key) {
  return officialEffects(entry.official)
    .filter(
      (effect) =>
        effect.key === key &&
        effect.scriptPath === "res://items/global/effect.gd" &&
        Number.isFinite(effect.value),
    )
    .reduce((sum, effect) => sum + Number(effect.value), 0);
}

export function midpoint(value) {
  if (Array.isArray(value)) return (Number(value[0]) + Number(value[1])) / 2;
  return Number(value) || 0;
}

export function representativeStats(plan) {
  return Object.fromEntries(
    Object.entries(plan?.wave20Targets ?? {}).map(([statId, range]) => [statId, midpoint(range)]),
  );
}

export function officialEffects(official) {
  return (official?.records ?? []).flatMap((record) => record.effects ?? []);
}

export function statScalingFromEffect(effect) {
  const planStat = OFFICIAL_STAT_TO_PLAN_STAT[effect.key];
  if (!planStat || planStat === "luck") return {};
  return {
    [planStat]: Math.max(0, Number(effect.value ?? 0)) / 100,
  };
}

export function chanceDamageEffectForEntry(baseEffect, effect) {
  if (!/chance_stat_damage_effect\.gd$/.test(effect.scriptPath ?? "")) return null;
  if (!["dmg_when_pickup_gold", "dmg_when_death", "dmg_on_dodge"].includes(effect.customKey)) {
    return null;
  }

  const trigger =
    effect.customKey === "dmg_when_pickup_gold"
      ? "onPickup"
      : effect.customKey === "dmg_when_death"
        ? "onKill"
        : "onDodgeDamage";
  const planStat = OFFICIAL_STAT_TO_PLAN_STAT[effect.key];
  const scaledValue = Math.max(0, Number(effect.value ?? 0)) / 100;

  return {
    ...baseEffect,
    id: `${baseEffect.id}:${effect.customKey}`,
    trigger,
    chance: effect.chance ?? 100,
    baseDamage: 0,
    luckScaling: planStat === "luck" ? scaledValue : 0,
    statScaling: statScalingFromEffect(effect),
    description: "按官方 chance_stat_damage_effect 字段估算触发伤害。",
  };
}

export function endWaveStatGrowthEffectForEntry(baseEffect, effects, plan) {
  const planStats = collectPlanStats(plan);
  const statGains = effects
    .filter((effect) => effect.customKey === "stats_end_of_wave" && effect.value > 0)
    .map((effect) => ({
      statId: OFFICIAL_STAT_TO_PLAN_STAT[effect.key],
      value: Number(effect.value ?? 0),
    }))
    .filter((gain) => gain.statId && gain.value > 0 && planStats.has(gain.statId));

  if (!statGains.length) return null;

  return {
    ...baseEffect,
    id: `${baseEffect.id}:end-wave-growth`,
    trigger: "endWaveStatGrowth",
    statGains,
    wavesRemaining: 8,
    description: "按官方每波结束属性成长估算后续波次的累计收益；不计入直接 DPS。",
  };
}

export function piercingSupportEffectForEntry(baseEffect, effects, plan) {
  const planStats = collectPlanStats(plan);
  const piercing = effects
    .filter((effect) => effect.key === "piercing" && effect.value > 0)
    .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
  if (piercing > 0 && (planStats.has("rangedDamage") || planStats.has("damagePercent"))) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:piercing-support`,
      trigger: "piercingSupport",
      piercing,
      critGated: false,
      description: "按官方贯通数值估算怪潮覆盖潜力；不计入直接 DPS。",
    };
  }

  const critPiercing = effects
    .filter((effect) => effect.key === "pierce_on_crit" && effect.value > 0)
    .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
  if (critPiercing > 0 && planStats.has("critChance")) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:crit-piercing-support`,
      trigger: "piercingSupport",
      piercing: critPiercing,
      critGated: true,
      description: "按官方暴击贯通数值和角色目标暴击率估算覆盖潜力；不计入直接 DPS。",
    };
  }

  return null;
}

export function shopEfficiencyEffectForEntry(baseEffect, effects, plan) {
  const planStats = collectPlanStats(plan);
  const itemDiscountPercent = Math.max(
    0,
    ...effects
      .filter((effect) => effect.key === "items_price" && effect.value < 0)
      .map((effect) => Math.abs(Number(effect.value ?? 0))),
  );
  const rerollDiscountPercent = Math.max(
    0,
    ...effects
      .filter((effect) => effect.key === "reroll_price" && effect.value < 0)
      .map((effect) => Math.abs(Number(effect.value ?? 0))),
  );
  const freeRerolls = effects
    .filter((effect) => effect.key === "free_rerolls" && effect.value > 0)
    .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);

  if (!itemDiscountPercent && !rerollDiscountPercent && !freeRerolls) return null;
  if (!planStats.has("harvesting") && !planStats.has("luck")) return null;

  return {
    ...baseEffect,
    id: `${baseEffect.id}:shop-efficiency`,
    trigger: "shopEfficiency",
    itemDiscountPercent,
    rerollDiscountPercent,
    freeRerolls,
    description: "按官方商店折扣、刷新折扣或免费刷新字段估算成型效率；不计入直接 DPS。",
  };
}

export function nextWaveXpSurgeEffectForEntry(baseEffect, effects, plan) {
  const planStats = collectPlanStats(plan);
  const nextWaveEffects = effects.filter((effect) => effect.customKey === "stats_next_wave");
  const statValue = (key) =>
    nextWaveEffects
      .filter((effect) => effect.key === key)
      .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
  const xpGainPercent = Math.max(0, statValue("xp_gain"));
  if (!xpGainPercent || !planStats.has("harvesting")) return null;

  return {
    ...baseEffect,
    id: `${baseEffect.id}:next-wave-xp`,
    trigger: "nextWaveXpSurge",
    xpGainPercent,
    enemyHealthPercent: Math.max(0, statValue("enemy_health")),
    enemyDamagePercent: Math.max(0, statValue("enemy_damage")),
    enemySpeedPercent: Math.max(0, statValue("enemy_speed")),
    description: "按官方下一波经验加成和敌人风险字段估算短期升级收益；不计入直接 DPS。",
  };
}

export function crateItemOpportunityFromEffects(effects) {
  const effect = effects.find(
    (candidate) => candidate.customKey === "extra_item_in_crate" && candidate.value > 0,
  );
  if (!effect) return null;

  return {
    extraItemChancePercent: Number(effect.value ?? 0),
    extraItemKind:
      effect.textKey === "EFFECT_EXTRA_RANDOM_ITEM_IN_CRATE" ? "随机道具" : "同名道具",
  };
}

export function petStaticDamageEffectForEntry(baseEffect, effects) {
  const petEffect = effects.find((effect) => /^EFFECT_PET_/.test(effect.textKey ?? ""));
  if (!petEffect) return null;

  const related = petEffect.relatedResources ?? {};
  const sources = [
    ["宠物攻击", related.weapon_stats, related.weapon_stats?.cooldown],
    ["宠物远程攻击", related.ranged_weapon_stats, related.ranged_weapon_stats?.cooldown],
    ["宠物爆炸", related.explosion_effect?.stats, related.explosion_effect?.stats?.cooldown],
    [
      "宠物地雷",
      related.landmine_effect_stat?.stats,
      related.landmine_effect_stat?.spawn_cooldown,
    ],
  ].filter(([, stats, cooldownFrames]) => stats?.damage > 0 && cooldownFrames > 0);
  if (!sources.length) return null;

  return {
    ...baseEffect,
    id: `${baseEffect.id}:pet-static-damage`,
    trigger: "petStaticDamage",
    petSources: sources.map(([label, stats, cooldownFrames]) => ({
      label,
      stats,
      cooldownFrames,
    })),
    description:
      "按官方宠物武器/爆炸/地雷 SubResource 的单宠物静态参数估算；不假设一局触发次数、命中率、宠物数量或宠物存活时间。",
  };
}

export function itemEffectForEntry(entry) {
  const effects = officialEffects(entry.official);
  const crateItemOpportunity = crateItemOpportunityFromEffects(effects);
  const baseEffect = {
    id: `official:${entry.official.nameKey}`,
    name: entry.item.name,
    cnName: entry.item.cnName,
  };
  const staticItemEffectId = ITEM_EFFECT_NAME_KEYS[entry.official.nameKey];
  const petStaticDamage = petStaticDamageEffectForEntry(baseEffect, effects);
  if (petStaticDamage) return petStaticDamage;
  const chanceDamageEffect = effects
    .map((effect) => chanceDamageEffectForEntry(baseEffect, effect))
    .find(Boolean);
  if (chanceDamageEffect) return chanceDamageEffect;

  const pickupHeal = effects.find(
    (effect) => effect.key === "heal_when_pickup_gold" && effect.value > 0,
  );
  if (pickupHeal) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:pickup-heal`,
      trigger: "onPickupHealChance",
      chance: pickupHeal.value,
      healAmount: 1,
      description: "按官方拾取材料治疗概率估算续航潜力；不计入伤害 DPS。",
    };
  }

  const dodgeHeal = effects.find(
    (effect) => effect.customKey === "heal_on_dodge" && effect.value > 0,
  );
  if (dodgeHeal) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:dodge-heal`,
      trigger: "onDodgeHeal",
      chance: dodgeHeal.chance ?? 100,
      healAmount: dodgeHeal.value,
      description: "按官方闪避治疗概率和角色目标闪避估算续航潜力；不计入伤害 DPS。",
    };
  }

  const killHeal = effects.find(
    (effect) => ["heal_on_kill", "heal_on_crit_kill"].includes(effect.key) && effect.value > 0,
  );
  if (killHeal) {
    const critGated = killHeal.key === "heal_on_crit_kill";
    const critChanceBonus = critGated
      ? effects
          .filter((effect) => effect.key === "stat_crit_chance" && effect.value > 0)
          .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0)
      : 0;
    return {
      ...baseEffect,
      id: `${baseEffect.id}:${critGated ? "crit-kill" : "kill"}-heal`,
      trigger: "onKillHealChance",
      chance: killHeal.value,
      healAmount: 1,
      critGated,
      critChanceBonus,
      description: critGated
        ? "按官方暴击击杀治疗概率、自带暴击率和角色目标暴击率估算续航潜力；不计入伤害 DPS。"
        : "按官方击杀治疗概率和场景击杀频率估算续航潜力；不计入伤害 DPS。",
    };
  }

  const fruitDropBonus = effects
    .filter((effect) => effect.key === "enemy_fruit_drops" && effect.value > 0)
    .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
  if (fruitDropBonus) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:fruit-drop-bonus`,
      trigger: "enemyFruitDropBonus",
      fruitDropChancePercent: fruitDropBonus,
      description:
        "按官方敌人水果掉落值和场景击杀频率估算额外消耗品机会；不假定每个水果的治疗量。",
    };
  }

  const consumableHealBonus = effects
    .filter((effect) => effect.key === "consumable_heal" && effect.value > 0)
    .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
  const consumableHealOverTimeBonus = effects
    .filter((effect) => effect.key === "consumable_heal_over_time" && effect.value > 0)
    .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
  if (consumableHealBonus || consumableHealOverTimeBonus) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:consumable-heal`,
      trigger: "consumableHealBonus",
      healBonus: consumableHealBonus,
      healOverTimeBonus: consumableHealOverTimeBonus,
      consumablePickupShare: 0.25,
      description: "按官方消耗品即时治疗和持续治疗加成估算续航潜力；不计入伤害 DPS。",
    };
  }

  const statValue = (key) => effects.find((effect) => effect.key === key)?.value ?? 0;
  const critKillGold = effects.find(
    (effect) => effect.key === "gold_on_crit_kill" && effect.value > 0,
  );
  if (critKillGold) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:crit-kill-material`,
      trigger: "onCritKillMaterial",
      chance: critKillGold.value,
      materialValue: 1,
      description: "按官方暴击击杀材料概率估算经济潜力；不计入伤害 DPS。",
    };
  }

  const doubleGold = effects.find(
    (effect) => effect.key === "chance_double_gold" && effect.value > 0,
  );
  if (doubleGold) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:pickup-material-bonus`,
      trigger: "onPickupMaterialBonus",
      chance: doubleGold.value,
      materialValue: 1,
      description: "按官方拾取双倍材料概率估算额外材料期望；不计入伤害 DPS。",
    };
  }

  const pickupAttraction = effects.find(
    (effect) => effect.key === "instant_gold_attracting" && effect.value > 0,
  );
  if (pickupAttraction) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:pickup-utility`,
      trigger: "pickupUtility",
      pickupAttraction: pickupAttraction.value,
      description: "按官方材料吸附范围估算额外拾取节奏和触发机会。",
    };
  }

  const bossDamagePercent = effects
    .filter((effect) => effect.key === "damage_against_bosses" && effect.value > 0)
    .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
  const highHealthDamagePercent = effects
    .filter(
      (effect) => effect.key === "bonus_damage_against_targets_above_hp" && effect.value > 0,
    )
    .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
  const giantCritEffects = effects.filter(
    (effect) => effect.key === "giant_crit_damage" && effect.value > 0,
  );
  const giantCritNormalHpPercent = giantCritEffects.reduce(
    (sum, effect) => sum + Number(effect.value ?? 0),
    0,
  );
  const giantCritBossEliteHpPercent = giantCritEffects.reduce(
    (sum, effect) => sum + Number(effect.effectParameters?.value2 ?? 0),
    0,
  );
  if (bossDamagePercent || highHealthDamagePercent || giantCritNormalHpPercent) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:conditional-damage-support`,
      trigger: "conditionalDamageSupport",
      bossDamagePercent,
      highHealthDamagePercent,
      giantCritNormalHpPercent,
      giantCritBossEliteHpPercent,
      description:
        "按官方 Boss、高生命目标或当前生命百分比伤害字段估算条件伤害潜力；当前生命伤害不伪装成固定 DPS。",
    };
  }

  const piercingSupport = piercingSupportEffectForEntry(baseEffect, effects, entry.plan);
  if (piercingSupport) return piercingSupport;

  const shopEfficiency = shopEfficiencyEffectForEntry(baseEffect, effects, entry.plan);
  if (shopEfficiency) return shopEfficiency;

  const cursedKillGold = effects.find(
    (effect) => effect.key === "gold_on_cursed_enemy_kill" && effect.value > 0,
  );
  if (cursedKillGold) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:cursed-kill-material`,
      trigger: "cursedKillMaterial",
      materialValue: cursedKillGold.value,
      curseGain: statValue("stat_curse"),
      enemyCountPercent: statValue("number_of_enemies"),
      enemyHealthPercent: statValue("enemy_health"),
      enemyDamagePercent: statValue("enemy_damage"),
      description: "按官方诅咒击杀材料、诅咒值和敌人风险估算经济潜力；不计入伤害 DPS。",
    };
  }

  const enemyGoldDrops = effects.find(
    (effect) => effect.key === "enemy_gold_drops" && effect.value > 0,
  );
  if (enemyGoldDrops) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:enemy-gold-drops`,
      trigger: "enemyGoldDropBonus",
      goldDropBonusPercent: enemyGoldDrops.value,
      enemyDamagePercent: statValue("enemy_damage"),
      description: "按官方敌人材料掉落加成和敌人伤害风险估算经济潜力；不计入伤害 DPS。",
    };
  }

  const curseLockedItems = effects.find(
    (effect) => effect.key === "curse_locked_items" && effect.value > 0,
  );
  if (curseLockedItems) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:curse-shop-potential`,
      trigger: "curseShopPotential",
      curseLockedChance: curseLockedItems.value,
      curseGain: statValue("stat_curse"),
      description: "按官方锁定物品诅咒概率估算商店强化潜力；不计入伤害 DPS。",
    };
  }

  const endWaveGrowth = endWaveStatGrowthEffectForEntry(baseEffect, effects, entry.plan);
  if (endWaveGrowth) return endWaveGrowth;

  const nextWaveXpSurge = nextWaveXpSurgeEffectForEntry(baseEffect, effects, entry.plan);
  if (nextWaveXpSurge) return nextWaveXpSurge;

  const harvestingGrowth = effects.find(
    (effect) => effect.key === "harvesting_growth" && effect.value > 0,
  );
  if (harvestingGrowth) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:harvesting-growth`,
      trigger: "harvestingGrowth",
      growthPercent: harvestingGrowth.value,
      description: "按官方收获成长百分比估算额外收获等效值；不计入伤害 DPS。",
    };
  }

  const crateMaterial = effects.find((effect) => effect.key === "item_box_gold" && effect.value > 0);
  if (crateMaterial) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:crate-material`,
      trigger: "crateMaterialBonus",
      crateMaterialValue: crateMaterial.value,
      description: "按官方箱子材料奖励估算经济潜力；不计入伤害 DPS，也不假设箱子掉落频率。",
    };
  }

  const recycleMaterial = effects.find(
    (effect) => effect.key === "recycling_gains" && effect.value > 0,
  );
  if (recycleMaterial) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:recycle-material`,
      trigger: "recycleMaterialBonus",
      extraMaterialPerRecycle: recycleMaterial.value,
      description:
        "按官方回收道具额外材料字段估算单次回收价值；不假设一局的回收次数。",
    };
  }

  if (crateItemOpportunity) {
    const customGrowth = effects
      .map(resolveCustomGrowthEffect)
      .filter(Boolean)
      .find(({ planStat, positiveScaling }) => positiveScaling && planStat);
    if (!customGrowth) {
      return {
        ...baseEffect,
        id: `${baseEffect.id}:crate-item-opportunity`,
        trigger: "crateItemOpportunity",
        ...crateItemOpportunity,
        description:
          "按官方每箱额外道具概率计算单箱期望；不假设一局的箱子数量或道具价值。",
      };
    }
  }

  const lootAlienChancePercent = effects
    .filter((effect) => effect.key === "loot_alien_chance" && effect.value > 0)
    .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
  if (lootAlienChancePercent) {
    const lootAlienSpeedPercent = effects
      .filter((effect) => effect.key === "loot_alien_speed" && effect.value > 0)
      .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
    return {
      ...baseEffect,
      id: `${baseEffect.id}:loot-alien-opportunity`,
      trigger: "lootAlienOpportunity",
      lootAlienChancePercent,
      lootAlienSpeedPercent,
      description:
        "按官方战利品外星人出现概率估算资源机会，并用其额外移速作追逐风险折扣；不假设每局触发次数。",
    };
  }

  const extraLootAliensNextWave = effects
    .filter((effect) => effect.key === "extra_loot_aliens_next_wave" && effect.value > 0)
    .reduce((sum, effect) => sum + Number(effect.value ?? 0), 0);
  if (extraLootAliensNextWave) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:next-wave-loot-aliens`,
      trigger: "nextWaveLootAliens",
      extraLootAliensNextWave,
      description:
        "按官方下一波额外战利品外星人数估算资源机会；不把掉落内容换算成精确材料。",
    };
  }

  const startWaveSavings = effects.find(
    (effect) => effect.textKey === "effect_gain_pct_gold_start_wave_limited" && effect.value > 0,
  );
  if (startWaveSavings) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:start-wave-savings`,
      trigger: "startWaveSavings",
      savingsPercent: startWaveSavings.value,
      description: "按官方波次开始材料百分比收益估算经济潜力；不计入伤害 DPS。",
    };
  }

  const explosionDamage = statValue("explosion_damage");
  const explosionSize = statValue("explosion_size");
  const explodeOnHit = effects.find(
    (effect) => effect.key === "explode_on_hit" && (effect.chance ?? effect.value) > 0,
  );
  if (explosionDamage > 0 || explosionSize > 0 || explodeOnHit) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:explosion-amplifier`,
      trigger: "explosionAmplifier",
      explosionDamagePercent: explosionDamage + (explodeOnHit ? 20 : 0),
      explosionSizePercent: explosionSize,
      description: "按官方爆炸伤害、爆炸范围或命中爆炸效果估算覆盖潜力；不计入直接 DPS。",
    };
  }

  const burningSpread = statValue("burning_spread");
  const burningEnemyHpPercent = statValue("burning_enemy_hp_percent_damage");
  const burningCooldownReduction = statValue("burning_cooldown_reduction");
  if (burningSpread > 0 || burningEnemyHpPercent > 0 || burningCooldownReduction > 0) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:burning-support`,
      trigger: "burningSupport",
      burnSpreadTargets: burningSpread,
      burningEnemyHpPercent,
      burningCooldownReductionPercent: burningCooldownReduction,
      description: "按官方燃烧传播、燃烧百分比伤害或燃烧冷却缩短估算覆盖潜力；不计入直接 DPS。",
    };
  }

  const structureAttackSpeed = statValue("structure_attack_speed");
  const structureCooldownReduction = effects.find(
    (effect) => effect.customKey === "structures_cooldown_reduction" && effect.value > 0,
  )?.value ?? 0;
  const projectileBonus = Math.max(0, statValue("projectiles"));
  const structuresCanCrit = statValue("structures_can_crit") > 0;
  const critChanceBonus = Math.max(0, statValue("stat_crit_chance"));
  const structureEffectCount = effects.filter((effect) =>
    /turret_effect|structure_effect|builder_turret_effect/.test(effect.scriptPath ?? ""),
  ).length;
  const treeTurrets = statValue("tree_turrets");
  if (
    structureAttackSpeed > 0 ||
    structureCooldownReduction > 0 ||
    projectileBonus > 0 ||
    structureEffectCount > 0 ||
    treeTurrets > 0 ||
    structuresCanCrit
  ) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:structure-support`,
      trigger: "structureSupport",
      structureCount: structureEffectCount + treeTurrets,
      structureAttackSpeedPercent: structureAttackSpeed,
      structuresCooldownReductionPercent: structureCooldownReduction,
      projectileBonus,
      structuresCanCrit,
      critChanceBonus,
      description: "按官方结构物、结构攻速、结构冷却、投射物或结构物暴击字段估算工程输出潜力；不计入直接 DPS。",
    };
  }

  const customGrowth = effects
    .map(resolveCustomGrowthEffect)
    .filter(Boolean)
    .find(({ planStat, positiveScaling }) => positiveScaling && planStat);
  if (customGrowth) {
    return {
      ...baseEffect,
      id: `${baseEffect.id}:custom-growth`,
      trigger: "customGrowthPotential",
      scaledPlanStat: customGrowth.planStat,
      sourceLabel: customGrowth.sourceLabel,
      nbStatScaled: customGrowth.nbStatScaled,
      permStatsOnly: customGrowth.effect.permStatsOnly === true,
      ...(crateItemOpportunity ?? {}),
      description:
        "按官方自定义成长效果的缩放来源估算潜力；若同时存在箱子额外道具字段，会单独计算单箱期望。目标成长收益仍藏在 custom_arg 子资源中，不当作精确公式。",
    };
  }

  if (staticItemEffectId) return staticItemEffectId;

  return null;
}

