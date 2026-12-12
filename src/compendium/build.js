import { CHARACTER_GUIDES, ITEMS, WEAPONS } from "../strategyData/index.js";
import { CHARACTER_NAME_KEY_OVERRIDES, WEAPON_SET_LABELS, displayNameFromNameKey, getOfficialNameKey, setIdFromPath, toOfficialNameKey } from "../officialCatalog.js";
import { UNLOCK_CHARACTER_ID_ALIASES, boolStateLabel, camelIdFromCatalogId, rangeLabel, sourceLabel, unique } from "./labels.js";
import { formatCompactCooldown, formatCooldown, formatEffectDetail, formatPercent, formatScalingStats, formatTierSeries } from "./format.js";

export function buildEffectLines(records) {
  const lines = records.flatMap((record) =>
    (record.effects ?? []).flatMap((effect) => {
      const label = formatEffectDetail(effect);
      const route = record.evolutionRoute === "meca" ? "机械 " : record.evolutionRoute === "mutant" ? "异变 " : "";
      return label ? [`T${record.tier + 1} ${route}${label}`] : [];
    }),
  );
  return unique(lines);
}

export function buildWeaponAttributeLines(records) {
  const statRecords = records.filter((record) => record.stats);
  if (!statRecords.length) return buildEffectLines(records);

  const lines = [
    ["伤害", formatTierSeries(statRecords, (record) => record.stats.damage)],
    ["冷却", formatTierSeries(statRecords, (record) => record.stats.cooldown, formatCooldown)],
    [
      "暴击",
      formatTierSeries(
        statRecords,
        (record) => record.stats.crit_chance,
        (value, record) => `${formatPercent(value)} x${record.stats.crit_damage}`,
      ),
    ],
    ["范围", formatTierSeries(statRecords, (record) => record.stats.max_range)],
    ["击退", formatTierSeries(statRecords, (record) => record.stats.knockback)],
    [
      "缩放",
      formatTierSeries(statRecords, (record) => record.stats.scalingStats, formatScalingStats),
    ],
    ["投射物", formatTierSeries(statRecords, (record) => record.stats.nb_projectiles)],
    [
      "穿透",
      formatTierSeries(
        statRecords,
        (record) => record.stats.piercing,
        (value, record) =>
          `${value}，伤害保留 ${formatPercent(1 - (record.stats.piercing_dmg_reduction ?? 0))}`,
      ),
    ],
    [
      "弹射",
      formatTierSeries(
        statRecords,
        (record) => record.stats.bounce,
        (value, record) =>
          `${value}，伤害保留 ${formatPercent(1 - (record.stats.bounce_dmg_reduction ?? 0))}`,
      ),
    ],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}：${value}`);

  return [...lines, ...buildEffectLines(records)];
}

export function buildWeaponTierRows(records) {
  return records
    .filter((record) => record.stats)
    .sort((left, right) => left.tier - right.tier)
    .map((record) => {
      const { stats } = record;
      return {
        tier: `T${record.tier + 1}`,
        price: Number.isFinite(record.value) ? String(record.value) : "",
        damage: Number.isFinite(stats.damage) ? String(stats.damage) : "",
        cooldown: formatCompactCooldown(stats.cooldown),
        crit:
          Number.isFinite(stats.crit_chance) && Number.isFinite(stats.crit_damage)
            ? `${formatPercent(stats.crit_chance)} x${stats.crit_damage}`
            : "",
        range: Number.isFinite(stats.max_range) ? String(stats.max_range) : "",
        knockback: Number.isFinite(stats.knockback) ? String(stats.knockback) : "",
        scaling: formatScalingStats(stats.scalingStats),
        projectiles: Number.isFinite(stats.nb_projectiles) ? String(stats.nb_projectiles) : "",
        piercing: Number.isFinite(stats.piercing)
          ? `${stats.piercing} / ${formatPercent(1 - (stats.piercing_dmg_reduction ?? 0))}`
          : "",
        bounce: Number.isFinite(stats.bounce)
          ? `${stats.bounce} / ${formatPercent(1 - (stats.bounce_dmg_reduction ?? 0))}`
          : "",
      };
    });
}

export function buildItemAttributeLines(records) {
  if (records[0]?.id === "item_tumor" && !records[0].effects?.length) {
    return ["异变产物，效果取决于当局复制的属性，目录没有固定加成。"];
  }
  const lines = buildEffectLines(records);
  return lines.length ? lines : ["待从效果资源解析具体数值"];
}

export function characterNameKey(character) {
  return CHARACTER_NAME_KEY_OVERRIDES[character.id] ?? toOfficialNameKey("CHARACTER", character.name);
}

export function findCharacterRecord(catalog, character) {
  const nameKey = characterNameKey(character);
  return (catalog?.records ?? []).find(
    (record) => record.kind === "character" && record.nameKey === nameKey,
  );
}

export function buildUnlockRecordIndex(unlocks) {
  return new Map((unlocks?.records ?? []).map((record) => [record.characterId, record]));
}

export function unlockRecordForCharacterId(unlockRecords, characterId) {
  return unlockRecords.get(characterId) ?? unlockRecords.get(UNLOCK_CHARACTER_ID_ALIASES[characterId]);
}

export function buildUnlockEvidenceLines(record) {
  if (!record) return [];

  const staticFields = [
    `challenge=${record.challengeId}`,
    `descriptionKey=${record.descriptionKey}`,
    `value=${record.value}`,
    record.stat ? `stat=${record.stat}` : "",
    record.additionalArgs && record.additionalArgs !== "[  ]"
      ? `additionalArgs=${record.additionalArgs}`
      : "",
  ].filter(Boolean);

  if (record.extractionStatus === "verified-static-text") {
    return [
      record.zhDescription ? `官方静态条件：${record.zhDescription}` : "",
      staticFields.length ? `静态字段：${staticFields.join("，")}` : "",
    ].filter(Boolean);
  }

  return [
    record.pendingReason ?? "已定位静态 challenge，但精确条件文本仍待校验。",
    staticFields.length ? `静态字段：${staticFields.join("，")}` : "",
  ].filter(Boolean);
}

export function buildOfficialUnlockText(official, unlockRecord) {
  if (unlockRecord?.extractionStatus === "verified-static-text" && unlockRecord.zhDescription) {
    return `官方静态条件：${unlockRecord.zhDescription}`;
  }

  if (unlockRecord?.extractionStatus === "pending-text") {
    return "官方静态 challenge 已定位，具体条件文本待校验。";
  }

  if (official?.unlockedByDefault === true) return "官方目录显示默认解锁。";
  if (official?.unlockedByDefault === false) return "官方目录显示需解锁，具体条件待补。";
  return "官方目录解锁状态未知。";
}

export function buildCharacterTraitLines(record, lookup) {
  const lines = (record?.effects ?? []).map((effect) => formatEffectDetail(effect, lookup));
  return unique(lines.filter(Boolean));
}

export function splitChineseHint(cnHint) {
  const [cnName = "", ...rest] = String(cnHint).split("，");
  return {
    cnName,
    archetype: rest.join("，"),
  };
}

export function buildStrategyIndex(kind, entries) {
  return Object.values(entries).reduce((index, entry) => {
    index.set(getOfficialNameKey(kind, entry), entry);
    return index;
  }, new Map());
}

export function groupCatalogRecords(catalog, kind) {
  return (catalog?.records ?? [])
    .filter((record) => record.kind === kind)
    .reduce((groups, record) => {
      if (!groups.has(record.nameKey)) groups.set(record.nameKey, []);
      groups.get(record.nameKey).push(record);
      return groups;
    }, new Map());
}

export function summarizeCatalogRecordGroup(nameKey, records, localization, strategyEntry, setIndex) {
  const localized = localization?.entries?.[nameKey];
  const firstRecord = records[0];
  const sources = unique(records.map((record) => record.sourcePackage));
  const setIds = unique(records.flatMap((record) => record.setPaths ?? []).map(setIdFromPath));
  const effectPaths = unique(records.flatMap((record) => record.effectPaths ?? []));
  const cursedValues = unique(records.map((record) => record.isCursed));

  return {
    id: nameKey,
    nameKey,
    enName: localized?.enName ?? strategyEntry?.name ?? nameKey,
    cnName: localized?.cnName?.trim() || strategyEntry?.cnName || "待本地化",
    weaponRecords: records.filter((r) => r.kind === "weapon" && r.stats),
    localizationSource: localized?.source ?? "missing",
    iconResourcePath: firstRecord?.iconResourcePath ?? null,
    expectedImageAssetPath: firstRecord?.expectedImageAssetPath ?? null,
    imageAssetPath: firstRecord?.imageAssetPath ?? null,
    sourcePackages: sources,
    sourceLabel: sources.map(sourceLabel).join(" / "),
    tiers: unique(records.map((record) => record.tier)),
    tierLabel: rangeLabel(records.map((record) => record.tier), (tier) => `T${tier + 1}`),
    valueLabel: rangeLabel(records.map((record) => record.value), (value) => `${value}`),
    unlockLabel: boolStateLabel(
      records.map((record) => record.unlockedByDefault),
      "默认解锁",
      "需解锁",
      "解锁状态混合",
    ),
    lootLabel: boolStateLabel(
      records.map((record) => record.canBeLooted),
      "可掉落",
      "不进掉落池",
      "掉落状态混合",
      "掉落状态未知",
    ),
    setLabels: setIds.map((setId) => WEAPON_SET_LABELS[setId] ?? setId),
    setBonuses: setIds
      .map((setId) => {
        const set = setIndex?.get(setId);
        if (!set || !set.bonuses?.length) return null;
        return {
          setId,
          label: WEAPON_SET_LABELS[setId] ?? setId,
          bonuses: set.bonuses,
        };
      })
      .filter(Boolean),
    effectCount: effectPaths.length,
    recordCount: records.length,
    isCursedLabel: boolStateLabel(cursedValues, "可诅咒", "普通", "诅咒状态混合", "诅咒状态未知"),
    curseFactorLabel: rangeLabel(records.map((record) => record.curseFactor)),
    strategyEntry,
    strategyUnlock: strategyEntry?.unlock ?? "未在策略层维护具体条件",
    strategyStatNote: strategyEntry?.statNote ?? strategyEntry?.role ?? strategyEntry?.type ?? "",
    strategyType: strategyEntry?.type ?? strategyEntry?.role ?? "",
    strategyTags: strategyEntry?.tags ?? [],
    detailedAttributes:
      records[0]?.kind === "weapon"
        ? buildWeaponAttributeLines(records)
        : buildItemAttributeLines(records),
    weaponTierRows: records[0]?.kind === "weapon" ? buildWeaponTierRows(records) : [],
    tierEffectLines: records[0]?.kind === "weapon" ? buildEffectLines(records) : [],
  };
}

export function buildCharacterCompendium(catalog, localization, unlocks) {
  const unlockRecords = buildUnlockRecordIndex(unlocks);
  const byId = new Map((catalog?.records ?? []).map((r) => [r.id, r]));
  function lookup(id) {
    const record = byId.get(id);
    const key = record?.nameKey ?? id.toUpperCase();
    const name = localization?.entries?.[key]?.cnName?.trim() || displayNameFromNameKey(key);
    return record?.kind === "weapon" ? `${name} T${record.tier + 1}` : name;
  }
  const maintainedNameKeys = new Set(Object.values(CHARACTER_GUIDES).map(characterNameKey));
  const officialOnlyCharacters = (catalog?.records ?? [])
    .filter((record) => record.kind === "character" && !maintainedNameKeys.has(record.nameKey))
    .map((official) => {
      const id = camelIdFromCatalogId(official.id);
      const unlockRecord = unlockRecords.get(id);
      const localized = localization?.entries?.[official.nameKey];
      const name = localized?.enName ?? displayNameFromNameKey(official.nameKey);
      const unlockVerified = unlockRecord?.extractionStatus === "verified-static-text";

      return {
        id,
        name,
        nameKey: official.nameKey,
        cnName: localized?.cnName ?? "待本地化",
        archetype: "官方角色目录待补攻略",
        unlock: buildOfficialUnlockText(official, unlockRecord),
        unlockStatus: unlockVerified ? "已抽取静态条件" : "待补精确条件",
        unlockEvidenceStatus: unlockRecord?.extractionStatus ?? "missing",
        unlockEvidenceLines: buildUnlockEvidenceLines(unlockRecord),
        summary: "官方角色目录和中文名已抽取；策略路线与攻略模板仍待维护。",
        traits: buildCharacterTraitLines(official, lookup),
        officialFound: true,
        officialOnly: true,
        sourcePackages: [official.sourcePackage],
        sourceLabel: sourceLabel(official.sourcePackage),
        iconResourcePath: official.iconResourcePath ?? null,
        expectedImageAssetPath: official.expectedImageAssetPath ?? null,
        imageAssetPath: official.imageAssetPath ?? null,
      };
    });

  return [
    ...Object.values(CHARACTER_GUIDES).map((character) => {
      const { cnName, archetype } = splitChineseHint(character.cnHint);
      const unlockVerified = !/待校验|待补/.test(character.unlock);
      const official = findCharacterRecord(catalog, character);
      const traits = buildCharacterTraitLines(official, lookup);
      const unlockRecord = unlockRecordForCharacterId(unlockRecords, character.id);

      return {
        id: character.id,
        name: character.name,
        nameKey: characterNameKey(character),
        cnName: localization?.entries?.[characterNameKey(character)]?.cnName?.trim() || cnName,
        alias: cnName,
        archetype,
        unlock: character.unlock,
        unlockStatus: unlockVerified ? "已维护条件" : "待补精确条件",
        unlockEvidenceStatus: unlockRecord?.extractionStatus ?? "missing",
        unlockEvidenceLines: buildUnlockEvidenceLines(unlockRecord),
        summary: character.summary,
        traits,
        officialFound: Boolean(official),
        sourcePackages: official ? [official.sourcePackage] : [],
        sourceLabel: official ? sourceLabel(official.sourcePackage) : "未匹配官方角色资源",
        iconResourcePath: official?.iconResourcePath ?? null,
        expectedImageAssetPath: official?.expectedImageAssetPath ?? null,
        imageAssetPath: official?.imageAssetPath ?? null,
      };
    }),
    ...officialOnlyCharacters,
  ]
    .sort((left, right) => left.name.localeCompare(right.name, "en"));
}

export function buildCatalogCompendium(catalog, localization, kind, strategyEntries) {
  const groups = groupCatalogRecords(catalog, kind);
  const strategyIndex = buildStrategyIndex(kind, strategyEntries);
  const setIndex = new Map((catalog?.sets ?? []).map((set) => [set.setId, set]));

  return [...groups.entries()]
    .map(([nameKey, records]) =>
      summarizeCatalogRecordGroup(
        nameKey,
        records,
        localization,
        strategyIndex.get(nameKey),
        setIndex,
      ),
    )
    .sort((left, right) => {
      const sourceCompare = left.sourceLabel.localeCompare(right.sourceLabel, "zh-CN");
      if (sourceCompare !== 0) return sourceCompare;
      return left.cnName.localeCompare(right.cnName, "zh-CN");
    });
}

export function buildCompendium(catalog, localization, unlocks) {
  return {
    characters: buildCharacterCompendium(catalog, localization, unlocks),
    weapons: buildCatalogCompendium(catalog, localization, "weapon", WEAPONS),
    items: buildCatalogCompendium(catalog, localization, "item", ITEMS),
  };
}
