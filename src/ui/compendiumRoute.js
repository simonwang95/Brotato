// URL、草稿与列表使用相同的筛选值。首屏只显示半页，展开后再翻页。
export const COMPENDIUM_DLC_FILTERS = ["all", "official", "dlc", "abyssalTerrors", "primalDread"];
export const COMPENDIUM_TIER_FILTERS = ["all", "0", "1", "2", "3"];
export const COMPENDIUM_UNLOCK_FILTERS = ["all", "unlocked", "locked"];
const PAGE_SIZE = 48;
const PREVIEW_SIZE = PAGE_SIZE / 2;

export function compendiumWindow(total, requested, expanded) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Number.isSafeInteger(requested) ? Math.min(pages, Math.max(1, requested)) : 1;
  const start = (page - 1) * PAGE_SIZE;
  const limit = expanded || page > 1 ? PAGE_SIZE : PREVIEW_SIZE;
  const end = Math.min(total, start + limit);
  return { page, pages, start, end, canExpand: limit === PREVIEW_SIZE && total > end };
}

export function parseCompendiumHash(hash) {
  const boundary = hash.indexOf("?");
  const path = boundary < 0 ? hash : hash.slice(0, boundary);
  const query = boundary < 0 ? "" : hash.slice(boundary + 1);
  const params = new URLSearchParams(query);
  const id = params.get("id") ?? "";
  const tabId = path.match(/^#compendium\/(characters|weapons|items)$/)?.[1];
  const prefix = { characters: "CHARACTER", weapons: "WEAPON", items: "ITEM" }[tabId];
  const target = /^[A-Z]+_[A-Z0-9_]+$/.test(id) && id.startsWith(prefix + "_") ? id : "";
  const pick = (key, options) => !target && options.includes(params.get(key)) ? params.get(key) : "all";
  const page = Number(params.get("page"));
  return {
    tabId,
    compendiumSearch: (params.get("q") ?? "").trim().slice(0, 100),
    compendiumTarget: target,
    compendiumDlcFilter: pick("dlc", COMPENDIUM_DLC_FILTERS),
    compendiumTierFilter: tabId === "characters" ? "all" : pick("tier", COMPENDIUM_TIER_FILTERS),
    compendiumUnlockFilter: tabId === "characters" ? "all" : pick("unlock", COMPENDIUM_UNLOCK_FILTERS),
    compendiumPageNumber: !target && Number.isSafeInteger(page) && page > 0 ? page : 1,
    compendiumExpanded: !target && params.get("more") === "1",
  };
}

export function compendiumHash(state) {
  if (state.compendiumPage !== "detail") return "#compendium";
  const params = new URLSearchParams();
  if (state.compendiumSearch) params.set("q", state.compendiumSearch);
  if (state.compendiumTarget) params.set("id", state.compendiumTarget);
  if (state.compendiumDlcFilter !== "all") params.set("dlc", state.compendiumDlcFilter);
  if (state.compendiumTab !== "characters") {
    if (state.compendiumTierFilter !== "all") params.set("tier", state.compendiumTierFilter);
    if (state.compendiumUnlockFilter !== "all") params.set("unlock", state.compendiumUnlockFilter);
  }
  if (state.compendiumPageNumber > 1) params.set("page", String(state.compendiumPageNumber));
  else if (state.compendiumExpanded) params.set("more", "1");
  const query = params.toString().replaceAll("+", "%20");
  return `#compendium/${state.compendiumTab}${query ? "?" + query : ""}`;
}
