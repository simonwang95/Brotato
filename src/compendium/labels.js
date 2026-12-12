import { WEAPON_SET_LABELS } from "../officialCatalog.js";

export const SOURCE_LABELS = {
  base: "原版",
  abyssalTerrors: "深海魔怪",
  primalDread: "Primal Dread",
};

export const STAT_LABELS = {
  stat_armor: "护甲",
  stat_attack_speed: "攻速",
  stat_crit_chance: "暴击率",
  stat_dodge: "闪避",
  stat_elemental_damage: "元素伤害",
  stat_engineering: "工程学",
  stat_harvesting: "收获",
  stat_hp_regeneration: "生命再生",
  stat_evolution: "进化",
  stat_lifesteal: "生命窃取",
  stat_luck: "幸运",
  stat_curse: "诅咒",
  stat_max_hp: "最大生命",
  stat_melee_damage: "近战伤害",
  stat_percent_damage: "总伤害",
  stat_ranged_damage: "远程伤害",
  stat_range: "范围",
  stat_speed: "移速",
  stat_all: "全属性",
  enemy_damage: "敌人伤害",
  enemy_health: "敌人生命",
  enemy_gold_drops: "敌人材料掉落",
  gold_on_cursed_enemy_kill: "诅咒敌人击杀材料",
  curse_locked_items: "锁定物品诅咒概率",
  number_of_enemies: "敌人数量",
  bounce_damage: "弹射伤害",
  damage_against_bosses: "对 Boss 伤害",
  explosion_damage: "爆炸伤害",
  explosion_size: "爆炸范围",
  explode_on_hit: "命中爆炸",
  burning_spread: "燃烧传播",
  burning_enemy_hp_percent_damage: "燃烧敌人生命百分比伤害",
  burning_cooldown_reduction: "燃烧冷却缩短",
  tree_turrets: "树生成炮塔",
  structure_attack_speed: "结构物攻速",
  structure_range: "结构物范围",
  structures_can_crit: "结构物可暴击",
  projectiles: "投射物",
  free_weapon_slots: "空武器栏",
  items_price: "物品价格",
  level_upgrades_modifications: "升级选项",
  minimum_weapons_in_shop: "商店保底武器",
  next_level_xp_needed: "升级所需经验",
  weapon_slot: "武器栏",
  weapon_slot_upgrades: "武器栏升级波次",
  xp_gain: "经验获取",
  knockback: "击退",
  structure: "结构物",
  pet: "宠物",
  living_tree: "树",
  percent_player_missing_health: "已损失生命百分比",
  consumable_heal: "消耗品治疗",
  consumable_heal_over_time: "消耗品持续治疗",
  heal_when_pickup_gold: "拾取材料治疗概率",
  lose_hp_per_second: "每秒失去生命",
  die_in_one_hit: "受到一次伤害即死亡",
  beast_master_effect: "驯兽师宠物机制",
  boosted_wanted_item_tag: "提高宠物标签出现率",
  all_weapons_count_for_sets: "所有武器计入套装",
  no_duplicate_weapons: "不能持有重复武器",
  item_lootworm: "战利品虫",
  item_tardigrade: "水熊虫",
  item_turret: "炮塔",
  item_pearl: "珍珠",
  recycling_gains: "回收额外材料",
  loot_alien_chance: "战利品外星人出现概率",
  loot_alien_speed: "战利品外星人移速",
  extra_loot_aliens_next_wave: "下一波战利品外星人",
  dodge_cap: "闪避上限",
  min_weapon_tier: "最低武器阶级",
  no_ranged_weapons: "不能持有远程武器",
  no_melee_weapons: "不能持有近战武器",
  stat_crit_damage: "暴击伤害",
  piercing_damage: "贯通伤害",
  common_item: "普通物品",
  legendary_item: "传奇物品",
  different_item: "物品",
  duplicate_item: "重复物品或武器",
  item_bait: "诱饵",
  materials: "材料",
  fog_visibility: "噩梦难度迷雾可视度",
  living_enemy: "存活的敌人",
  burning_enemy: "燃烧的敌人",
  stat_damage: "总伤害",
  stat_levels: "角色等级",
  enemy_speed: "敌人移速",
  enemy_fruit_drops: "水果掉落概率",
  hp_start_next_wave: "下一波起始生命",
  item_box_gold: "箱子材料",
  reroll_price: "商店刷新价格",
};

export const PERCENT_STATS = new Set([
  "xp_gain",
  "enemy_gold_drops",
  "stat_attack_speed",
  "stat_crit_chance",
  "stat_dodge",
  "stat_lifesteal",
  "stat_percent_damage",
  "stat_speed",
  "structure_attack_speed",
  "dodge_cap",
  "enemy_speed",
]);

export const EFFECT_TEXT_LABELS = {
  EFFECT_DEAL_DMG_WHEN_HEAL: "治疗时对随机敌人",
  EFFECT_DEAL_DMG_WHEN_DEATH: "击杀敌人时",
  EFFECT_DEAL_DMG_WHEN_DODGE: "闪避敌人攻击时",
  EFFECT_DEAL_DMG_WHEN_PICKUP_GOLD: "拾取材料时",
  EFFECT_BROKEN_HOURGLASS: "沙漏已损坏，不再提供效果",
  EFFECT_BROKEN_MIRROR: "镜子已复制一个道具",
  EFFECT_DUPLICATE_ITEM: "复制下一个从商店获得的道具",
  EFFECT_ENEMY_FRUIT_DROPS: "敌人掉落水果的概率提高",
  EFFECT_ENEMY_PERCENT_DAMAGE_TAKEN_ONCE: "首次命中后提高目标受到的伤害",
  EFFECT_GOLDFISH_USED: "金鱼已经使用，当前正在休息",
  EFFECT_HOURGLASS: "将当前波次倒回",
  EFFECT_HP_CAP_AT_CURRENT_VALUE: "最大生命上限锁定为当前值",
  EFFECT_INCREASE_TIER_ON_REROLL: "下次刷新后提升道具阶级",
  EFFECT_LOST_ON_HIT: "受到伤害时失去奖励",
  EFFECT_NO_HIT_BOOST: "未受伤时基础伤害随时间提高",
  EFFECT_ONE_SHOT_ON_HIT_EFFECT: "命中时有概率直接秒杀目标",
  EFFECT_PET_BLAZEMANDER: "生成焰蜥蜴宠物",
  EFFECT_PET_BONK_DOG: "生成 Bonk 狗宠物",
  EFFECT_PET_BOT_O_MINE: "生成布雷机器人构筑物",
  EFFECT_PET_CATLING_GUN: "生成猫特林机枪宠物",
  EFFECT_PET_DOC_MOTH: "生成蛾医生宠物",
  EFFECT_PET_JELLYSHIELD: "生成水母盾宠物",
  EFFECT_PET_LOOTWORM: "生成搜刮虫虫宠物",
  EFFECT_PET_RATZILLA: "生成鼠斯拉宠物",
  EFFECT_PET_SCAPEGOAT: "生成替罪羔羊宠物",
  EFFECT_PROJECTILES_ON_HIT: "命中时产生额外投射物",
  EFFECT_SLOW_PROJECTILES_ON_HIT: "命中时产生减速投射物",
  EFFECT_SPEED_CAP_AT_CURRENT_VALUE: "移速上限锁定为当前值",
  EFFECT_SWAP_MAX_MIN_STAT_POS: "交换最高与最低的正面主属性",
  EFFECT_TEMP_STATS_PER_INTERVAL: "定时获得临时属性",
  EFFECT_WEAPON_SLOW_ON_HIT: "命中时减速敌人",
  EFFECT_WEAPON_STACK: "同名武器叠加伤害",
  EFFECT_INCREASE_DAMAGE_RECEIVED: "使目标受到伤害提高",
  EFFECT_GAIN_STAT_FOR_FREE_WEAPON_SLOTS: "每个空武器栏",
  EFFECT_GAIN_STAT_FOR_EVERY_STAT: "每点属性",
  EFFECT_GAIN_STAT_FOR_EVERY_PERM_STAT: "每点永久属性",
  EFFECT_GAIN_STAT_FOR_EVERY_PERCENT_PLAYER_MISSING_HEALTH: "每点已损失生命百分比",
  EFFECT_GAIN_STAT_FOR_EVERY_TREE: "每棵树",
  EFFECT_GAIN_STAT_FOR_EVERY_DIFFERENT_STAT: "每种不同属性",
  EFFECT_GOLD_ON_CURSED_ENEMY_KILL: "诅咒敌人击杀材料",
  EFFECT_CURSE_LOCKED_ITEMS: "锁定物品诅咒概率",
  EFFECT_PROJECTILES: "投射物",
  EFFECT_STRUCTURES_CAN_CRIT: "结构物可暴击",
  EFFECT_TREE_TURRET: "树生成炮塔",
  EFFECT_LEVEL_UPGRADES_MODIFICATIONS: "升级属性选项",
  EFFECT_BEAST_MASTER_EFFECT: "驯兽师宠物机制",
  EFFECT_DIE_IN_ONE_HIT: "受到一次伤害即死亡",
  EFFECT_HEAL_WHEN_DODGE: "闪避时治疗",
  EFFECT_WEAPON_SLOT_UPGRADES: "武器栏升级波次",
  EFFECT_ONE_WEAPON_SLOT_INITIAL_LIMIT: "初始武器栏限制",
  WOUNDED_ITEMS_EXPLANATION: "受伤者道具机制",
  effect_gain_stat_end_of_wave: "每波结束",
  effect_starting_item: "起始物品",
  effect_knockback: "击退",
  effect_no_weapons: "不能持有武器",
  effect_minimum_weapon_in_shop: "商店保底武器",
  effect_consumable_heal: "消耗品治疗",
  effect_consumable_heal_over_time: "消耗品持续治疗",
  effect_heal_when_pickup_gold: "拾取材料治疗概率",
  effect_burn_chance: "攻击有概率施加燃烧",
  effect_item_box_gold: "打开箱子获得材料",
  effect_stat_next_wave: "下一波",
  effect_lose_hp_per_second: "每秒失去生命",
  effect_enemy_gold_drops: "敌人材料掉落",
  effect_chance_explode_on_hit: "命中爆炸",
  effect_burning_spread: "燃烧传播",
  effect_burning_enemy_hp_percent_damage: "燃烧敌人生命百分比伤害",
  effect_burning_cooldown_reduction: "燃烧冷却缩短",
  effect_structures_cooldown_reduction: "结构物冷却缩短",
  effect_builder_turret_alt: "建造者炮塔工程缩放",
  effect_builder_turret_upgrade: "建造者炮塔升级",
  effect_turret: "炮塔",
  effect_turret_flame: "燃烧炮塔",
  effect_turret_healing: "医疗炮塔",
  effect_turret_laser: "激光炮塔",
  effect_turret_rocket: "爆炸炮塔",
  effect_landmines: "地雷",
  effect_garden: "花园",
  effect_tyler: "泰勒",
  effect_wandering_bot: "流浪机器人",
  EFFECT_WHISTLE_SOUND: "哨声效果",
};

export const PET_EFFECT_SUMMARIES = {
  EFFECT_PET_BLAZEMANDER:
    "生成焰蜥蜴宠物：进行普通攻击，并定期向四周发射燃烧投射物；具体伤害和间隔参数待解码。",
  EFFECT_PET_BONK_DOG:
    "生成 Bonk 狗宠物：进行普通攻击，并定期冲刺造成范围爆炸伤害；具体伤害和间隔参数待解码。",
  EFFECT_PET_BOT_O_MINE:
    "生成布雷机器人构筑物：发射子弹并定期生成地雷；具体伤害和间隔参数待解码。",
  EFFECT_PET_CATLING_GUN:
    "生成猫特林机枪宠物：发射子弹，靠近玩家或其他宠物时提高攻速；具体伤害参数待解码。",
  EFFECT_PET_DOC_MOTH:
    "生成蛾医生宠物：玩家处于其光环内时，生命再生和生命窃取属性翻倍。",
  EFFECT_PET_JELLYSHIELD: "生成水母盾宠物：环绕玩家移动并阻挡敌方投射物。",
  EFFECT_PET_LOOTWORM:
    "生成搜刮虫虫宠物：收集材料并摧毁树木；拾取材料时有 10% 概率使其价值翻倍。",
  EFFECT_PET_RATZILLA: "生成鼠斯拉宠物并攻击敌人；具体伤害参数待解码。",
  EFFECT_PET_SCAPEGOAT:
    "生成替罪羔羊宠物：代替玩家吸引敌人攻击；死亡后，玩家可站在旁边将其复活。",
};

export const BINARY_EFFECT_KEYS = new Set([
  "beast_master_effect",
  "die_in_one_hit",
  "no_ranged_weapons",
  "no_melee_weapons",
]);

export const UNLOCK_CHARACTER_ID_ALIASES = {
  oneArmed: "oneArm",
};

export function camelIdFromCatalogId(id) {
  return String(id)
    .replace(/^character_/, "")
    .replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());
}

export function unique(values) {
  return [...new Set(values.filter((value) => value !== null && value !== undefined))];
}

export function rangeLabel(values, format = (value) => String(value)) {
  const cleanValues = unique(values).filter((value) => Number.isFinite(value));
  if (!cleanValues.length) return "未知";

  const min = Math.min(...cleanValues);
  const max = Math.max(...cleanValues);
  return min === max ? format(min) : `${format(min)}-${format(max)}`;
}

export function sourceLabel(sourcePackage) {
  return SOURCE_LABELS[sourcePackage] ?? sourcePackage ?? "未知来源";
}

export function boolStateLabel(values, yesLabel, noLabel, mixedLabel, unknownLabel = "未知") {
  const cleanValues = unique(values).filter((value) => typeof value === "boolean");
  if (!cleanValues.length) return unknownLabel;
  if (cleanValues.length > 1) return mixedLabel;
  return cleanValues[0] ? yesLabel : noLabel;
}

export function setLabelFromId(setId) {
  return WEAPON_SET_LABELS[String(setId).replace(/^set_/, "")] ?? setId ?? "未知套装";
}

export function statLabel(stat) {
  return STAT_LABELS[stat] ?? stat ?? "未知属性";
}

export function effectTextLabel(textKey) {
  if (!textKey || textKey === "[EMPTY]") return "";
  return EFFECT_TEXT_LABELS[textKey] ?? textKey;
}

export function signedNumber(value) {
  if (!Number.isFinite(value)) return "未知";
  return value > 0 ? `+${value}` : String(value);
}

