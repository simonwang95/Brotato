import assert from "node:assert/strict";
import { parseOcrStatsFromText, normalizeParsedSimulatorData } from "../src/ui/simulatorParse.js";
import { parseJsonFromText } from "../src/textParse.js";

// ---------------------------------------------------------------------------
// parseJsonFromText 正常路径
// ---------------------------------------------------------------------------
assert.deepEqual(
  parseJsonFromText('{"a": 1, "b": "x"}'),
  { a: 1, b: "x" },
  "plain JSON should parse",
);
assert.deepEqual(
  parseJsonFromText("result:\n```json\n{\"a\": 2}\n```\ndone"),
  { a: 2 },
  "fenced JSON should parse",
);
assert.deepEqual(
  parseJsonFromText("OCR output: prefix {\"a\": 3} suffix"),
  { a: 3 },
  "embedded JSON should parse",
);
assert.deepEqual(
  parseJsonFromText('{"outer": {"inner": [1, 2]}}'),
  { outer: { inner: [1, 2] } },
  "nested JSON should parse",
);

// ---------------------------------------------------------------------------
// parseJsonFromText 失败路径（返回 null，不抛错）
// ---------------------------------------------------------------------------
assert.equal(parseJsonFromText(""), null, "empty string should return null");
assert.equal(parseJsonFromText(null), null, "null should return null");
assert.equal(parseJsonFromText("no json here"), null, "text without JSON should return null");
assert.equal(parseJsonFromText("{invalid json}"), null, "invalid JSON should return null");
assert.equal(parseJsonFromText("{"), null, "lone brace should return null");
assert.equal(
  parseJsonFromText("```text\nnot json\n```"),
  null,
  "fenced non-JSON should return null",
);

const parsed = parseOcrStatsFromText("远程伤害 5\n总伤害 80%\n攻击速度 33%\n移速 2%\n生命再生：-3");
assert.deepEqual(normalizeParsedSimulatorData(parsed).stats, {
  rangedDamage: 5, damagePercent: 80, attackSpeed: 33, speed: 2, hpRegen: -3,
});
assert.equal(parseOcrStatsFromText("武器伤害 2\n冷却速度 3"), null);

console.log("textParse tests passed");
