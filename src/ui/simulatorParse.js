import { getAvailableCharacters } from "../strategyGenerator/index.js";

export function parseOcrStatsFromText(text) {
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

export function numberOrExisting(value, current) {
  const number =
    typeof value === "string"
      ? Number(value.replace(/[%+，,\s]/g, "").match(/-?\d+(?:\.\d+)?/)?.[0])
      : Number(value);
  return Number.isFinite(number) ? number : current;
}

export const statAliases = {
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

export const weaponAliases = {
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

export const scalingAliases = {
  meleeDamage: ["meleeDamage", "近战缩放", "近战伤害"],
  rangedDamage: ["rangedDamage", "远程缩放", "远程伤害"],
  elementalDamage: ["elementalDamage", "元素缩放", "元素伤害"],
  engineering: ["engineering", "工程缩放", "工程学"],
};

export function valueByAliases(source, aliases) {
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

export function objectByAliases(source, aliases) {
  for (const alias of aliases) {
    const value = source?.[alias];
    if (value && typeof value === "object") return value;
  }
  return null;
}

export function normalizeParsedSimulatorData(parsed) {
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

export function findCharacterIdByName(name) {
  if (!name) return null;
  const query = String(name).toLowerCase();
  return (
    getAvailableCharacters().find((character) => {
      const text = `${character.id} ${character.name} ${character.cnHint}`.toLowerCase();
      return text.includes(query) || query.includes(character.name.toLowerCase());
    })?.id ?? null
  );
}

