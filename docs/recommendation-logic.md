# 推荐逻辑维护文档

这份文档维护攻略生成器的推荐逻辑。目标是让角色攻略、数值模型和后续截图输入保持同一套解释口径。

## 输入

当前页面支持：

- 角色：来自 `src/strategyData/index.js` 的 `CHARACTER_GUIDES`。
- 模式：20 关通关 / 无尽模式。
- 危险等级：危险 0 / 3 / 5，用于提高生存类第 20 关目标。
- DLC 可选全部、仅原版、原版加深海魔怪、原版加 Primal Dread。筛选依据为官方目录的 `sourcePackage`。
- 稀有解锁物：允许解锁物 / 只看默认池，用官方目录的 `unlockedByDefault` 过滤。
- 偏好：稳健通关、极限输出、工程流、元素流、远程流、近战流，用关键词、武器/道具标签和路线标签调整推荐排序。

## 数据来源

- 手写攻略数据：`src/strategyData/index.js`。
- 官方武器/道具目录：`data/official-catalog.json`。
- 官方武器/道具中文名：`data/official-localization.json`。
- 官方角色解锁映射：`data/official-unlocks.json`。
- 生成的角色解锁模块：`src/officialUnlocks.js`，由 `npm run extract:unlocks` 从上述 JSON 单向同步。
- 效果解码边界清单：`data/official-effect-decoding.json`。
- 目录匹配逻辑：`src/officialCatalog.js`。
- 生成逻辑：`src/strategyGenerator/index.js`。

手写推荐负责策略判断；官方目录负责校验来源、阶数、价格、默认解锁和掉落池状态。
新增角色如果尚未逐条校验解锁条件，`unlock` 必须保守标注为待校验，不能猜测为默认可用。

全图鉴本地化是后续“最优解评分”的基础。当前维护状态：

- `data/official-catalog.json` 先提供完整角色/武器/道具 `nameKey`、来源包、阶数、价格、套装和效果路径。
- `data/official-localization.json` 维护 `nameKey -> 官方中文名`，由本机安装包的英文/中文 translation 资源合并生成。
- `src/strategyData/index.js` 只维护当前策略会引用到的类型、定位、路线说明和推荐理由；角色 `unlock` 文案统一由 `data/official-unlocks.json` 生成 `src/officialUnlocks.js`，避免手写攻略文案和官方静态条件漂移。
- `data/official-unlocks.json` 由 `npm run extract:unlocks` 从安装包静态 challenge / achievement 资源生成。该数据不读取玩家存档，不受本机解锁进度影响。原版 CSV 未覆盖的描述会按 `descriptionKey` 查询简中 `PHashTranslation`，并用 challenge 的 `value`、`stat`、`additional_args` 展开占位符。当前 59 条记录全部有 `verified-static-text` 简中条件。
- 静态文本非空不代表语义必然正确。若同一条 challenge 的官方英文和简中条件明确冲突，抽取器会在记录的 `textCorrection` 中保留原始简中、英文条件和纠正原因，再由同一份 JSON 生成攻略文案；当前已审计 `chal_hungry` 的 consumables/武器冲突。
- `data/official-unlock-pending.json` 由 `npm run unlocks:pending` 从 `data/official-unlocks.json` 的 `pending-text` 记录派生。当前清单为 0 条；后续新增但无法可靠读取的文本仍会保留 source package、官方角色 key、攻略维护状态、challenge key、数值和核验动作。
- `npm run localization:coverage` 用来检查官方图鉴里还有哪些角色、武器、道具没有进入本地化维护表。
- `npm run extract:localization` 可以重新从本机安装包生成本地化表。脚本优先用官方 `nameKey` 按 Godot 双哈希规则直接查询未压缩简中消息，不再用跨语言内部哈希碰撞做名称 join；当前 457 条来自 `translation-key`，仅 `ITEM_RETROMATIONS_HOODIE` 使用已确认的 `manual-override`。
- 当前本地化表已覆盖官方目录里的 96 个武器、288 个物品和 74/74 个角色。后续如果官方目录新增条目，无法可靠读取的名称要继续留在覆盖率报告中，不要凭直觉填入。
- `data/official-catalog.json`、`data/official-localization.json` 和 `data/official-unlocks.json` 都携带 `sourceMetadata`：包括抽取器版本、抽取时间、产品版本、输入包大小和 SHA-256；证据边界明确为静态安装包，不包含存档或当前解锁进度。
- `npm run official-data:diff` 默认将工作区的目录（含按 `setId` 比较的套装）、本地化、解锁和复杂效果记录与 `HEAD` 比较，报告记录新增/删除/修改以及提取器版本、产品版本、输入包哈希变化。纯 `extractedAt` 变化不会形成语义差异；可用 `--ref <git-ref>` 更换基线，或用 `--fail-on-change` 供自动校验拦截未审计更新。
- 角色图鉴特性来自官方目录里的 stat/effect key。目录抽取器只从最终 `[resource]` 读取主效果字段，避免把前置 `[sub_resource]` 的 `arg_key/arg_value` 当成主效果；可稳定读取的 `key/value/statScaled/nbStatScaled/stat/statNb` 以及关联武器、爆炸、燃烧和地雷资源参数会精确格式化，仍无法解释的内部参数才保守显示。
- `data/official-effect-decoding.json` 记录每个已命中的复杂效果的 `resourcePath`、`effectKey`、脚本路径、静态参数、子效果、影响边界和状态。生成器复用图鉴格式化函数，所有仍显示“待解码/未知”的效果都会进入清单；专门规则未覆盖的条目归入 `unclassified-runtime-effect`，不能静默遗漏。当前 194 条记录中有 68 条 `decoded-static-parameters`、119 条 `partial-static-decode` 和 7 条 `pending-runtime-decode`，未分类记录为 0。宠物静态模型明确不假设触发次数、命中率、宠物数量或存活时间；地雷使用父资源的生成间隔而不是内部伤害资源冷却。`Giant Belt` 已由 `value/value2` 与官方简中模板确认普通目标当前生命 10%、Boss/精英 1%，但仍只作为当前生命伤害潜力，不伪装成固定 DPS。
- `npm run verify:unlocks` 用来校验策略层的默认解锁、需解锁和掉落池文案是否与官方目录状态冲突。脚本也会反向列出已抽到但策略层未维护的官方角色解锁记录；当前 Beast Master/Wounded 已有攻略模板，因此 warning 为 0。`Giant / CHARACTER_GIANT` 当前是记录在 `data/official-character-catalog-gaps.json` 的官方角色目录缺口，校验时单独列入 `Audited catalog gaps`，不按普通 warning 或映射失败处理。

## 本轮校准与版本边界

2026-12-12 按 `1.2.0.6` 目录复核 74 个角色的普通和无尽模式，共 148 组。与 `f4ec90e` 的 128 组旧攻略相比，91 组的武器前五因新增候选发生变化，例如幸运星的潘笛、工程师的锥子和撬棍。旧角色首选武器和物品前八均未改变。推荐分用于同一候选池内的比较，无法代替实战胜率。

- 321 条武器记录共使用 16 种缩放。生命再生在分享协议末尾追加，旧版 4 位与 15 位缩放参数都能读取。场景评分使用该角色目标区间的中点，未给目标的属性（例如角色等级）按 0 计算。模拟器仅导入武器，保留玩家当前面板和所选场景。
- 高生命加成沿用 Boss 50%、普通 25%、怪潮 20% 的命中占比假设。低生命加成按线性掉血初估，镰刀的额外伤害在目标生命低于 30% 时生效，默认采用 30% 命中占比。可以在高级武器参数中调整。
- 附带投射物或燃烧与目标属性匹配时，只有主效果未覆盖的属性可以额外贡献 1 分，属性协同合计上限为 8 分。该加分不改变武器类型，也不将额外命中或燃烧跳数计入固定 DPS。
- 砖块各阶命中破损概率均为 1%，掉落材料分别为 10、30、75、200。粒子加速器的命中减速与工程学关联，实际减速幅度和持续时间仍待确认。减速区域的 7 条记录只确认了作用于投射物周围的敌人。
- `npm run verify:recommendations` 覆盖 1,139 张武器卡、完整候选池、实际评分阶级、1,902 项前列候选和 352 项禁用约束。正向快照由模型输出冻结，需先审阅变更原因，再运行 `node scripts/generate-recommendation-baseline.mjs`。目录系数验算和角色禁用断言独立于快照。

### 1.2.0.6 合并包与机制边界

新版主包包含两个 DLC。抽取器验证两套内容索引与 DLC 标记，按道具集成员标注每条记录的逻辑来源，物理输入只计一份主包。旧独立包布局仍需同时提供原版和深海魔怪。689 条记录中原版占 465 条，深海魔怪占 104 条，Primal Dread 占 120 条。旧目录的 258 条武器基础 `stats` 均未变化。游侠等五名角色的固定初始武器改为额外选择，幸存者从箱子获取武器。

DLC 筛选可保留任一扩展与原版。对机械或异变限定角色，推荐前先排除相反路线的道具记录。孵化中间态、已使用的扫描仪等非掉落记录保留在图鉴。火焰池、回程命中、碳纤维弓的随机分支和进化收益只展示静态条件，未假设额外命中次数。

CI 用 PR 的基线提交或推送前的提交检查空白与数据变化。有效的数据变动列入报告，无法比较、空白错误或回归检查失败会阻止通过。

## 推荐流程

1. 根据角色和模式读取基础计划，按危险等级调整最大生命、护甲、闪避、生命再生、生命窃取和移速目标。
2. 按角色的武器栏、近战和远程限制、最低和最高阶级过滤分阶记录，再生成手写推荐的目录摘要。
3. 如果官方目录已载入，把 96 个武器和 288 个物品按 `nameKey` 扩展成补充候选池；候选必须与手写路线标签、武器套装或角色目标数值有明确交集。
4. 按 DLC 输入过滤非原版内容。
5. 按解锁物输入过滤非默认解锁内容。
6. 按评分器对保留下来的条目排序。评分器会同时读取候选自身的 `tags`、计划附加的 `routeTags`、手写优先级、偏好关键词、官方解锁/掉落状态、稀有度、价格、套装、官方数值效果、场景模型收益和模式目标。
7. 对每种武器保留场景评分所用的记录 `scoredRecord`，供攻略卡默认带入。
8. 输出排序后的 Top 推荐武器、关键道具、属性优先级、第 20 关目标、节奏说明和资料状态。

`routeTags` 用来表达角色计划的整体路线，例如 `["Engineering", "Ranged"]`。它不会替代武器或道具自身标签，而是让道具这类没有武器套装标签的候选也能参与偏好排序。新增角色时，推荐写入 2-3 个稳定标签，避免每个推荐理由都塞关键词。

每个推荐条目会输出：

- `recommendationScore`：当前输入下的排序分数。
- `recommendationReasons`：最多 12 条主要命中原因，例如偏好关键词、候选标签、路线标签、手写优先级、解锁/掉落修正、稀有度/价格修正、套装修正、官方数值匹配角色目标、角色联动、场景模型收益或机制修正。

页面会把这些原因按列表展示在推荐卡片中，并保留图鉴图片/名称链接，方便从攻略推荐跳到对应武器或道具图鉴核对属性。

评分权重的维护原则：

- 手写 `主推荐` / `核心` 是基础路线判断，权重要高于普通关键词。
- 手写路线候选有额外基础分，保证主路线稳定；官方补充候选主要用来发现同套装、同属性或同机制的遗漏项。
- 候选自身标签命中偏好，比仅靠 `routeTags` 命中更重要。
- `routeTags` 主要用于让关键道具跟随角色路线，而不是让所有候选无差别上分。
- 官方目录显示默认解锁或可掉落时，会得到小幅稳定性加分；需解锁或不进掉落池的条目会保守降分，但在允许解锁物时仍可作为路线目标出现。
- 稀有度和价格会作为可得性修正：低阶低价条目更适合前中期成型；高阶高价条目在普通通关中更保守，在无尽后期可保留成长价值。
- 官方效果或武器缩放命中角色属性优先级/第 20 关目标时，会得到数值协同加分。
- 官方武器记录会转换为 `scenario model` 输入，用角色目标面板中位数估算普通清怪、无尽怪潮或 Boss 单体的有效清场分。该分数用于排序和解释，但权重低于手写主线。
- 支持的触发道具会用 `calculateItemEffectDps` 估算场景 DPS、经济/成长收益或续航潜力。推荐器会优先从官方 effect 字段动态生成模型：`chance_stat_damage_effect` 会按 `dmg_when_death` / `dmg_when_pickup_gold` / `dmg_on_dodge` 区分击杀、拾取和闪避触发伤害；`gold_on_crit_kill`、`chance_double_gold`、`instant_gold_attracting`、`harvesting_growth`、`item_box_gold`、`recycling_gains`、`extra_item_in_crate`、`loot_alien_chance`、`extra_loot_aliens_next_wave`、`effect_gain_pct_gold_start_wave_limited`、`stats_end_of_wave`、`stats_next_wave`、`piercing`、`pierce_on_crit`、`items_price`、`free_rerolls`、`reroll_price` 会分别生成暴击材料、拾取双倍材料、拾取频率、收获成长、箱子材料、单次回收材料、箱子额外道具、战利品外星人、波次存钱、每波属性成长、下一波经验、贯通覆盖、暴击贯通覆盖和商店效率模型；手写 `ITEM_EFFECTS` 只作为静态计算器兜底。
- 宠物物品会读取官方 `relatedResources` 中的武器、爆炸、燃烧和地雷参数。当前只用静态伤害/冷却与明确的 `statScaled` 做“单只宠物”保守 DPS：不推断宠物数量、触发率、命中率、攻击目标选择或存活时间；因此该模型适合作为排序回归，不是战斗模拟。
- 官方 `EFFECT_GAIN_STAT_FOR_EVERY*` 类道具会进入“官方自定义成长潜力”模型。推荐器读取主资源里的收益 `key/value` 与缩放来源 `statScaled/nbStatScaled`，例如 `Power Generator` 每点移速提供总伤害、`Pearl` 随永久幸运成长、`Stone Skin` 随护甲放大；只有主资源仍未给出收益目标时才退回保守的“官方自定义收益”，不会从 SubResource 参数猜公式。
- 自定义成长潜力只在角色属性优先级明确重视该缩放来源、且第 20 关目标达到最低阈值时加分。这样 Speedy 会解释 `Power Generator` 的移速成长，Lucky 的高幸运路线可以吸收幸运来源，但普通角色不会因为都有一点移速目标而泛化推荐发电机。
- 官方道具补充候选默认展示手写关键道具外的前 24 个高分候选，让 `Crown`、`Bag`、`Recycling Machine`、`Treasure Map`、`Lure`、`Adrenaline`、`Cute Monkey`、`Dangerous Bunny` 这类非手写但强协同的经济或续航道具能进入对应路线推荐。
- 每波结束属性成长只会在正向属性命中角色目标时加分。例如 `Robot Arm（机械臂）` 的官方 `stats_end_of_wave` 会在 Builder 工程路线解释为工程学每波成长；同一条目里的负面生命成长不会变成推荐加分。
- 下一波经验类道具从官方 `stats_next_wave` 里读取 `xp_gain`，再用同一批下一波敌人生命、伤害或速度字段做风险折扣。例如 `Peacock（孔雀）` 会输出“下一波经验潜力”，但只在收获路线中转成经济分；`Celery Tea（芹菜茶）` 同时有 `stats_end_of_wave` 时优先走长期每波成长解释，避免把短期冲刺写成长期收益。
- 贯通类道具从官方 `piercing` 和 `pierce_on_crit` 字段生成覆盖潜力。例如 `Bandana（头巾）` 和 `Sharp Bullet（尖头子弹）` 会按场景直线目标数估算怪潮覆盖；`Eyepatch（眼罩）` 这类暴击贯通还会按角色目标暴击率折算。该分数是覆盖修正，不当作直接伤害 DPS。
- Boss / 高生命条件伤害会读取官方 `damage_against_bosses`、`bonus_damage_against_targets_above_hp` 和 `giant_crit_damage`。`Small Fish（小鱼）` 的 75%、`Sickle（镰刀）` 的 30%、`Trident（三叉戟）` 的 80% 生命阈值已经从 `value2` 解码；场景持续时间仍分别按 Boss / 普通清怪 / 怪潮的 50% / 25% / 20% 假设折算。`Giant Belt（巨型带）` 在 Boss 场景使用官方 1% 参数而不是普通目标 10%，并结合角色目标暴击率形成潜力分；由于缺少具体敌人当前生命曲线，不写成固定 DPS。
- 商店效率类道具从官方 `items_price`、`free_rerolls`、`reroll_price` 字段生成经济潜力。例如 `Coupon（优惠券）` 解释物品折扣，`Dangerous Bunny（危险兔子）` 解释免费刷新，`Spyglass（望远镜）` 解释刷新折扣；这些只在收获或幸运路线中转成场景分。
- 拾取吸附本身仍输出拾取频率收益，不对普通角色伪装成伤害 DPS。对 Lucky，推荐器会额外读取角色静态效果中的 75% 拾取触发、15% 幸运伤害和幸运获取 `+25%`，再计算候选的幸运、总伤害或吸附带来的边际 DPS；例如普通清怪目标面板下 `Sifd's Relic` 的 100% 吸附约增加 `39.9 DPS`，无尽目标面板下约增加 `161.4 DPS`。
- 击杀、暴击击杀、拾取、消耗品和闪避治疗会从官方效果 key 动态生成续航模型。例如 `Goblet（高脚杯）` 按 `heal_on_kill` 与场景击杀频率估算，`Tentacle（触手）` 会把 `heal_on_crit_kill`、自带暴击率和角色目标暴击率合并，`Cute Monkey` 按拾取材料治疗概率估算，`Lemonade` / `Weird Food` 按消耗品即时治疗估算，`Jerky` 会合并官方 `consumable_heal` 和 `consumable_heal_over_time`，`Adrenaline` 按角色目标闪避与触发概率估算；这些只输出“治疗期望/续航潜力”，不计入伤害 DPS。
- `enemy_fruit_drops` 会生成额外消耗品机会模型，例如 `Fruit Basket（果篮）` 按场景击杀频率输出额外消耗品/秒，并在 Druid 这类攻略文本明确强调水果或消耗品的路线中获得机制分。静态目录没有提供每个水果的具体治疗量，因此该模型不会伪装成生命/秒；果篮的 `-3` 生命恢复也不会产生正向续航协同。
- 回收与箱子道具保持各自的官方计量单位：`Recycling Machine（回收装置）` 的 `recycling_gains=35` 解释为每次回收额外 35 材料，不当作 35%；`Treasure Map（藏宝图）` 的 20% 和 `Pearl（珍珠）` 的 3% 分别换算成每箱 `0.20` 个随机道具与 `0.03` 个同名道具期望，不假设一局箱子数。珍珠仍同时保留官方永久幸运成长潜力。
- 战利品外星人道具使用静态机会分，不伪造材料/秒。`Lure（鱼饵）` 保留下一波 `+2` 个的官方计数；`Whistle（哨子）` 使用 `loot_alien_chance=50`，并用 `loot_alien_speed=20` 作追逐风险折扣。安装包能确认战利品外星人有掉落资源，但没有为推荐器提供稳定的每局触发次数，因此理由只展示机会、数量和风险字段。
- 诅咒经济和敌人风险道具会从官方 `gold_on_cursed_enemy_kill`、`enemy_gold_drops`、`curse_locked_items`、`stat_curse`、`number_of_enemies`、`enemy_health`、`enemy_damage` 组合出风险调整后的经济潜力。例如 `Black Flag` 会解释诅咒击杀材料潜力，`Fish Hook` 会解释锁定物品诅咒潜力；这些同样只作为经济/风险评分，不计入伤害 DPS。
- 爆炸、燃烧和结构物支持道具会从官方 `explosion_damage`、`explosion_size`、`burning_spread`、`burning_enemy_hp_percent_damage`、`structure_attack_speed`、`structures_cooldown_reduction`、`structures_can_crit` 和 turret/structure 脚本路径生成覆盖潜力。例如 `Snake` 会解释燃烧覆盖，`Dynamite` 会解释爆炸覆盖，`Turret` 会解释结构物输出；`Pile of Books（一堆书）` 会把角色目标暴击率与自带暴击率合并，按默认 2 倍暴击估算结构物期望倍率。由于官方资源里仍缺少完整炮塔/燃烧内部参数，这些是排序修正和解释，不当作精确 DPS。
- 机制修正用于表达纯 DPS 不容易覆盖的价值。例如 Lucky 路线会额外重视幸运缩放，官方 `stat_luck` 武器缩放会被解释为高幸运路线收益，Lute 的百分比伤害会被视作能放大拾取/击杀触发收益；`Cyberball` 会按官方 `dmg_when_death` 作为击杀触发、25% 幸运伤害估算，`Baby Elephant` 会按 `dmg_when_pickup_gold` 作为拾取触发估算。幽魂斧、幽魂燧石和幽魂节杖分别读取官方 `stat/stat_nb`，按逐阶每 `20/18/16/12` 次该武器击杀获得 `+1` 总伤害、攻速或最大生命，并换算为每 100 次该武器击杀约 `+5.0` 到 `+8.3`；模型不猜每波有多少击杀归属于某一把武器。
- 官方候选会读取套装、效果和当前角色资源。例如幽魂路线只会吸收幽魂套装补充项，避免普通近战武器仅凭近战缩放混入；骑士路线会读取官方“每 1 护甲 `+2` 近战伤害”，按目标护甲量化所有近战武器的角色联动，并执行“不能持有远程武器”过滤。Sword 仍依靠手写主线、剑类/中世纪双套装和 T2 起步保持骑士首选，而不是把护甲转换误写成剑本身的缩放。
- 官方属性协同只把正值或无符号的机制字段当作正向匹配；例如 `Small Fish` 的 `-3%` 攻速和 `Metal Detector（金属探测器）` 的 `-5%` 总伤害不会再产生攻速/伤害协同分。袋子和金属探测器分别通过箱子材料、拾取双倍材料的真实机制获得经济路线分。
- 无尽模式会小幅偏好成长、拾取、经济、幸运、弹射、贯通、范围和诅咒收益；20 关通关会小幅偏好稳定阈值。

`npm run verify:recommendations` 固定检查 Lucky、Knight、Ghost、Engineer、Beast Master 在普通 20 波和无尽模式下的前 5 武器、前 8 道具，并扫描全部角色，禁止输出误导性的 `触发伤害 0 DPS`。评分调整导致基线变化时，应先逐条审查推荐理由，再有意识地更新测试基线。

推荐武器和关键道具必须带属性说明。当前由 `src/strategyGenerator/index.js` 根据武器标签、武器类型和道具定位自动生成；后续精修时可以在数据层加入手写 `statNote` 覆盖。

推荐武器必须考虑武器套装：

- 官方目录的 `setPaths` 是首选来源，手写 `tags` 是未载入 catalog 时的兜底。
- 套装说明由 `setNote` 暴露到页面，用于解释为什么推荐某条武器路线。
- 例如 `Sword（剑）` 同时属于剑类和中世纪套装，适合 `Knight（骑士）` 的护甲近战路线。
- `Ghost Axe（幽魂斧）`、`Ghost Flint（幽魂燧石）`、`Ghost Scepter（幽魂节杖）` 属于幽魂套装，适合 `Ghost（幽灵）` 的闪避和击杀成长路线。

本轮推荐修正还加入了更贴合角色机制的武器：

- `Hunter（猎人）` 优先 `Crossbow（十字弓）`，解锁后关注 `Sniper Gun（狙击手枪）`。
- `Crazy（狂战士）` 除近战小刀/盗贼匕首外，加入 `Shuriken（手里剑）` 作为精准暴击的远程分支。
- `Knight（骑士）` 除 `Sword（剑）` 外，加入 `Spiky Shield（尖刺盾）` 作为护甲转输出的替代路线。

## DLC 角色接入

已接入深海魔怪 DLC 角色：

- `Sailor（水手）`：海军/重型近战，优先 `Anchor（锚）`。
- `Captain（船长）`：海军/剑类近战，解锁后关注 `Captain's Sword（船长的剑）`。
- `Builder（建造者）`：特殊炮塔工程，围绕最佳远程武器和工程学。
- `Chef（厨师）`：消耗品、燃烧和回复节奏。
- `Diver（潜水员）`：近距远程、海军和拾取节奏。
- `Curious（好奇之人）`：重复购买和经济成长。
- `Giant（巨人）`：仅保留历史策略和官方目录缺口审计，不进入普通攻略或模拟器角色选择器。
- `Ogre（食人魔）`：受压环境下的重型/钝器近战。
- `Dwarf（矮人）`：钝器、工具和重型成长路线。
- `Creature（生物）`：原始/精准高频近战。
- `Gangster（匪徒）`：商店风险和经济滚动。
- `Romantic（浪漫之人）`：乐器、远程控制和魅惑路线。
- `Druid（德鲁伊）`：收获、消耗品和成长循环。
- `Hiker（徒步旅行者）`：行走经济和高移速路线。
- `Buccaneer（海盗）`：海军远程和距离击杀经济；已用 `CHAL_STAT_DESC` 静态模板确认达到 100% 拾取范围后解锁。
- `Baby（宝宝）`：低持有上限与高频武器轮换路线。
- `Technomage（科技法师）`：元素伤害与结构物联动路线。
- `Vagabond（浪客）`：套装切换和多路线适配。
- `Vampire（吸血鬼）`：生命消耗、治疗与伤害转换路线。

DLC 角色的官方中文名来自本机安装包中的两套 DLC 数据；默认/需解锁状态已用官方目录校验。`npm run extract:unlocks` 会映射 DLC challenge 奖励角色，并按 Godot `OptimizedTranslation` 的双哈希查表规则读取未压缩简中消息。当前 59 条静态角色挑战均已得到 verified-static-text；Beast Master 与 Wounded 已同步精确条件并完成宠物流/一击即死攻略模板。`Giant（巨人）` 当前不在 base+DLC 官方角色目录中，缺口证据记录在 `data/official-character-catalog-gaps.json`；图鉴和校验报告保留该证据，默认角色选择 API 则隐藏它。

## 推荐性能复核

生成攻略时先过滤角色不可用的记录，再按类型和 `nameKey` 建索引。索引只在当次计算中使用，切换角色、DLC 或替换目录时重新生成。

2026-12-13 使用 Node 24、相同的 1.2.0.6 目录与默认设置，依次生成 74 个角色的普通与无尽攻略。每个版本连续跑三轮，148 组总耗时的中位数从 1,348 毫秒降到 1,105 毫秒。每轮均生成 1,139 张可带入武器卡。该结果是本机生成器测量，未包含网络或浏览器绘制。

## Lucky（幸运星）规则

Lucky 的核心不是单纯远程伤害，而是高幸运、高拾取频率和触发类伤害。

当前维护原则：

- `Lute（琉特琴）` 在允许 DLC 时应优先显示。
- `Lute（琉特琴）` 和 `Flute（长笛）` 这类官方 `stat_luck` 缩放武器会输出 Lucky 高幸运路线的机制修正。
- `Cyberball（赛博球）`、`Baby Elephant（象宝宝）`、`Baby with a Beard（长胡子的婴儿）` 是触发伤害核心。
- `Baby Gecko（壁虎宝宝）` 和 `Sifd's Relic（圣物）` 同时进入拾取频率模型与 Lucky 角色被动边际 DPS 模型。
- 总伤害百分比应高于远程伤害优先级，因为它会放大拾取/击杀触发类伤害。
- 无尽第 20 关幸运目标当前维护为 `300 - 550`，普通 20 关为 `180 - 320`。

## 截图/照片输入规划

当前先做最稳的一步：截图/照片只作为右侧“属性”面板 OCR，不直接识别角色、武器栏、道具栏或商店候选。

当前流程：

1. 玩家手动选择当前角色，避免模型猜错角色。
2. 上传局内截图或照片。
3. 服务端调用 OpenAI 兼容视觉模型，只要求读取右侧属性栏的属性名和数字。
4. 模型输出 `statsOcr: [{ label, value }]`。
5. 前端把中文属性名映射到内部字段，例如 `最大生命值 -> maxHp`、`%伤害 -> damagePercent`、`幸运 -> luck`。
6. 如果模型返回长文本，前端会兜底从中文属性名和 `stats.xxx` 行里提取数字。

当前不把截图输入接入推荐规则，只用于填充模拟器属性面板。这样比一次性识别整局信息更稳定，也更容易人工核对。

后续如果继续扩展，再拆成三层：

1. 专门 OCR：分别裁剪属性栏、武器栏、道具栏和商店候选。
2. 结构化归一：映射到内部字段，例如 `characterId`、`modeId`、`stats`、`weapons`、`ownedItems`、`shopCandidates`。
3. 推荐生成：把结构化局面作为额外输入，调整推荐权重。

截图输入不应直接改写推荐规则，而应生成一个 `currentRunContext`：

```js
const currentRunContext = {
  wave: 12,
  characterId: "lucky",
  modeId: "endless",
  stats: {
    luck: 210,
    damagePercent: 65
  },
  ownedItems: ["cyberball", "babyGecko"],
  shopCandidates: ["sifdsRelic", "babyElephant"]
};
```

推荐器后续可以基于 `currentRunContext` 做局内建议，例如“买圣物优先于普通远程伤害”。
