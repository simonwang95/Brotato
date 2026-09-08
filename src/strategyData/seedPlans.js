// P2-5：strategyData 按域拆分 —— 本文件为 攻略种子计划（source notes / weaponPlan / itemPlan / makeSeedPlans） 域数据。
export const defaultSourceNotes = [
  "Brotato Wiki: Characters 页确认角色总数、默认角色和角色有独立属性/起始武器。",
  "Brotato Wiki: Progress 页确认角色挑战、部分角色和道具/武器解锁关系。",
  "Brotato Wiki: Endless Mode 页确认无尽模式 20 波后的规则变化。",
];

export const dlcSourceNotes = [
  ...defaultSourceNotes,
  "本机深海魔怪 DLC 安装包确认角色中文名、DLC 武器/道具中文名和官方目录来源。",
  "DLC 角色解锁条件来自本机安装包的静态 challenge 与简中 PHashTranslation；角色机制仍在逐条校验。",
];


function weaponPlan(weaponIds) {
  return weaponIds.map((weaponId, index) => ({
    weaponId,
    priority: index === 0 ? "主推荐" : index === 1 ? "替代" : "补充",
    reason:
      index === 0
        ? "最贴合这个角色的成长方向，优先凑满同类武器。"
        : "当主路线商店不顺时使用，避免前期武器数量断档。",
  }));
}

function itemPlan(itemIds) {
  return itemIds.map((itemId, index) => ({
    itemId,
    priority: index === 0 ? "核心" : index === 1 ? "高" : "补充",
    reason:
      index === 0
        ? "最贴合该角色的主要节奏，看到时优先考虑。"
        : "用于补足输出、生存或经济短板。",
  }));
}

function withRouteTags(entries, routeTags) {
  if (!routeTags?.length) return entries;
  return entries.map((entry) => ({
    ...entry,
    routeTags,
  }));
}

function scaleTargets(targets, multipliers) {
  return Object.fromEntries(
    Object.entries(targets).map(([statId, range]) => [
      statId,
      multipliers[statId] ? range.map((value) => Math.round(value * multipliers[statId])) : range,
    ]),
  );
}

export function makeSeedPlans(config) {
  const endlessTargets = scaleTargets(config.targets, {
    maxHp: 1.25,
    armor: 1.25,
    dodge: 1.35,
    hpRegen: 1.35,
    lifeSteal: 1.3,
    damagePercent: 1.35,
    attackSpeed: 1.35,
    critChance: 1.25,
    meleeDamage: 1.25,
    rangedDamage: 1.25,
    elementalDamage: 1.25,
    engineering: 1.25,
    speed: 1.35,
    harvesting: 1.6,
    luck: 1.5,
    range: 1.25,
  });

  return {
    normal20: {
      stance: config.normalStance,
      weaponRouteNote: config.weaponRouteNote,
      recommendedWeapons: withRouteTags(weaponPlan(config.weapons), config.routeTags),
      avoid: config.avoid,
      keyItems: withRouteTags(itemPlan(config.items), config.routeTags),
      statPriority: config.statPriority,
      wave20Targets: config.targets,
      rhythm: config.rhythm,
    },
    endless: {
      stance: config.endlessStance ?? `${config.normalStance} 无尽中更重视经济成长、范围覆盖和后期生存。`,
      weaponRouteNote: config.weaponRouteNote,
      recommendedWeapons: withRouteTags(
        weaponPlan(config.endlessWeapons ?? config.weapons),
        config.endlessRouteTags ?? config.routeTags,
      ),
      avoid: config.endlessAvoid ?? config.avoid,
      keyItems: withRouteTags(
        itemPlan(config.endlessItems ?? config.items),
        config.endlessRouteTags ?? config.routeTags,
      ),
      statPriority: config.endlessStatPriority ?? {
        early: config.statPriority.early,
        mid: ["harvesting", "luck", ...config.statPriority.mid].slice(0, 5),
        late: ["damagePercent", "dodge", "speed", ...config.statPriority.late].slice(0, 5),
      },
      wave20Targets: endlessTargets,
      rhythm: config.endlessRhythm ?? [
        "第 20 波前先保证当前路线能稳定清怪。",
        "无尽开始前把经济优势换成真实战斗属性，不要只囤成长。",
        "后期优先维持移速、护甲、闪避和范围，避免输出够但活不下来。",
      ],
    },
  };
}
