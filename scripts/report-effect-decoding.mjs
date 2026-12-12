import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { formatEffectDetail } from "../src/compendium/index.js";
import { atomicWriteFile, makeStagingDir, removeStaging } from "./atomic-write.mjs";
import {
  EXTRACTION_SCHEMA_VERSION,
  validateEffectDecoding,
} from "./validate-extraction.mjs";

const catalogPath = process.env.BROTATO_CATALOG_PATH || "data/official-catalog.json";
const outputPath = process.env.BROTATO_EFFECT_DECODING_OUTPUT || "data/official-effect-decoding.json";
const pendingDisplayPattern = /待解码|未知/;

function petHasStaticDamageParameters(effect) {
  const related = effect.relatedResources ?? {};
  return [
    [related.weapon_stats, related.weapon_stats?.cooldown],
    [related.ranged_weapon_stats, related.ranged_weapon_stats?.cooldown],
    [related.explosion_effect?.stats, related.explosion_effect?.stats?.cooldown],
    [related.landmine_effect_stat?.stats, related.landmine_effect_stat?.spawn_cooldown],
  ].some(([stats, cooldownFrames]) => stats?.damage > 0 && cooldownFrames > 0);
}

function groupValue(group, field, effect) {
  const value = group[field];
  return typeof value === "function" ? value(effect) : value;
}

const groups = [
  {
    id: "primal-conditional",
    status: "partial-static-decode",
    impactScope: "静态资源提供触发条件或分支参数。实际命中、触发频次和随机分支概率不折算为固定 DPS。",
    matches: (effect) => ["EFFECT_CARBON_BOW_RANDOM_SCALING", "EFFECT_BOOMERANG_RETURN",
      "EFFECT_WEAPON_DOUBLE_DAMAGE_IF_STAT", "EFFECT_SPAWN_TURRET_EVERY_KILLED_ENEMIES",
      "EFFECT_DEFLECT_PROJECTILES", "EFFECT_CRIT_ON_WHIP_TIP", "EFFECT_STICKY_GRENADE_EXPLODE",
      "EFFECT_CARBON_BOW_ENGINEERING", "effect_explode_on_evolved_death",
      "effect_spines_on_hit", "effect_turret_damage_taken", "effect_dart_trap"].includes(effect.textKey) ||
      (effect.key === "mutation_fruit_chance" && effect.textKey === "[EMPTY]"),
  },
  {
    id: "pet-static-parameters",
    status: (effect) =>
      petHasStaticDamageParameters(effect)
        ? "decoded-static-parameters"
        : "partial-static-decode",
    impactScope: "宠物单体/爆炸/燃烧/地雷的静态伤害、攻击间隔和官方缩放；未假设每局宠物数量、命中率或存活时间。",
    matches: (effect) => /^EFFECT_PET_/.test(effect.textKey ?? ""),
  },
  {
    id: "burning",
    status: "partial-static-decode",
    impactScope: "关联燃烧资源提供伤害、概率、持续时间、缩放与基础传播数。实际跳数、叠加和传播触发链待校验。",
    matches: (effect) => /burning_effect|item_exploding_and_burn_effect/.test(effect.scriptPath ?? "") ||
      ["FIRE_EXPLOSION", "EFFECT_FIRE_PUDDLE_ON_BURNING_DEATH", "effect_fire_trail", "EFFECT_BURNING", "EFFECT_FIRE_PUDDLE_ON_HIT"].includes(effect.textKey),
  },
  {
    id: "slow-zone",
    status: "pending-runtime-decode",
    impactScope: "减速区域的伤害覆盖和走位收益；区域幅度、持续时间、触发频率尚未由静态主资源证明。",
    matches: (effect) => /slow_in_zone_effect/.test(effect.scriptPath ?? ""),
  },
  {
    id: "extra-projectiles",
    status: (effect) => Number.isFinite(effect.value) && Number.isFinite(effect.relatedResources?.weapon_stats?.damage)
      && effect.relatedResources.weapon_stats.scalingStats?.length ? "decoded-static-parameters" : "partial-static-decode",
    impactScope: "数量、单发伤害与缩放来自关联资源。额外命中率和连续触发频率未计入固定 DPS。",
    matches: (effect) => /projectiles_on_hit_effect/.test(effect.scriptPath ?? ""),
  },
  {
    id: "charm",
    status: "partial-static-decode",
    impactScope: "魅惑概率和低生命阈值来自静态双值效果；持续时间仍需运行时脚本确认。",
    matches: (effect) => /null_charm_effect/.test(effect.scriptPath ?? ""),
  },
  {
    id: "high-low-health-threshold",
    status: "decoded-static-parameters",
    impactScope: "高/低生命目标条件伤害与生命阈值均来自静态双值效果；场景占比仍属于模型假设。",
    matches: (effect) =>
      ["bonus_damage_against_targets_above_hp", "bonus_damage_against_targets_below_hp"].includes(
        effect.key,
      ),
  },
  {
    id: "periodic-sub-effect",
    status: (effect) =>
      effect.subEffects?.length ? "decoded-static-parameters" : "pending-runtime-decode",
    impactScope: "周期性强化的触发计数和子效果来自静态 sub_effects 资源。",
    matches: (effect) =>
      /weapon_effect_with_sub_effect|effect_with_sub_effects/.test(effect.scriptPath ?? ""),
  },
  {
    id: "shop-lock",
    status: "decoded-static-parameters",
    impactScope: "角色的商店锁定限制由移除选项和禁用锁定两条记录相互印证。",
    matches: (effect) => effect.key === "lock" && effect.customKey === "remove_shop_items",
  },
  {
    id: "weapon-slow",
    status: (effect) => effect.effectParameters?.scalingStat ? "partial-static-decode" : "pending-runtime-decode",
    impactScope: "命中减速的缩放属性来自武器效果资源。减速幅度与持续时间待校验。",
    matches: (effect) => /weapon_slow_on_hit_effect/.test(effect.scriptPath ?? ""),
  },
  {
    id: "break-on-hit",
    status: (effect) => Number.isFinite(effect.value) && Number.isFinite(effect.effectParameters?.value2)
      ? "decoded-static-parameters" : "pending-runtime-decode",
    impactScope: "每次命中的破损概率和掉落材料来自双值资源与官方中文模板。未估计整波损耗或材料收益。",
    matches: (effect) => effect.key === "break_on_hit",
  },
  {
    id: "giant-belt",
    status: "decoded-static-parameters",
    impactScope: "Giant Belt 的普通目标、Boss 与精英当前生命伤害百分比来自静态双值效果和官方翻译模板。",
    matches: (effect) => effect.key === "giant_crit_damage",
  },
  {
    id: "structure-internal-parameters",
    status: "partial-static-decode",
    impactScope: "结构物攻速、投射物、冷却、可暴击和地雷生成；结构物实际覆盖、命中率与存活时间不作伪造。",
    matches: (effect) =>
      /structure_effect|turret_effect|builder_turret_effect/.test(effect.scriptPath ?? "") ||
      ["structure_attack_speed", "structures_can_crit", "projectiles"].includes(effect.key),
  },
  {
    id: "timed-temporary-stat",
    status: (effect) =>
      Number.isFinite(effect.effectParameters?.interval)
        ? "decoded-static-parameters"
        : "pending-runtime-decode",
    impactScope: "波次内临时属性的增量、间隔和受伤重置标记来自静态效果资源。",
    matches: (effect) => effect.customKey === "temp_stats_per_interval",
  },
  {
    id: "damage-taken-window",
    status: (effect) =>
      Number.isFinite(effect.effectParameters?.duration_secs)
        ? "decoded-static-parameters"
        : "pending-runtime-decode",
    impactScope: "目标额外承伤数值、持续时间、叠加层数和触发上限来自静态效果资源。",
    matches: (effect) => effect.customKey === "enemy_percent_damage_taken",
  },
  {
    id: "projectile-trigger",
    status: (effect) =>
      effect.relatedResources?.weapon_stats ? "decoded-static-parameters" : "pending-runtime-decode",
    impactScope: "异形眼球与死亡投射物的数量、间隔、伤害和属性缩放来自关联武器资源。",
    matches: (effect) => ["alien_eyes", "projectiles_on_death"].includes(effect.key),
  },
  {
    id: "conditional-static-effect",
    status: (effect) => {
      if (effect.key === "torture") return "decoded-static-parameters";
      if (effect.key === "explode_when_below_hp") {
        return Number.isFinite(effect.effectParameters?.hp_threshold) && effect.relatedResources?.stats
          ? "decoded-static-parameters"
          : "pending-runtime-decode";
      }
      return Number.isFinite(effect.effectParameters?.value2)
        ? "decoded-static-parameters"
        : "pending-runtime-decode";
    },
    impactScope: "生命条件、减速上限或固定恢复限制来自静态双值效果及官方翻译模板。",
    matches: (effect) =>
      ["hp_regen_bonus", "remove_speed", "explode_when_below_hp", "torture"].includes(effect.key),
  },
  {
    id: "burn-on-hit",
    status: (effect) =>
      effect.relatedResources?.burning_data ? "decoded-static-parameters" : "pending-runtime-decode",
    impactScope: "攻击燃烧概率、伤害、持续时间和元素缩放来自关联 burning_data 静态资源。",
    matches: (effect) => effect.key === "burn_chance",
  },
  {
    id: "global-static-modifier",
    status: "decoded-static-parameters",
    impactScope: "角色全局修正的 key/value 直接来自静态角色效果资源。",
    matches: (effect) =>
      ["weapons_price", "max_turret_count", "trees_start_wave", "map_size", "max_ranged_weapons"].includes(
        effect.key,
      ),
  },
];

export function reportEffectDecoding({ catalog, catalogPath: from } = {}) {
  const records = [];
  for (const catalogRecord of catalog.records ?? []) {
    for (const effect of catalogRecord.effects ?? []) {
      const displayText = formatEffectDetail(effect);
      const hasPendingDisplay = pendingDisplayPattern.test(displayText);
      const matchedGroup = groups.find(({ matches }) => matches(effect));
      if (!matchedGroup && !hasPendingDisplay) continue;
      const group = matchedGroup ?? {
        id: "unclassified-runtime-effect",
        status: "pending-runtime-decode",
        impactScope:
          "图鉴仍明确标注待解码的官方特殊效果；已记录静态入口，但具体运行时参数尚未可靠分类。",
      };
      records.push({
        group: group.id,
        status: groupValue(group, "status", effect),
        impactScope: groupValue(group, "impactScope", effect),
        kind: catalogRecord.kind,
        nameKey: catalogRecord.nameKey,
        recordId: catalogRecord.id,
        resourcePath: effect.path,
        effectKey: effect.key || effect.textKey || "unkeyed-effect",
        textKey: effect.textKey || null,
        scriptPath: effect.scriptPath || null,
        value: effect.value,
        chance: effect.chance,
        customKey: effect.customKey || null,
        customArgs: effect.customArgs,
        displayText,
        hasPendingDisplay,
        effectParameters: effect.effectParameters ?? {},
        relatedResources: effect.relatedResources ?? {},
        subEffects: effect.subEffects ?? [],
      });
    }
  }
  records.sort((left, right) =>
    `${left.group}:${left.kind}:${left.nameKey}:${left.resourcePath}`.localeCompare(
      `${right.group}:${right.kind}:${right.nameKey}:${right.resourcePath}`,
    ),
  );

  const summary = records.reduce(
    (result, record) => {
      result.total += 1;
      result.byGroup[record.group] = (result.byGroup[record.group] ?? 0) + 1;
      result.byStatus[record.status] = (result.byStatus[record.status] ?? 0) + 1;
      return result;
    },
    { total: 0, byGroup: {}, byStatus: {} },
  );

  const effects = {
    schemaVersion: EXTRACTION_SCHEMA_VERSION,
    generatedFrom: from,
    sourceMetadata: catalog.sourceMetadata ?? null,
    note:
      "这是官方静态效果解码边界清单。所有图鉴中仍显示待解码/未知的效果都必须进入清单；decoded-static-parameters 仅表示可用的主资源/SubResource 参数已读取，partial 或 pending 项不能直接当作精确 DPS。",
    summary,
    records,
  };

  return { effects, error: null };
}

function runCli() {
  const write = process.argv.includes("--write");

  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const result = reportEffectDecoding({ catalog, catalogPath });
  if (result.error) {
    console.error(`抽取失败：${result.error}`);
    process.exit(1);
  }

  if (!write) {
    console.log(JSON.stringify(result.effects.summary, null, 2));
    console.log("\nRun with --write to generate the effect decoding manifest.");
    return;
  }

  // 校验：recordId 必须能在 catalog 中找到
  const errors = validateEffectDecoding(result.effects, catalog);
  if (errors.length) {
    errors.forEach((error) => console.error(`校验失败：${error}`));
    process.exit(1);
  }

  const staging = makeStagingDir(dirname(outputPath), "effect-decoding");
  // process.exit() 不会执行 finally 块；注册 exit 兜底，保证任何退出路径都清理暂存目录。
  process.on("exit", () => {
    try {
      removeStaging(staging);
    } catch {
      // 忽略清理失败
    }
  });
  try {

    const stagedPath = join(staging, basename(outputPath));
    atomicWriteFile(stagedPath, `${JSON.stringify(result.effects, null, 2)}\n`);
    atomicWriteFile(outputPath, readFileSync(stagedPath));
  } finally {
    removeStaging(staging);
  }
  console.log(`Wrote ${result.effects.records.length} effect decoding records to ${outputPath}`);
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainModule) {
  try {
    runCli();
  } catch (error) {
    console.error(`Effect decoding report failed: ${error.message}`);
    process.exit(1);
  }
}
