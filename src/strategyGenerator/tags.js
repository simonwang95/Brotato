// P2-5：strategyGenerator 按域拆分 —— 路线与分组标签（FOCUS_ROUTE_TAGS / GROUP_TAG_SETS / 分组匹配 / 手动路线标签）。

export const FOCUS_ROUTE_TAGS = new Set([
  "blade",
  "blunt",
  "engineering",
  "elemental",
  "ethereal",
  "explosive",
  "gun",
  "heavy",
  "medical",
  "medieval",
  "musical",
  "naval",
  "precise",
  "primitive",
  "support",
  "tool",
  "unarmed",
  "pet",
  "economy",
]);

export const GROUP_TAG_SETS = {
  ranged_damage: ["stat_ranged_damage"],
  melee_damage: ["stat_melee_damage"],
  lifesteal: ["stat_lifesteal"],
  hp_regeneration: ["stat_hp_regeneration"],
  elemental_damage: ["stat_elemental_damage"],
  speed: ["stat_speed"],
  armor: ["stat_armor"],
  dodge: ["stat_dodge"],
  engineering: ["stat_engineering"],
  harvesting: ["stat_harvesting"],
  consumable_heal: ["consumable"],
  melee_and_ranged_damage: ["stat_melee_damage", "stat_ranged_damage"],
  lifesteal_and_hp_regeneration: ["stat_lifesteal", "stat_hp_regeneration"],
};

// 单个禁用组标记对应的标签集合（组名/fixture 标记大小写混用，归一小写后查表；
// 未知组按 stat_<组名> 兜底，由 markerIsReal 拦截不在词汇中的无效组）。
export function groupTagSet(group) {
  const key = String(group).toLowerCase();
  const known = GROUP_TAG_SETS[key];
  if (known) return new Set(known);
  return new Set([`stat_${key}`]);
}

// 道具记录的标签集合是否与单个禁用组精确相等。
// 无标签的道具（部分 DLC）不属于任何组。
export function itemMatchesGroup(itemRecord, group) {
  const itemTags = new Set(itemRecord?.tags ?? []);
  if (!itemTags.size) return false;
  const groupTags = groupTagSet(group);
  if (itemTags.size !== groupTags.size) return false;
  for (const tag of itemTags) {
    if (!groupTags.has(tag)) return false;
  }
  return true;
}

// 道具记录是否属于角色的任一禁用组（标签集合精确相等）。
export function itemInBannedGroups(itemRecord, characterRecord) {
  return (characterRecord?.bannedItemGroups ?? []).some((group) =>
    itemMatchesGroup(itemRecord, group),
  );
}

export function manualRouteTags(manualEntries) {
  return [
    ...new Set(
      manualEntries.flatMap((entry) => [
        ...(entry.routeTags ?? []),
        ...((entry.weapon ?? entry.item)?.tags ?? []),
      ]),
    ),
  ];
}

