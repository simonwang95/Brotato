export function toOfficialNameKey(prefix, name) {
  return `${prefix}_${name
    .replace(/’/g, "")
    .replace(/'/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase()}`;
}

function unique(values) {
  return [...new Set(values.filter((value) => value !== null && value !== undefined))];
}

function rangeLabel(values, format = (value) => String(value)) {
  const cleanValues = unique(values).filter((value) => Number.isFinite(value));
  if (!cleanValues.length) return "未知";

  const min = Math.min(...cleanValues);
  const max = Math.max(...cleanValues);
  return min === max ? format(min) : `${format(min)}-${format(max)}`;
}

function sourceLabel(sourcePackage) {
  if (sourcePackage === "base") return "原版";
  if (sourcePackage === "abyssalTerrors") return "深海魔怪";
  if (sourcePackage === "primalDread") return "Primal Dread";
  return sourcePackage;
}

export function getOfficialNameKey(kind, entry) {
  const prefix = kind === "weapon" ? "WEAPON" : "ITEM";
  return entry.officialNameKey ?? toOfficialNameKey(prefix, entry.name);
}

// 在角色限制生效后建立局部索引，保证不同角色、阶级和新数据集之间不会复用旧记录。
export function indexCatalog(catalog, records) {
  const byKind = new Map();
  for (const record of records) {
    if (!byKind.has(record.kind)) byKind.set(record.kind, new Map());
    const byName = byKind.get(record.kind);
    if (!byName.has(record.nameKey)) byName.set(record.nameKey, []);
    byName.get(record.nameKey).push(record);
  }
  return { ...catalog, records, byKind };
}

export function findOfficialRecords(catalog, kind, entry) {
  if (!catalog?.records) return [];

  const nameKey = getOfficialNameKey(kind, entry);
  if (catalog.byKind instanceof Map) return catalog.byKind.get(kind)?.get(nameKey) ?? [];
  return catalog.records.filter((record) => record.kind === kind && record.nameKey === nameKey);
}

export function summarizeOfficialRecords(catalog, kind, entry) {
  const nameKey = getOfficialNameKey(kind, entry);
  const records = findOfficialRecords(catalog, kind, entry);
  if (!records.length) {
    return {
      nameKey,
      found: false,
      records: [],
      display: "官方目录未匹配",
    };
  }

  const sources = unique(records.map((record) => record.sourcePackage));
  const unlockedValues = unique(records.map((record) => record.unlockedByDefault));
  const lootValues = unique(records.map((record) => record.canBeLooted));
  const tierLabel = rangeLabel(records.map((record) => record.tier), (tier) => `T${tier + 1}`);
  const valueLabel = rangeLabel(records.map((record) => record.value));

  const unlockedLabel =
    unlockedValues.length === 1
      ? unlockedValues[0]
        ? "默认解锁"
        : "需解锁"
      : "解锁状态混合";
  const lootLabel =
    lootValues.length === 1 ? (lootValues[0] ? "可掉落" : "不进掉落池") : "掉落状态混合";

  return {
    nameKey,
    found: true,
    records,
    sources,
    sourceLabel: sources.map(sourceLabel).join(" / "),
    tierLabel,
    valueLabel,
    unlockedLabel,
    lootLabel,
    display: `${sources.map(sourceLabel).join(" / ")}，${tierLabel}，价格 ${valueLabel}，${unlockedLabel}，${lootLabel}`,
  };
}

// ---------------------------------------------------------------------------
// P2-5：共享注册表单一来源 —— 原 strategyGenerator / compendium / 校验脚本
// 各自维护的重复映射与解析函数，统一收敛到这里。
// ---------------------------------------------------------------------------

// 武器套装标签（统一命名：刀刃 / 火焰 / 辅助）。
export const WEAPON_SET_LABELS = {
  blade: "刀刃",
  blunt: "钝器",
  ethereal: "幽魂",
  explosive: "爆炸",
  fire: "火焰",
  gun: "枪械",
  heavy: "重型",
  legendary: "传奇",
  medical: "医疗",
  medieval: "中世纪",
  musical: "乐器",
  naval: "海军",
  precise: "精准",
  primitive: "原始",
  support: "辅助",
  tool: "工具",
  unarmed: "徒手",
};

// 角色 id -> 官方 nameKey 覆盖（oneArmed 的官方键是 CHARACTER_ONE_ARM）。
export const CHARACTER_NAME_KEY_OVERRIDES = {
  oneArmed: "CHARACTER_ONE_ARM",
};

// nameKey -> 展示名：去掉 WEAPON_/ITEM_/CHARACTER_ 前缀，SMG/DEX 保留缩写。
export function displayNameFromNameKey(nameKey) {
  return String(nameKey)
    .replace(/^(WEAPON|ITEM|CHARACTER)_/, "")
    .toLowerCase()
    .split("_")
    .map((word) => {
      if (word === "smg") return "SMG";
      if (word === "dex") return "DEX";
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

// 套装资源路径 -> 套装 id：优先锚定 <id>_set_data.tres 结尾，
// 回退到任意 /sets/<id>/ 段（两种历史实现都兼容）。
export function setIdFromPath(path) {
  if (typeof path !== "string" || !path) return null;
  return (
    path.match(/sets\/([^/]+)\/\1_set_data\.tres$/)?.[1] ??
    path.match(/sets\/([^/]+)\//)?.[1] ??
    null
  );
}

// 标签归一化（小写比较用）。
export function normalizeTag(tag) {
  return String(tag).toLowerCase();
}
