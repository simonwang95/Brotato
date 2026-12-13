# Brotato Number Lab · 土豆兄弟数值实验台

[**角色攻略**](https://brotato-8dvv.vercel.app/#guide) · [**图鉴**](https://brotato-8dvv.vercel.app/#compendium) · [**角色场景模拟器**](https://brotato-8dvv.vercel.app/#simulator) · [CI 检查](https://github.com/simonwang95/Brotato/actions/workflows/ci.yml)

选好角色后，先看开局路线和前期该买什么。遇到拿不准的道具，可以把武器带入模拟器，按这局的面板比较购买前后的伤害。

数据适配《土豆兄弟》**1.2.0.6**，覆盖原版、深海魔怪和 Primal Dread。在线使用无需安装游戏或配置模型。当前公开站点关闭了截图识别，可以手动输入属性。

[![异种（Variant）的 20 关攻略，展示角色特性、解锁条件、主武器和前期属性](docs/images/brotato-number-lab-guide.jpg)](https://brotato-8dvv.vercel.app/#guide)

## 示例 · 生命再生能让松肉锤多打多少伤害？

[直接预览这组模拟结果][hammer-demo]，或从图鉴自己试一次。预览时可以点「返回我的配置」回到原草稿。

1. 在新的无痕窗口打开 [T4 松肉锤（Meat Tenderizer）](https://brotato-8dvv.vercel.app/#compendium/weapons?q=Meat%20Tenderizer&tier=3)，点「带入模拟器」。
2. 在「角色面板」把生命再生填为 `10`，在「候选道具变化」把生命再生填为 `5`。这里填的是增量。
3. 保持 1 把武器、普通清怪、不取整，其他角色属性和道具变化均为 0。对照下表查看结果。

| 指标 | 购买前 | 购买后 | 变化 |
| --- | ---: | ---: | ---: |
| 生命再生 | 10 | 15 | +5 |
| 单次非暴击伤害 | 85.00 | 90.00 | +5.00 |
| 基础 DPS | 130.37 | 138.04 | +5.88% |
| 普通清怪场景 DPS | 126.74 | 131.72 | +3.93% |

T4 松肉锤有 75 点基础伤害，近战伤害和生命再生的缩放分别为 150% 和 100%。这组面板的近战伤害为 0，所以每加 1 点生命再生，非暴击伤害就增加 1 点。普通清怪预设的敌人平均生命为 80，部分伤害会溢出，因此场景 DPS 的增幅更小。

## 按这局的情况调整

### 选角色和路线

74 个角色均支持「20 关通关」和「无尽模式」。可选危险 0、3、5 和六种偏好。首屏列出路线、主武器、关键道具和前期属性。展开候选卡可查看推荐依据、替代方案和获取条件，页面下方给出第 20 关目标面板。

- **只有一个 DLC** 时，在攻略页选择「原版 + 深海魔怪」或「原版 + Primal Dread」。也可以选择「仅原版」或允许两个 DLC。可在图鉴查看 [Primal Dread 的 10 个角色](https://brotato-8dvv.vercel.app/#compendium/characters?dlc=primalDread)。
- **还没完成解锁** 时，选择「只看默认池」。选择「允许解锁物」会纳入需要通关或挑战的条目。工具读取安装包中的静态条件，不读取玩家存档。
- **判断推荐是否适用** 时，A/B/C 表示同一候选池内的相对排名。证据标签区分官方参数、静态近似、手写策略和待校验内容。推荐分不能预测通关率。

### 从图鉴带入武器

图鉴收录 **96 种武器**（321 条分阶记录）、**288 种物品**和 **17 个套装**。可按中英文名称、套装或标签搜索，再筛选来源、阶级和解锁状态。首批显示 24 条，展开后每页最多 48 条。只匹配一条时自动展开详情。复制地址栏链接即可保留筛选条件和页码。

攻略卡默认带入评分时使用的阶级。图鉴优先使用筛选的阶级，未筛选时用最低可用阶级。两处都能手动改选。**带入只替换武器参数**，保留模拟器的角色面板和战斗场景。攻略评分按目标面板区间的中点估算，实际面板不同，结果也会变化。

### 比较道具收益

- 「角色面板」填当前值，百分比直接填数字，例如 25% 填 `25`。「候选道具变化」只填增减量，例如攻速下降 3% 填 `-3`。输入无效时页面会标出字段，结果沿用最近一次有效值。
- 一次模拟一种武器。同种同阶武器可调整数量，混搭时分别试算。切换「Boss / 精英单体」「普通清怪」「高密度怪潮 / 无尽」，观察穿透、弹射和爆炸在不同敌人密度下的收益。
- 高级模式可调整 **16 类属性缩放**、条件伤害和 **22 项场景参数**。切回基础模式后，高级参数仍然生效。可以按组恢复默认值。
- 有效配置自动保存到当前浏览器。分享链接先预览，修改参数或点「保存为我的草稿」才更新本地草稿。旧版分享链接仍可读取。「撤销」最多回退当前会话中 20 次带入武器、载入示例、恢复默认、清除数据或 OCR 填入操作，逐字输入不计入。

<details>
<summary>计算公式、数据来源和已知限制</summary>

基础 DPS 计算普通命中的每秒期望伤害。武器冷却按每秒 60 帧换算，计算保留完整精度。以下公式采用默认的连续值模式。

```text
缩放后伤害 = 武器基础伤害 + Σ(属性值 × 对应缩放比例)
非暴击伤害 = max(1, 缩放后伤害 × max(0, 1 + 总伤害% / 100))
单次期望伤害 = 非暴击伤害 × (1 - 总暴击率) + 暴击伤害 × 总暴击率
攻击间隔 = 武器基础冷却秒数 / max(0.1, 1 + 攻速% / 100)
基础 DPS = 单次期望伤害 × 每次攻击命中数 × 武器数量 / 攻击间隔
```

总暴击率为面板与武器暴击率之和，限制在 0% 到 100% 之间。场景模型先估算穿透、弹射、爆炸和条件伤害，再考虑敌人护甲、伤害溢出和走位损失，最后加上触发道具、燃烧和结构物的贡献。详见[基础计算](src/calculator.js)和[场景计算](src/scenarioCalculator.js)。

名称、数值、解锁条件和图标来自游戏静态资源，手写攻略也参考了 Brotato Wiki。当前 59 条角色挑战均有简中条件。图鉴额外保留了 `Giant` 的审计说明，当前游戏目录缺少该角色的记录，因此不计入 74 个可选角色。

194 条复杂效果记录中，68 条已读取静态参数，119 条只解码了部分参数，7 条减速区域效果仍需在游戏运行时确认。涉及触发频率、覆盖率或额外命中的结果适合比较趋势。更多假设见[推荐逻辑与版本边界](docs/recommendation-logic.md#本轮校准与版本边界)。

</details>

## 本地运行

需要 Node.js 22 或更高版本。仓库的 `.nvmrc` 指定 Node.js 24，使用 nvm 时可先运行 `nvm use`。在项目根目录执行以下命令，打开 [http://127.0.0.1:5174](http://127.0.0.1:5174)。

```bash
npm ci
npm run start
```

攻略、图鉴和手动模拟使用仓库内的 [data/](data/) 数据，无需游戏安装目录、API 密钥或额外服务。

<details>
<summary>可选功能 · 截图识别（OCR）</summary>

本地开发服务默认启用 OCR。首次配置时运行 `cp -n env.local.example env.local`，在 `env.local` 中设置 `API_URL`、`API_KEY` 和 `MODEL`，指向支持图片输入的 OpenAI 兼容服务，然后重启 `npm run start`。设 `OCR_ENABLED=false` 可关闭。请勿提交 `env.local`。

识别只提取右侧属性栏。支持 PNG、JPEG 和 WebP，单文件上限 25 MiB，最长边 12,000 像素，总像素不超过 2,000 万。宽高比大于 1.2 时取右侧 40%，其余图片保留全图。浏览器压缩成 JPEG 后，服务端会将图片转发给配置的模型。使用外部服务前请检查画面中的隐私信息及调用费用。

生产环境默认关闭。启用时须显式设置 `OCR_ENABLED=true`，配置模型和共享限流所需的 `UPSTASH_REDIS_REST_URL`、`UPSTASH_REDIS_REST_TOKEN`。限流服务不可用时不会调用模型。本地默认超时为 1,200 秒，Vercel 最多等待 285 秒。限额、并发和超时设置见[环境变量示例](env.local.example)及 [Vercel 部署说明](docs/vercel-deployment.md)。

</details>

## 测试与部署

[GitHub Actions](.github/workflows/ci.yml) 在推送到 `main` 或提交面向 `main` 的 PR 时，用 Node.js 22 和 24 检查语法、代码差异、单元测试、数据、构建产物、浏览器交互和可访问性。

```bash
npm test
npm run build
npm run verify:build

# 首次运行浏览器测试前安装 Chromium
npx playwright install chromium
npm run test:browser
npm run test:a11y
```

浏览器测试会自行启动临时服务，使用最近一次构建的 `public/`。如需手动预览静态站点，先停止占用 5174 端口的开发服务，再运行 `npm run start:static`。此命令需要 Python 3，静态服务不提供 OCR 接口。

Vercel 安装命令使用 `npm ci --include=dev`，构建命令使用 `npm run build`，输出目录为 `public/`。构建时压缩 JS、CSS 和 JSON，按内容哈希复用相同图片。`public/` 由构建生成，无需提交。详见[图片与静态资源](docs/assets-and-deployment.md)和 [Vercel 部署清单](docs/vercel-deployment.md)。

发布后运行以下命令，检查页面、脚本、数据、图片和 OCR 接口状态。`--api` 只发送状态查询，不上传截图。检查纯静态站点时去掉该参数并替换站点地址。

```bash
npm run health:check -- --base https://brotato-8dvv.vercel.app --api
```

页面和构建版本取自 [package.json](package.json) 的 `version`，发布标签沿用 `vX.Y.Z`。构建清单 `public/data/manifest.json` 中的 `dataVersion` 由数据文件哈希生成。游戏版本记录在[官方目录](data/official-catalog.json)的 `sourceMetadata.productVersion` 字段。

## 维护游戏数据

只在重新抽取资源或核对安装包名称时需要本机游戏。脚本默认读取 macOS Steam 目录 `~/Library/Application Support/Steam/steamapps/common/Brotato`。若安装在其他位置，将 `BROTATO_INSTALL_DIR` 指向包含 `Brotato.app` 的目录。

1.2.0.6 的 `Brotato.pck` 已包含两套 DLC 资源，抽取时按内容归属标注来源。旧版双包布局还需要 `BrotatoAbyssalTerrors.pck`。无需上传安装包或存档。

```bash
# 在暂存目录试抽取，不改写仓库数据
node scripts/extract-all.mjs

# 确认使用正确的游戏版本后，再更新仓库数据
npm run extract:all
npm run unlocks:pending
npm run verify:names
npm run official-data:diff
```

完整抽取先在暂存目录生成目录、图片、本地化、解锁条件和复杂效果清单，组合校验通过后才替换 `data/`。随后同步 `src/officialUnlocks.js`，并与 `HEAD` 比较。提交前请审阅数据差异和推荐变化。

| 维护任务 | 命令 |
| --- | --- |
| 检查攻略与目录映射、图鉴效果、解锁和本地化 | `npm run verify:catalog`、`npm run verify:effects`、`npm run verify:unlocks`、`npm run localization:coverage` |
| 复核 74 个角色的两种模式，共 148 组推荐 | `npm run verify:recommendations`（已包含在 `npm test` 中） |
| 重建目录并刷新图片路径，或只更新图片 | `npm run extract:catalog`、`npm run extract:assets` |
| 单独更新本地化或解锁条件 | `npm run extract:localization`、`npm run extract:unlocks` |
| 更新复杂效果清单 | `npm run report:effect-decoding` |
| 与指定提交比较数据，忽略单纯的抽取时间变化 | `node scripts/compare-official-data.mjs --ref HEAD~1` |

推荐快照用于发现排序变化。确认变更原因并审阅结果后，再用 `node scripts/generate-recommendation-baseline.mjs` 更新基准。维护细节见[攻略生成规则](docs/strategy-generator.md)、[推荐逻辑](docs/recommendation-logic.md)和[修复与优化记录](docs/remediation-plan.md)。

[hammer-demo]: https://brotato-8dvv.vercel.app/#simulator?v=2&name=%E6%9D%BE%E8%82%89%E9%94%A4%EF%BC%88Meat+Tenderizer%EF%BC%89&id=weapon_meat_tenderizer_4&c=ranger&m=advanced&n=0%2C10%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0&w=1%2C75%2C0.6666666666666666%2C1%2C0%2C0.5%2C0%2C0.5%2C0%2C1%2C3%2C1.75%2C0%2C0%2C0%2C0&sc=150%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C100&d=0%2C5%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0&x=0%2C0%2C0%2C0%2C50%2C0%2C3%2C1%2C0%2C0%2C0%2C1%2C0.5%2C0%2C10%2C1.5%2C100%2C100%2C85%2C1%2C0.35%2C35&r=none&s=normalWave&e=none&p=ranger&q=normal20&fl=danger0&dl=allowDlc&ul=allowUnlocks&pf=stable
