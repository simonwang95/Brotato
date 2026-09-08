// P2-5：strategyGenerator 按域拆分 —— 证据等级与分层标注（解码状态 / 证据等级 / 分层 / 评级）。

export const EVIDENCE_LEVELS = {
  "official-exact": { label: "官方精确参数", hint: "数值直接来自官方目录（层数/价格/解锁/掉落）" },
  "static-approx": { label: "静态近似", hint: "基于静态规则估算，非完整战斗模拟" },
  "hand-written": { label: "手写策略", hint: "作者手写的路线推荐" },
  pending: { label: "待校验", hint: "暂无可靠评分，需人工校验" },
};

export const TIER_LABELS = {
  core: "核心",
  alternate: "替代",
  research: "研究候选",
};

// P1-9：效果解码状态（来自 data/official-effect-decoding.json）。
// 待解码 / 部分解码的效果不应被展示为未经说明的精确收益。
export const DECODE_STATUS_LABELS = {
  "decoded-static-parameters": { label: "已解码", hint: "复杂效果的静态参数已解码" },
  "partial-static-decode": { label: "部分解码", hint: "部分参数已解码，其余待运行时确认，收益为近似值" },
  "pending-runtime-decode": { label: "待解码", hint: "效果参数待运行时解码，收益暂不可精确估算" },
};

// 从效果解码 manifest 构建 nameKey -> 最差解码状态 映射。
// 一个武器/物品可能有多条复杂效果记录，取其中最差（最不确定）的状态。
export function buildDecodeStatusMap(effectDecoding) {
  const map = {};
  if (!effectDecoding || !Array.isArray(effectDecoding.records)) return map;
  const rank = { "decoded-static-parameters": 0, "partial-static-decode": 1, "pending-runtime-decode": 2 };
  for (const record of effectDecoding.records) {
    const key = record.nameKey;
    const status = record.status;
    if (!key || !status) continue;
    if (!map[key]) map[key] = { worst: "decoded-static-parameters", total: 0, pending: 0, partial: 0 };
    map[key].total += 1;
    if (status === "pending-runtime-decode") map[key].pending += 1;
    if (status === "partial-static-decode") map[key].partial += 1;
    if ((rank[status] ?? 0) > (rank[map[key].worst] ?? 0)) map[key].worst = status;
  }
  return map;
}

// 取某候选（武器/物品）的最差解码状态；不在 manifest 中视为已解码。
export function decodeStatusFor(entry, decodeMap) {
  const key = entry.official?.nameKey;
  if (!key || !decodeMap) return null;
  const info = decodeMap[key];
  return info ? info.worst : null;
}

export function evidenceLevelFor(entry, score, decodeMap) {
  if (!entry.officialCandidate) return "hand-written";
  const base = Number.isFinite(score) && score > 0 ? "static-approx" : "pending";
  // P1-9：待解码效果不应被展示为未经说明的精确收益，降级为"待校验"。
  if (decodeStatusFor(entry, decodeMap) === "pending-runtime-decode") return "pending";
  return base;
}

export function gradeFor(rank, total) {
  if (total <= 1) return "A";
  const fraction = rank / total;
  if (fraction <= 0.3) return "A";
  if (fraction <= 0.65) return "B";
  return "C";
}

export function tierFor(entry, rank, total) {
  if (!entry.officialCandidate) return "core";
  const fraction = total > 0 ? rank / total : 0;
  if (fraction <= 0.25) return "core";
  if (fraction <= 0.6) return "alternate";
  return "research";
}

export function annotateCandidates(sorted, kind, decodeMap) {
  const total = sorted.length;
  return sorted.map((entry, index) => {
    const rank = index + 1;
    const score = entry.recommendationScore ?? 0;
    return {
      ...entry,
      rank,
      tier: tierFor(entry, rank, total),
      evidenceLevel: evidenceLevelFor(entry, score, decodeMap),
      grade: gradeFor(rank, total),
      // P1-9：携带最差解码状态，UI 据此展示不确定性（不展示为精确收益）。
      decodeStatus: decodeStatusFor(entry, decodeMap),
    };
  });
}

