import { DEFAULT_WEAPON, SCALING_STATS, framesToSeconds } from "./calculator.js";

// 把官方目录武器记录映射到模拟器武器状态（P1-7：从图鉴/攻略带入官方武器参数）。
//
// R1：冷却统一用 framesToSeconds（官方目录 stats.cooldown 单位是帧，60 帧 = 1 秒），
// 与图鉴显示（compendium.js formatCooldown）和攻略生成（strategyGenerator.js）同源，
// 避免在 app.js 再维护一份单位转换。独立成模块以便单元测试直接覆盖 SMG / Spear /
// 高阶武器等带入场景。
//
// F5：冷却保留完整帧精度（frames/60 原值），不做 2 位小数舍入——2 帧武器的
// 0.0333… 秒舍入成 0.03 秒会虚增约 11% DPS。展示层（app.js createNumberField）
// 也显示完整精度，保证所见即所算；计算层（calculator/strategyGenerator）保持原值。
export function weaponRecordToSimulator(record) {
  const s = record.stats ?? {};
  const percent = (x) => Number((x * 100).toFixed(8));
  const weapon = structuredClone(DEFAULT_WEAPON);
  weapon.quantity = 1;
  weapon.baseDamage = s.damage ?? weapon.baseDamage;
  weapon.cooldown = framesToSeconds(s.cooldown ?? 60);
  weapon.hitsPerAttack = s.nb_projectiles ?? 1;
  weapon.critChance = percent(s.crit_chance ?? 0);
  weapon.critMultiplier = s.crit_damage ?? weapon.critMultiplier;
  weapon.piercing = s.piercing ?? 0;
  weapon.piercingDamageMultiplier = Math.max(0, 1 - (s.piercing_dmg_reduction ?? 0.5));
  weapon.bounces = s.bounce ?? 0;
  weapon.bounceDamageMultiplier = Math.max(0, 1 - (s.bounce_dmg_reduction ?? 0.5));
  weapon.explosionTargets = s.explosion_targets ?? 0;
  weapon.explosionDamageMultiplier = s.explosion_damage_multiplier ?? 1;
  const bonus = (key) => (record.effects ?? [])
    .filter((effect) => effect.key === key && effect.value > 0)
    .reduce((total, effect) => total + Number(effect.value), 0);
  weapon.bossDamagePercent = bonus("damage_against_bosses");
  weapon.highHealthDamagePercent = bonus("bonus_damage_against_targets_above_hp");
  weapon.lowHealthDamagePercent = bonus("bonus_damage_against_targets_below_hp");
  // 以线性掉血时的阈值占比初始化，实际覆盖率可在模拟器独立调整。
  const lowHealth = record.effects?.find((e) => e.key === "bonus_damage_against_targets_below_hp");
  weapon.lowHealthUptimePercent = lowHealth?.effectParameters?.value2 ?? 0;
  weapon.scaling.meleeDamage = 0;
  for (const { stat, value } of s.scalingStats ?? []) {
    const key = SCALING_STATS[stat];
    if (Object.hasOwn(weapon.scaling, key)) weapon.scaling[key] += percent(value);
    else (weapon.unsupportedScaling ??= []).push(stat);
  }
  return weapon;
}
