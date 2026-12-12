// P2-5：strategyGenerator 按域拆分 —— 属性目标与优先级格式化（formatStatTarget / formatStatPriority / wave20 目标调整）。

import {
  STAT_LABELS,
} from "../strategyData/index.js";

export function formatStatTarget(statId, range) {
  const label = STAT_LABELS[statId] ?? statId;
  if (!Array.isArray(range)) return { label, value: String(range) };
  return {
    label,
    value: `${range[0]} - ${range[1]}`,
  };
}

export function formatStatPriority(priority) {
  if (STAT_LABELS[priority]) return STAT_LABELS[priority];

  return Object.entries(STAT_LABELS).reduce(
    (label, [statId, statLabel]) => label.replaceAll(statId, statLabel),
    priority,
  );
}

export function formatStatPriorities(statPriority) {
  return Object.fromEntries(
    Object.entries(statPriority).map(([phase, priorities]) => [
      phase,
      priorities.map(formatStatPriority),
    ]),
  );
}

export function adjustedTargetRanges(targets, danger) {
  const survivalStats = new Set(["maxHp", "armor", "dodge", "hpRegen", "lifeSteal", "speed"]);
  return Object.fromEntries(Object.entries(targets).map(([statId, range]) => {
    const adjustedRange =
      Array.isArray(range) && survivalStats.has(statId)
        ? range.map((value) => Math.round(value * danger.survivabilityMultiplier))
        : range;
    return [statId, adjustedRange];
  }));
}

export function adjustWave20Targets(targets, danger) {
  return Object.entries(adjustedTargetRanges(targets, danger)).map(([id, range]) => formatStatTarget(id, range));
}
