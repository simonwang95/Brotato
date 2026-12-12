import { BINARY_EFFECT_KEYS, PERCENT_STATS, PET_EFFECT_SUMMARIES, effectTextLabel, setLabelFromId, signedNumber, statLabel } from "./labels.js";

export function formatPercent(value) {
  if (!Number.isFinite(value)) return "未知";
  return `${Math.round(value * 100)}%`;
}

export function formatStatValue(stat, value) {
  const suffix = PERCENT_STATS.has(stat) ? "%" : "";
  return `${signedNumber(value)}${suffix}`;
}

// 套装加成效果：把一组 { key, value } 属性效果格式化为中文，如「闪避 +6%，护甲 -1」。
export function formatSetBonusEffects(effects) {
  return (effects ?? [])
    .map((effect) => `${statLabel(effect.key)} ${formatStatValue(effect.key, effect.value)}`)
    .join("，");
}

export function formatCooldown(frames) {
  if (!Number.isFinite(frames)) return "未知";
  return `${frames} 帧 / ${(frames / 60).toFixed(2)} 秒`;
}

export function formatCompactCooldown(frames) {
  if (!Number.isFinite(frames)) return "";
  return `${frames}帧 (${(frames / 60).toFixed(2)}秒)`;
}

export function formatCustomScalingEffect(effect, trigger) {
  const scaled = statLabel(effect.statScaled);
  const count = Number.isFinite(effect.nbStatScaled) ? effect.nbStatScaled : 1;

  if (effect.textKey === "EFFECT_GAIN_STAT_FOR_EVERY_PERM_STAT") {
    return `每 ${count} 点永久${scaled}：官方自定义收益`;
  }

  if (effect.textKey === "EFFECT_GAIN_STAT_FOR_EVERY_PERCENT_PLAYER_MISSING_HEALTH") {
    return `每 ${count} 点${scaled}：官方自定义收益`;
  }

  if (effect.textKey === "EFFECT_GAIN_STAT_FOR_EVERY_TREE") {
    return `每 ${count} 棵${scaled}：官方自定义收益`;
  }

  if (effect.textKey === "EFFECT_GAIN_STAT_FOR_EVERY_STAT") {
    return `每 ${count} 点${scaled}：官方自定义收益`;
  }

  return `${trigger || `每 ${count} 点${scaled}`}：官方自定义收益`;
}

export function formatFractionChance(value) {
  if (!Number.isFinite(value)) return "概率未知";
  const percentage = value <= 1 ? value * 100 : value;
  return `${Number.isInteger(percentage) ? percentage : percentage.toFixed(1)}%`;
}

export function formatTierSeries(records, getter, formatter = (value) => String(value)) {
  return records
    .filter((record) => getter(record) !== null && getter(record) !== undefined)
    .map((record) => {
      const value = formatter(getter(record), record);
      return value ? `T${record.tier + 1} ${value}` : "";
    })
    .filter(Boolean)
    .join(" / ");
}

export function formatScalingStats(stats) {
  if (!stats?.length) return "";
  return stats
    .map((scaling) => `${formatPercent(scaling.value)} ${statLabel(scaling.stat)}`)
    .join("，");
}

export function formatRelatedWeaponStats(stats, label, cooldownFrames = stats?.cooldown) {
  if (!stats?.damage && !cooldownFrames) return "";
  const parts = [
    `${label}伤害 ${stats.damage ?? "未知"}`,
    Number.isFinite(cooldownFrames)
      ? `${label}间隔 ${formatCompactCooldown(cooldownFrames)}`
      : "",
  ].filter(Boolean);
  if (stats.scalingStats?.length) {
    parts.push(`缩放 ${formatScalingStats(stats.scalingStats)}`);
  }
  return parts.join("，");
}

export function formatDamageProfile(stats) {
  if (!stats) return "伤害参数待解码";
  const scaling = formatScalingStats(stats.scalingStats);
  return `${stats.damage ?? "未知"}${scaling ? `（${scaling}）` : ""}点伤害`;
}

export function formatSubEffect(effect) {
  if (!effect?.key) return "未分类强化";
  return `${statLabel(effect.key)} ${formatStatValue(effect.key, effect.value)}`;
}

export function relatedWeaponLabel(stats, fallback) {
  if (stats?.scriptPath?.includes("ranged_weapon_stats")) return "远程";
  if (stats?.scriptPath?.includes("melee_weapon_stats")) return "近战";
  return fallback;
}

export function formatPetEffect(effect) {
  const summary = PET_EFFECT_SUMMARIES[effect.textKey];
  if (!summary) return null;

  const related = effect.relatedResources ?? {};
  const details = [
    formatRelatedWeaponStats(
      related.weapon_stats,
      relatedWeaponLabel(related.weapon_stats, "宠物攻击"),
    ),
    formatRelatedWeaponStats(related.ranged_weapon_stats, "远程"),
    formatRelatedWeaponStats(related.explosion_effect?.stats, "爆炸"),
  ].filter(Boolean);

  const burning = related.burning_data;
  if (burning) {
    details.push(
      `燃烧 ${Number.isFinite(burning.damage) ? `${burning.damage}/跳` : "伤害未知"}` +
        `${Number.isFinite(burning.duration) ? `，持续 ${burning.duration} 秒` : ""}` +
        `${Number.isFinite(burning.chance) ? `，概率 ${formatFractionChance(burning.chance)}` : ""}`,
    );
  }

  const landmine = related.landmine_effect_stat;
  if (landmine) {
    if (landmine.stats) {
      details.push(formatRelatedWeaponStats(landmine.stats, "地雷生成", landmine.spawn_cooldown));
    } else {
      details.push(
        `地雷生成间隔 ${Number.isFinite(landmine.spawn_cooldown) ? formatCompactCooldown(landmine.spawn_cooldown) : "未知"}`,
      );
    }
  }

  if (Number.isFinite(effect.effectParameters?.double_chance)) {
    details.push(`材料翻倍概率 ${formatFractionChance(effect.effectParameters.double_chance)}`);
  }
  if (Number.isFinite(effect.effectParameters?.boost_zone_scale)) {
    details.push(`光环缩放 ${effect.effectParameters.boost_zone_scale}`);
  }

  if (!details.length) return summary;
  return `${summary.replace(/；具体[^。]+。?$/, "")}; ${details.join("；")}。`;
}

function formatCharacterEffect(effect, lookup) {
  const { key, textKey, value, customKey, effectParameters: p = {} } = effect;
  if (["starting_item", "cursed_starting_item", "starting_weapon"].includes(customKey)) {
    const label = customKey === "starting_weapon" ? "起始武器" : "起始物品";
    const name = lookup?.(key) || "名称待校验";
    return `${label}：${customKey === "cursed_starting_item" ? "被诅咒的" : ""}${name} ${signedNumber(value)}`;
  }
  if (key === "lock" && customKey === "remove_shop_items") return "商店移除锁定选项";
  switch (textKey) {
    case "effect_destroy_weapons": return "进入商店时所有武器都会损坏";
    case "EFFECT_INCREASE_MATERIAL_VALUE": return `拾取的材料价值 ${signedNumber(value)}%`;
    case "effect_no_structures": return "无法建造结构物";
    case "effect_bonus_non_elemental_damage_against_burning_targets":
      return `对燃烧目标的非元素伤害 ${signedNumber(value)}%`;
    case "EFFECT_EXPLODE_AND_BURN_ON_CONSUMABLE":
      return formatBurning(effect, "拾取消耗品时爆炸并施加燃烧");
    case "effect_cryptid":
    case "effect_pacifist":
      return `每波结束时，每存活一个${key === "cryptid" ? "树木" : "敌人"}获得 ${value} 材料和经验`;
    case "effect_extra_loot_aliens": return `每波额外出现 ${value} 个战利品外星人`;
    case "effect_stronger_loot_aliens_on_kill": return "击杀战利品外星人后，后续战利品外星人变强";
    case "EFFECT_GAIN_STAT_FOR_EVERY_DIFFERENT_STAT":
    case "EFFECT_GAIN_STAT_FOR_DUPLICATE_ITEMS": {
      const type = effect.statScaled === "duplicate_item" ? "重复物品或武器" : `不同的${statLabel(effect.statScaled)}`;
      return `每持有一件${type}，${statLabel(key)} ${formatStatValue(key, value)}`;
    }
    case "EFFECT_CONVERT_STAT_TEMP_HALF_WAVE":
    case "effect_convert_stat_end_of_wave": {
      const when = key === "materials" ? "每波结束时" : "每波过半后临时";
      if (!p.toStat || !Number.isFinite(p.pct_converted) || !Number.isFinite(p.to_value)) return "属性转换比例待校验";
      return `${when}转换 ${p.pct_converted}% 的${statLabel(key)}，每 ${value} 点换 ${p.to_value} 点${statLabel(p.toStat)}`;
    }
    case "effect_hp_shop": return "消耗最大生命购买物品";
    case "EFFECT_SPECIFIC_ITEM_PRICE": return `${lookup?.(key) || "指定物品"}价格 ${signedNumber(value)}%`;
    case "EFFECT_POISONED_FRUIT": return `${value}% 的水果有毒，伤害无视闪避和护甲`;
    case "effect_group_structures": return "结构物会集中生成";
    case "effect_guaranteed_shop_item": return `商店通常出售 ${value} 件${lookup?.(key) || "指定物品"}`;
    case "effect_upgraded_baits": return "诱饵使之后每波都出现特殊敌人";
    case "EFFECT_ITEM_STEALS": return `每次进商店可窃取 ${value} 件物品`;
    case "effect_item_steals_spawns_elite": return "在商店偷窃会生成精英怪";
    case "effect_stronger_elites_on_kill": return "击杀精英怪或首领后，后续精英怪和首领变强";
    case "EFFECT_DISABLE_ITEM_LOCKING": return "无法锁定商店物品";
    case "effect_generalist": return `最多持有 ${value} 件近战武器`;
    case "effect_no_heal": return "无法治疗";
    case "EFFECT_GOLD_ON_EVERY_STEP": return `每波每前进 ${p.value2 ?? "待校验"} 步获得 ${value} 材料`;
    case "EFFECT_MELEE_WEAPON_BONUS": return `使用近战武器时${statLabel(effect.statDisplayedName)} ${signedNumber(value)}`;
    case "effect_bonus_weapon_class_damage_against_cursed_enemies":
      return `${setLabelFromId(key.replace("weapon_class_", ""))}武器对诅咒敌人的伤害 ${signedNumber(value)}%`;
    case "effect_cant_attack_while_moving": return "移动时无法攻击";
    case "EFFECT_GOLD_WHILE_NOT_MOVING": return `静止时每秒获得当前材料的 ${value}%，上限 ${p.value2 ?? "待校验"}`;
    case "effect_max_weapon_tier": return `最高武器阶级：T${value + 1}`;
    default: return null;
  }
}

function formatBurning(effect, trigger) {
  const burning = effect.relatedResources?.burning_data;
  if (!burning) return `${trigger}，燃烧参数待解码`;
  const parts = [
    Number.isFinite(burning.damage) ? `每跳 ${burning.damage} 伤害` : "伤害待解码",
    Number.isFinite(burning.duration) ? `持续 ${burning.duration} 秒` : "持续时间待解码",
    Number.isFinite(burning.chance) ? `概率 ${formatFractionChance(burning.chance)}` : "触发概率待解码",
  ];
  if (burning.scalingStats?.length) parts.push(`缩放 ${formatScalingStats(burning.scalingStats)}`);
  if (Number.isFinite(burning.spread)) parts.push(`基础传播数 ${burning.spread}`);
  return `${trigger}，${parts.join("，")}。实际跳数和传播触发链待解码`;
}

export function formatEffectDetail(effect, lookup) {
  const characterText = formatCharacterEffect(effect, typeof lookup === "function" ? lookup : null);
  if (characterText) return characterText;
  const trigger = effectTextLabel(effect.textKey);
  const keyLabel = statLabel(effect.key);
  const scriptPath = effect.scriptPath ?? "";

  if (PET_EFFECT_SUMMARIES[effect.textKey]) return formatPetEffect(effect);

  if (scriptPath.endsWith("/pet_effect.gd") && !effect.textKey && !effect.key) {
    return "";
  }

  if (scriptPath.includes("swap_max_min_stat_effect")) {
    return "获得时：交换最高与最低的正面主属性";
  }

  if (scriptPath.includes("stat_cap_effect")) {
    if (effect.key === "hp_cap") {
      return "最大生命上限锁定为获得该物品时的当前值";
    }
    if (effect.key === "speed_cap") {
      return "移速上限锁定为获得该物品时的当前值";
    }
  }

  if (scriptPath.includes("exploding_effect")) {
    const attackType = effect.key === "effect_explode_melee" ? "近战命中" : "命中";
    return `${attackType}时有 ${formatFractionChance(effect.chance)} 概率爆炸`;
  }

  if (scriptPath.includes("burning_effect")) return formatBurning(effect, "命中时施加燃烧");

  if (scriptPath.includes("slow_in_zone_effect")) {
    return "投射物周围的敌人减速，减速幅度和持续时间待解码";
  }

  if (scriptPath.includes("projectiles_on_hit_effect")) {
    const count = Number.isFinite(effect.value) ? effect.value : "若干";
    const kind = effect.key === "effect_lightning_on_hit" ? "闪电" :
      effect.key === "EFFECT_SLOW_PROJECTILES_ON_HIT" ? "减速" : "额外";
    return `命中时产生 ${count} 个${kind}投射物，每个造成 ${formatDamageProfile(effect.relatedResources?.weapon_stats)}`;
  }

  const structure = effect.relatedResources?.stats;
  if (structure && /structure_effect|turret_effect/.test(scriptPath)) {
    if (effect.textKey === "effect_turret_healing") {
      return `医疗炮塔每次恢复 ${structure.damage} 生命（${formatScalingStats(structure.scalingStats)}），间隔 ${formatCompactCooldown(structure.cooldown)}`;
    }
    if (effect.textKey === "effect_landmines") {
      return `地雷每 ${effect.effectParameters?.spawn_cooldown ?? "待解码"} 秒生成一次，造成 ${formatDamageProfile(structure)}`;
    }
    if (["effect_turret", "effect_turret_laser", "effect_turret_rocket", "effect_tyler"].includes(effect.textKey)) {
      return formatRelatedWeaponStats(structure, trigger);
    }
  }

  if (
    scriptPath.includes("weapon_effect_with_sub_effect") ||
    scriptPath.includes("effect_with_sub_effects")
  ) {
    const bonuses = effect.subEffects?.length
      ? effect.subEffects.map(formatSubEffect).join("、")
      : "具体强化参数待解码";
    if (effect.key === "convert_bonus_gold") {
      return `每 ${effect.value} 个未收集材料在波次结束时转换为：${bonuses}`;
    }
    const scope = effect.textKey === "EFFECT_MODIFY_EVERY_X_PROJECTILE" ? "每把远程武器的" : "";
    return `${scope}第 ${effect.value} 个投射物获得：${bonuses}`;
  }

  if (scriptPath.includes("null_charm_effect")) {
    const threshold = effect.effectParameters?.value2;
    const condition = Number.isFinite(threshold) ? `生命低于 ${threshold}%` : "低生命";
    const chance = Number.isFinite(effect.value) ? `${effect.value}% 概率` : "有概率";
    return `命中${condition}的敌人时有 ${chance}使其受到魅惑；持续时间待解码`;
  }

  if (scriptPath.includes("null_double_value_effect")) {
    if (effect.key === "bonus_damage_against_targets_above_hp") {
      return `对高生命目标造成的伤害 ${signedNumber(
        effect.value,
      )}%；目标生命高于 ${effect.effectParameters?.value2 ?? "待解码"}% 时生效`;
    }
    if (effect.key === "bonus_damage_against_targets_below_hp") {
      return `对低生命目标造成的伤害 ${signedNumber(
        effect.value,
      )}%；目标生命低于 ${effect.effectParameters?.value2 ?? "待解码"}% 时生效`;
    }
    if (effect.key === "bonus_current_health_damage") {
      return `附加目标当前生命值 ${effect.value}% 的伤害`;
    }
    if (effect.key === "break_on_hit") {
      const materials = effect.effectParameters?.value2;
      return Number.isFinite(effect.value) && Number.isFinite(materials)
        ? `命中时有 ${effect.value}% 概率损坏武器并掉落 ${materials} 材料`
        : "命中时武器可能损坏，概率及掉落材料待解码";
    }
  }

  if (scriptPath.includes("weapon_slow_on_hit_effect")) {
    const stat = effect.effectParameters?.scalingStat ?? effect.stat;
    const scaledStat = stat ? `随${statLabel(stat)}提高` : "缩放属性待解码";
    return `命中时减速敌人，${scaledStat}（效果等级 ${signedNumber(effect.value)}）`;
  }

  if (scriptPath.includes("weapon_stack_effect")) {
    return `每额外持有 1 件同名武器：该武器基础伤害 ${signedNumber(effect.value)}`;
  }

  if (scriptPath.includes("one_shot_on_hit_effect")) {
    return `命中时有 ${effect.value}% 概率直接秒杀目标`;
  }

  if (scriptPath.includes("player_no_hit_effect")) {
    return `未受伤时基础伤害会随时间提高（每次 ${signedNumber(
      effect.value,
    )}）；受到伤害时重置`;
  }

  if (effect.key === "crit_on_hitting_burning_target") {
    return "命中燃烧中的敌人时必定暴击";
  }

  if (effect.key === "reload_turrets_on_shoot") {
    return "攻击时重置炮塔的攻击冷却";
  }

  if (effect.key === "reload_when_pickup_gold") {
    return "拾取材料时重置该武器的攻击冷却";
  }

  if (effect.key === "bounce_on_crit") {
    return `暴击时弹射 ${effect.value} 次`;
  }

  if (effect.key === "bounce") {
    return `弹射次数 ${signedNumber(effect.value)}`;
  }

  if (effect.key === "pierce_on_crit") {
    return `暴击时最多额外贯通 ${effect.value} 次`;
  }

  if (effect.key === "gold_on_crit_kill") {
    return `暴击击杀敌人时有 ${effect.value}% 概率获得 1 材料`;
  }

  if (effect.key === "burn_chance") {
    const burning = effect.relatedResources?.burning_data;
    if (burning) {
      return `攻击有 ${formatFractionChance(burning.chance)} 概率施加燃烧：每跳造成 ${formatDamageProfile(
        burning,
      )}，持续 ${burning.duration ?? "未知"} 秒`;
    }
    return "攻击有概率对敌人施加燃烧；触发概率待解码";
  }

  if (effect.textKey === "EFFECT_KNOCKBACK_AURA_PLURAL") {
    return `每 ${effect.value} 秒击退附近的敌人`;
  }

  if (effect.textKey === "EFFECT_LOCK_CURRENT_WEAPONS") {
    return "当前武器无法继续升级或回收";
  }

  if (effect.textKey === "EFFECT_START_WAVE_LESS_HP") {
    return `每波开始时拥有最大生命值的 ${100 + effect.value}%`;
  }

  if (effect.textKey === "EFFECT_INSTANT_GOLD_ATTRACTING") {
    return `${effect.value}% 概率立即吸收掉落的材料`;
  }

  if (effect.textKey === "EFFECT_FREE_SHOP_REROLL") {
    return `每次商店免费刷新 ${effect.value} 次`;
  }

  if (effect.textKey === "EFFECT_ACCURACY") {
    return `命中率 ${signedNumber(effect.value)}%`;
  }

  if (effect.textKey === "EFFECT_PROJECTILE" || effect.textKey === "EFFECT_PROJECTILES") {
    return `投射物 ${signedNumber(effect.value)}`;
  }

  if (effect.textKey === "EFFECT_CANDY_BAG_BONUS") {
    return `每波将 ${effect.value} 点属性随机分配到主要属性`;
  }

  if (effect.textKey === "EFFECT_EXTRA_ELITE_NEXT_WAVE_CHANCE") {
    return `每波有 ${effect.value}% 概率额外生成 1 个精英`;
  }

  if (effect.textKey === "EFFECT_MINIMUM_WEAPON_COOLDOWN") {
    return `武器攻击间隔最低为 ${formatCooldown(effect.value)}`;
  }

  if (effect.key === "bonus_damage_against_targets_above_hp") {
    return `对高生命目标造成的伤害 ${signedNumber(effect.value)}%；目标生命高于 ${
      effect.effectParameters?.value2 ?? "待解码"
    }% 时生效`;
  }

  if (effect.key === "bonus_damage_against_targets_below_hp") {
    return `对低生命目标造成的伤害 ${signedNumber(effect.value)}%；目标生命低于 ${
      effect.effectParameters?.value2 ?? "待解码"
    }% 时生效`;
  }

  if (effect.customKey === "increase_tier_on_reroll") {
    return `下次刷新后：该道具阶级 ${signedNumber(effect.value)}`;
  }

  if (effect.customKey === "duplicate_item") {
    return "复制下一个从商店获得的道具（不能超过道具持有上限）";
  }

  if (effect.customKey === "temp_stats_per_interval") {
    const interval = effect.effectParameters?.interval;
    const reset = effect.effectParameters?.reset_on_hit ? "；受到伤害时重置累计奖励" : "";
    return `每 ${interval ?? "待解码"} 秒：${keyLabel} ${formatStatValue(
      effect.key,
      effect.value,
    )}，持续到波次结束${reset}`;
  }

  if (effect.customKey === "stats_next_wave") {
    return `下一波：${keyLabel} ${formatStatValue(effect.key, effect.value)}`;
  }

  if (effect.customKey === "heal_on_dodge") {
    const chance = Number.isFinite(effect.chance) ? `${effect.chance}% 概率` : "有概率";
    return `闪避敌人攻击时：${chance}恢复 ${effect.value} 点生命`;
  }

  if (effect.customKey === "heal_on_kill" || effect.key === "heal_on_kill") {
    return `击杀敌人时有 ${effect.value}% 概率恢复 1 点生命`;
  }

  if (effect.customKey === "heal_on_crit_kill" || effect.key === "heal_on_crit_kill") {
    return `暴击击杀敌人时有 ${effect.value}% 概率恢复 1 点生命`;
  }

  if (effect.customKey === "explode_when_below_hp" || effect.key === "explode_when_below_hp") {
    const threshold = effect.effectParameters?.hp_threshold;
    const stats = effect.relatedResources?.stats;
    return `每波首次生命低于 ${threshold ?? "待解码"}% 时爆炸，造成 ${formatDamageProfile(
      stats,
    )}`;
  }

  if (effect.customKey === "chance_double_gold" || effect.key === "chance_double_gold") {
    return `拾取材料时有 ${effect.value}% 概率使其价值翻倍`;
  }

  if (effect.customKey === "harvesting_growth" || effect.key === "harvesting_growth") {
    return `每波结束时，收获额外增长 ${signedNumber(effect.value)}%`;
  }

  if (
    effect.customKey === "gain_pct_gold_start_wave" ||
    effect.key === "gain_pct_gold_start_wave"
  ) {
    return `每波开始时材料增加 ${signedNumber(effect.value)}%（受官方上限限制）`;
  }

  if (effect.customKey === "hit_protection" || effect.key === "hit_protection") {
    return `抵挡接下来受到的 ${effect.value} 次伤害`;
  }

  if (effect.customKey === "one_shot_trees" || effect.key === "one_shot_trees") {
    return "一次攻击即可摧毁树木";
  }

  if (
    effect.customKey === "extra_enemies_next_wave" ||
    effect.key === "extra_enemies_next_wave"
  ) {
    return `下一波额外特殊敌人 ${signedNumber(effect.value)}`;
  }

  if (effect.customKey === "projectiles_on_death" || effect.key === "projectiles_on_death") {
    return `敌人死亡时产生 ${effect.value} 个投射物，每个造成 ${formatDamageProfile(
      effect.relatedResources?.weapon_stats,
    )}`;
  }

  if (effect.customKey === "alien_eyes" || effect.key === "alien_eyes") {
    return `每 ${effect.effectParameters?.cooldown ?? "待解码"} 秒向周围发射 ${
      effect.value
    } 颗异形眼球，每颗造成 ${formatDamageProfile(effect.relatedResources?.weapon_stats)}`;
  }

  if (effect.customKey === "remove_speed" || effect.key === "remove_speed") {
    return `命中使敌人移速降低 ${effect.value}%，最多降低 ${
      effect.effectParameters?.value2 ?? "待解码"
    }%`;
  }

  if (effect.customKey === "hp_regen_bonus" || effect.key === "hp_regen_bonus") {
    return `生命低于 ${effect.effectParameters?.value2 ?? "待解码"}% 时，生命再生翻倍`;
  }

  if (effect.customKey === "torture" || effect.key === "torture") {
    return `每秒恢复 ${effect.value} 点生命，但无法通过其他方式恢复生命`;
  }

  if (scriptPath.includes("gain_stat_every_killed_enemies_effect")) {
    const threshold = Number.isFinite(effect.value) ? effect.value : "未知";
    const gain = Number.isFinite(effect.statNb) ? effect.statNb : 1;
    return `每用该武器击杀 ${threshold} 个敌人：${statLabel(effect.stat)} ${signedNumber(gain)}`;
  }

  if (scriptPath.includes("class_bonus_effect")) {
    const setLabel = setLabelFromId(effect.setId);
    const stat = statLabel(effect.statDisplayedName);
    return `${setLabel}套装：${stat} ${signedNumber(effect.value)}%`;
  }

  if (scriptPath.includes("stat_gains_modification_effect")) {
    const stats = effect.statsModified?.length
      ? effect.statsModified.map(statLabel).join("、")
      : statLabel(effect.statDisplayed);
    return `${stats} 获取 ${signedNumber(effect.value)}%`;
  }

  if (
    scriptPath.includes("gain_stat_for_every_stat_effect") ||
    scriptPath.includes("custom_arg.gd")
  ) {
    if (!effect.key) {
      return formatCustomScalingEffect(effect, trigger);
    }
    const scaled = statLabel(effect.statScaled);
    if (["living_enemy", "burning_enemy"].includes(effect.statScaled)) {
      return `每有一名${scaled}，${statLabel(effect.key)} ${formatStatValue(effect.key, effect.value)}`;
    }
    if (effect.statScaled === "item_bait") return `每持有一件诱饵，${statLabel(effect.key)} ${formatStatValue(effect.key, effect.value)}`;
    const permanent = effect.permStatsOnly ? "永久" : "";
    return `每 ${effect.nbStatScaled ?? 1} 点${permanent}${scaled}：${statLabel(
      effect.key,
    )} ${formatStatValue(effect.key, effect.value)}`;
  }

  if (scriptPath.includes("chance_stat_damage_effect")) {
    const chance = Number.isFinite(effect.chance) ? `${effect.chance}% 概率` : "概率触发";
    return `${trigger || "触发时"}：${chance}，造成相当于${keyLabel} ${effect.value}% 的伤害`;
  }

  if (effect.customKey === "enemy_percent_damage_taken") {
    const firstHit = effect.textKey === "EFFECT_ENEMY_PERCENT_DAMAGE_TAKEN_ONCE" ? "首次" : "";
    const damageType = scriptPath.includes("weapon_percent_damage_effect")
      ? ""
      : `以${keyLabel}`;
    const duration = effect.effectParameters?.duration_secs;
    const stacks = effect.effectParameters?.max_stacks;
    const stackText = Number.isFinite(stacks) && stacks > 1 ? `，最多叠加 ${stacks} 层` : "";
    return `${firstHit}${damageType}命中后：目标受到伤害 ${signedNumber(
      effect.value,
    )}%，持续 ${duration ?? "待解码"} 秒${stackText}`;
  }

  if (effect.key === "recycling_gains") {
    return `回收道具时额外材料 ${signedNumber(effect.value)}`;
  }

  if (effect.key === "item_box_gold") {
    return `打开箱子时获得材料 ${signedNumber(effect.value)}`;
  }

  if (effect.key === "enemy_fruit_drops") {
    return "敌人掉落水果的概率提高";
  }

  if (effect.key === "hp_start_next_wave") {
    return `下一波开始时的生命值 ${signedNumber(effect.value)}%`;
  }

  if (effect.key === "pickup_range") {
    return `拾取范围 ${signedNumber(effect.value)}%`;
  }

  if (effect.key === "piercing") {
    return `贯通次数 ${signedNumber(effect.value)}`;
  }

  if (effect.key === "piercing_damage") {
    return `贯通伤害 ${signedNumber(effect.value)}%`;
  }

  if (effect.key === "gold_drops") {
    return `材料掉落 ${signedNumber(effect.value)}%`;
  }

  if (effect.key === "trees") {
    return `每波生成的树木 ${signedNumber(effect.value)}`;
  }

  if (effect.key === "bouncing") {
    return `弹射次数 ${signedNumber(effect.value)}`;
  }

  if (effect.key === "giant_crit_damage") {
    return `暴击额外造成目标当前生命 ${effect.value}% 的伤害；Boss 和精英按 ${
      effect.effectParameters?.value2 ?? "待解码"
    }% 计算`;
  }

  if (effect.key === "weapons_price") return `武器价格 ${signedNumber(effect.value)}%`;
  if (effect.key === "max_turret_count") return `最大炮塔数量 ${signedNumber(effect.value)}`;
  if (effect.key === "trees_start_wave") return `每波开始额外生成树木 ${signedNumber(effect.value)}`;
  if (effect.key === "map_size") return `地图尺寸 ${signedNumber(effect.value)}%`;
  if (effect.key === "max_ranged_weapons") return `最多持有 ${effect.value} 件远程武器`;

  if (effect.key === "reroll_price") {
    return `商店刷新价格 ${signedNumber(effect.value)}%`;
  }

  if (effect.customKey === "extra_item_in_crate") {
    const itemLabel =
      effect.textKey === "EFFECT_EXTRA_RANDOM_ITEM_IN_CRATE" ? "随机道具" : keyLabel;
    return `每个箱子：${effect.value}% 概率额外获得${itemLabel}`;
  }

  if (effect.key === "loot_alien_chance") {
    return `战利品外星人出现概率 ${signedNumber(effect.value)}%`;
  }

  if (effect.key === "loot_alien_speed") {
    return `战利品外星人移速 ${signedNumber(effect.value)}%`;
  }

  if (effect.key === "extra_loot_aliens_next_wave") {
    return `下一波战利品外星人 ${signedNumber(effect.value)}`;
  }

  if (effect.key) {
    const value = formatStatValue(effect.key, effect.value);
    if (effect.key === "min_weapon_tier") return `最低武器阶级：T${effect.value + 1}`;
    if (BINARY_EFFECT_KEYS.has(effect.key)) return keyLabel;
    if (trigger && Number.isFinite(effect.value) && effect.value === 0) return trigger;
    if (effect.customKey === "stats_end_of_wave") {
      return `${trigger || "每波结束"}：${keyLabel} ${value}`;
    }
    if (keyLabel === effect.key) {
      return trigger
        ? `${trigger}${Number.isFinite(effect.value) && effect.value !== 0 ? ` ${signedNumber(effect.value)}` : ""}`
        : "官方特殊效果；具体参数待解码";
    }
    if (trigger === keyLabel) return `${keyLabel} ${value}`;
    return trigger && trigger !== effect.textKey
      ? `${trigger}：${keyLabel} ${value}`
      : `${keyLabel} ${value}`;
  }

  if (effect.customKey) {
    return trigger || "官方特殊效果；具体参数待解码";
  }

  if (trigger) return trigger;

  return effect.scriptPath ? "官方特殊效果；具体参数待解码" : "效果参数待解码";
}

