// P2-5：strategyGenerator 桶文件 —— 按域拆分为 access / resolution / tags / effects / scoring / evidence / format。
export {
  getAvailableCharacters,
  getAvailableModes,
  getAvailableDangerLevels,
  getAvailableDlcOptions,
  getAvailableUnlockOptions,
  getAvailablePreferences,
  findOfficialCharacterRecord,
  validateStrategyData,
} from "./access.js";
export {
  groupTagSet,
  itemMatchesGroup,
  itemInBannedGroups,
} from "./tags.js";
export {
  calculatorWeaponFromRecord,
  generateStrategyGuide,
  reportWeightChange,
} from "./scoring.js";
export {
  EVIDENCE_LEVELS,
  TIER_LABELS,
  DECODE_STATUS_LABELS,
  buildDecodeStatusMap,
} from "./evidence.js";
export {
  formatStatTarget,
  formatStatPriority,
} from "./format.js";
