import { SCALING_FIELD_SCHEMAS } from "../fieldSchema.js";
import { formatSetBonusEffects } from "../compendium/index.js";
import { DECODE_STATUS_LABELS, EVIDENCE_LEVELS, TIER_LABELS } from "../strategyGenerator/index.js";
import { escapeHtml, renderList, renderPills } from "../renderUtils.js";

export function formatNumber(value, digits = 2) {
  const number = Number(value);
  // 非有限值不再静默显示为 0：NaN 显示 “—”，±Infinity 显示 “±∞”（P1-3）。
  if (Number.isNaN(number)) return "—";
  if (!Number.isFinite(number)) return number > 0 ? "∞" : "-∞";
  return number.toLocaleString("zh-CN", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

export function compendiumDetailHref(kind, query, nameKey) {
  const tab = kind === "weapon" ? "weapons" : kind === "character" ? "characters" : "items";
  return `#compendium/${tab}?q=${encodeURIComponent(query)}${nameKey ? `&id=${encodeURIComponent(nameKey)}` : ""}`;
}

export function firstOfficialImagePath(official) {
  return official?.records?.find((record) => record.imageAssetPath)?.imageAssetPath ?? null;
}

export function renderPriorityList(title, items) {
  return `
    <div class="priority-block">
      <h4>${escapeHtml(title)}</h4>
      ${renderList(items)}
    </div>
  `;
}

export function renderCandidateBadges(candidate) {
  const tier = candidate.tier ?? "core";
  const evidence = candidate.evidenceLevel ?? "static-approx";
  const grade = candidate.grade ?? "C";
  const evidenceMeta = EVIDENCE_LEVELS[evidence] ?? EVIDENCE_LEVELS["static-approx"];
  const tierLabel = TIER_LABELS[tier] ?? tier;
  return `
    <span class="badge badge-tier tier-${tier}">${escapeHtml(tierLabel)}</span>
    <span class="badge badge-evidence evidence-${evidence}" title="${escapeHtml(evidenceMeta.hint)}">${escapeHtml(evidenceMeta.label)}</span>
    <span class="badge badge-grade grade-${grade}" title="相对等级：按当前候选池内排序，非跨角色绝对分">等级 ${escapeHtml(grade)}</span>
  `;
}

// P1-5：评分理由默认折叠，摘要只显示最重要的 2～3 条，其余按需展开（<details> 原生可键盘操作）。
// P1-9：展示候选的最差效果解码状态。待解码/部分解码时明确标注不确定性，
// 避免把未知命中率/触发率伪造成精确收益。
export function renderDecodeStatus(candidate) {
  const status = candidate.decodeStatus;
  if (!status || status === "decoded-static-parameters") return "";
  const meta = DECODE_STATUS_LABELS[status];
  if (!meta) return "";
  return `<small class="decode-status decode-${status}" title="${escapeHtml(meta.hint)}">效果解码：${escapeHtml(meta.label)}（收益为近似，非精确 DPS）</small>`;
}

export function renderRecommendationBreakdown(candidate) {
  const { rank, recommendationReasons } = candidate;
  const reasonList = Array.isArray(recommendationReasons) ? recommendationReasons.filter(Boolean) : [];
  const top = reasonList.slice(0, 3);
  const rest = reasonList.slice(3);
  return `
    <div class="recommendation-breakdown">
      <div class="breakdown-head">
        <span class="rank-label">候选排序 #${escapeHtml(String(rank ?? "-"))}</span>
        <span class="breakdown-hint">相对排序，仅在当前角色候选池内可比</span>
      </div>
      ${
        top.length
          ? `<ul class="reasons-top">${top.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>`
          : ""
      }
      ${
        rest.length
          ? `
          <details class="reasons-more">
            <summary>展开全部 ${escapeHtml(String(reasonList.length))} 条理由</summary>
            <ul class="reasons-rest">${rest.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>
          </details>`
          : ""
      }
    </div>
  `;
}

export function renderCompendiumImage(entry, label) {
  if (entry.imageAssetPath) {
    return `
      <div class="compendium-thumb">
        <img src="${escapeHtml(entry.imageAssetPath)}" alt="" aria-hidden="true" loading="lazy" />
      </div>
    `;
  }

  const fallback = (entry.cnName || entry.name || entry.enName || "?").slice(0, 1);
  return `<div class="compendium-thumb compendium-thumb-placeholder" aria-hidden="true">${escapeHtml(fallback)}</div>`;
}

export function renderGuideEntryImage(kind, official, label, query = label) {
  const imagePath = firstOfficialImagePath(official);
  if (imagePath) {
    return `
      <a class="guide-entry-thumb" href="${escapeHtml(compendiumDetailHref(kind, query, official?.nameKey))}" aria-label="在图鉴中查看 ${escapeHtml(label)}">
        <img src="${escapeHtml(imagePath)}" alt="" aria-hidden="true" loading="lazy" />
      </a>
    `;
  }

  return `<span class="guide-entry-thumb guide-entry-thumb-placeholder" aria-hidden="true">${escapeHtml(label.slice(0, 1))}</span>`;
}

export function renderGuideCatalogLink(kind, title, cnName, subtitle, official) {
  const query = cnName || title;
  const href = compendiumDetailHref(kind, query, official?.nameKey);
  return `
    <div class="guide-card-title">
      ${renderGuideEntryImage(kind, official, `${cnName || title} ${title}`, query)}
      <div>
        <span>${escapeHtml(subtitle.priority)}</span>
        <h4>
          <a href="${escapeHtml(href)}">${escapeHtml(title)}</a>
          <small>（${escapeHtml(cnName)}，${escapeHtml(subtitle.type)}）</small>
        </h4>
      </div>
    </div>
  `;
}

export function renderWeaponTierTable(entry, preferredTier) {
  if (!entry.weaponTierRows?.length) {
    return renderList(entry.detailedAttributes, "compact-list");
  }

  const tiers = entry.weaponTierRows;
  const selected = tiers.find((row) => row.tier === `T${preferredTier + 1}`) ?? tiers[0];
  return `
    <small class="tier-scroll-hint">左右滑动表格查看缩放、穿透与弹射</small>
    <div class="weapon-tier-table-wrap" role="region" aria-label="${escapeHtml(`${entry.enName}（${entry.cnName}）武器等级表`)}" tabindex="0">
      <table class="weapon-tier-table">
        <thead>
          <tr>
            <th scope="col">等级</th>
            <th scope="col">价格</th>
            <th scope="col">伤害</th>
            <th scope="col">冷却</th>
            <th scope="col">暴击</th>
            <th scope="col">范围</th>
            <th scope="col">击退</th>
            <th scope="col">缩放</th>
            <th scope="col">投射</th>
            <th scope="col">穿透/保留</th>
            <th scope="col">弹射/保留</th>
          </tr>
        </thead>
        <tbody>
          ${entry.weaponTierRows
            .map(
              (row) => `
                <tr data-tier="${escapeHtml(row.tier)}"${row === selected ? ' aria-current="true"' : ""}>
                  <th scope="row">${escapeHtml(row.tier)}</th>
                  <td>${escapeHtml(row.price || "-")}</td>
                  <td>${escapeHtml(row.damage || "-")}</td>
                  <td>${escapeHtml(row.cooldown || "-")}</td>
                  <td>${escapeHtml(row.crit || "-")}</td>
                  <td>${escapeHtml(row.range || "-")}</td>
                  <td>${escapeHtml(row.knockback || "-")}</td>
                  <td>${escapeHtml(row.scaling || "-")}</td>
                  <td>${escapeHtml(row.projectiles || "-")}</td>
                  <td>${escapeHtml(row.piercing || "-")}</td>
                  <td>${escapeHtml(row.bounce || "-")}</td>
                </tr>
              `,
            )
            .join("")}
        </tbody>
      </table>
    </div>
    ${
      entry.tierEffectLines?.length
        ? `<div class="tier-effect-block"><span>等级效果</span>${renderList(entry.tierEffectLines, "compact-list")}</div>`
        : ""
    }
  `;
}

export function renderSetBonusBlock(entry) {
  const sets = entry.setBonuses ?? [];
  if (!sets.length) return "";
  return sets
    .map((set) => {
      const rows = (set.bonuses ?? [])
        .map((tier) => {
          const effects = formatSetBonusEffects(tier.effects);
          return `
            <li>
              <span class="set-bonus-count">持有 ${escapeHtml(String(tier.count))} 把</span>
              <span class="set-bonus-effects">${escapeHtml(effects || "无加成")}</span>
            </li>
          `;
        })
        .join("");
      return `
        <div class="set-bonus-block">
          <div class="set-bonus-title">${escapeHtml(set.label)}套装加成</div>
          <ul class="set-bonus-list">${rows}</ul>
        </div>
      `;
    })
    .join("");
}

export function renderWeaponImport(records, source, preferredTier) {
  const tiers = (records ?? []).filter((r) => r.stats && Number.isInteger(r.tier)).sort((a, b) => a.tier - b.tier);
  if (!tiers.length) return "<small>缺少官方武器参数，暂时无法带入。</small>";
  const selected = tiers.find((r) => r.tier === preferredTier) ?? tiers[0];
  const options = tiers.map((r) =>
    `<option value="${escapeHtml(r.id)}"${r === selected ? " selected" : ""}>T${r.tier + 1}</option>`
  ).join("");
  return `<div class="weapon-import">
    <label>带入阶级 <select>${options}</select></label>
    <button type="button" class="${source}-import" data-import-weapon="${escapeHtml(selected.nameKey)}">带入模拟器</button>
    ${source === "guide" && preferredTier != null ? `<small>评分使用 T${Number(preferredTier) + 1}</small>` : ""}
  </div>`;
}

export function renderCatalogCompendiumCard(entry, kindLabel, preferredTier, showDetails = false) {
  const tags = [
    entry.strategyType,
    ...entry.strategyTags,
    entry.effectCount ? `${entry.effectCount} 个效果资源` : "",
    entry.isCursedLabel,
  ].filter(Boolean);

  return `
    <article class="compendium-card">
      <div class="compendium-card-top">
        ${renderCompendiumImage(entry, `${entry.cnName} ${entry.enName}`)}
        <div class="compendium-card-header">
          <span>${escapeHtml(kindLabel)} · ${escapeHtml(entry.sourceLabel)}</span>
          <h3>${escapeHtml(entry.enName)} <small>（${escapeHtml(entry.cnName)}）</small></h3>
        </div>
      </div>
      <div class="compendium-stats">
        <div><span>价格</span><strong>${escapeHtml(entry.valueLabel)}</strong></div>
        <div><span>阶级</span><strong>${escapeHtml(entry.tierLabel)}</strong></div>
        <div><span>记录</span><strong>${escapeHtml(String(entry.recordCount))}</strong></div>
      </div>
      <dl class="compendium-meta">
        <div><dt>官方状态</dt><dd>${escapeHtml(`${entry.unlockLabel}，${entry.lootLabel}`)}</dd></div>
        ${entry.strategyEntry ? `<div><dt>策略解锁</dt><dd>${escapeHtml(entry.strategyUnlock)}</dd></div>` : ""}
        <div><dt>套装</dt><dd class="pill-list">${renderPills(entry.setLabels)}</dd></div>
        <div><dt>标签</dt><dd class="pill-list">${renderPills(tags)}</dd></div>
      </dl>
      <details class="compendium-card-detail"${showDetails ? " open" : ""}>
        <summary>展开详细属性与功能说明</summary>
        <dl class="compendium-meta compendium-meta-detail">
          <div><dt>详细属性</dt><dd>${entry.weaponTierRows?.length ? renderWeaponTierTable(entry, preferredTier) : renderList(entry.detailedAttributes, "compact-list")}</dd></div>
          ${
            entry.setBonuses?.length
              ? `<div><dt>套装加成</dt><dd>${renderSetBonusBlock(entry)}</dd></div>`
              : ""
          }
          ${entry.strategyStatNote ? `<div><dt>功能说明</dt><dd>${escapeHtml(entry.strategyStatNote)}</dd></div>` : ""}
        </dl>
      </details>
      ${kindLabel === "武器" ? renderWeaponImport(entry.weaponRecords, "compendium", preferredTier) : ""}
    </article>
  `;
}

export function renderCharacterCompendiumCard(character) {
  const evidenceBlock = character.unlockEvidenceLines?.length
    ? `<div><dt>静态证据</dt><dd>${renderList(character.unlockEvidenceLines, "compact-list")}</dd></div>`
    : "";

  return `
    <article class="compendium-card">
      <div class="compendium-card-top">
        ${renderCompendiumImage(character, `${character.cnName} ${character.name}`)}
        <div class="compendium-card-header">
          <span>${escapeHtml(`${character.unlockStatus} · ${character.sourceLabel}`)}</span>
          <h3>${escapeHtml(character.name)} <small>（${escapeHtml(character.cnName)}${character.archetype ? `，${escapeHtml(character.archetype)}` : ""}）</small></h3>
        </div>
      </div>
      <p>${escapeHtml(character.summary)}</p>
      <dl class="compendium-meta">
        <div><dt>角色特性</dt><dd>${character.traits.length ? renderList(character.traits, "compact-list") : "未匹配到官方数值特性"}</dd></div>
        <div><dt>解锁</dt><dd>${escapeHtml(character.unlock)}</dd></div>
        ${evidenceBlock}
      </dl>
    </article>
  `;
}

export function renderCandidateGroup(candidates, renderCard) {
  const core = candidates.filter((candidate) => candidate.tier === "core");
  const rest = candidates.filter((candidate) => candidate.tier !== "core");
  return `
    <div class="card-list">
      ${core.map(renderCard).join("")}
    </div>
    ${
      rest.length
        ? `
        <details class="expand-more">
          <summary>展开更多候选（替代 / 研究候选，共 ${escapeHtml(String(rest.length))} 个）</summary>
          <div class="card-list">
            ${rest.map(renderCard).join("")}
          </div>
        </details>`
        : ""
    }
  `;
}

export function renderEvidenceLegend() {
  return `
    <div class="evidence-legend">
      <span class="legend-title">证据等级</span>
      ${Object.entries(EVIDENCE_LEVELS)
        .map(
          ([key, meta]) => `
        <span class="badge badge-evidence evidence-${key}" title="${escapeHtml(meta.hint)}">${escapeHtml(meta.label)}</span>`,
        )
        .join("")}
      <span class="legend-divider" aria-hidden="true">·</span>
      <span class="legend-title">候选分类</span>
      ${Object.entries(TIER_LABELS)
        .map(([key, label]) => `<span class="badge badge-tier tier-${key}">${escapeHtml(label)}</span>`)
        .join("")}
    </div>
  `;
}

export function breakdownRows(result) {
  const rows = [
    ["基础伤害", result.scaledDamage.baseDamage],
    ...Object.entries(result.scaledDamage.scalingParts)
      .filter(([key]) => result.weapon.scaling[key] !== 0)
      .map(([key, value]) => [SCALING_FIELD_SCHEMAS[key].label.replace(" %", "贡献"), value]),
    ["缩放后伤害", result.scaledDamage.raw],
    ["总伤害倍率", result.damageMultiplier],
    ["总暴击率", result.totalCritChance * 100],
    ["攻速倍率", result.speedMultiplier],
  ];

  return rows
    .map(
      ([label, value]) => `
        <tr>
          <th scope="col">${label}</th>
          <td>${formatNumber(value)}</td>
        </tr>
      `,
    )
    .join("");
}

export function formatScenarioCell(value, kind = "number") {
  if (typeof value !== "number") return escapeHtml(value);
  if (kind === "percent") return `${formatNumber(value * 100)}%`;
  if (kind === "multiplier") return `${formatNumber(value)}x`;
  return formatNumber(value);
}

export function scenarioRows(result) {
  const burning = result.burning ?? { dps: 0, uptime: 0 };
  const structures = result.structures ?? { dps: 0 };
  const curse = result.curse ?? { enemyPowerMultiplier: 1, rewardMultiplier: 1 };
  const survival = result.survival ?? {
    effectiveAvoidance: 0,
    incomingDamageMultiplier: 1,
  };
  const rows = [
    ["场景", result.scenario.name],
    ["原始武器 DPS", result.rawScenarioWeaponDps ?? result.scenarioWeaponDps],
    ["条件伤害加成", result.conditionalDamageBonusPercent / 100, "percent"],
    ["护甲后倍率", result.enemyArmorMultiplier ?? 1, "multiplier"],
    ["溢出伤害损失", result.overflowLoss ?? 0, "percent"],
    ["走位命中损失", result.positioningHitLoss ?? 0, "percent"],
    ["有效武器 DPS", result.scenarioWeaponDps],
    ["穿透贡献", result.piercingDps],
    ["弹射贡献", result.bounceDps],
    ["爆炸贡献", result.explosionDps],
    ["燃烧贡献", burning.dps],
    ["燃烧覆盖率", burning.uptime, "percent"],
    ["结构物贡献", structures.dps],
    [`${result.itemEffect.itemEffect.name} 贡献`, result.itemEffect.dps],
    ["诅咒敌人强度", curse.enemyPowerMultiplier, "multiplier"],
    ["诅咒奖励倍率", curse.rewardMultiplier, "multiplier"],
    ["有效规避率", survival.effectiveAvoidance, "percent"],
    ["承伤倍率", survival.incomingDamageMultiplier, "multiplier"],
    ["场景总 DPS", result.totalDps],
    ["奖励修正清场评分", result.effectiveClearScore ?? result.totalDps],
  ];

  return rows
    .map(
      ([label, value, kind]) => `
        <tr>
          <th scope="col">${escapeHtml(label)}</th>
          <td>${formatScenarioCell(value, kind)}</td>
        </tr>
      `,
    )
    .join("");
}

