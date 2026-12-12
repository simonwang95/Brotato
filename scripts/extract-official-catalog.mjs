import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { TextDecoder } from "node:util";
import { pathToFileURL } from "node:url";
import { buildSourceMetadata, BUNDLED_SETS, hasBundledDlc } from "./extraction-metadata.mjs";
import { atomicWriteFile, makeStagingDir, removeStaging } from "./atomic-write.mjs";
import {
  EXTRACTION_SCHEMA_VERSION,
  readImageAllowlist,
  validateCatalog,
} from "./validate-extraction.mjs";

const defaultInstallDir = join(
  homedir(),
  "Library/Application Support/Steam/steamapps/common/Brotato",
);

const installDir = process.env.BROTATO_INSTALL_DIR || defaultInstallDir;
const outputPath = process.env.BROTATO_CATALOG_OUTPUT || "data/official-catalog.json";

function readPackage(path) {
  if (!existsSync(path)) return null;
  const bytes = readFileSync(path);
  const decoder = new TextDecoder("utf-8", { fatal: false });

  if (bytes.slice(0, 4).toString("ascii") !== "GDPC") {
    return { text: decoder.decode(bytes), resources: new Map() };
  }

  const fileCount = bytes.readUInt32LE(84);
  let position = 88;
  const resources = new Map();

  for (let index = 0; index < fileCount; index += 1) {
    const pathLength = bytes.readUInt32LE(position);
    position += 4;
    const resourcePath = bytes
      .slice(position, position + pathLength)
      .toString("utf8")
      .replace(/\0+$/, "");
    position += pathLength;

    const offset = Number(bytes.readBigUInt64LE(position));
    position += 8;
    const size = Number(bytes.readBigUInt64LE(position));
    position += 8;
    position += 16;

    if (resourcePath.endsWith(".tres") || resourcePath.endsWith(".tscn")) {
      resources.set(resourcePath, decoder.decode(bytes.slice(offset, offset + size)));
    }
  }

  return { text: "", resources };
}

function asBool(value) {
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

function getString(block, key) {
  const match = block.match(new RegExp(`(?:^|\\s)${key} = "([^"]*)"`));
  return match?.[1] ?? null;
}

function getNumber(block, key) {
  const match = block.match(new RegExp(`(?:^|\\s)${key} = (-?\\d+(?:\\.\\d+)?)`));
  return match ? Number(match[1]) : null;
}

function getBoolean(block, key) {
  const match = block.match(new RegExp(`(?:^|\\s)${key} = (true|false)`));
  return match ? asBool(match[1]) : null;
}

function getLineValue(block, key) {
  const match = block.match(new RegExp(`(?:^|\\s)${key} = (.+)$`, "m"));
  return match?.[1]?.trim() ?? null;
}

function getResourceRef(block, key) {
  const match = block.match(
    new RegExp(`(?:^|\\s)${key} = ExtResource\\(\\s*(\\d+)\\s*\\)`),
  );
  return match ? Number(match[1]) : null;
}

function getArrayRefs(block, key) {
  const match = block.match(new RegExp(`(?:^|\\s)${key} = \\[([^\\]]*)\\]`));
  if (!match) return [];
  return [...match[1].matchAll(/ExtResource\(\s*(\d+)\s*\)/g)].map((item) =>
    Number(item[1]),
  );
}

function getArrayStrings(block, key) {
  const match = block.match(new RegExp(`(?:^|\\s)${key} = \\[([^\\]]*)\\]`));
  if (!match) return [];
  return [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
}

function collectExtResources(block) {
  return Object.fromEntries(
    [...block.matchAll(/\[ext_resource path="([^"]+)" type="([^"]+)" id=(\d+)\]/g)].map(
      ([, path, type, id]) => [Number(id), { path, type }],
    ),
  );
}

function parseScalingStats(block) {
  const raw = getLineValue(block, "scaling_stats");
  if (!raw) return [];

  return [...raw.matchAll(/\[\s*"([^"]+)"\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/g)].map(
    ([, stat, value]) => ({
      stat,
      value: Number(value),
    }),
  );
}

function parseNumberFields(block, keys) {
  return Object.fromEntries(
    keys.map((key) => [key, getNumber(block, key)]).filter(([, value]) => value !== null),
  );
}

function parseWeaponStats(path, block) {
  if (!path || !block) return null;
  const extResources = collectExtResources(block);
  const scriptRef = getResourceRef(block, "script");

  return {
    path,
    scriptPath: extResources[scriptRef]?.path ?? null,
    ...parseNumberFields(block, [
      "damage",
      "cooldown",
      "accuracy",
      "crit_chance",
      "crit_damage",
      "min_range",
      "max_range",
      "knockback",
      "knockback_piercing",
      "effect_scale",
      "lifesteal",
      "recoil",
      "recoil_duration",
      "speed_percent_modifier",
      "nb_projectiles",
      "projectile_spread",
      "piercing",
      "piercing_dmg_reduction",
      "bounce",
      "bounce_dmg_reduction",
      "projectile_speed",
      "attack_type",
    ]),
    scalingStats: parseScalingStats(block),
  };
}

const RELATED_RESOURCE_KEYS = [
  "weapon_stats",
  "ranged_weapon_stats",
  "burning_data",
  "explosion_effect",
  "landmine_effect_stat",
  "structure_effect",
  "stats",
];

const RELATED_NUMBER_FIELDS = [
  "nb_darts",
  "radius",
  "damage_multiplier",
  "bonus_damage_per_fruit",
  "fuse_duration",
  "puddle_lifetime",
  "value2",
  "interval",
  "duration_secs",
  "max_stacks",
  "max_procs",
  "hp_threshold",
  "cooldown",
  "damage",
  "crit_chance",
  "crit_damage",
  "min_range",
  "max_range",
  "knockback",
  "piercing",
  "piercing_dmg_reduction",
  "bounce",
  "bounce_dmg_reduction",
  "nb_projectiles",
  "chance",
  "duration",
  "spread",
  "attack_cd",
  "spawn_cooldown",
  "base_smoke_amount",
  "scale",
  "boost_zone_scale",
  "double_chance",
  "health_boost",
  "revive_duration",
];

const RELATED_BOOLEAN_FIELDS = ["reset_on_hit"];

function parseBooleanFields(block, keys) {
  return Object.fromEntries(
    keys.map((key) => [key, getBoolean(block, key)]).filter(([, value]) => value !== null),
  );
}

function parseRelatedResource(path, block, resources, seen = new Set()) {
  if (!path || !block || seen.has(path)) return null;
  const nextSeen = new Set(seen).add(path);
  const extResources = collectExtResources(block);
  const resourceBlock = block.match(/\[resource\]\s*([\s\S]*)$/)?.[1] ?? block;
  const scriptRef = getResourceRef(resourceBlock, "script");
  const result = {
    path,
    scriptPath: extResources[scriptRef]?.path ?? null,
    ...parseNumberFields(resourceBlock, RELATED_NUMBER_FIELDS),
    ...parseBooleanFields(resourceBlock, RELATED_BOOLEAN_FIELDS),
    scalingStats: parseScalingStats(resourceBlock),
  };

  RELATED_RESOURCE_KEYS.forEach((key) => {
    const refPath = extResources[getResourceRef(resourceBlock, key)]?.path;
    const refBlock = refPath ? resources.get(refPath) : null;
    if (!refPath || !refBlock) return;
    const nested = parseRelatedResource(refPath, refBlock, resources, nextSeen);
    if (nested) result[key] = nested;
  });

  if (getString(resourceBlock, "text_key") === "effect_turret_damage_taken") {
    const hit = getArrayRefs(resourceBlock, "effects")
      .map((id) => resources.get(extResources[id]?.path))
      .find((entry) => entry && getString(entry, "custom_key") === "enemy_percent_damage_taken");
    if (hit) result.onHit = parseNumberFields(hit, ["value", "duration_secs", "max_stacks"]);
  }

  Object.keys(result).forEach((key) => {
    if (result[key] === null || (Array.isArray(result[key]) && !result[key].length)) {
      delete result[key];
    }
  });
  return result;
}

function parseEffectDetail(path, block, resources, seen = new Set()) {
  if (!path || !block || seen.has(path)) return null;
  const nextSeen = new Set(seen).add(path);
  const extResources = collectExtResources(block);
  const resourceBlock = block.match(/\[resource\]\s*([\s\S]*)$/)?.[1] ?? block;
  const scriptRef = getResourceRef(resourceBlock, "script");
  const stat = getString(resourceBlock, "stat");
  const statNb = getNumber(resourceBlock, "stat_nb");

  const effect = {
    path,
    scriptPath: extResources[scriptRef]?.path ?? null,
    key: getString(resourceBlock, "key"),
    textKey: getString(resourceBlock, "text_key"),
    value: getNumber(resourceBlock, "value"),
    customKey: getString(resourceBlock, "custom_key"),
    storageMethod: getNumber(resourceBlock, "storage_method"),
    effectSign: getNumber(resourceBlock, "effect_sign"),
    chance: getNumber(resourceBlock, "chance"),
    trackingText: getString(resourceBlock, "tracking_text"),
    customArgs: getLineValue(resourceBlock, "custom_args"),
    setId: getString(resourceBlock, "set_id"),
    statDisplayedName: getString(resourceBlock, "stat_displayed_name"),
    statName: getString(resourceBlock, "stat_name"),
    statDisplayed: getString(resourceBlock, "stat_displayed"),
    statsModified: getArrayStrings(resourceBlock, "stats_modified"),
    nbStatScaled: getNumber(resourceBlock, "nb_stat_scaled"),
    statScaled: getString(resourceBlock, "stat_scaled"),
    ...(stat ? { stat } : {}),
    ...(Number.isFinite(statNb) ? { statNb } : {}),
    permStatsOnly: getBoolean(resourceBlock, "perm_stats_only"),
  };

  const scalingStat = getString(resourceBlock, "scaling_stat");
  const toStat = getString(resourceBlock, "to_stat");
  const effectParameters = {
    ...(scalingStat ? { scalingStat } : {}),
    ...(toStat ? { toStat } : {}),
    ...parseNumberFields(resourceBlock, [...RELATED_NUMBER_FIELDS, "pct_converted", "to_value"]),
    ...parseBooleanFields(resourceBlock, RELATED_BOOLEAN_FIELDS),
  };
  if (Object.keys(effectParameters).length) effect.effectParameters = effectParameters;

  const relatedResources = {};
  RELATED_RESOURCE_KEYS.forEach((key) => {
    const resourcePath = extResources[getResourceRef(resourceBlock, key)]?.path;
    const relatedBlock = resourcePath ? resources.get(resourcePath) : null;
    const related = resourcePath && relatedBlock
      ? parseRelatedResource(resourcePath, relatedBlock, resources)
      : null;
    if (related) relatedResources[key] = related;
  });
  if (Object.keys(relatedResources).length) effect.relatedResources = relatedResources;

  const subEffects = getArrayRefs(resourceBlock, effect.textKey === "effect_turret_damage_taken" ? "effects" : "sub_effects")
    .map((ref) => extResources[ref]?.path)
    .filter(Boolean)
    .map((subEffectPath) =>
      parseEffectDetail(subEffectPath, resources.get(subEffectPath), resources, nextSeen),
    )
    .filter(Boolean);
  if (subEffects.length) effect.subEffects = subEffects;

  return effect;
}

// 套装（set）数据：每个 *_set_data.tres 描述一个武器类别（如 ethereal/幽魂），
// 其 set_bonuses 是按「持有同套装武器数量」(2..6) 索引的加成数组，每个档位含 1-3 个
// 属性效果（key + value）。这些效果文件与武器效果共用 effect.gd 结构。
function parseSetBonusEffects(block, resources) {
  const extResources = collectExtResources(block);
  const bonusesLine = block
    .split("\n")
    .find((line) => line.trim().startsWith("set_bonuses"));
  if (!bonusesLine) return [];
  const inner = bonusesLine.slice(
    bonusesLine.indexOf("[") + 1,
    bonusesLine.lastIndexOf("]"),
  );
  const bonuses = [];
  for (const tierMatch of inner.matchAll(/\[([^\]]*)\]/g)) {
    const refs = [...tierMatch[1].matchAll(/ExtResource\(\s*(\d+)\s*\)/g)].map(
      (item) => Number(item[1]),
    );
    const effects = refs
      .map((ref) => extResources[ref]?.path)
      .filter(Boolean)
      .map((path) => {
        const effectBlock = resources.get(path);
        if (!effectBlock) return null;
        const resourceBlock =
          effectBlock.match(/\[resource\]\s*([\s\S]*)$/)?.[1] ?? effectBlock;
        const key = getString(resourceBlock, "key");
        const value = getNumber(resourceBlock, "value");
        if (!key && value === null) return null;
        return {
          key,
          value,
          effectSign: getNumber(resourceBlock, "effect_sign"),
        };
      })
      .filter(Boolean);
    bonuses.push({ count: bonuses.length + 2, effects });
  }
  return bonuses;
}

function parseSets(pkg, sourcePackage) {
  const sets = [];
  if (!pkg.resources.size) return sets;
  pkg.resources.forEach((block, path) => {
    if (!/set_data\.tres$/.test(path)) return;
    const myId = getString(block, "my_id");
    if (!myId) return;
    const setIdMatch = path.match(/\/sets\/([^/]+)\//);
    sets.push({
      id: myId,
      setId: setIdMatch?.[1] ?? myId.replace(/^set_/, ""),
      nameKey: getString(block, "name"),
      sourcePackage,
      setPath: path,
      bonuses: parseSetBonusEffects(block, pkg.resources),
    });
  });
  return sets.sort((a, b) => a.setId.localeCompare(b.setId));
}

function normalizeRecord(kind, block, sourcePackage, resources = new Map()) {
  const extResources = collectExtResources(block);
  const iconRef = getResourceRef(block, "icon");
  const setRefs = getArrayRefs(block, "sets");
  const effectRefs = getArrayRefs(block, "effects");
  const startingWeaponRefs = getArrayRefs(block, "starting_weapons");
  const startingItemRefs = getArrayRefs(block, "starting_items");
  const effectPaths = effectRefs.map((id) => extResources[id]?.path).filter(Boolean);

  const record = {
    id: getString(block, "my_id"),
    kind,
    sourcePackage,
    nameKey: getString(block, "name"),
    iconResourcePath: extResources[iconRef]?.path ?? null,
    expectedImageAssetPath: getString(block, "my_id")
      ? `data/assets/${kind}s/${getString(block, "my_id")}.webp`
      : null,
    tier: getNumber(block, "tier"),
    value: getNumber(block, "value"),
    unlockedByDefault: getBoolean(block, "unlocked_by_default"),
    canBeLooted: getBoolean(block, "can_be_looted"),
    isCursed: getBoolean(block, "is_cursed"),
    curseFactor: getNumber(block, "curse_factor"),
    setPaths: setRefs.map((id) => extResources[id]?.path).filter(Boolean),
    effectPaths,
    effects: effectPaths
      .map((effectPath) => parseEffectDetail(effectPath, resources.get(effectPath), resources))
      .filter(Boolean),
  };

  if (kind === "item") {
    // 道具 tags（游戏商店按「标签集合精确相等」过滤角色禁用组，见
    // groupTagSet / itemInBannedGroups）：如 ["stat_lifesteal"]、["consumable"]。
    record.tags = getArrayStrings(block, "tags");
  } else if (kind === "weapon") {
    const statsRef = getResourceRef(block, "stats");
    const statsPath = extResources[statsRef]?.path ?? null;
    record.weaponId = getString(block, "weapon_id");
    record.weaponType = getNumber(block, "type");
    record.upgradesInto = getString(block, "upgrades_into");
    record.statsPath = statsPath;
    record.stats = parseWeaponStats(statsPath, resources.get(statsPath));
  } else if (kind === "character") {
    record.maxNb = getNumber(block, "max_nb");
    record.wantedTags = getArrayStrings(block, "wanted_tags");
    record.bannedItemGroups = getArrayStrings(block, "banned_item_groups");
    record.bannedItems = getArrayStrings(block, "banned_items");
    record.bannedUpgrades = getArrayStrings(block, "banned_upgrades");
    record.startingWeaponPaths = startingWeaponRefs
      .map((id) => extResources[id]?.path)
      .filter(Boolean);
    record.startingItemPaths = startingItemRefs.map((id) => extResources[id]?.path).filter(Boolean);
  }

  return record;
}

// 按道具集的实际成员归类，不能靠目录前缀判断（DLC 2 与本体共用目录）。
function bundledSources(resources) {
  const sources = new Map();
  for (const [source, path] of Object.entries(BUNDLED_SETS)) {
    const before = sources.size;
    const block = resources.get(path);
    const refs = collectExtResources(block);
    for (const key of ["items", "characters", "weapons", "mutant_items", "meca_items", "evolution_items"]) {
      for (const id of getArrayRefs(block, key)) {
        const member = refs[id]?.path;
        if (!member || !resources.has(member)) throw new Error(`道具集 ${path} 缺少资源 ${member ?? id}`);
        if (sources.has(member)) throw new Error(`道具集重复收录资源 ${member}`);
        sources.set(member, { source, group: key });
      }
    }
    if (sources.size === before) throw new Error(`道具集无可用资源 ${path}`);
  }
  return sources;
}

function parsePackage(pkg, packageId, bundled) {
  const records = [];
  const sources = bundled ? bundledSources(pkg.resources) : new Map();
  const resourceBlocks = pkg.resources.size
    ? pkg.resources
    : pkg.text.split("[gd_resource").map((partialBlock) => `[gd_resource${partialBlock}`);

  resourceBlocks.forEach((block, path) => {
    const membership = sources.get(path);
    const sourcePackage = membership?.source ?? packageId;
    const itemId = getString(block, "my_id");
    if (!itemId) return;

    if (itemId.startsWith("item_")) {
      const item = normalizeRecord("item", block, sourcePackage, pkg.resources);
      if (["mutant_items", "meca_items"].includes(membership?.group)) {
        item.evolutionRoute = membership.group === "mutant_items" ? "mutant" : "meca";
      }
      const requiredStat = getString(block, "required_dlc_stat");
      if (requiredStat) item.requiredDlcStat = requiredStat;
      records.push(item);
    } else if (itemId.startsWith("weapon_")) {
      records.push(normalizeRecord("weapon", block, sourcePackage, pkg.resources));
    } else if (itemId.startsWith("character_")) {
      records.push(normalizeRecord("character", block, sourcePackage, pkg.resources));
    }
  });

  return records;
}

function summarize(records) {
  const byKind = records.reduce((summary, record) => {
    summary[record.kind] = (summary[record.kind] ?? 0) + 1;
    return summary;
  }, {});
  const byPackage = records.reduce((summary, record) => {
    summary[record.sourcePackage] = (summary[record.sourcePackage] ?? 0) + 1;
    return summary;
  }, {});

  return {
    total: records.length,
    byKind,
    byPackage,
  };
}

export function extractCatalog({ installDir: dir, partial = false } = {}) {
  const inputs = [
    { id: "base", path: join(dir, "Brotato.app/Contents/Resources/Brotato.pck") },
    { id: "abyssalTerrors", path: join(dir, "BrotatoAbyssalTerrors.pck") },
  ];
  const loadedPackages = [];
  const missingPackages = [];
  const records = [];
  const sets = [];

  let bundled = false;
  inputs.forEach((input) => {
    if (bundled) return;
    const pkg = readPackage(input.path);
    if (!pkg) {
      missingPackages.push(input.id);
      return;
    }
    loadedPackages.push(input);
    bundled = input.id === "base" && hasBundledDlc(pkg.resources);
    records.push(...parsePackage(pkg, input.id, bundled));
    sets.push(...parseSets(pkg, input.id));
  });

  if (!loadedPackages.length) {
    return {
      catalog: null,
      error: `No Brotato packages found under: ${dir}`,
      missingPackages,
      loadedPackages,
    };
  }
  // 默认 base 与 DLC 包都必须存在：任一缺失时正式抽取失败
  if (!partial && missingPackages.length) {
    const missingInputs = inputs.filter((input) => missingPackages.includes(input.id));
    return {
      catalog: null,
      error: `缺少必需的输入包：${missingInputs.map((input) => input.path).join("、")}（使用 --partial 可仅用可用包抽取）`,
      missingPackages,
      loadedPackages,
    };
  }

  records.sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
  sets.sort((a, b) => a.setId.localeCompare(b.setId));

  const catalog = {
    schemaVersion: EXTRACTION_SCHEMA_VERSION,
    sourceMetadata: buildSourceMetadata(dir, loadedPackages),
    packages: loadedPackages.map((sourcePackage) => ({
      id: sourcePackage.id,
      file: basename(sourcePackage.path),
    })),
    summary: { ...summarize(records), sets: sets.length },
    records,
    sets,
  };
  return { catalog, error: null, missingPackages, loadedPackages };
}

function runCli() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const partial = args.includes("--partial");

  const result = extractCatalog({ installDir, partial });
  if (result.error) {
    console.error(`抽取失败：${result.error}`);
    process.exit(1);
  }

  if (!write) {
    console.log(JSON.stringify(result.catalog.summary, null, 2));
    console.log("\nSample records:");
    result.catalog.records.slice(0, 12).forEach((record) => {
      console.log(
        `- ${record.kind} ${record.id} ${record.nameKey} tier=${record.tier} value=${record.value} source=${record.sourcePackage}`,
      );
    });
    console.log("\nSample sets:");
    result.catalog.sets.slice(0, 6).forEach((set) => {
      console.log(
        `- set ${set.setId} ${set.nameKey} tiers=${set.bonuses.length} source=${set.sourcePackage}`,
      );
    });
    console.log("\nRun with --write to generate data/official-catalog.json");
    return;
  }

  // 暂存 → 校验 → 原子替换
  const dataDir = dirname(outputPath);
  const staging = makeStagingDir(dataDir, "catalog");
  const stagedPath = join(staging, basename(outputPath));
  // process.exit() 不会执行 finally 块；注册 exit 兜底，保证任何退出路径都清理暂存目录。
  process.on("exit", () => {
    try {
      removeStaging(staging);
    } catch {
      // 忽略清理失败
    }
  });
  try {

    atomicWriteFile(stagedPath, `${JSON.stringify(result.catalog, null, 2)}\n`);
    const allowlist = readImageAllowlist(join(dataDir, "image-missing-allowlist.json"));
    const errors = validateCatalog(result.catalog, { allowlist: allowlist.allowlist });
    if (errors.length) {
      errors.forEach((error) => console.error(`校验失败：${error}`));
      process.exit(1);
    }
    atomicWriteFile(outputPath, readFileSync(stagedPath));
  } finally {
    removeStaging(staging);
  }
  console.log(
    `Wrote ${result.catalog.records.length} records and ${result.catalog.sets.length} sets to ${outputPath}`,
  );
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainModule) {
  try {
    runCli();
  } catch (error) {
    console.error(`Catalog extraction failed: ${error.message}`);
    process.exit(1);
  }
}
