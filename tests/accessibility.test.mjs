// P2-2：自动化可访问性检查（axe-core）+ 键盘可操作性冒烟测试。
//
// 覆盖：
// 1. 对 4 个主路由（#guide / #compendium/characters / #compendium/weapons / #simulator）
//    运行 axe-core，critical / serious 违规即失败。
// 2. 键盘流程：页面导航、图鉴分类切换、搜索、详情展开/折叠、加载更多分页、
//    模拟器数值输入、OCR 控件可达性。
// 3. live region 只在离散事件更新：连续输入不产生重复播报。
//
// 运行：npm run test:a11y（需要已执行 npm run build 生成 public/）

import http from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const publicDir = path.join(root, "public");
const axePath = path.join(root, "node_modules", "axe-core", "axe.min.js");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

// 自定义静态服务器：public/ 构建产物 + /axe.min.js（来自 node_modules）。
// 页面 CSP 只允许 'self' 脚本，bypassCSP 上下文 + 同源注入即可加载 axe。
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const filePath =
    url.pathname === "/axe.min.js"
      ? axePath
      : path.join(publicDir, url.pathname === "/" ? "index.html" : url.pathname);
  try {
    const data = readFileSync(filePath);
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream",
    });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

// 本机 Playwright chromium 可能未安装：依次回退到系统 Chrome / Edge。
let browser;
const launchErrors = [];
for (const options of [undefined, { channel: "chrome" }, { channel: "msedge" }]) {
  try {
    browser = await chromium.launch(options);
    break;
  } catch (error) {
    launchErrors.push(error.message);
  }
}
if (!browser) {
  console.error("没有可用浏览器：", launchErrors.join(" | "));
  server.close();
  process.exit(1);
}

let failed = 0;
function check(ok, label, detail = "") {
  if (ok) {
    console.log(`  ✓ ${label}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  bypassCSP: true,
});
const page = await context.newPage();
// 只模拟本地 OCR 可用状态，验证启用时的键盘路径，不上传文件。
await page.route("**/api/parse-screenshot", (route) =>
  route.request().method() === "GET" ? route.fulfill({ json: { enabled: true, mode: "local" } }) : route.abort());
page.on("pageerror", (error) => {
  failed += 1;
  console.error(`  ✗ pageerror: ${error.message}`);
});

async function loadRoute(hash) {
  await page.goto(`${base}/?a11y=1${hash}`, { waitUntil: "load" });
}

// ---------- 1. axe-core 自动检查 ----------
const routes = [
  { hash: "#guide", wait: ".guide-card" },
  { hash: "#compendium/characters", wait: ".compendium-card" },
  { hash: "#compendium/weapons", wait: ".compendium-card" },
  { hash: "#simulator", wait: "#stats-fields input[type=number]" },
];

console.log("axe-core 自动可访问性检查");
for (const route of routes) {
  await loadRoute(route.hash);
  await page.waitForSelector(route.wait, { timeout: 20000 });
  await page.addScriptTag({ url: `${base}/axe.min.js` });
  const result = await page.evaluate(async () => {
    return await axe.run(document, { resultTypes: ["violations"] });
  });
  const bad = result.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  if (bad.length === 0) {
    console.log(`  ✓ ${route.hash} — 无高严重度问题（低/中 ${result.violations.length}）`);
  } else {
    failed += bad.length;
    for (const v of bad) {
      console.error(`  ✗ ${route.hash} [${v.impact}] ${v.id}: ${v.help}`);
      for (const node of v.nodes.slice(0, 3)) {
        console.error(`      ${node.target.join(" ")}`);
        if (node.failureSummary) console.error(`      ${node.failureSummary.replace(/\n/g, " ")}`);
      }
    }
  }
}

// ---------- 2. 键盘可操作性 ----------
async function activeInfo() {
  return page.evaluate(() => {
    const el = document.activeElement;
    return {
      tag: el?.tagName || "",
      id: el?.id || "",
      text: (el?.textContent || "").trim().slice(0, 40),
      pageLink: el?.dataset?.pageLink || "",
      compendiumTab: el?.dataset?.compendiumTab || "",
      type: el?.type || "",
      cls: String(el?.className || ""),
    };
  });
}

// 连续 Tab 直到焦点满足 predicate；返回焦点信息或 null。
async function tabTo(predicate, maxTabs = 60) {
  for (let i = 0; i < maxTabs; i += 1) {
    await page.keyboard.press("Tab");
    const info = await activeInfo();
    if (predicate(info)) return info;
  }
  return null;
}

console.log("键盘可操作性");
await loadRoute("#guide");
await page.waitForSelector(".guide-card", { timeout: 20000 });

// 导航：Tab 到「图鉴」导航链接，Enter 切换页面
let info = await tabTo((i) => i.pageLink === "compendium");
check(Boolean(info), "Tab 可达「图鉴」导航链接");
await page.keyboard.press("Enter");
await page.waitForSelector('[data-page="compendium"]:not([hidden])', { timeout: 5000 });
check(true, "Enter 切换到图鉴页");

// 分类切换：Tab 到「武器」分类链接，Enter 进入武器详情
info = await tabTo((i) => i.compendiumTab === "weapons");
check(Boolean(info), "Tab 可达「武器」分类");
await page.keyboard.press("Enter");
await page.waitForSelector(".compendium-card", { timeout: 10000 });
check(true, "Enter 进入武器图鉴");

// 搜索：Tab 到搜索框，输入不存在的词，结果计数变化
const beforeCount = await page.locator("[data-compendium-count]").innerText();
info = await tabTo((i) => i.id === "compendium-search");
check(Boolean(info), "Tab 可达图鉴搜索框");
await page.keyboard.type("no-such-entry-xyz");
await page.keyboard.press("Enter");
await page.waitForTimeout(300);
const afterCount = await page.locator("[data-compendium-count]").innerText();
check(beforeCount !== afterCount && /^0 \/ \d+ 条$/.test(afterCount), "搜索输入改变结果计数", `${beforeCount} -> ${afterCount}`);
await page.evaluate(() => document.getElementById("compendium-clear-search")?.click());
await page.waitForTimeout(300);

// 展开/折叠：Tab 到武器卡片 details 的 summary，Enter 切换 open
const detailBefore = await page.evaluate(() => {
  const d = document.querySelector(".compendium-card-detail");
  return d ? d.open : null;
});
info = await tabTo((i) => i.tag === "SUMMARY" && i.text.includes("展开详细属性"));
check(Boolean(info), "Tab 可达详情展开 summary");
if (info) {
  await page.keyboard.press("Enter");
  const detailAfter = await page.evaluate(() => {
    const d = document.querySelector(".compendium-card-detail");
    return d ? d.open : null;
  });
  check(detailBefore !== null && detailBefore !== detailAfter, "Enter 切换详情展开状态", `${detailBefore} -> ${detailAfter}`);
}

// 分页：Tab 到「加载更多」，Enter 后已显示数量增加
const loadmoreText = await page.locator("[data-compendium-loadmore]").first().innerText().catch(() => "");
if (loadmoreText) {
  info = await tabTo((i) => i.cls.includes("button") && i.text.includes("加载更多"), 250);
  check(Boolean(info), "Tab 可达「加载更多」");
  if (info) {
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    check(await page.locator(".compendium-card").count() === 48, "Enter 加载更多后显示 48 张卡片");
    check(await page.evaluate(() => document.activeElement === document.querySelectorAll(".compendium-card")[24]), "焦点落到首张新增卡片");
    const turn = page.locator('[data-compendium-page="2"]').first();
    await turn.focus();
    await page.keyboard.press("Enter");
    check(await page.evaluate(() => document.activeElement === document.querySelector(".compendium-card")), "翻页后焦点移至新页首条");
  }
} else {
  check(true, "武器条目未超过单页数量，跳过加载更多");
}

// 模拟器：Tab 到第一个数值输入，输入后值保留且 live region 不被重复播报
await loadRoute("#simulator");
await page.waitForSelector("#stats-fields input[type=number]", { timeout: 20000 });
const liveBefore = await page.evaluate(() => document.getElementById("calc-live-status")?.textContent || "");
info = await tabTo((i) => i.type === "number", 80);
check(Boolean(info), "Tab 可达模拟器数值输入");
if (info) {
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("150");
  await page.waitForTimeout(300);
  const value = await page.evaluate(() => document.activeElement?.value);
  check(value === "150", "键盘输入后数值保留", `value=${value}`);
  const liveAfter = await page.evaluate(() => document.getElementById("calc-live-status")?.textContent || "");
  check(liveBefore === liveAfter, "连续输入不触发 live region 重复播报");
  // 吸底摘要为连续更新展示区，不应是 live region（离散播报由隐藏的 calc-live-status 负责）
  const stickyLive = await page.evaluate(() => {
    const el = document.getElementById("sim-sticky-summary");
    return el ? el.getAttribute("aria-live") : null;
  });
  check(stickyLive === null, "#sim-sticky-summary 不是 live region", `aria-live=${stickyLive}`);
}

// OCR：文件选择与解析按钮可通过键盘到达
info = await tabTo((i) => i.id === "screenshot-file");
check(Boolean(info), "Tab 可达截图文件选择");
info = await tabTo((i) => i.id === "parse-screenshot");
check(Boolean(info), "Tab 可达「解析并填入」按钮");

// ---------- 汇总 ----------
await context.close();
await browser.close();
server.close();
if (failed > 0) {
  console.error(`\n可访问性测试失败：${failed} 项`);
  process.exit(1);
}
console.log("\n可访问性测试全部通过");
