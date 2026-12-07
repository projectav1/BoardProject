import { open } from "node:fs/promises";
import { crc32 } from "node:zlib";
import { applyXmlOperations, parseXml, resourcePath } from "./fairy-project.mjs";
import { decodeTga, imageSize, svgRasterSize, withinImagePreviewLimit } from "../widgets/studio/fairy-image-binary.mjs";

export { imageSize };
const qualities = new Set(["default", "source", "custom"]);
const atlasModes = new Set(["default", "alone", "alone_npot", "alone_mof"]);
const scales = new Set(["none", "9grid", "tile"]);
const sliceTileMask = 31;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngDensitySeed = crc32("pHYs");
const pngDepths = new Map([[0, [1, 2, 4, 8, 16]], [2, [8, 16]], [3, [1, 2, 4, 8]], [4, [8, 16]], [6, [8, 16]]]);

export async function readStaticPngSize(path, size) {
  if (size < 45) return null;
  const file = await open(path, "r");
  const header = Buffer.alloc(33);
  // Read only metadata and chunk boundaries. Do not read or decode IDAT payloads for layout.
  const read = async (offset, length) => (await file.read(header, 0, length, offset)).bytesRead === length;
  try {
    if (!await read(0, 33) || !header.subarray(0, 8).equals(pngSignature) || header.readUInt32BE(8) !== 13 ||
        header.toString("ascii", 12, 16) !== "IHDR" || crc32(header.subarray(12, 29)) !== header.readUInt32BE(29)) return null;
    const width = header.readUInt32BE(16), height = header.readUInt32BE(20);
    const depth = header[24], color = header[25];
    if (!width || !height || !withinImagePreviewLimit(width, height) || !pngDepths.get(color)?.includes(depth) ||
        header[26] || header[27] || header[28] > 1) return null;
    let palette = false, density = false, pixels = false, startedPixels = false, endedPixels = false;
    for (let offset = 33, chunks = 0; offset + 12 <= size && chunks < 512; chunks++) {
      if (!await read(offset, 8)) return null;
      const length = header.readUInt32BE(0);
      const tag = header.toString("latin1", 4, 8);
      const end = offset + length + 12;
      if (end > size || length > 0x7fffffff || !/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(tag)) return null;
      switch (tag) {
        case "IDAT":
          if (endedPixels || color === 3 && !palette) return null;
          startedPixels = true;
          pixels ||= length > 0;
          break;
        case "IEND":
          return pixels && length === 0 && end === size && await read(offset + 8, 4) &&
            header.readUInt32BE(0) === 0xae426082 ? [width, height] : null;
        case "PLTE":
          if (palette || startedPixels || color === 0 || color === 4 || !length || length % 3 || length > 768 ||
              color === 3 && length / 3 > 2 ** depth) return null;
          palette = true;
          break;
        case "pHYs":
          if (density || startedPixels || length !== 9 || !await read(offset + 8, 13) ||
              header.readUInt32BE(0) !== header.readUInt32BE(4) || header[8] > 1 ||
              crc32(header.subarray(0, 9), pngDensitySeed) !== header.readUInt32BE(9)) return null;
          density = true;
          break;
        case "eXIf":
        case "acTL":
        case "fcTL":
        case "fdAT":
          return null;
        default:
          if (tag[0] < "a") return null;
      }
      if (startedPixels && tag !== "IDAT") endedPixels = true;
      offset = end;
    }
    return null;
  } finally {
    await file.close();
  }
}

export function imageRegistry(path) {
  const prefix = /^(assets(?:_[^/]+)?)\/([^/]+)\//.exec(path);
  if (!prefix) throw new Error("Görsel FairyGUI paketinde olmalı.");
  return prefix[0] + (prefix[1] === "assets" ? "package.xml" : "package_branch.xml");
}

export function rasterMime(path) {
  if (/\.png$/i.test(path)) return "image/png";
  if (/\.jpe?g$/i.test(path)) return "image/jpeg";
  if (/\.tga$/i.test(path)) return "image/x-tga";
  return null;
}

export function replacementSize(bytes, mime) {
  const size = imageSize(bytes, mime);
  if (!size || !withinImagePreviewLimit(...size) || mime === "image/x-tga" && !decodeTga(bytes)) {
    throw new Error("Yeni dosya kaynakla aynı biçimde geçerli bir görsel olmalı. Önizleme sınırı 16 megapiksel.");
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

export function readImageResource(registryText, registryPath, assetPath, trunkText, resourceId) {
  const root = parseXml(registryText);
  if (!["packageDescription", "branchDescription"].includes(root.tag)) {
    throw new Error("Geçersiz FairyGUI paket kaydı.");
  }
  const lists = root.children.filter((node) => node.tag === "resources");
  if (lists.length !== 1) throw new Error("Paket kaynak listesi bulunamadı.");
  const folder = registryPath.slice(0, registryPath.lastIndexOf("/"));
  const matches = lists[0].children.filter((item) => {
    if (item.tag !== "image") return false;
    try { return resourcePath(folder, item.attrs) === assetPath; } catch { return false; }
  });
  const found = resourceId === undefined ? matches : matches.filter((item) => item.attrs.id === resourceId);
  if (found.length !== 1 || !found[0].attrs.id) throw new Error("Görselin benzersiz paket kaydı bulunamadı.");
  const [node] = found;
  const attrs = node.attrs;
  const authoredGrid = (attrs.scale9grid ?? attrs.scale9Grid)?.split(",").map(Number);
  const tile = Number(attrs.gridTile);
  const scale = scales.has(attrs.scale) ? attrs.scale : "none";
  const grid = authoredGrid?.length === 4 && authoredGrid.every(Number.isInteger) && (authoredGrid[2] || authoredGrid[3])
    ? authoredGrid : scale === "9grid" ? [0, 0, 0, 0] : null;
  const base = trunkText ? parseXml(trunkText) : root;
  const atlases = atlasChoices(base);
  return {
    node, attrs, atlases, aliases: matches.filter((entry) => entry !== node),
    settings: {
      ...(/\.svg$/i.test(assetPath) && { vectorSize: svgRasterSize(attrs) }),
      scale, grid,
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
  const { scale, grid, trimmedSlice, gridTile = originals.gridTile, smoothing, qualityOption, quality, vectorSize,
    atlas, duplicatePadding, disableTrim } = settings;
  if ((!scales.has(scale) && scale !== originals.scale) ||
      (!qualities.has(qualityOption) && qualityOption !== originals.qualityOption) ||
      (qualityOption === "custom" && (!Number.isInteger(quality) || quality < 0 || quality > 100)) ||
      (!atlasModes.has(atlas) && atlas !== originals.atlas && !image.atlases.some((item) => item.value === atlas)) ||
      ![smoothing, duplicatePadding, disableTrim].every((value) => typeof value === "boolean")) {
    throw new Error("Ölçek, kalite veya atlas ayarı geçersiz.");
  }
  if (trimmedSlice !== undefined && (!replacing || scale === "9grid")) {
    throw new Error("Görsel ayarları geçersiz.");
  }
  if (vectorSize !== undefined) {
    if (!originals.vectorSize || replacing || !Array.isArray(vectorSize) || vectorSize.length !== 2 ||
        !withinImagePreviewLimit(...vectorSize)) {
      throw new Error("SVG boyutları pozitif tam sayı olmalı ve önizleme sınırını aşmamalı.");
    }
    dimensions = vectorSize;
  }
  if (replacing && dimensions) for (const { attrs } of image.aliases ?? []) {
    const grid = (attrs.scale9grid ?? attrs.scale9Grid)?.split(",").map(Number);
    if (attrs.scale !== "9grid" || !grid) continue;
    if (grid.length !== 4 || !grid.every(Number.isSafeInteger) || grid.some((value) => value < 0) ||
        grid[0] + grid[2] > dimensions[0] || grid[1] + grid[3] > dimensions[1]) {
      throw new Error("Yeni görsel boyutu aynı dosyayı kullanan " + attrs.id + " kaynağının dilim alanını kapsamıyor.");
    }
  }
  const nextGrid = scale === "9grid" ? grid : trimmedSlice;
  if (scale === "9grid" || nextGrid != null) {
    if (!Array.isArray(nextGrid) || nextGrid.length !== 4 || !nextGrid.every(Number.isSafeInteger) ||
        nextGrid.some((value) => value < 0) ||
        nextGrid[0] + nextGrid[2] > (dimensions?.[0] ?? Infinity) || nextGrid[1] + nextGrid[3] > (dimensions?.[1] ?? Infinity)) {
      throw new Error("Dilim dikdörtgeni görselin içinde kalmalı.");
    }
  }
  if (scale === "9grid" && (!Number.isInteger(gridTile) || gridTile < 0 || gridTile > sliceTileMask)) {
    throw new Error("Görsel ayarları geçersiz.");
  }
  const operations = [];
  const set = (attribute, value) => operations.push({ type: "set", key: image.node.key, attribute, value });
  if (vectorSize || replacing && dimensions) {
    ["width", "height"].forEach((attribute, axis) => {
      const authored = image.attrs[attribute];
      if ((vectorSize || authored !== undefined) && Number(authored) !== dimensions[axis]) set(attribute, String(dimensions[axis]));
    });
  }
  // The source format can carry a dormant Slice rectangle while None or Tile is active.
  if (scale !== originals.scale) set("scale", scale === "none" ? null : scale);
  if (nextGrid !== undefined) {
    const value = nextGrid && (nextGrid[2] || nextGrid[3]) ? nextGrid.join(",") : null;
    if (value !== (image.attrs.scale9grid ?? image.attrs.scale9Grid ?? null)) {
      set("scale9grid", value);
      set("scale9Grid", null);
    }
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
