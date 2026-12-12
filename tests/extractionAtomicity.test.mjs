// P2-4：抽取原子性与失败语义的 fixture 测试。
// 用构造的 GDPC .pck + PHashTranslation 二进制作为假安装包，
// 验证「故意缺少输入包 / 图片 / 关键翻译时正式抽取失败且不改动现有稳定数据」，
// 以及「完整抽取一次性生成互相一致的目录、本地化、解锁、图片和复杂效果清单」。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  godotOptimizedHash,
  parseOptimizedTranslation,
  getUncompressedOptimizedMessage,
} from "../scripts/optimized-translation.mjs";

const PROJECT_ROOT = resolve(import.meta.dirname, "..");
const SCRIPTS = join(PROJECT_ROOT, "scripts");

// ===== 低层构造助手 =====
function u32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value >>> 0, 0);
  return buf;
}
function u64(value) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(value), 0);
  return buf;
}

// ===== fixture 构造器 =====

// GDPC .pck：84 字节头 + fileCount u32le @84；
// 条目 @88+：pathLength u32le、path utf8(NUL 填充)、offset u64le、size u64le、md5 16 字节。
function buildPck(files) {
  const header = Buffer.alloc(84);
  header.write("GDPC", 0, "ascii");
  const headerWithCount = Buffer.concat([header, u32(files.length)]);

  // 先计算所有条目总大小，使数据偏移指向条目之后的实际文件数据
  const pathBufs = files.map((f) => Buffer.from(`${f.path}\0`, "utf8"));
  let entriesTotal = 0;
  for (const pathBuf of pathBufs) {
    entriesTotal += 4 + pathBuf.length + 8 + 8 + 16;
  }
  let dataOffset = headerWithCount.length + entriesTotal;
  const entryBufs = [];
  for (let i = 0; i < files.length; i++) {
    const entry = Buffer.concat([
      u32(pathBufs[i].length),
      pathBufs[i],
      u64(dataOffset),
      u64(files[i].data.length),
      Buffer.alloc(16), // md5（全零）
    ]);
    entryBufs.push(entry);
    dataOffset += files[i].data.length;
  }

  return Buffer.concat([headerWithCount, ...entryBufs, ...files.map((f) => f.data)]);
}

// PHashTranslation 二进制：padding 到 ≥100 + 类名 + propertyCount=3
// + prop4(hashTable int 数组) + prop5(bucketTable int 数组) + prop6(strings 字节数组)。
function buildPHashTranslation(entries) {
  const hashTableLength = 256;
  const hashTable = new Array(hashTableLength).fill(0xffffffff);
  const bucketTable = [];
  const stringsParts = [];
  let stringOffset = 0;

  for (const { key, value } of entries) {
    const firstHash = godotOptimizedHash(0, key);
    const bucketOffset = bucketTable.length; // 每个 bucket 占 6 个 u32le
    hashTable[firstHash % hashTableLength] = bucketOffset;
    const hashSeed = 1;
    const messageHash = godotOptimizedHash(hashSeed, key);
    const valueBuf = Buffer.from(value, "utf8");
    bucketTable.push(1, hashSeed, messageHash, stringOffset, valueBuf.length, valueBuf.length);
    stringsParts.push(valueBuf);
    stringOffset += valueBuf.length;
  }

  const stringsBuf = Buffer.concat(stringsParts);
  const props = [];
  props.push(u32(4), u32(32), u32(hashTableLength), ...hashTable.map((v) => u32(v)));
  props.push(u32(5), u32(32), u32(bucketTable.length), ...bucketTable.map((v) => u32(v)));
  props.push(u32(6), u32(31), u32(stringsBuf.length), stringsBuf);

  const className = Buffer.from("PHashTranslation\0", "utf8");
  const padding = Buffer.alloc(100);
  const propertyCount = u32(3);

  return Buffer.concat([padding, className, propertyCount, ...props]);
}

// 最小 WEBP 纹理：RIFF + 4 字节 size + WEBP
function buildStexFile() {
  return Buffer.concat([
    Buffer.from("RIFF"),
    Buffer.alloc(4),
    Buffer.from("WEBP"),
    Buffer.alloc(16),
  ]);
}

// 完整 base .pck：1 武器 + 1 道具 + 1 角色 + 图标 + 翻译 + 挑战 + CSV。
function buildBasePck({ includeZh = true, includeIcons = true, includeEffect = true, bundled = false } = {}) {
  const files = [];

  // 武器（可选带一个燃烧效果，用于复杂效果清单）
  const weaponLines = [
    '[gd_resource type="Resource" format=3]',
    "",
    '[ext_resource path="res://items/weapons/test/test_icon.png" type="Texture2D" id=1]',
  ];
  if (includeEffect) {
    weaponLines.push('[ext_resource path="res://effects/test_effect.tres" type="Resource" id=2]');
  }
  weaponLines.push(
    "",
    "[resource]",
    'my_id = "weapon_test"',
    'name = "WEAPON_TEST"',
    "icon = ExtResource(1)",
    "tier = 1",
  );
  if (includeEffect) {
    weaponLines.push("effects = [ExtResource(2)]");
  }
  files.push({
    path: "res://items/weapons/test/test_data.tres",
    data: Buffer.from(weaponLines.join("\n"), "utf8"),
  });

  // 道具
  files.push({
    path: "res://items/all/test/test_data.tres",
    data: Buffer.from(
      [
        '[gd_resource type="Resource" format=3]',
        "",
        '[ext_resource path="res://items/all/test/test_icon.png" type="Texture2D" id=1]',
        "",
        "[resource]",
        'my_id = "item_test"',
        'name = "ITEM_TEST"',
        "icon = ExtResource(1)",
      ].join("\n"),
      "utf8",
    ),
  });

  // 角色
  files.push({
    path: "res://items/characters/test/test_data.tres",
    data: Buffer.from(
      [
        '[gd_resource type="Resource" format=3]',
        "",
        '[ext_resource path="res://items/characters/test/test_icon.png" type="Texture2D" id=1]',
        "",
        "[resource]",
        'my_id = "character_test"',
        'name = "CHARACTER_TEST"',
        "icon = ExtResource(1)",
      ].join("\n"),
      "utf8",
    ),
  });

  // 效果（燃烧，触发「burning」分组与待解码显示）
  if (includeEffect) {
    files.push({
      path: "res://effects/test_effect.tres",
      data: Buffer.from(
        [
          '[gd_resource type="Resource" format=3]',
          "",
          '[ext_resource path="res://effects/burning_effect.gd" type="Script" id=1]',
          "",
          "[resource]",
          'key = "burning"',
          'text_key = "EFFECT_BURNING"',
          "script = ExtResource(1)",
        ].join("\n"),
        "utf8",
      ),
    });
  }

  // 图标（.import + .stex）
  if (includeIcons) {
    for (const [iconPath, stexPath] of [
      ["res://items/weapons/test/test_icon.png", "res://items/weapons/test/test_icon.stex"],
      ["res://items/all/test/test_icon.png", "res://items/all/test/test_icon.stex"],
      ["res://items/characters/test/test_icon.png", "res://items/characters/test/test_icon.stex"],
    ]) {
      files.push({ path: `${iconPath}.import`, data: Buffer.from(`path="${stexPath}"`, "utf8") });
      files.push({ path: stexPath, data: buildStexFile() });
    }
  }

  // 翻译
  files.push({
    path: "translations.en.translation",
    data: buildPHashTranslation([
      { key: "WEAPON_TEST", value: "Test Weapon" },
      { key: "ITEM_TEST", value: "Test Item" },
      { key: "CHARACTER_TEST", value: "Test Character" },
    ]),
  });
  if (includeZh) {
    files.push({
      path: "translations.zh.translation",
      data: buildPHashTranslation([
        { key: "WEAPON_TEST", value: "测试武器" },
        { key: "ITEM_TEST", value: "测试道具" },
        { key: "CHARACTER_TEST", value: "测试角色" },
      ]),
    });
  }

  // 挑战（解锁角色）
  files.push({
    path: "res://challenges/test_challenge.tres",
    data: Buffer.from(
      [
        '[gd_resource type="Resource" format=3]',
        "",
        '[ext_resource path="res://items/characters/test/test_data.tres" type="Resource" id=1]',
        "",
        "[resource]",
        'my_id = "chal_test"',
        "reward_type = 6",
        "reward = ExtResource(1)",
      ].join("\n"),
      "utf8",
    ),
  });

  // 成就本地化 CSV
  files.push({
    path: "res://tools/output/achievementLocalizations.csv",
    data: Buffer.from(
      [
        "name,locale,lockedTitle,lockedDescription",
        "chal_test,default,Test Challenge,Test Description",
        "chal_test,zh-Hans,测试挑战,测试描述",
      ].join("\n"),
      "utf8",
    ),
  });

  if (bundled) {
    for (const [marker, set, group, member] of [
      ["dlc_1/dlc_data", "dlc1_abyssal_terrors", "items", "all"],
      ["dlc_2/dlc_2_data", "dlc2_primal_dread", "weapons", "weapons"],
    ]) {
      files.push({ path: `res://dlcs/${marker}.tres`, data: Buffer.from("[resource]") });
      files.push({
        path: `res://updates/item_sets/${set}_set.tres`,
        data: Buffer.from(`[ext_resource path="res://items/${member}/test/test_data.tres" type="Resource" id=1]\n[resource]\n${group} = [ ExtResource( 1 ) ]`),
      });
    }
  }
  return buildPck(files);
}

// 空 DLC .pck：88 字节（84 头 + fileCount=0），满足「DLC 包存在」但不引入任何记录。
const buildDlcPck = () => buildPck([]);

// ===== 环境搭建助手 =====

function setupFakeRepo({ allowlist = [] } = {}) {
  const root = join(
    tmpdir(),
    `brotato-repo-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  );
  mkdirSync(join(root, "data"), { recursive: true });

  const preExisting = {
    "official-catalog.json": {
      schemaVersion: 1,
      sourceMetadata: {},
      packages: [],
      summary: { total: 0 },
      records: [],
      sets: [],
    },
    "official-localization.json": {
      schemaVersion: 1,
      sourceMetadata: {},
      packages: [],
      summary: { total: 0 },
      entries: {},
    },
    "official-unlocks.json": {
      schemaVersion: 1,
      sourceMetadata: {},
      generatedFrom: [],
      note: "",
      summary: { total: 0 },
      records: [],
    },
    "official-effect-decoding.json": {
      schemaVersion: 1,
      generatedFrom: "",
      sourceMetadata: null,
      note: "",
      summary: { total: 0 },
      records: [],
    },
    "image-missing-allowlist.json": { version: 1, note: "", allowlist },
  };
  for (const [name, content] of Object.entries(preExisting)) {
    writeFileSync(join(root, "data", name), `${JSON.stringify(content, null, 2)}\n`);
  }

  return root;
}

function setupFakeInstall({ basePck = null, dlcPck = null } = {}) {
  const root = join(
    tmpdir(),
    `brotato-install-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  );
  mkdirSync(join(root, "Brotato.app/Contents/Resources"), { recursive: true });
  if (basePck) writeFileSync(join(root, "Brotato.app/Contents/Resources/Brotato.pck"), basePck);
  if (dlcPck) writeFileSync(join(root, "BrotatoAbyssalTerrors.pck"), dlcPck);
  return root;
}

function runScript(scriptName, args, { installDir, cwd }) {
  try {
    const stdout = execFileSync(process.execPath, [join(SCRIPTS, scriptName), ...args], {
      env: { ...process.env, BROTATO_INSTALL_DIR: installDir },
      cwd,
      encoding: "utf8",
    });
    return { status: 0, stdout, stderr: "" };
  } catch (error) {
    return {
      status: error.status ?? 1,
      stdout: error.stdout ? error.stdout.toString() : "",
      stderr: error.stderr ? error.stderr.toString() : "",
    };
  }
}

// 计算 data 目录内全部文件的稳定哈希（用于「数据未改动」断言）
function sha256OfDir(dir) {
  const files = readdirSync(dir).sort();
  const contents = files.map((f) => {
    try {
      return `${f}:${createHash("sha256").update(readFileSync(join(dir, f))).digest("hex")}`;
    } catch {
      return `${f}:missing`;
    }
  });
  return createHash("sha256").update(contents.join("|")).digest("hex");
}

function cleanup(...dirs) {
  for (const dir of dirs) {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

// ===== 自检：PHashTranslation fixture 必须能往返解析 =====
{
  const translation = parseOptimizedTranslation(
    buildPHashTranslation([{ key: "SELF_TEST_KEY", value: "自测值" }]),
  );
  assert.equal(
    getUncompressedOptimizedMessage(translation, "SELF_TEST_KEY"),
    "自测值",
    "PHashTranslation fixture 应能往返解析",
  );
  assert.equal(
    getUncompressedOptimizedMessage(translation, "SELF_TEST_MISSING"),
    null,
    "缺失的 PHashTranslation key 应保持未解析",
  );
}

// ===== 测试 1：缺少 base 包 → extract-all 失败，数据未改动 =====
{
  const repo = setupFakeRepo();
  const install = setupFakeInstall({ basePck: null, dlcPck: buildBasePck() });
  const dataDir = join(repo, "data");
  const before = sha256OfDir(dataDir);
  const result = runScript("extract-all.mjs", ["--write"], { installDir: install, cwd: repo });
  const after = sha256OfDir(dataDir);
  assert.notEqual(
    result.status,
    0,
    `缺少 base 包时 extract-all 应失败。stdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.equal(after, before, "抽取失败（缺 base 包）时 data 应保持不变");
  cleanup(repo, install);
}

// ===== 测试 2：缺少简中翻译 → extract-all 失败，数据未改动 =====
{
  const repo = setupFakeRepo();
  const install = setupFakeInstall({ basePck: buildBasePck({ includeZh: false }), dlcPck: buildDlcPck() });
  const dataDir = join(repo, "data");
  const before = sha256OfDir(dataDir);
  const result = runScript("extract-all.mjs", ["--write"], { installDir: install, cwd: repo });
  const after = sha256OfDir(dataDir);
  assert.notEqual(
    result.status,
    0,
    `缺少简中翻译时 extract-all 应失败。stdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.equal(after, before, "抽取失败（缺简中翻译）时 data 应保持不变");
  cleanup(repo, install);
}

// ===== 测试 3：缺少图标且未白名单 → extract-all 失败，数据未改动 =====
{
  const repo = setupFakeRepo();
  const install = setupFakeInstall({ basePck: buildBasePck({ includeIcons: false }), dlcPck: buildDlcPck() });
  const dataDir = join(repo, "data");
  const before = sha256OfDir(dataDir);
  const result = runScript("extract-all.mjs", ["--write"], { installDir: install, cwd: repo });
  const after = sha256OfDir(dataDir);
  assert.notEqual(
    result.status,
    0,
    `缺少图标且未白名单时 extract-all 应失败。stdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.equal(after, before, "抽取失败（缺图标未白名单）时 data 应保持不变");
  cleanup(repo, install);
}

// 合并包不要求旧 DLC 文件。即便仍残留旧包，也不能重复导入。
for (const dlcPck of [null, buildBasePck()]) {
  const repo = setupFakeRepo();
  const install = setupFakeInstall({ basePck: buildBasePck({ bundled: true }), dlcPck });
  try {
    const result = runScript("extract-all.mjs", ["--write"], { installDir: install, cwd: repo });
    assert.equal(result.status, 0, result.stderr);
    const read = (name) => JSON.parse(readFileSync(join(repo, "data", `official-${name}.json`), "utf8"));
    assert.deepEqual(read("catalog").summary.byPackage, { base: 1, abyssalTerrors: 1, primalDread: 1 });
    for (const name of ["catalog", "localization", "unlocks"]) {
      assert.deepEqual(read(name).sourceMetadata.packages.map((pkg) => pkg.id), ["base"]);
    }
    assert.equal(read("localization").summary.missing, 0);
    assert.ok(read("catalog").records.every((row) => row.imageAssetPath));
  } finally {
    cleanup(repo, install);
  }
}

// ===== 测试 4：完整抽取 → 成功，产物互相一致，数据更新，无暂存残留 =====
{
  const repo = setupFakeRepo();
  const install = setupFakeInstall({ basePck: buildBasePck(), dlcPck: buildDlcPck() });
  const dataDir = join(repo, "data");
  const before = sha256OfDir(dataDir);
  const result = runScript("extract-all.mjs", ["--write"], { installDir: install, cwd: repo });
  const after = sha256OfDir(dataDir);
  assert.equal(
    result.status,
    0,
    `完整抽取应成功。stdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.notEqual(after, before, "成功抽取后 data 应被更新");

  // 目录：3 条记录（武器/道具/角色各一）
  const catalog = JSON.parse(readFileSync(join(dataDir, "official-catalog.json"), "utf8"));
  assert.equal(catalog.records.length, 3, "catalog 应有 3 条记录");
  assert.deepEqual(
    catalog.records.map((r) => r.kind).sort(),
    ["character", "item", "weapon"],
    "catalog 应含武器/道具/角色各一",
  );

  // 本地化：覆盖全部 nameKey，且简中名不缺失
  const localization = JSON.parse(readFileSync(join(dataDir, "official-localization.json"), "utf8"));
  for (const record of catalog.records) {
    const entry = localization.entries[record.nameKey];
    assert.ok(entry, `localization 应覆盖 ${record.nameKey}`);
    assert.ok(entry.enName, `${record.nameKey} 应有英文名`);
    assert.ok(entry.cnName, `${record.nameKey} 应有简中名`);
  }

  // 解锁：characterId 必须能在 catalog 中找到
  const unlocks = JSON.parse(readFileSync(join(dataDir, "official-unlocks.json"), "utf8"));
  assert.ok(unlocks.records.length >= 1, "unlocks 应至少有 1 条记录");
  const characterIds = new Set(
    catalog.records
      .filter((r) => r.kind === "character")
      .map((r) => r.id.replace(/^character_/, "").replace(/_([a-z])/g, (_, l) => l.toUpperCase())),
  );
  for (const record of unlocks.records) {
    assert.ok(
      characterIds.has(record.characterId),
      `unlock 引用的角色 ${record.characterId} 应在 catalog 中`,
    );
  }

  // 复杂效果清单：recordId 必须能在 catalog 中找到
  const effects = JSON.parse(readFileSync(join(dataDir, "official-effect-decoding.json"), "utf8"));
  const recordIds = new Set(catalog.records.map((r) => r.id));
  for (const record of effects.records) {
    assert.ok(
      recordIds.has(record.recordId),
      `效果清单引用的 ${record.recordId} 应在 catalog 中`,
    );
  }

  // 无暂存/备份残留
  for (const dir of [dataDir, repo]) {
    for (const f of readdirSync(dir)) {
      assert.ok(
        !f.includes(".staging") && !f.includes(".backup"),
        `不应有暂存/备份残留：${f}`,
      );
    }
  }

  cleanup(repo, install);
}

// ===== 测试 5：缺失图标已白名单 → 成功，数据更新 =====
{
  const repo = setupFakeRepo({
    allowlist: [
      { recordId: "weapon_test" },
      { recordId: "item_test" },
      { recordId: "character_test" },
    ],
  });
  const install = setupFakeInstall({ basePck: buildBasePck({ includeIcons: false }), dlcPck: buildDlcPck() });
  const dataDir = join(repo, "data");
  const before = sha256OfDir(dataDir);
  const result = runScript("extract-all.mjs", ["--write"], { installDir: install, cwd: repo });
  const after = sha256OfDir(dataDir);
  assert.equal(
    result.status,
    0,
    `缺失图标已白名单时 extract-all 应成功。stdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.notEqual(after, before, "成功抽取（白名单）后 data 应被更新");
  cleanup(repo, install);
}

// ===== 测试 6：缺少 DLC 包 → 默认失败，数据未改动，无暂存残留 =====
{
  const repo = setupFakeRepo();
  const install = setupFakeInstall({ basePck: buildBasePck() });
  const dataDir = join(repo, "data");
  const before = sha256OfDir(dataDir);
  const result = runScript("extract-all.mjs", ["--write"], { installDir: install, cwd: repo });
  const after = sha256OfDir(dataDir);
  assert.notEqual(
    result.status,
    0,
    `缺少 DLC 包时 extract-all 默认应失败。stdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.equal(after, before, "抽取失败（缺 DLC 包）时 data 应保持不变");
  for (const f of readdirSync(repo)) {
    assert.ok(!f.includes(".staging"), `抽取失败后不应残留暂存目录：${f}`);
  }
  cleanup(repo, install);
}

// ===== 测试 7：缺少 DLC 包 + --partial → 成功（仅用 base 抽取），数据更新 =====
{
  const repo = setupFakeRepo();
  const install = setupFakeInstall({ basePck: buildBasePck() });
  const dataDir = join(repo, "data");
  const before = sha256OfDir(dataDir);
  const result = runScript("extract-all.mjs", ["--write", "--partial"], { installDir: install, cwd: repo });
  const after = sha256OfDir(dataDir);
  assert.equal(
    result.status,
    0,
    `缺少 DLC 包时 --partial 应成功。stdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.notEqual(after, before, "成功抽取（--partial）后 data 应被更新");
  const catalog = JSON.parse(readFileSync(join(dataDir, "official-catalog.json"), "utf8"));
  assert.equal(catalog.records.length, 3, "catalog 应含 base 的 3 条记录");
  for (const f of readdirSync(repo)) {
    assert.ok(!f.includes(".staging"), `成功抽取后不应残留暂存目录：${f}`);
  }
  cleanup(repo, install);
}

// ===== 测试 8：缺图标且未白名单 → extract-catalog-set 失败，数据未改动，无暂存残留 =====
// 复现评审场景：目录抽取成功、图片抽取失败时，整套必须回滚，不能留下部分更新。
{
  const repo = setupFakeRepo();
  const install = setupFakeInstall({ basePck: buildBasePck({ includeIcons: false }), dlcPck: buildDlcPck() });
  const dataDir = join(repo, "data");
  const before = sha256OfDir(dataDir);
  const result = runScript("extract-catalog-set.mjs", ["--write"], { installDir: install, cwd: repo });
  const after = sha256OfDir(dataDir);
  assert.notEqual(
    result.status,
    0,
    `缺图标且未白名单时 extract-catalog-set 应失败。stdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.equal(after, before, "抽取失败（缺图标）时 data 应保持不变");
  for (const dir of [dataDir, repo]) {
    for (const f of readdirSync(dir)) {
      assert.ok(
        !f.includes(".staging") && !f.includes(".backup"),
        `抽取失败后不应残留暂存/备份目录：${f}`,
      );
    }
  }
  cleanup(repo, install);
}

// ===== 测试 9：完整抽取 → extract-catalog-set 成功，本套产物更新，其他文件保留，无暂存残留 =====
{
  const repo = setupFakeRepo();
  const install = setupFakeInstall({ basePck: buildBasePck(), dlcPck: buildDlcPck() });
  const dataDir = join(repo, "data");
  const before = sha256OfDir(dataDir);
  const localizationBefore = readFileSync(join(dataDir, "official-localization.json"), "utf8");
  const result = runScript("extract-catalog-set.mjs", ["--write"], { installDir: install, cwd: repo });
  const after = sha256OfDir(dataDir);
  assert.equal(
    result.status,
    0,
    `完整抽取应成功。stdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.notEqual(after, before, "成功抽取后 data 应被更新");

  // 本套产物：目录 + 图片 + 复杂效果清单
  const catalog = JSON.parse(readFileSync(join(dataDir, "official-catalog.json"), "utf8"));
  assert.equal(catalog.records.length, 3, "catalog 应有 3 条记录");
  for (const record of catalog.records) {
    assert.ok(record.imageAssetPath, `${record.id} 应有图片路径`);
  }
  const effects = JSON.parse(readFileSync(join(dataDir, "official-effect-decoding.json"), "utf8"));
  const recordIds = new Set(catalog.records.map((r) => r.id));
  for (const record of effects.records) {
    assert.ok(recordIds.has(record.recordId), `效果清单引用的 ${record.recordId} 应在 catalog 中`);
  }

  // 非本套产物原样保留
  assert.equal(
    readFileSync(join(dataDir, "official-localization.json"), "utf8"),
    localizationBefore,
    "localization 不属于本套产物，应原样保留",
  );

  // 无暂存/备份残留
  for (const dir of [dataDir, repo]) {
    for (const f of readdirSync(dir)) {
      assert.ok(
        !f.includes(".staging") && !f.includes(".backup"),
        `不应有暂存/备份残留：${f}`,
      );
    }
  }
  cleanup(repo, install);
}

// ===== 测试 10：缺失图标已白名单 → extract-catalog-set 成功，数据更新 =====
{
  const repo = setupFakeRepo({
    allowlist: [
      { recordId: "weapon_test" },
      { recordId: "item_test" },
      { recordId: "character_test" },
    ],
  });
  const install = setupFakeInstall({ basePck: buildBasePck({ includeIcons: false }), dlcPck: buildDlcPck() });
  const dataDir = join(repo, "data");
  const before = sha256OfDir(dataDir);
  const result = runScript("extract-catalog-set.mjs", ["--write"], { installDir: install, cwd: repo });
  const after = sha256OfDir(dataDir);
  assert.equal(
    result.status,
    0,
    `缺失图标已白名单时 extract-catalog-set 应成功。stdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.notEqual(after, before, "成功抽取（白名单）后 data 应被更新");
  for (const f of readdirSync(repo)) {
    assert.ok(!f.includes(".staging"), `成功抽取后不应残留暂存目录：${f}`);
  }
  cleanup(repo, install);
}

console.log("extraction atomicity tests passed");
