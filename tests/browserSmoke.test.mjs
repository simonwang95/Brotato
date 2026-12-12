// P1-4：最小浏览器烟测（Playwright）。
//
// 覆盖计划要求的：三个路由、数据加载、角色切换、图鉴搜索、模拟器计算、错误降级。
//
// 运行方式：`npm run test:browser`（先 `npm run build` 生成 public/）。
// 浏览器启动策略：优先 Playwright 自带 Chromium，回退到系统 Chrome；
// 两者都不可用时打印说明并以退出码 0 跳过（本地未装浏览器不阻断单元测试），
// 但在 CI 中会显式安装 Chromium，因此该烟测在 CI 中是真实门禁。

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { DEFAULT_ITEM_DELTA, DEFAULT_STATS, compareItem } from "../src/calculator.js";
import { weaponRecordToSimulator } from "../src/weaponImport.js";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const publicDir = join(rootDir, "public");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

// --- 静态服务器：只服务 public/ 构建产物 ---
function startServer() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, "http://localhost");
      let pathname = decodeURIComponent(url.pathname);
      if (pathname === "/") pathname = "/index.html";
      const filePath = join(publicDir, pathname);
      // 防止路径穿越。
      if (!filePath.startsWith(publicDir) || !existsSync(filePath) || !statSync(filePath).isFile()) {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("not found");
        return;
      }
      res.writeHead(200, { "content-type": MIME[extname(filePath)] ?? "application/octet-stream" });
      res.end(readFileSync(filePath));
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

// --- 浏览器启动：优先自带 Chromium，回退系统 Chrome ---
async function launchBrowser() {
  const strategies = [
    () => chromium.launch(),
    () => chromium.launch({ channel: "chrome" }),
    () => chromium.launch({ channel: "msedge" }),
  ];
  let lastError;
  for (const strategy of strategies) {
    try {
      const browser = await strategy();
      return { browser, error: null };
    } catch (error) {
      lastError = error;
    }
  }
  return { browser: null, error: lastError };
}

// 预期内的“缺失”资源：静态服务器没有 /api/parse-screenshot（OCR 线上默认关闭）与 /favicon.ico。
function isExpectedNotFound(url) {
  if (url.includes("/api/parse-screenshot")) return true;
  if (url.includes("/favicon.ico")) return true;
  return false;
}
function isExpectedConsoleError(text) {
  if (text.includes("/api/parse-screenshot")) return true;
  if (text.includes("/favicon.ico")) return true;
  return false;
}

async function main() {
  if (!existsSync(join(publicDir, "index.html"))) {
    console.error("[browserSmoke] 未找到 public/index.html，请先运行 `npm run build`。");
    process.exit(1);
  }

  const server = await startServer();
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const launched = await launchBrowser();
  if (!launched.browser) {
    // R5 fail-closed：CI 中浏览器启动失败必须非零退出（真实门禁）；
    // 本地仅当显式设置 BROWSER_SMOKE_SKIP=1 时才跳过（避免未装浏览器阻断单元测试）。
    const isCI = Boolean(process.env.CI);
    if (isCI) {
      console.error(
        `[browserSmoke] CI 中未找到可用浏览器（Chromium/Chrome/Edge），烟测失败。` +
          `请先运行 \`npx playwright install chromium\`。原因：${launched.error?.message ?? "unknown"}`,
      );
      server.close();
      process.exit(1);
    }
    if (process.env.BROWSER_SMOKE_SKIP === "1") {
      console.log(
        "[browserSmoke] 本地未找到可用浏览器且 BROWSER_SMOKE_SKIP=1，显式跳过浏览器烟测。",
      );
      server.close();
      process.exit(0);
    }
    // 本地未设显式 flag：默认仍视为失败（fail-closed），提示安装或显式跳过。
    console.error(
      `[browserSmoke] 本地未找到可用浏览器（Chromium/Chrome/Edge）。` +
        `请运行 \`npx playwright install chromium\`，或设置 BROWSER_SMOKE_SKIP=1 显式跳过。` +
        `原因：${launched.error?.message ?? "unknown"}`,
    );
    server.close();
    process.exit(1);
  }

  const browser = launched.browser;
  const consoleErrors = [];
  const pageErrors = [];
  const notFoundUrls = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  page.on("response", (res) => {
    if (res.status() === 404) notFoundUrls.push(res.url());
  });

  let passed = 0;
  const ok = (label) => {
    passed += 1;
    console.log(`  ✓ ${label}`);
  };

  try {
    // --- 路由 1：指南（默认）+ 数据加载 ---
    await page.goto(`${base}/index.html#guide`, { waitUntil: "domcontentloaded" });
    // 等待官方目录数据加载完成：页面出现角色相关内容。
    await page.waitForFunction(
      () => {
        const text = document.body?.innerText ?? "";
        return text.length > 200;
      },
      { timeout: 15000 },
    );
    const bodyText = await page.evaluate(() => document.body.innerText);
    assert.ok(bodyText.length > 200, "指南页应有实质内容");
    ok("路由 #guide 加载且有内容");

    // 数据加载：确认页面引用了角色数据（出现至少一个角色名）。
    const hasCharacter = await page.evaluate(() => {
      const text = document.body.innerText;
      return /游侠|Ranger|战士|Warrior|工程师|Engineer|猎人|Hunter/.test(text);
    });
    assert.ok(hasCharacter, "指南页应展示角色数据");
    ok("官方数据已加载（出现角色名）");

    // --- 路由 2：图鉴（具体标签页才有卡片）+ 搜索 ---
    await page.goto(`${base}/index.html#compendium/characters`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => document.querySelectorAll(".compendium-card").length > 0,
      { timeout: 15000 },
    );
    const compendiumCount = await page.evaluate(
      () => document.querySelectorAll(".compendium-card").length,
    );
    assert.ok(compendiumCount > 0, "图鉴应列出条目");
    ok(`图鉴加载（${compendiumCount} 张角色卡片）`);

    // 搜索（R5）：搜索框是必需控件，必须存在；搜索后结果应严格减少且包含查询词。
    const searchInput = page.locator("#compendium-search");
    assert.ok((await searchInput.count()) > 0, "图鉴搜索框（#compendium-search）是必需控件，应存在");
    const before = await page.evaluate(() => document.querySelectorAll(".compendium-card").length);
    await searchInput.fill("Ranger");
    // 搜索在按下 Enter 或点击搜索按钮时才应用（见 app.js 的 keydown 处理）。
    await searchInput.press("Enter");
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => document.querySelectorAll(".compendium-card").length);
    const afterText = await page.evaluate(() =>
      [...document.querySelectorAll(".compendium-card")].map((c) => c.innerText).join("\n"),
    );
    assert.ok(after < before, `搜索 "Ranger" 后条目数应严格减少（${before} → ${after}）`);
    assert.ok(/Ranger|游侠/i.test(afterText), `搜索结果应包含 "Ranger"（游侠）卡片`);
    ok(`图鉴搜索过滤（${before} → ${after}，含 Ranger）`);

    // R5 加载更多：清空搜索后，若存在"加载更多"按钮，点击应增加可见卡片数。
    await searchInput.fill("");
    await searchInput.press("Enter");
    await page.waitForTimeout(300);
    const loadMoreBtn = page.locator("[data-compendium-loadmore]");
    if ((await loadMoreBtn.count()) > 0) {
      const beforeMore = await page.evaluate(() => document.querySelectorAll(".compendium-card").length);
      await loadMoreBtn.click();
      await page.waitForTimeout(300);
      const afterMore = await page.evaluate(() => document.querySelectorAll(".compendium-card").length);
      assert.ok(afterMore > beforeMore, `点击"加载更多"后卡片数应增加（${beforeMore} → ${afterMore}）`);
      ok(`图鉴加载更多（${beforeMore} → ${afterMore}）`);
    } else {
      ok("图鉴加载更多（当前结果未超首批，无加载更多按钮）");
    }

    // 搜索词应写入 URL（可分享）
    await page.goto(`${base}/index.html?cb=compq#compendium/weapons`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelectorAll(".compendium-card").length > 0, { timeout: 15000 });
    const qInput = page.locator("#compendium-search");
    await qInput.fill("slingshot");
    await qInput.press("Enter");
    await page.waitForTimeout(300);
    const hashWithSearch = await page.evaluate(() => location.hash);
    assert.ok(hashWithSearch.includes("q=slingshot"), `搜索词应写入 URL（实际：${hashWithSearch}）`);
    ok("图鉴搜索词写入 URL");

    // URL 优先于本地草稿：先存含 characters+draft-search 的草稿，再打开 weapons?q=url-search
    await page.goto(`${base}/index.html?cb=compd1#compendium/characters`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelectorAll(".compendium-card").length > 0, { timeout: 15000 });
    await page.locator("#compendium-search").fill("draft-search");
    await page.locator("#compendium-search").press("Enter");
    await page.waitForTimeout(900); // 等草稿保存
    await page.goto(`${base}/index.html?cb=compd2#compendium/weapons?q=url-search`, { waitUntil: "domcontentloaded" });
    // "url-search" 是虚构词，不匹配任何卡片：等待搜索输入框被 URL 值填充（而非等待卡片）。
    await page.waitForFunction(() => document.getElementById("compendium-search")?.value === "url-search", { timeout: 15000 });
    const searchRestored = await page.locator("#compendium-search").inputValue();
    assert.equal(searchRestored, "url-search", `URL 搜索词应优先于本地草稿（实际：${searchRestored}）`);
    const activeTab = await page.evaluate(() => document.querySelector('[data-compendium-tab][aria-current="true"]')?.dataset.compendiumTab);
    assert.equal(activeTab, "weapons", `URL tab 应优先于本地草稿（实际：${activeTab}）`);
    ok("URL 图鉴 tab/搜索词优先于本地草稿");

    // F4 带入模拟器：必须进入武器页（角色页没有武器卡片，旧版在此静默跳过导致导入从未被验证）。
    // 导入按钮是武器页的必需控件（强制断言，不允许跳过）；点击后验证：
    // 跳转模拟器 + 来源说明 + 模拟器字段值与官方目录记录一致（展示完整计算精度）。
    await page.goto(`${base}/index.html#compendium/weapons`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => document.querySelectorAll(".compendium-card").length > 0,
      { timeout: 15000 },
    );
    const weaponCards = await page.evaluate(() => document.querySelectorAll(".compendium-card").length);
    assert.ok(weaponCards > 0, "武器页应列出武器卡片");
    const importBtn = page.locator(".compendium-import").first();
    assert.ok((await importBtn.count()) > 0, "武器页的“带入模拟器”按钮是必需控件，应存在");
    const importNameKey = await importBtn.getAttribute("data-import-weapon");
    assert.ok(importNameKey, "“带入模拟器”按钮应携带官方 nameKey（data-import-weapon）");

    // Node 侧查找官方记录（未指定阶级时默认最低阶）作为字段期望值。
    const catalog = JSON.parse(readFileSync(join(rootDir, "data", "official-catalog.json"), "utf8"));
    const matches = catalog.records.filter((r) => r.kind === "weapon" && r.nameKey === importNameKey);
    assert.ok(matches.length > 0, `官方目录应包含 ${importNameKey} 记录`);
    matches.sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0));
    const record = matches[0];
    const localization = JSON.parse(readFileSync(join(rootDir, "data", "official-localization.json"), "utf8"));
    const locEntry = localization.entries?.[importNameKey];
    const weaponName = locEntry ? `${locEntry.cnName}（${locEntry.enName}）` : importNameKey;

    await importBtn.click();
    await page.waitForTimeout(500);
    const hash = await page.evaluate(() => location.hash);
    assert.ok(hash.includes("simulator"), `点击"带入模拟器"后应跳转到模拟器（当前 hash：${hash}）`);
    const sourceText = await page.evaluate(
      () => document.querySelector("#sim-weapon-source")?.textContent ?? "",
    );
    assert.ok(sourceText.includes("已带入官方武器参数"), `来源说明应标注官方武器参数（实际：${sourceText}）`);
    assert.ok(sourceText.includes(weaponName), `来源说明应包含武器名 ${weaponName}（实际：${sourceText}）`);
    ok(`图鉴带入模拟器（${weaponName}，跳转模拟器并显示来源）`);

    // F4 字段来源断言：模拟器输入值应与官方记录一致。
    // P1-A：显示值必须与传入计算器的值一致，不做展示层舍入——
    // 期望值与 weaponRecordToSimulator 的 state 值完全相同（冷却为帧/60 原值）。
    const r2 = (x) => Math.round(x * 100) / 100;
    const s = record.stats ?? {};
    const expectedFields = {
      "基础伤害": s.damage,
      "基础冷却 秒": (s.cooldown ?? 60) / 60,
      "每次命中数": s.nb_projectiles ?? 1,
      "武器暴击率 %": r2((s.crit_chance ?? 0) * 100),
      "暴击倍率": s.crit_damage,
      "穿透次数": s.piercing ?? 0,
      "穿透伤害保留": r2(1 - (s.piercing_dmg_reduction ?? 0.5)),
      "弹射次数": s.bounce ?? 0,
      "弹射伤害保留": r2(1 - (s.bounce_dmg_reduction ?? 0.5)),
    };
    const expectedScaling = { "近战缩放 %": 0, "远程缩放 %": 0, "元素缩放 %": 0, "工程缩放 %": 0 };
    (s.scalingStats ?? []).forEach((entry) => {
      if (entry.stat === "stat_melee_damage") expectedScaling["近战缩放 %"] = r2((entry.value ?? 0) * 100);
      else if (entry.stat === "stat_ranged_damage") expectedScaling["远程缩放 %"] = r2((entry.value ?? 0) * 100);
      else if (entry.stat === "stat_elemental_damage") expectedScaling["元素缩放 %"] = r2((entry.value ?? 0) * 100);
      else if (entry.stat === "stat_engineering") expectedScaling["工程缩放 %"] = r2((entry.value ?? 0) * 100);
    });
    const fieldLabels = [...Object.keys(expectedFields), ...Object.keys(expectedScaling)];
    const fieldValues = await page.evaluate((labels) => {
      const out = {};
      for (const label of labels) {
        const el = document.querySelector(`input[aria-label="${label}"]`);
        out[label] = el ? el.value : null;
      }
      return out;
    }, fieldLabels);
    for (const [label, want] of Object.entries({ ...expectedFields, ...expectedScaling })) {
      assert.equal(
        fieldValues[label],
        String(want),
        `模拟器字段 ${label} 应为 ${want}（官方 ${importNameKey} 记录，实际 ${fieldValues[label]}）`,
      );
    }
    ok(`字段来源断言（${fieldLabels.length} 个字段与官方记录 ${importNameKey} 一致）`);

    // P1-A：显示值 === 计算值。用链枪（2 帧冷却 = 0.03333333333333333 秒，
    // 非 2 位小数整值）验证三件事：
    // (1) 字段显示完整精度原值（不做展示层舍入）；
    // (2) 页面显示的 DPS 与 Node 侧同精度计算结果一致；
    // (3) 重新输入所见冷却值后 DPS 不变（所见即所算，无静默漂移）。
    // 注意：上一步导入标枪后已跳转到模拟器，链枪卡片在武器页（排序后第 49 位，
    // 超出默认 24 张首屏），需返回武器页并"加载更多"到链枪可见后再导入。
    await page.goto(`${base}/index.html#compendium/weapons`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => document.querySelectorAll(".compendium-card").length > 0,
      { timeout: 15000 },
    );
    for (let i = 0; i < 12; i++) {
      if ((await page.locator('#compendium-output [data-import-weapon="WEAPON_CHAIN_GUN"]').count()) > 0) break;
      const loadMore = page.locator("[data-compendium-loadmore], [data-compendium-page]:not(:disabled)").last();
      if ((await loadMore.count()) === 0) break;
      await loadMore.click();
      await page.waitForTimeout(300);
    }
    const chainGunBtn = page.locator('#compendium-output [data-import-weapon="WEAPON_CHAIN_GUN"]');
    assert.ok((await chainGunBtn.count()) > 0, "武器页应包含链枪卡片（P1-A 显示/计算一致性样本）");
    await chainGunBtn.click();
    await page.waitForTimeout(500);

    const chainRecord = catalog.records
      .filter((r) => r.kind === "weapon" && r.nameKey === "WEAPON_CHAIN_GUN")
      .sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0))[0];
    const cs = chainRecord.stats ?? {};
    // 期望值与 weaponRecordToSimulator 的 state 值逐项一致（完整精度）。
    const chainExpected = {
      "基础伤害": cs.damage,
      "基础冷却 秒": (cs.cooldown ?? 60) / 60,
      "每次命中数": cs.nb_projectiles ?? 1,
      "武器暴击率 %": r2((cs.crit_chance ?? 0) * 100),
      "暴击倍率": cs.crit_damage,
      "穿透次数": cs.piercing ?? 0,
      "穿透伤害保留": r2(1 - (cs.piercing_dmg_reduction ?? 0.5)),
      "弹射次数": cs.bounce ?? 0,
      "弹射伤害保留": r2(1 - (cs.bounce_dmg_reduction ?? 0.5)),
      "近战缩放 %": 0,
      "远程缩放 %": 0,
      "元素缩放 %": 0,
      "工程缩放 %": 0,
    };
    (cs.scalingStats ?? []).forEach((entry) => {
      if (entry.stat === "stat_melee_damage") chainExpected["近战缩放 %"] = r2((entry.value ?? 0) * 100);
      else if (entry.stat === "stat_ranged_damage") chainExpected["远程缩放 %"] = r2((entry.value ?? 0) * 100);
      else if (entry.stat === "stat_elemental_damage") chainExpected["元素缩放 %"] = r2((entry.value ?? 0) * 100);
      else if (entry.stat === "stat_engineering") chainExpected["工程缩放 %"] = r2((entry.value ?? 0) * 100);
    });
    const chainFieldValues = await page.evaluate((labels) => {
      const out = {};
      for (const label of labels) {
        const el = document.querySelector(`input[aria-label="${label}"]`);
        out[label] = el ? el.value : null;
      }
      return out;
    }, Object.keys(chainExpected));
    for (const [label, want] of Object.entries(chainExpected)) {
      assert.equal(
        chainFieldValues[label],
        String(want),
        `链枪字段 ${label} 应显示完整精度值 ${want}（实际 ${chainFieldValues[label]}）`,
      );
    }
    ok(`链枪字段显示完整精度（${Object.keys(chainExpected).length} 个字段，冷却 ${chainExpected["基础冷却 秒"]} 秒）`);

    // (2) 页面 DPS 与 Node 侧全精度计算一致（同一 formatNumber：zh-CN 2 位小数）。
    const chainWeapon = weaponRecordToSimulator(chainRecord);
    const chainComparison = compareItem({ ...DEFAULT_STATS }, chainWeapon, { ...DEFAULT_ITEM_DELTA }, {
      roundingMode: "none",
    });
    const formatPageNumber = (value) =>
      Number(value).toLocaleString("zh-CN", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
    const expectedChainDps = formatPageNumber(chainComparison.before.dps);
    const readCurrentDps = () =>
      page.evaluate(() => {
        const metric = [...document.querySelectorAll("#summary .metric")].find((el) =>
          el.querySelector("span")?.textContent === "当前 DPS",
        );
        return metric?.querySelector("strong")?.textContent ?? null;
      });
    const chainDpsBefore = await readCurrentDps();
    assert.equal(
      chainDpsBefore,
      expectedChainDps,
      `链枪页面 DPS 应为 ${expectedChainDps}（Node 侧全精度计算，实际 ${chainDpsBefore}）`,
    );
    ok(`链枪页面 DPS 与全精度计算一致（${expectedChainDps}）`);

    // (3) 重新输入所见冷却值：DPS 必须不变（显示值 === 计算值，无静默漂移）。
    const chainCooldown = page.locator('input[aria-label="基础冷却 秒"]');
    const displayedCooldown = await chainCooldown.inputValue();
    const cooldownValidity = await chainCooldown.evaluate((input) => ({
      valid: input.validity.valid,
      stepMismatch: input.validity.stepMismatch,
      validationMessage: input.validationMessage,
    }));
    assert.equal(
      cooldownValidity.valid,
      true,
      `完整精度冷却值应通过浏览器原生校验（实际：${JSON.stringify(cooldownValidity)}）`,
    );
    assert.equal(cooldownValidity.stepMismatch, false, "完整精度冷却值不应触发 stepMismatch");
    ok(`链枪完整精度冷却通过浏览器原生校验（${displayedCooldown}）`);
    await chainCooldown.fill(displayedCooldown);
    await page.waitForTimeout(300);
    const chainDpsAfter = await readCurrentDps();
    assert.equal(
      chainDpsAfter,
      chainDpsBefore,
      `重新输入所见冷却值 ${displayedCooldown} 后 DPS 应不变（${chainDpsBefore} → ${chainDpsAfter}）`,
    );
    ok(`重输所见冷却值 ${displayedCooldown} 后 DPS 不变（${chainDpsAfter}）`);

    // --- 角色切换（指南页的角色下拉） ---
    await page.goto(`${base}/index.html#guide`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => (document.body?.innerText ?? "").length > 200, {
      timeout: 15000,
    });
    const characterSelect = page.locator("#strategy-character");
    // R5：角色下拉是必需控件，必须存在。
    assert.ok((await characterSelect.count()) > 0, "角色下拉（#strategy-character）是必需控件，应存在");
    const options = await characterSelect.locator("option").count();
    assert.ok(options >= 2, "角色下拉应至少有两个角色");
    // 记录切换前的指南内容，切换后应变化（R5：断言内容变化而非仅"已切换"）。
    const contentBefore = await page.evaluate(() => document.body.innerText);
    await characterSelect.selectOption({ index: 1 });
    await page.waitForTimeout(300);
    const contentAfter = await page.evaluate(() => document.body.innerText);
    assert.notEqual(contentAfter, contentBefore, "切换角色后指南内容应变化");
    ok(`角色切换（下拉含 ${options} 个角色，内容已变化）`);

    // --- 攻略页角色链接 → 图鉴角色详情页 ---
    // guide-hero 的角色名与头像应为链接，点击后跳转图鉴角色详情页并预填搜索词
    const heroNameLink = page.locator(".guide-hero h3 a");
    assert.ok((await heroNameLink.count()) > 0, "攻略页 guide-hero 的角色名应为链接");
    const heroHref = await heroNameLink.getAttribute("href");
    assert.ok(
      heroHref && heroHref.startsWith("#compendium/characters?q="),
      `角色链接应指向图鉴角色详情页（实际：${heroHref}）`,
    );
    // 头像也应是链接，且与名字指向同一目标
    const portraitLink = page.locator(".guide-character-portrait");
    assert.ok((await portraitLink.count()) > 0, "攻略页角色头像应为链接");
    const portraitHref = await portraitLink.getAttribute("href");
    assert.equal(portraitHref, heroHref, "头像链接应与名字链接指向同一目标");
    await heroNameLink.click();
    await page.waitForFunction(() => location.hash.startsWith("#compendium/characters"), {
      timeout: 15000,
    });
    // 搜索词应被预填，且展示对应角色卡片
    await page.waitForFunction(
      () => (document.getElementById("compendium-search")?.value ?? "").length > 0,
      { timeout: 15000 },
    );
    const heroSearch = await page.locator("#compendium-search").inputValue();
    const heroCardText = await page.evaluate(() =>
      [...document.querySelectorAll(".compendium-card")].map((c) => c.innerText).join("\n"),
    );
    assert.ok(heroCardText.length > 0, "点击角色链接后应展示角色卡片");
    ok(`攻略页角色链接跳转图鉴角色详情页（搜索词 ${heroSearch}）`);

    // --- 路由 3：模拟器 + 计算 ---
    await page.goto(`${base}/index.html#simulator`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => (document.body?.innerText ?? "").length > 200, {
      timeout: 15000,
    });
    const numInputs = await page.locator("input[type='number']").count();
    assert.ok(numInputs > 0, "模拟器应有数字输入");
    ok(`模拟器加载（${numInputs} 个数字输入）`);

    // 计算：修改一个输入，结果区域应出现数值。
    const firstNumber = page.locator("input[type='number']").first();
    await firstNumber.fill("10");
    await page.waitForTimeout(300);
    const resultText = await page.evaluate(() => document.body.innerText);
    assert.ok(/[\d.]+/.test(resultText), "模拟器应显示数值结果");
    ok("模拟器计算产生数值结果");

    // R5 非法输入：输入极端/非法值（负数、超大数）应被夹取或拒绝，不产生 NaN/Infinity。
    await firstNumber.fill("-1000");
    await page.waitForTimeout(300);
    const invalidResult = await page.evaluate(() => document.body.innerText);
    assert.ok(!/NaN|Infinity/.test(invalidResult), "非法输入（-1000）不应产生 NaN/Infinity");
    ok("非法输入被安全夹取（无 NaN/Infinity）");

    // R5 移动端 sticky：缩小到移动端视口（≤920px），模拟器吸底摘要应出现（position: fixed）。
    await page.setViewportSize({ width: 480, height: 800 });
    await page.waitForTimeout(300);
    const stickyVisible = await page.evaluate(() => {
      const el = document.querySelector(".sim-sticky-summary");
      if (!el) return false;
      const style = getComputedStyle(el);
      return style.display !== "none" && (style.position === "fixed" || style.position === "sticky");
    });
    assert.ok(stickyVisible, "移动端视口下模拟器吸底摘要应可见（sticky/fixed）");
    ok("移动端 sticky 摘要可见");
    // 恢复桌面视口。
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(200);

    // --- P2-1：畸形 hash（非法百分号编码）不应崩溃 ---
    // 旧实现对原始 query 调 decodeURIComponent，#compendium/weapons?q=%E0%A4%A
    // 会抛 URIError 并阻断初始化；现在 URLSearchParams 把坏编码替换为 U+FFFD。
    {
      const pageErrorsBefore = pageErrors.length;
      await page.goto(`${base}/index.html?malformed=1#compendium/weapons?q=%E0%A4%A`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => (document.body?.innerText ?? "").length > 100, {
        timeout: 15000,
      });
      const malformedBody = await page.evaluate(() => document.body.innerText);
      assert.ok(malformedBody.length > 100, "畸形 hash 下页面仍应渲染");
      assert.equal(
        pageErrors.length,
        pageErrorsBefore,
        `畸形 hash 不应产生未捕获异常：${pageErrors.slice(pageErrorsBefore).join(" | ")}`,
      );
      ok("畸形 hash（非法百分号编码）不崩溃且页面可渲染");
    }

    // --- P2-1：catalog（必需数据）加载失败 → 错误态 + 重试按钮 → 恢复 ---
    {
      const catalogRoute = /\/data\/official-catalog/;
      await page.route(catalogRoute, (route) => route.abort());
      await page.goto(`${base}/index.html?fail=catalog#compendium`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => Boolean(document.querySelector(".empty-state.data-error")), {
        timeout: 15000,
      });
      const errorText = await page.evaluate(
        () => document.querySelector(".empty-state.data-error")?.innerText ?? "",
      );
      assert.ok(
        errorText.includes("官方目录载入失败"),
        `错误态应说明失败的数据集（实际：${errorText}）`,
      );
      const catalogRetry = page.locator("[data-retry-data=\"catalog\"]");
      assert.ok((await catalogRetry.count()) > 0, "错误态应包含重试按钮");
      await page.unroute(catalogRoute);
      await catalogRetry.first().click();
      await page.waitForFunction(() => Boolean(document.querySelector(".compendium-summary")), {
        timeout: 15000,
      });
      const recoveredCards = await page.evaluate(
        () => document.querySelectorAll(".compendium-category-card").length,
      );
      assert.ok(recoveredCards >= 3, `重试后图鉴总览应恢复（${recoveredCards} 个分类卡片）`);
      ok("catalog 加载失败 → 错误态 + 重试 → 恢复");
    }

    // --- P2-1：localization（可降级数据）单独失败 → 降级横幅，页面仍可用 ---
    {
      const locRoute = /\/data\/official-localization/;
      await page.route(locRoute, (route) => route.abort());
      await page.goto(`${base}/index.html?fail=loc#compendium/characters`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => Boolean(document.querySelector(".data-degraded")), {
        timeout: 15000,
      });
      const degradedText = await page.evaluate(
        () => document.querySelector(".data-degraded")?.innerText ?? "",
      );
      assert.ok(
        degradedText.includes("中文本地化未载入"),
        `降级横幅应说明失败的数据集（实际：${degradedText}）`,
      );
      const degradedCards = await page.evaluate(
        () => document.querySelectorAll(".compendium-card").length,
      );
      assert.ok(degradedCards > 0, `localization 失败时图鉴仍应展示卡片（${degradedCards} 张）`);
      await page.unroute(locRoute);
      ok("localization 单独失败 → 降级横幅，页面仍可用");
    }

    // --- P2-3：草稿保存 / 恢复 / 分享 / 撤销 ---
    {
      await page.goto(`${base}/index.html?cb=p23a#simulator`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#stats-fields input[type=number]", { timeout: 15000 });
      const maxHpInput = page.locator("#stats-fields input[type=number]").first();
      await maxHpInput.fill("150");
      await page.waitForTimeout(900); // 等防抖保存（500ms）
      const stored = await page.evaluate(() => localStorage.getItem("brotato-lab-draft-v1"));
      assert.ok(stored, "输入后应把草稿存入 localStorage");
      assert.ok(stored.includes('"maxHp":150'), `草稿应含 maxHp=150（实际：${stored.slice(0, 160)}）`);
      ok("草稿防抖保存到 localStorage");

      await page.goto(`${base}/index.html?cb=p23b#simulator`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#stats-fields input[type=number]", { timeout: 15000 });
      const restoredValue = await page.locator("#stats-fields input[type=number]").first().inputValue();
      assert.equal(restoredValue, "150", "刷新后 maxHp 应从草稿恢复");
      ok("刷新后恢复最近草稿");

      // 分享链接：点击 #sim-share 复制，再打开该链接
      await page.evaluate(() => {
        window.__capturedShare = null;
        navigator.clipboard.writeText = (text) => { window.__capturedShare = text; return Promise.resolve(); };
      });
      await page.click("#sim-share");
      await page.waitForFunction(() => window.__capturedShare !== null, { timeout: 5000 });
      const shareUrl = await page.evaluate(() => window.__capturedShare);
      assert.ok(shareUrl && shareUrl.includes("#simulator?"), `分享链接应含模拟器参数（实际：${shareUrl}）`);
      const hashIdx = shareUrl.indexOf("#");
      const sharePath = (hashIdx >= 0 ? shareUrl.slice(0, hashIdx) : shareUrl).split("?")[0]; // 去掉原 query 避免双 ?
      const shareFragment = hashIdx >= 0 ? shareUrl.slice(hashIdx) : ""; // 保留 # 前缀
      await page.goto(`${sharePath}?cb=share${shareFragment}`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#stats-fields input[type=number]", { timeout: 15000 });
      const sharedValue = await page.locator("#stats-fields input[type=number]").first().inputValue();
      assert.equal(sharedValue, "150", "打开分享链接应恢复 maxHp=150");
      ok("分享链接恢复模拟器参数");

      // 坏分享参数不污染状态
      await page.goto(`${base}/index.html?cb=bogus#simulator?c=bogus&m=bogus`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#simulator-character", { timeout: 15000 });
      const charValue = await page.locator("#simulator-character").inputValue();
      assert.equal(charValue, JSON.parse(stored).simulator.character);
      assert.equal(await maxHpInput.inputValue(), "150");
      ok("无效分享保留原草稿");

      // 清除数据：localStorage 清空 + 输入恢复默认
      await page.click("#sim-clear-data");
      await page.waitForTimeout(900);
      const afterClear = await page.evaluate(() => localStorage.getItem("brotato-lab-draft-v1"));
      assert.equal(afterClear, null, "清除后 localStorage 草稿应为空");
      const clearedValue = await page.locator("#stats-fields input[type=number]").first().inputValue();
      assert.equal(clearedValue, String(DEFAULT_STATS.maxHp), "清除后 maxHp 应恢复默认值");
      ok("清除数据清空存储并恢复默认");

      // 撤销：改值 → 恢复默认 → 撤销应还原改过的值
      await maxHpInput.fill("150");
      await page.waitForTimeout(900);
      await page.click("#sim-restore-defaults");
      await page.click("#sim-undo");
      const undoneValue = await page.locator("#stats-fields input[type=number]").first().inputValue();
      assert.equal(undoneValue, "150", "撤销应恢复恢复默认之前的值");
      ok("撤销还原上一状态");

      // 延迟输入（页面加载 500ms 之后）也应触发草稿保存（回归：此前仅 render() 排入保存）
      await page.waitForTimeout(800);
      await maxHpInput.fill("170");
      await page.waitForTimeout(900);
      const storedLate = await page.evaluate(() => localStorage.getItem("brotato-lab-draft-v1"));
      assert.ok(storedLate && storedLate.includes('"maxHp":170'), `延迟输入也应存入草稿（实际：${storedLate ? storedLate.slice(0, 160) : "null"}）`);
      ok("延迟输入触发草稿保存");

      // 单独切换模拟器角色也应触发草稿保存（回归：此前 handler 只改状态不保存）
      await page.locator("#simulator-character").selectOption("lucky");
      await page.waitForTimeout(900);
      const storedChar = await page.evaluate(() => localStorage.getItem("brotato-lab-draft-v1"));
      assert.ok(
        storedChar && storedChar.includes('"character":"lucky"'),
        `切换角色应存入草稿（实际：${storedChar ? storedChar.slice(0, 160) : "null"}）`,
      );
      ok("切换模拟器角色触发草稿保存");

      // 恢复草稿后取整下拉框应与计算状态一致（回归：此前 render() 未同步该控件）
      await page.locator("#rounding-mode").selectOption("floor");
      await page.waitForTimeout(900);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("#rounding-mode", { timeout: 15000 });
      const roundingValue = await page.locator("#rounding-mode").inputValue();
      assert.equal(roundingValue, "floor", "刷新后取整下拉框应从草稿恢复为 floor");
      ok("取整下拉框刷新后与草稿一致");

      // 分享链接应保留武器缩放参数（回归：此前 buildShareHash 遗漏 scaling 组）
      await page.click('[data-sim-mode="advanced"]');
      await page.waitForSelector("#weapon-fields details.sim-advanced-group", { state: "attached", timeout: 15000 });
      // 缩放字段位于折叠的 <details> 内：先展开再等待可见
      await page.evaluate(() => {
        const d = document.querySelector("#weapon-fields details.sim-advanced-group");
        if (d) d.open = true;
      });
      await page.waitForSelector('input[aria-label="远程缩放 %"]', { timeout: 15000 });
      await page.locator('input[aria-label="远程缩放 %"]').fill("120");
      await page.waitForTimeout(900);
      await page.evaluate(() => {
        window.__capturedShare2 = null;
        navigator.clipboard.writeText = (text) => { window.__capturedShare2 = text; return Promise.resolve(); };
      });
      await page.click("#sim-share");
      await page.waitForFunction(() => window.__capturedShare2 !== null, { timeout: 5000 });
      const shareUrl2 = await page.evaluate(() => window.__capturedShare2);
      assert.ok(shareUrl2.includes("sc="), `分享链接应含缩放参数（实际：${shareUrl2}）`);
      const hashIdx2 = shareUrl2.indexOf("#");
      const sharePath2 = (hashIdx2 >= 0 ? shareUrl2.slice(0, hashIdx2) : shareUrl2).split("?")[0];
      const shareFragment2 = hashIdx2 >= 0 ? shareUrl2.slice(hashIdx2) : "";
      await page.goto(`${sharePath2}?cb=sharescale${shareFragment2}`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#weapon-fields", { timeout: 15000 });
      await page.evaluate(() => {
        const d = document.querySelector("#weapon-fields details.sim-advanced-group");
        if (d) d.open = true;
      });
      const sharedScaling = await page.locator('input[aria-label="远程缩放 %"]').inputValue();
      assert.equal(sharedScaling, "120", "打开分享链接应恢复远程缩放=120");
      ok("分享链接保留武器缩放参数");
    }

    // 清单请求失败、缓存过期分别验证。503 代替预期内的未发布路径，避免污染全局 404 断言。
    for (const failure of ["offline", "stale"]) {
      let requests = 0;
      const manifestPath = "**/data/manifest.json";
      const invalidFile = /\/data\/official-[a-z-]+(?:\.stale)?\.json$/;
      await page.route(invalidFile, (route) => route.fulfill({ status: 503 }));
      await page.route(manifestPath, async (route) => {
        requests++;
        if (requests > 1) return route.continue();
        if (failure === "offline") return route.fulfill({ status: 503 });
        const manifest = JSON.parse(readFileSync(join(publicDir, "data", "manifest.json"), "utf8"));
        for (const name of Object.keys(manifest.files)) manifest.files[name] = "data/" + name.replace(".json", ".stale.json");
        return route.fulfill({ json: manifest });
      });
      await page.goto(`${base}/index.html?fault=${failure}#compendium/weapons`);
      await page.locator('[data-retry-data="catalog"]').first().click();
      await page.waitForSelector(".compendium-import");
      assert.equal(requests, 2);
      assert.equal(await page.locator(".data-degraded").count(), 0);
      await page.unroute(manifestPath);
      await page.unroute(invalidFile);
      ok(`清单故障 ${failure} 一次重试后恢复目录及本地化`);
    }

    {
      const go = (hash) => page.evaluate((target) => { location.hash = target; }, hash);
      const draft = () => page.evaluate(() => JSON.parse(localStorage.getItem("brotato-lab-draft-v1")));
      const char = page.locator("#simulator-character");
      const advanced = page.locator('[data-sim-mode="advanced"]');
      const damage = page.locator('input[aria-label="基础伤害"]');
      const source = page.locator("#sim-weapon-source");
      await page.goto(`${base}/index.html?regression#simulator`);
      await page.click("#sim-clear-data");
      await page.evaluate(() => {
        navigator.clipboard.writeText = async (url) => { window.__share = url; };
      });
      for (const [raw, seconds, dps] of [[".5", .5, 40], ["0.5", .5, 40], ["1e-1", .1, 200], ["0.1", .1, 200]]) {
        await chainCooldown.fill("");
        await chainCooldown.pressSequentially(raw);
        assert.equal(await readCurrentDps(), formatPageNumber(dps), raw);
        await page.waitForFunction((n) =>
          JSON.parse(localStorage.getItem("brotato-lab-draft-v1"))?.weapon.cooldown === n, seconds);
        await page.click("#sim-share");
        const hash = await page.evaluate(() => new URL(window.__share).hash);
        await chainCooldown.fill("2");
        await go(hash);
        await page.waitForSelector("#sim-share-preview");
        assert.equal(Number(await chainCooldown.inputValue()), seconds);
        assert.equal((await draft()).weapon.cooldown, 2);
        await go("#simulator");
        await page.waitForSelector("#sim-share-preview", { state: "hidden" });
        assert.equal(Number(await chainCooldown.inputValue()), 2);
      }
      ok("小数与科学计数法在计算、保存、分享和返回时一致");
      await damage.fill("112");
      await page.reload();
      await page.waitForSelector("#simulator-character");
      assert.equal(await damage.inputValue(), "112");
      await page.goto(`${base}/index.html?invalid#simulator?c=bogus&m=bogus`);
      await page.waitForSelector("#sim-share-preview");
      assert.ok(await page.locator("#sim-apply-share").isHidden());
      assert.equal(await damage.inputValue(), "112");
      await go("#simulator?c=knight&m=advanced");
      await page.waitForSelector('[data-sim-mode="advanced"].is-active');
      assert.equal(await char.inputValue(), "knight");
      await go("#simulator?c=lucky&m=bogus");
      await page.waitForFunction(() => document.querySelector("#simulator-character").value === "lucky");
      assert.equal(await advanced.getAttribute("aria-pressed"), "false");
      assert.match(await page.textContent("#sim-share-message"), /部分参数无效/);
      await page.goBack();
      await page.waitForSelector('[data-sim-mode="advanced"].is-active');
      await page.goForward();
      await page.waitForSelector('[data-sim-mode="basic"].is-active');
      await page.waitForTimeout(600);
      assert.equal((await draft()).weapon.baseDamage, 112);
      assert.equal((await draft()).simulator.character, "ranger");
      await page.click("#sim-apply-share");
      assert.equal((await draft()).simulator.character, "lucky");
      assert.equal(await page.evaluate(() => location.hash), "#simulator");
      await go("#simulator?c=knight&m=advanced");
      await page.waitForSelector("#sim-share-preview");
      await damage.fill("101");
      await page.reload();
      await page.waitForSelector('[data-sim-mode="advanced"].is-active');
      assert.equal(await char.inputValue(), "knight");
      assert.equal(await damage.inputValue(), "101");
      ok("快速刷新、无效分享、预览间前进后退、编辑及显式保存");

      await page.click("#sim-clear-data");
      await go("#compendium/weapons?q=Spiky%20Shield");
      await page.selectOption("#compendium-filter-tier", "3");
      const shield = page.locator('.compendium-import[data-import-weapon="WEAPON_SPIKY_SHIELD"]');
      await shield.click();
      await page.waitForSelector("#sim-weapon-source");
      assert.equal(await damage.inputValue(), "30");
      assert.match(await source.innerText(), /T4/);
      await page.click("#sim-undo");
      await page.waitForSelector("#compendium-search");
      assert.equal(await page.evaluate(() => location.hash), "#compendium/weapons?q=Spiky%20Shield&tier=3");
      assert.equal(await page.inputValue("#compendium-filter-tier"), "3");
      await go("#simulator");
      await page.waitForSelector('[data-sim-mode="basic"].is-active');
      assert.ok(await source.isHidden());
      assert.equal(await damage.inputValue(), "20");
      await advanced.click();
      await page.reload();
      await page.waitForSelector('[data-sim-mode="advanced"].is-active');
      assert.ok(await source.isHidden());
      ok("T4 筛选带入、撤销后页面与来源同步、高级模式刷新");

      await go("#compendium/weapons?q=Spiky%20Shield");
      await page.selectOption("#compendium-filter-tier", "0");
      await shield.click();
      await page.waitForSelector("#sim-weapon-source");
      await page.fill('#stats-fields [aria-label="护甲"]', "20");
      assert.equal(await readCurrentDps(), formatPageNumber(51.5));
      ok("T1 尖刺盾的 20 点护甲计入 DPS");

      await go("#compendium/weapons");
      await page.selectOption("#compendium-filter-dlc", "dlc");
      await go("#guide");
      await page.selectOption("#strategy-character", "wellRounded");
      const card = page.locator('.guide-card:has([data-import-weapon="WEAPON_SPEAR"])');
      await card.locator("h4 a").click();
      await page.waitForFunction(() => location.hash.includes("id=WEAPON_SPEAR"));
      await page.waitForSelector('.compendium-import[data-import-weapon="WEAPON_SPEAR"]');
      assert.equal(await page.locator(".compendium-card").count(), 1);
      assert.equal(await page.inputValue("#compendium-filter-dlc"), "all");
      await searchInput.fill("长矛");
      await searchInput.press("Enter");
      await page.waitForFunction(() => !location.hash.includes("id="));
      assert.equal(await page.locator('.compendium-import[data-import-weapon="WEAPON_SPEAR"]').count(), 1);
      await go("#guide");
      await card.locator("select").selectOption("weapon_spear_2");
      await card.locator(".guide-import").click();
      await page.waitForSelector("#sim-weapon-source");
      assert.match(await source.innerText(), /Spear.*T2/);
      await page.reload();
      await page.waitForSelector("#sim-weapon-source");
      assert.match(await source.innerText(), /T2/);
      assert.equal((await draft()).weapon.recordId, "weapon_spear_2");
      ok("攻略精确定位、解除冲突筛选、兼容别名、按指定阶级带入并刷新");
    }

    {
      const fresh = await browser.newPage();
      try {
        const datasets = [];
        fresh.on("request", (request) => {
          const name = request.url().match(/\/data\/official-([a-z-]+)\./)?.[1];
          if (name) datasets.push(name);
        });
        await fresh.goto(`${base}/index.html?cold#simulator`);
        await fresh.waitForSelector("#weapon-fields input");
        await fresh.waitForLoadState("networkidle");
        assert.deepEqual(datasets, ["localization"]);
        assert.ok(await fresh.locator("#screenshot-uploader").isHidden());
        assert.ok(await fresh.locator("#simulator-character").isVisible());
        const layout = async (width, selector) => {
          await fresh.setViewportSize({ width, height: 800 });
          const overflow = await fresh.locator(selector).evaluate((e) =>
            Math.max(e.scrollWidth - e.clientWidth, document.documentElement.scrollWidth - innerWidth));
          assert.ok(overflow <= 1, `${selector} 在 ${width}px 溢出 ${overflow}px`);
        };
        for (const width of [320, 360, 390, 480]) await layout(width, ".sim-toolbar");
        await fresh.evaluate(() => {
          window.guideRenders = 0;
          new MutationObserver((changes) => { window.guideRenders += changes.length; })
            .observe(document.querySelector("#strategy-output"), { childList: true });
          location.hash = "#guide";
        });
        await fresh.waitForSelector(".guide-import");
        assert.equal(await fresh.locator(".guide-import").count(), 8);
        assert.ok(await fresh.evaluate(() => window.guideRenders <= 2));
        for (const width of [320, 360, 921, 1024, 1100, 1280]) await layout(width, ".strategy-controls");
        ok("模拟器按需加载、攻略最多渲染两次、320 至 1280 像素布局");
        await fresh.selectOption("#strategy-character", "arsonist");
        assert.match(await fresh.innerText(".guide-brief"), /莫洛托夫/);
        await fresh.selectOption("#strategy-dlc", "abyssalTerrors");
        assert.equal(await fresh.locator('[data-import-weapon="WEAPON_MOLOTOV"]').count(), 0);
        await fresh.selectOption("#strategy-dlc", "primalDread");
        assert.equal(await fresh.locator('[data-import-weapon="WEAPON_MOLOTOV"]').count(), 1);
        ok("新版角色速览与两个 DLC 独立过滤");

        await fresh.goto(`${base}/index.html?cold#compendium/items`);
        await fresh.waitForSelector(".compendium-grid-items");
        await fresh.click("[data-compendium-loadmore]");
        const cards = fresh.locator(".compendium-card");
        assert.equal(await cards.count(), 48);
        assert.equal(await fresh.evaluate(() => document.activeElement === document.querySelectorAll(".compendium-card")[24]), true);
        await fresh.locator('[data-compendium-page="2"]').first().click();
        assert.equal(await cards.count(), 48);
        assert.match(fresh.url(), /page=2/);
        const secondPage = await cards.first().innerText();
        await fresh.reload();
        await fresh.waitForSelector(".compendium-grid-items");
        assert.equal(await cards.first().innerText(), secondPage);
        await fresh.selectOption("#compendium-filter-dlc", "primalDread");
        assert.ok(!fresh.url().includes("page=2"));
        assert.equal(await fresh.evaluate(() => document.activeElement.id), "compendium-filter-dlc");
        await fresh.click("[data-compendium-loadmore]");
        assert.equal(await cards.count(), 44);
        await fresh.reload();
        await fresh.waitForSelector(".compendium-grid-items");
        assert.equal(await cards.count(), 44);
        await fresh.goto(`${base}/index.html?cold#compendium/characters?dlc=primalDread`);
        await fresh.waitForSelector(".compendium-grid-characters");
        assert.equal(await cards.count(), 10);
        ok("图鉴分页最多 48 条，展开焦点、页码、DLC 与刷新一致");

        await fresh.goto(`${base}/index.html?cold#compendium/weapons?q=松肉锤&tier=3`);
        await fresh.waitForSelector(".weapon-tier-table");
        for (const width of [320, 360, 768, 1024]) await layout(width, ".compendium-output");
        const selectedTier = fresh.locator('.weapon-tier-table tr[aria-current="true"]');
        assert.equal(await selectedTier.getAttribute("data-tier"), "T4");
        await fresh.selectOption(".compendium-card .weapon-import select", "weapon_meat_tenderizer_2");
        assert.equal(await selectedTier.getAttribute("data-tier"), "T2");
        await fresh.selectOption(".compendium-card .weapon-import select", "weapon_meat_tenderizer_4");
        await fresh.click(".compendium-import");
        await fresh.waitForSelector("#sim-weapon-source:not([hidden])");
        assert.match(await fresh.innerText("#sim-weapon-source"), /松肉锤.*T4/);
        await fresh.click("#weapon-fields .sim-advanced-group summary");
        const regen = fresh.locator('input[aria-label="生命再生缩放 %"]');
        const original = await regen.inputValue();
        assert.ok(Number(original) > 0);
        await fresh.click('[data-sim-mode="basic"]');
        assert.match(await fresh.innerText("#sim-mode-hint"), /项高级参数/);
        await fresh.click('[data-sim-mode="advanced"]');
        assert.ok(await regen.isVisible());
        await fresh.click("#weapon-fields .reset-group");
        assert.equal(await regen.inputValue(), "0");
        await fresh.click("#sim-undo");
        assert.equal(await regen.inputValue(), original);
        assert.ok(await regen.isVisible());
        ok("新版分阶导入、基础模式提示、高级组展开与恢复后撤销");
      } finally {
        await fresh.close();
      }
    }

    // --- 错误降级：OCR API 不可用时不应崩溃 ---
    // 静态服务器没有 /api/parse-screenshot，页面加载时若尝试调用应优雅降级。
    // 通过确认页面无未捕获异常来验证。
    assert.equal(pageErrors.length, 0, `不应有未捕获异常：${pageErrors.join(" | ")}`);
    ok("错误降级（无未捕获页面异常）");

    // --- 404 响应：只允许预期内的资源（OCR API、favicon）---
    const unexpected404 = notFoundUrls.filter((url) => !isExpectedNotFound(url));
    assert.equal(
      unexpected404.length,
      0,
      `不应有意外 404 资源：${unexpected404.slice(0, 5).join(" | ")}`,
    );
    ok(`404 均为预期资源（${notFoundUrls.length} 条）`);

    // --- 控制台错误：排除资源加载失败（已由 404 检查覆盖）后应为空 ---
    const unexpectedConsole = consoleErrors.filter(
      (t) => !/Failed to load resource/i.test(t) && !isExpectedConsoleError(t),
    );
    assert.equal(
      unexpectedConsole.length,
      0,
      `不应有意外控制台错误：${unexpectedConsole.slice(0, 5).join(" | ")}`,
    );
    ok(`控制台干净（排除资源 404 后 0 条意外错误，原始 ${consoleErrors.length} 条）`);

    console.log(`\n[browserSmoke] 通过 ${passed} 项浏览器烟测。`);
  } finally {
    await context.close();
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error("\n[browserSmoke] 失败：", error.message);
  process.exit(1);
});
