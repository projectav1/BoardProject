import { applyXmlOperations, parseXml, resourcePath } from "./fairy-project.mjs";
import { imageSize, withinImagePreviewLimit } from "../widgets/studio/fairy-image-binary.mjs";

export { imageSize };
const qualities = new Set(["default", "source", "custom"]);
const atlasModes = new Set(["default", "alone", "alone_npot", "alone_mof"]);
const scales = new Set(["none", "9grid", "tile"]);
const sliceTileMask = 31;

export function imageRegistry(path) {
  const prefix = /^(assets(?:_[^/]+)?)\/([^/]+)\//.exec(path);
  if (!prefix) throw new Error("Görsel FairyGUI paketinde olmalı.");
  return prefix[0] + (prefix[1] === "assets" ? "package.xml" : "package_branch.xml");
}

export function rasterMime(path) {
  if (/\.png$/i.test(path)) return "image/png";
  if (/\.jpe?g$/i.test(path)) return "image/jpeg";
  return null;
}

export function replacementSize(bytes, mime) {
  const size = imageSize(bytes, mime);
  if (!size || !withinImagePreviewLimit(...size)) {
    throw new Error("Yeni dosya kaynakla aynı PNG veya JPEG biçiminde, geçerli bir görsel olmalı. Önizleme sınırı 16 megapiksel.");
  }
  return size;
}

function atlasChoices(root) {
  const publish = root.children.find((node) => node.tag === "publish");
  const declared = Number(publish?.attrs.maxAtlasIndex ?? 10);
  const maxIndex = Number.isInteger(declared) && declared >= 0 && declared <= 255 ? declared : 10;
  const names = new Map((publish?.children ?? []).filter((item) => item.tag === "atlas")
    .map((item) => [item.attrs.index ?? "0", item.attrs.name]));
  return Array.from({ length: maxIndex + 1 }, (_, index) => {
    const value = String(index);
    return { value, name: names.get(value) || "Atlas " + value };
  });
}

export function readImageResource(registryText, registryPath, assetPath, trunkText) {
  const root = parseXml(registryText);
  if (!["packageDescription", "branchDescription"].includes(root.tag)) {
    throw new Error("Geçersiz FairyGUI paket kaydı.");
  }
  const lists = root.children.filter((node) => node.tag === "resources");
  if (lists.length !== 1) throw new Error("Paket kaynak listesi bulunamadı.");
  const folder = registryPath.slice(0, registryPath.lastIndexOf("/"));
  const found = lists[0].children.filter((item) => {
    if (item.tag !== "image") return false;
    try { return resourcePath(folder, item.attrs) === assetPath; } catch { return false; }
  });
  if (found.length !== 1 || !found[0].attrs.id) throw new Error("Görselin benzersiz paket kaydı bulunamadı.");
  const [node] = found;
  const attrs = node.attrs;
  const grid = (attrs.scale9grid ?? attrs.scale9Grid)?.split(",").map(Number);
  const tile = Number(attrs.gridTile);
  const scale = scales.has(attrs.scale) ? attrs.scale : "none";
  const base = trunkText ? parseXml(trunkText) : root;
  const atlases = atlasChoices(base);
  return {
    node, attrs, atlases,
    settings: {
      scale, grid: grid?.length === 4 && grid.every(Number.isInteger) ? grid : null,
      gridTile: Number.isSafeInteger(tile) && tile > 0 ? tile & sliceTileMask : 0,
      smoothing: attrs.smoothing !== "false", qualityOption: attrs.qualityOption || "default",
      quality: attrs.quality === undefined ? 80 : Number(attrs.quality), atlas: attrs.atlas || "default",
      duplicatePadding: attrs.duplicatePadding === "true", disableTrim: attrs.disableTrim === "true"
    }
  };
}

export function updateImageResource(xml, image, settings, dimensions, { replacing = false } = {}) {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new Error("Görsel ayarları geçersiz.");
  }
  const originals = image.settings;
  const { scale, grid, gridTile = originals.gridTile, smoothing, qualityOption, quality, atlas, duplicatePadding, disableTrim } = settings;
  if ((!scales.has(scale) && scale !== originals.scale) ||
      (!qualities.has(qualityOption) && qualityOption !== originals.qualityOption) ||
      (qualityOption === "custom" && (!Number.isInteger(quality) || quality < 0 || quality > 100)) ||
      (!atlasModes.has(atlas) && atlas !== originals.atlas && !image.atlases.some((item) => item.value === atlas)) ||
      ![smoothing, duplicatePadding, disableTrim].every((value) => typeof value === "boolean")) {
    throw new Error("Ölçek, kalite veya atlas ayarı geçersiz.");
  }
  if (scale === "9grid") {
    if (!Array.isArray(grid) || grid.length !== 4 || !grid.every(Number.isSafeInteger) ||
        grid[0] < 0 || grid[1] < 0 || grid[2] < 1 || grid[3] < 1 ||
        dimensions && (grid[0] + grid[2] > dimensions[0] || grid[1] + grid[3] > dimensions[1])) {
      throw new Error("Dilim dikdörtgeni görselin içinde kalmalı.");
    }
    if (!Number.isInteger(gridTile) || gridTile < 0 || gridTile > sliceTileMask) {
      throw new Error("Görsel ayarları geçersiz.");
    }
  }
  const operations = [];
  const set = (attribute, value) => operations.push({ type: "set", key: image.node.key, attribute, value });
  if (replacing && dimensions) {
    ["width", "height"].forEach((attribute, axis) => {
      const authored = image.attrs[attribute];
      if (authored !== undefined && Number(authored) !== dimensions[axis]) set(attribute, String(dimensions[axis]));
    });
  }
  // The source format can carry a dormant Slice rectangle while None or Tile is active.
  if (scale !== originals.scale) set("scale", scale === "none" ? null : scale);
  if (scale === "9grid" && grid.join(",") !== originals.grid?.join(",")) {
    set("scale9grid", grid.join(","));
    set("scale9Grid", null);
  }
  if (scale === "9grid" && gridTile !== originals.gridTile) set("gridTile", gridTile ? String(gridTile) : null);
  if (qualityOption !== originals.qualityOption) set("qualityOption", qualityOption === "default" ? null : qualityOption);
  if (qualityOption === "custom" && (qualityOption !== originals.qualityOption || quality !== originals.quality)) {
    set("quality", String(quality));
  } else if (qualityOption !== "custom" && qualityOption !== originals.qualityOption) set("quality", null);
  if (atlas !== originals.atlas) set("atlas", atlas === "default" ? null : atlas);
  if (smoothing !== originals.smoothing) set("smoothing", smoothing ? null : "false");
  if (duplicatePadding !== originals.duplicatePadding) set("duplicatePadding", duplicatePadding ? "true" : null);
  if (disableTrim !== originals.disableTrim) set("disableTrim", disableTrim ? "true" : null);
  return applyXmlOperations(xml, operations);
}
