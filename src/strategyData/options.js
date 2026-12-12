// P2-5：strategyData 按域拆分 —— 本文件为 选项与属性标签（MODES / DANGER_LEVELS / DLC_OPTIONS / UNLOCK_OPTIONS / PREFERENCES / STAT_LABELS） 域数据。
export const MODES = {
  normal20: {
    id: "normal20",
    label: "20 关通关",
    description: "目标是在第 20 波前成型，输出和生存阈值都要稳。",
  },
  endless: {
    id: "endless",
    label: "无尽模式",
    description: "第 20 波后继续成长，更重视经济、成长性、范围清怪和后期生存。",
  },
};

export const DANGER_LEVELS = {
  danger0: {
    id: "danger0",
    label: "危险 0",
    survivabilityMultiplier: 1,
    note: "标准难度，按基础目标面板执行。",
  },
  danger3: {
    id: "danger3",
    label: "危险 3",
    survivabilityMultiplier: 1.12,
    note: "中高危险，建议提前补护甲、生命和移速。",
  },
  danger5: {
    id: "danger5",
    label: "危险 5",
    survivabilityMultiplier: 1.25,
    note: "最高危险，生存阈值要更早到位，少拿纯贪经济项。",
  },
};

export const DLC_OPTIONS = {
  allowDlc: {
    id: "allowDlc",
    label: "允许 DLC",
    allowDlc: true,
    note: "允许推荐深海魔怪和 Primal Dread 内容。",
  },
  abyssalTerrors: {
    id: "abyssalTerrors",
    label: "原版 + 深海魔怪",
    allowDlc: true,
    source: "abyssalTerrors",
    note: "推荐范围为原版与深海魔怪。",
  },
  primalDread: {
    id: "primalDread",
    label: "原版 + Primal Dread",
    allowDlc: true,
    source: "primalDread",
    note: "推荐范围为原版与 Primal Dread。",
  },
  baseOnly: {
    id: "baseOnly",
    label: "仅原版",
    allowDlc: false,
    note: "隐藏官方目录中来自 DLC 的武器和道具。",
  },
};

export const UNLOCK_OPTIONS = {
  allowUnlocks: {
    id: "allowUnlocks",
    label: "允许解锁物",
    allowRareUnlocks: true,
    note: "可推荐需要角色通关或挑战解锁的武器/道具。",
  },
  defaultOnly: {
    id: "defaultOnly",
    label: "只看默认池",
    allowRareUnlocks: false,
    note: "隐藏官方目录标记为非默认解锁的条目。",
  },
};

export const PREFERENCES = {
  stable: {
    id: "stable",
    label: "稳健通关",
    keywords: [],
    tags: [],
  },
  damage: {
    id: "damage",
    label: "极限输出",
    keywords: ["输出", "伤害", "暴击", "攻速", "爆炸"],
    tags: ["Gun", "Precise"],
  },
  engineering: {
    id: "engineering",
    label: "工程流",
    keywords: ["工程", "结构", "炮塔", "地雷"],
    tags: ["Engineering", "Tool"],
  },
  elemental: {
    id: "elemental",
    label: "元素流",
    keywords: ["元素", "燃烧", "点燃"],
    tags: ["Elemental"],
  },
  ranged: {
    id: "ranged",
    label: "远程流",
    keywords: ["远程", "弹射", "枪械", "近距远程"],
    tags: ["Ranged", "Gun"],
  },
  melee: {
    id: "melee",
    label: "近战流",
    keywords: ["近战", "徒手", "海军", "重型"],
    tags: ["Melee", "Unarmed", "Blade", "Heavy", "Naval"],
  },
};

export const STAT_LABELS = {
  maxHp: "最大生命",
  hpRegen: "生命再生",
  lifeSteal: "生命窃取 %",
  armor: "护甲",
  dodge: "闪避 %",
  damagePercent: "总伤害 %",
  attackSpeed: "攻速 %",
  critChance: "暴击率 %",
  meleeDamage: "近战伤害",
  rangedDamage: "远程伤害",
  elementalDamage: "元素伤害",
  engineering: "工程学",
  range: "范围",
  speed: "移速 %",
  harvesting: "收获",
  luck: "幸运",
  curse: "诅咒",
  level: "角色等级",
};
