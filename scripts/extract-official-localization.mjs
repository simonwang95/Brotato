import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import {
  getUncompressedOptimizedMessage,
  parseOptimizedTranslation,
} from "./optimized-translation.mjs";
import { buildSourceMetadata, hasBundledDlc } from "./extraction-metadata.mjs";
import { atomicWriteFile, makeStagingDir, removeStaging } from "./atomic-write.mjs";
import {
  EXTRACTION_SCHEMA_VERSION,
  validateLocalization,
} from "./validate-extraction.mjs";

const defaultInstallDir = join(
  homedir(),
  "Library/Application Support/Steam/steamapps/common/Brotato",
);

const installDir = process.env.BROTATO_INSTALL_DIR || defaultInstallDir;
const catalogPath = process.env.BROTATO_CATALOG_PATH || "data/official-catalog.json";
const outputPath = process.env.BROTATO_LOCALIZATION_OUTPUT || "data/official-localization.json";


const ENGLISH_NAME_OVERRIDES = {
  ITEM_ESTYS_COUCH: "Esty’s Couch",
  ITEM_GRINDS_MAGICAL_LEAF: "Grind’s Magical Leaf",
  ITEM_KRAKENS_EYE: "Kraken’s Eye",
  ITEM_RETROMATIONS_HOODIE: "Retromation’s Hoodie",
  ITEM_SIFDS_RELIC: "Sifd’s Relic",
  WEAPON_CAPTAINS_SWORD: "Captain’s Sword",
  WEAPON_DAGGER: "Thief Dagger",
  WEAPON_DEXTROYER: "Dextroyer",
};

const CHINESE_NAME_OVERRIDES = {
  ITEM_BABY_ELEPHANT: "象宝宝",
  ITEM_BABY_WITH_A_BEARD: "长胡子的婴儿",
  ITEM_ADRENALINE: "肾上腺素",
  ITEM_ALIEN_BABY: "幼年异形",
  ITEM_ALIEN_EYES: "异形眼球",
  ITEM_ALIEN_MAGIC: "外星魔法",
  ITEM_ALIEN_TONGUE: "异形之舌",
  ITEM_ALIEN_WORM: "异形虫",
  ITEM_BALL_AND_CHAIN: "链球",
  ITEM_BANDANA: "头巾",
  ITEM_BARNACLE: "藤壶",
  ITEM_BARRICADE: "路障",
  ITEM_BEAN_TEACHER: "豆老师",
  ITEM_BLAZEMANDER: "焰蜥蜴",
  ITEM_BLINDFOLD: "眼罩",
  ITEM_BLOOD_DONATION: "献血",
  ITEM_BOILING_WATER: "沸水",
  ITEM_BOT_O_MINE: "布雷机器人",
  ITEM_BROKEN_HOURGLASS: "破损沙漏",
  ITEM_BROKEN_MOUTH: "裂口",
  ITEM_BUILDER_TURRET: "建造者的炮塔",
  ITEM_BUTTERFLY: "蝴蝶",
  ITEM_CANDLE: "蜡烛",
  ITEM_CATLING_GUN: "猫特林机枪",
  ITEM_CELERY_TEA: "芹菜茶",
  ITEM_CHAMELEON: "变色龙",
  ITEM_CHARCOAL: "木炭",
  ITEM_COMMUNITY_SUPPORT: "社区支持",
  ITEM_COMPASS: "指南针",
  ITEM_CORRUPTED_SHARD: "被腐蚀的碎片",
  ITEM_CYBERBALL: "赛博球",
  ITEM_DANGEROUS_BUNNY: "危险的兔子",
  ITEM_DEFECTIVE_STEROIDS: "有缺陷的增强剂",
  ITEM_DECOMPOSING_FLESH: "腐肉",
  ITEM_ENERGY_BRACELET: "能量手环",
  ITEM_EVIL_HAT: "吞吞怪之帽",
  ITEM_EYES_SURGERY: "眼部手术",
  ITEM_FERTILIZER: "肥料",
  ITEM_EXPLOSIVE_SHELLS: "爆裂弹",
  ITEM_EXTRA_STOMACH: "另一个胃",
  ITEM_FEATHER: "羽毛",
  ITEM_FRIED_RICE: "炒饭",
  ITEM_FROZEN_HEART: "冰冻的心",
  ITEM_GENTLE_ALIEN: "外星绅士",
  ITEM_GHOST_OUTFIT: "幽灵服",
  ITEM_GLASS_CANNON: "玻璃大炮",
  ITEM_GLASSES: "眼镜",
  ITEM_GOLDFISH_USED: "休息的金鱼",
  ITEM_GRINDS_MAGICAL_LEAF: "Grind的魔法绿叶",
  ITEM_HEDGEHOG: "刺猬",
  ITEM_HOURGLASS: "沙漏",
  ITEM_HUNTING_TROPHY: "狩猎战利品",
  ITEM_IMPROVED_TOOLS: "改进工具",
  ITEM_INSANITY: "精神异常",
  ITEM_JELLYSHIELD: "水母盾",
  ITEM_JETPACK: "喷气背包",
  ITEM_LANDMINES: "地雷",
  ITEM_LANTERN: "灯笼",
  ITEM_LEATHER_VEST: "皮革背心",
  ITEM_LIGHTHOUSE: "灯塔",
  ITEM_LITTLE_MUSCLEY_DUDE: "肌肉小子",
  ITEM_LUCKY_CHARM: "护身符",
  ITEM_LUCKY_COIN: "幸运硬币",
  ITEM_LUMBERJACK_SHIRT: "伐木工人衬衫",
  ITEM_MASTERY: "精湛技艺",
  ITEM_METAL_DETECTOR: "金属探测器",
  ITEM_METAL_PLATE: "金属板",
  ITEM_MISSILE: "导弹",
  ITEM_MUSHROOM: "蘑菇",
  ITEM_MUTATION: "异变",
  ITEM_NIGHT_GOGGLES: "夜视镜",
  ITEM_PADDING: "护垫",
  ITEM_PEACOCK: "孔雀",
  ITEM_PEACEFUL_BEE: "和平蜜蜂",
  ITEM_PILE_OF_BOOKS: "一堆书",
  ITEM_PLASTIC_EXPLOSIVE: "塑性炸药",
  ITEM_POISONOUS_TONIC: "毒性补品",
  ITEM_POTION: "再生药水",
  ITEM_POWER_GENERATOR: "发电机",
  ITEM_PROPELLER_HAT: "螺旋桨帽",
  ITEM_RATZILLA: "鼠斯拉",
  ITEM_RECYCLING_MACHINE: "回收装置",
  ITEM_REINFORCED_STEEL: "强化钢",
  ITEM_RETROMATIONS_HOODIE: "Retromation的连帽衫",
  ITEM_RIP_AND_TEAR: "狂怒",
  ITEM_RIPOSTE: "反击",
  ITEM_ROBOT_ARM: "机械臂",
  ITEM_SALTWATER: "盐水",
  ITEM_SCARED_SAUSAGE: "害怕的香肠",
  ITEM_SEASHELL: "海贝壳",
  ITEM_SHADY_POTION: "阴影药水",
  ITEM_SIFDS_RELIC: "Sifd的圣物",
  ITEM_SILVER_BULLET: "银质子弹",
  ITEM_SNOWBALL: "雪球",
  ITEM_SUNGLASSES: "墨镜",
  ITEM_TARDIGRADE: "水熊虫",
  ITEM_TENTACLE: "触手",
  ITEM_TERRIFIED_ONION: "惊恐的洋葱",
  ITEM_TREASURE_MAP: "藏宝图",
  ITEM_TRIANGLE_OF_POWER: "三角之力",
  ITEM_TURRET_FLAME: "燃烧炮塔",
  ITEM_TURRET_HEALING: "医疗炮塔",
  ITEM_TURRET_LASER: "激光炮塔",
  ITEM_TURRET_ROCKET: "爆炸炮塔",
  ITEM_UGLY_TOOTH: "丑牙",
  ITEM_VIGILANTE_RING: "义警戒指",
  ITEM_WANDERING_BOT: "流浪机器人",
  ITEM_WARRIOR_HELMET: "士兵头盔",
  ITEM_WHEELBARROW: "独轮车",
  ITEM_WHETSTONE: "磨刀石",
  ITEM_WHISTLE: "哨子",
  ITEM_WILL_O_THE_WISP: "鬼火",
  ITEM_WINGS: "翅膀",
  WEAPON_BLUNDERBUSS: "喇叭枪",
  WEAPON_CHAIN_GUN: "链枪",
  WEAPON_DEXTROYER: "DEX终结者",
  WEAPON_DOUBLE_BARREL_SHOTGUN: "双管霰弹枪",
  WEAPON_FIGHTING_STICK: "短木棍",
  WEAPON_FIREBALL: "火球",
  WEAPON_FLAMETHROWER: "喷火器",
  WEAPON_FLAMING_BRASS_KNUCKLES: "烈焰黄铜指虎",
  WEAPON_GATLING_LASER: "加特林激光",
  WEAPON_GHOST_FLINT: "幽魂燧石",
  WEAPON_GHOST_SCEPTER: "幽魂节杖",
  WEAPON_GRENADE_LAUNCHER: "榴弹发射器",
  WEAPON_HARPOON_GUN: "鱼叉枪",
  WEAPON_HIKING_STICK: "登山杖",
  WEAPON_JOUSTING_LANCE: "长矛",
  WEAPON_LASER_GUN: "激光枪",
  WEAPON_MEDICAL_GUN: "医疗枪",
  WEAPON_NUCLEAR_LAUNCHER: "核弹发射器",
  WEAPON_OBLITERATOR: "毁灭者",
  WEAPON_PARTICLE_ACCELERATOR: "粒子加速器",
  WEAPON_PLASMA_SLEDGEHAMMER: "等离子大锤",
  WEAPON_POTATO_THROWER: "土豆发射器",
  WEAPON_SCISSORS: "剪刀",
  WEAPON_SCREWDRIVER: "螺丝刀",
  WEAPON_SLINGSHOT: "弹弓",
  WEAPON_THUNDER_SWORD: "雷剑",
  WEAPON_TRIDENT: "三叉戟",
};

function readPck(path) {
  const buffer = readFileSync(path);
  if (buffer.subarray(0, 4).toString("ascii") !== "GDPC") {
    throw new Error(`Unsupported PCK header: ${path}`);
  }

  const fileCount = buffer.readUInt32LE(84);
  let offset = 88;
  const files = [];

  for (let index = 0; index < fileCount; index += 1) {
    const pathLength = buffer.readUInt32LE(offset);
    offset += 4;
    const resourcePath = buffer
      .subarray(offset, offset + pathLength)
      .toString("utf8")
      .replace(/\0+$/, "");
    offset += pathLength;
    const dataOffset = Number(buffer.readBigUInt64LE(offset));
    offset += 8;
    const size = Number(buffer.readBigUInt64LE(offset));
    offset += 8;
    const md5 = buffer.subarray(offset, offset + 16).toString("hex");
    offset += 16;
    files.push({ path: resourcePath, dataOffset, size, md5 });
  }

  return { path, buffer, files };
}

function parseKeyedTranslation(pck, locale) {
  const entry = pck.files.find((file) =>
    file.path.endsWith(`translations.${locale}.translation`),
  );
  if (!entry) return null;

  return parseOptimizedTranslation(
    pck.buffer.subarray(entry.dataOffset, entry.dataOffset + entry.size),
  );
}

// 只读名称核对也支持 DLC 词条已并入主包的版本，不改变正式整套抽取的输入要求。
export function readChineseNameLookup(path) {
  const pck = readPck(path);
  const zh = parseKeyedTranslation(pck, "zh");
  if (!zh) throw new Error(`缺少简中翻译资源：${path}`);
  return (key) => getUncompressedOptimizedMessage(zh, key);
}

export function manualChineseName(key) {
  return CHINESE_NAME_OVERRIDES[key] ?? null;
}

function catalogKeys(catalog) {
  const seen = new Map();
  catalog.records
    .filter(
      (record) =>
        record.kind === "weapon" || record.kind === "item" || record.kind === "character",
    )
    .forEach((record) => {
      if (!seen.has(record.nameKey)) {
        seen.set(record.nameKey, {
          kind: record.kind,
          nameKey: record.nameKey,
          sourcePackages: new Set(),
        });
      }
      seen.get(record.nameKey).sourcePackages.add(record.sourcePackage);
    });

  return [...seen.values()].map((entry) => ({
    ...entry,
    sourcePackages: [...entry.sourcePackages],
  }));
}

function displayNameFromKey(nameKey) {
  if (ENGLISH_NAME_OVERRIDES[nameKey]) return ENGLISH_NAME_OVERRIDES[nameKey];

  const words = nameKey
    .replace(/^(ITEM|WEAPON)_/, "")
    .replace(/^CHARACTER_/, "")
    .toLowerCase()
    .split("_")
    .map((word) => {
      if (word === "smg") return "SMG";
      if (word === "dex") return "DEX";
      if (word === "o") return "O";
      return word.charAt(0).toUpperCase() + word.slice(1);
    });

  return words.join(" ");
}

export function extractLocalization({ installDir: dir, catalog, partial = false } = {}) {
  const inputs = [
    { id: "base", path: join(dir, "Brotato.app/Contents/Resources/Brotato.pck") },
    { id: "abyssalTerrors", path: join(dir, "BrotatoAbyssalTerrors.pck") },
  ];
  const loadedPackages = [];
  let bundled = false;
  for (const input of inputs) {
    if (!existsSync(input.path)) continue;
    const pkg = readPck(input.path);
    loadedPackages.push({ ...input, ...pkg });
    bundled = input.id === "base" && hasBundledDlc(new Set(pkg.files.map((file) => file.path)));
    if (bundled) break;
  }
  const missingPackages = bundled ? [] : inputs
    .filter((input) => !loadedPackages.some((pkg) => pkg.id === input.id))
    .map((input) => input.id);

  if (!loadedPackages.length) {
    return {
      localization: null,
      error: `No Brotato packages found under: ${dir}`,
      missingPackages,
    };
  }
  // 默认 base 与 DLC 包都必须存在：任一缺失时正式抽取失败
  if (!partial && missingPackages.length) {
    const missingInputs = inputs.filter((input) => missingPackages.includes(input.id));
    return {
      localization: null,
      error: `缺少必需的输入包：${missingInputs.map((input) => input.path).join("、")}（使用 --partial 可继续）`,
      missingPackages,
    };
  }

  const keyedTranslations = new Map(
    loadedPackages.map((sourcePackage) => [
      sourcePackage.id,
      {
        en: parseKeyedTranslation(sourcePackage, "en"),
        zh: parseKeyedTranslation(sourcePackage, "zh"),
      },
    ]),
  );
  const entries = {};

  catalogKeys(catalog).forEach((entry) => {
    const directName = (locale) => {
      for (const sourcePackage of entry.sourcePackages) {
        const translation = keyedTranslations.get(bundled ? "base" : sourcePackage)?.[locale];
        const value = getUncompressedOptimizedMessage(translation, entry.nameKey);
        if (value) return value;
      }
      return null;
    };
    const directEnName = directName("en");
    const directCnName = directName("zh");
    const enName = directEnName ?? displayNameFromKey(entry.nameKey);
    const manualCnName = manualChineseName(entry.nameKey);
    const cnName = directCnName ?? manualCnName ?? null;

    entries[entry.nameKey] = {
      kind: entry.kind,
      enName,
      cnName,
      source: directCnName
        ? "translation-key"
        : manualCnName
          ? "manual-override"
          : "missing",
      sourcePackages: entry.sourcePackages,
    };
  });

  const allEntries = Object.values(entries);
  const missingZh = allEntries
    .filter((entry) => !entry.cnName)
    .map((entry) => entry.nameKey);

  if (missingZh.length && !partial) {
    return {
      localization: null,
      error: `${missingZh.length} 条记录缺少关键翻译（简中名）：${missingZh.slice(0, 8).join(", ")}${missingZh.length > 8 ? "…" : ""}（使用 --partial 可继续）`,
      missingZh,
      missingPackages,
    };
  }

  const summary = {
    total: allEntries.length,
    localized: allEntries.filter((entry) => entry.cnName).length,
    missing: allEntries.filter((entry) => !entry.cnName).length,
    byKind: {
      weapon: {
        total: allEntries.filter((entry) => entry.kind === "weapon").length,
        localized: allEntries.filter((entry) => entry.kind === "weapon" && entry.cnName).length,
      },
      item: {
        total: allEntries.filter((entry) => entry.kind === "item").length,
        localized: allEntries.filter((entry) => entry.kind === "item" && entry.cnName).length,
      },
      character: {
        total: allEntries.filter((entry) => entry.kind === "character").length,
        localized: allEntries.filter((entry) => entry.kind === "character" && entry.cnName).length,
      },
    },
    bySource: allEntries.reduce((counts, entry) => {
      counts[entry.source] = (counts[entry.source] ?? 0) + 1;
      return counts;
    }, {}),
  };

  const localization = {
    schemaVersion: EXTRACTION_SCHEMA_VERSION,
    sourceMetadata: buildSourceMetadata(dir, loadedPackages),
    packages: loadedPackages.map((sourcePackage) => ({
      id: sourcePackage.id,
      file: basename(sourcePackage.path),
    })),
    summary,
    entries,
  };

  return { localization, error: null, missingZh, missingPackages };
}

function runCli() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const partial = args.includes("--partial");

  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const result = extractLocalization({ installDir, catalog, partial });
  if (result.error) {
    console.error(`抽取失败：${result.error}`);
    process.exit(1);
  }

  if (!write) {
    console.log(JSON.stringify(result.localization.summary, null, 2));
    console.log("\nRun with --write to generate data/official-localization.json");
    return;
  }

  // 校验：catalog 的每个 nameKey 都有本地化条目（--partial 时不强制简中名）
  const errors = validateLocalization(result.localization, catalog, {
    requireCn: !partial,
  });
  if (errors.length) {
    errors.forEach((error) => console.error(`校验失败：${error}`));
    process.exit(1);
  }

  const staging = makeStagingDir(dirname(outputPath), "localization");
  try {
    const stagedPath = join(staging, basename(outputPath));
    atomicWriteFile(stagedPath, `${JSON.stringify(result.localization, null, 2)}\n`);
    atomicWriteFile(outputPath, readFileSync(stagedPath));
  } finally {
    removeStaging(staging);
  }
  console.log(
    `Wrote ${result.localization.summary.localized}/${result.localization.summary.total} localized names to ${outputPath}`,
  );
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainModule) {
  try {
    runCli();
  } catch (error) {
    console.error(`Localization extraction failed: ${error.message}`);
    process.exit(1);
  }
}
