import {
  validateOfficialCatalog,
  validateOfficialEffectDecoding,
  validateOfficialLocalization,
  validateOfficialUnlocks,
} from "./dataValidation.js";

// 构建产物会生成 data/manifest.json（逻辑名 -> 内容哈希路径）。
// 本地 dev-server 直接服务源码、无 manifest，回退到稳定文件名。
// 两者都不再用 no-store：哈希资源走浏览器长期缓存，manifest 走短缓存。
let manifestPromise = null;
function loadManifest() {
  if (!manifestPromise) {
    const request = fetch("/data/manifest.json", { cache: "no-cache" })
      .then((response) => (response.ok ? response.json() : null))
      .then((manifest) => {
        const valid = Object.keys(DATASET_VALIDATORS).every((key) => {
          const path = manifest?.files?.[`official-${key}.json`];
          return typeof path === "string" && /^\/?data\/official-[\w.-]+\.json$/.test(path);
        });
        if (valid) return manifest;
        if (manifestPromise === request) manifestPromise = null;
        return null;
      })
      .catch(() => {
        if (manifestPromise === request) manifestPromise = null;
        return null;
      });
    manifestPromise = request;
  }
  return manifestPromise;
}

// P2-1：四个官方数据文件载入后先做 schema 校验（validateOfficial*），
// 通过才写入 state；校验失败按加载失败处理（降级/错误态），避免畸形数据进入页面。
const DATASET_VALIDATORS = {
  catalog: validateOfficialCatalog,
  localization: validateOfficialLocalization,
  unlocks: validateOfficialUnlocks,
  // 键名必须与 loadDataFile 的派生规则一致（"official-effect-decoding.json" → "effect-decoding"）。
  "effect-decoding": validateOfficialEffectDecoding,
};

export function invalidateManifest() {
  manifestPromise = null;
}

export async function loadDataFile(logicalName) {
  const manifest = await loadManifest();
  const path = manifest?.files?.[logicalName] ?? `/data/${logicalName}`;
  const response = await fetch(path);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
  const data = await response.json();
  const dataset = logicalName.replace("official-", "").replace(".json", "");
  const validation = DATASET_VALIDATORS[dataset](data);
  if (!validation.ok) {
    throw new Error(`数据校验失败：${validation.errors.slice(0, 3).join("；")}`);
  }
  return data;
}

// P2-1：把加载异常转成用户可读的错误说明（用于错误态 / 降级横幅展示）。
export function describeLoadError(error) {
  if (error instanceof TypeError) return "网络错误";
  if (error instanceof SyntaxError) return "数据格式错误";
  if (error instanceof Error && error.message) return error.message;
  return "未知错误";
}

export const DATASETS = {
  catalog: ["officialCatalog", "official-catalog.json"],
  localization: ["officialLocalization", "official-localization.json"],
  unlocks: ["officialUnlocks", "official-unlocks.json"],
  effectDecoding: ["officialEffectDecoding", "official-effect-decoding.json"],
};

export function pageDatasets(state) {
  if (state.activePage === "compendium") return ["catalog", "localization", "unlocks"];
  if (state.activePage === "guide") return ["catalog", "localization", "effectDecoding"];
  return state.weapon.recordId ? ["localization", "catalog"] : ["localization"];
}
