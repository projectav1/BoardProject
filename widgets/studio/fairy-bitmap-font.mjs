function fieldsOf(line) {
  const fields = Object.create(null);
  const field = /\s*(\w+)\s*=\s*(?:"([^"]*)"|([^\s"]+))(?=\s|$)/y;
  while (field.lastIndex < line.length) {
    const match = field.exec(line);
    if (!match) return undefined;
    fields[match[1]] = match[2] ?? match[3];
  }
  return fields;
}

function int(value, fallback, min = -0x80000000, max = 0x7fffffff) {
  if (value === undefined) return fallback;
  if (!/^[+-]?\d+$/.test(value)) return NaN;
  const number = Number(value);
  return number >= min && number <= max ? number : NaN;
}

export function parseBitmapFont(source) {
  if (typeof source !== "string" || source.includes("\0")) return undefined;
  let info = {}, common = {};
  const pages = new Map();
  const glyphs = new Map();
  let kind, atlasFile;
  let hasChannel = false;
  for (const line of source.split(/\r\n?|\n/)) {
    const record = /^(info|common|page|char)(?:\s+(.*))?$/.exec(line.trim());
    if (!record) continue;
    const [, tag, values = ""] = record;
    const fields = fieldsOf(values);
    if (!fields) return undefined;

    if (tag === "info") info = fields;
    else if (tag === "common") common = fields;
    else if (tag === "page") {
      const id = int(fields.id, 0, 0);
      if (Number.isNaN(id) || !fields.file) return undefined;
      atlasFile = fields.file;
      pages.set(id, fields.file);
    } else {
      const id = int(fields.id, 0);
      if (!id) continue;
      const image = fields.img;
      const glyphKind = image ? "images" : "atlas";
      if (kind && glyphKind !== kind) return undefined;
      kind = glyphKind;
      const origin = image ? 0 : NaN;
      const x = int(fields.x, origin, 0);
      const y = int(fields.y, origin, 0);
      const width = int(fields.width, origin, 0);
      const height = int(fields.height, origin, 0);
      const xoffset = int(fields.xoffset, 0);
      const yoffset = int(fields.yoffset, 0);
      const xadvance = int(fields.xadvance, 0);
      const page = image ? undefined : int(fields.page, 0, 0);
      const channel = int(fields.chnl, 0, 0, 15);
      if ([x, y, width, height, xoffset, yoffset, xadvance, page, channel].some(Number.isNaN)) return undefined;
      if (channel !== 0 && channel !== 15) hasChannel = true;
      glyphs.set(id & 0xffff, { image, page, x, y, width, height, xoffset, yoffset, xadvance, channel });
    }
  }

  if (!glyphs.size) return undefined;
  const size = int(info.size, 0);
  const lineHeight = int(common.lineHeight, 0, 0);
  const xadvance = int(common.xadvance, 0);
  const scaleWidth = int(common.scaleW, 0, 0);
  const scaleHeight = int(common.scaleH, 0, 0);
  if ([size, lineHeight, xadvance, scaleWidth, scaleHeight].some(Number.isNaN)) return undefined;
  const canTint = info.colored === undefined ? info.face !== undefined : info.colored === "true";
  const resizable = info.resizable === "true";
  return { kind, size, lineHeight, xadvance, scaleWidth, scaleHeight, canTint, resizable, hasChannel, atlasFile, pages, glyphs };
}
