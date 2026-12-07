const spans = new WeakMap();
const xmlWhitespace = /[ \t\r\n]/;
const forbiddenCharacter = /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u;
const nameStart = ":A-Z_a-z\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u02ff\\u0370-\\u037d\\u037f-\\u1fff\\u200c-\\u200d\\u2070-\\u218f\\u2c00-\\u2fef\\u3001-\\ud7ff\\uf900-\\ufdcf\\ufdf0-\\ufffd\\u{10000}-\\u{effff}";
const namePattern = "[" + nameStart + "][" + nameStart + ".\\-0-9\\u00b7\\u0300-\\u036f\\u203f-\\u2040]*";
const nameToken = new RegExp(namePattern, "uy");
const completeName = new RegExp("^" + namePattern + "(?![\\s\\S])", "u");
const entities = Object.freeze({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" });
const attributeEscapes = Object.freeze({ "&": "&amp;", "<": "&lt;", "\t": "&#9;", "\r": "&#13;", "\n": "&#10;" });

function decodeEntities(text, fail) {
  return text.replace(/&([^<&;\s]+);|&/g, (_, entity) => {
    if (Object.hasOwn(entities, entity)) return entities[entity];
    const numeric = /^#(x[\da-fA-F]+|\d+)$/.exec(entity ?? "");
    if (numeric) {
      const value = numeric[1];
      const code = value.startsWith("x") ? Number.parseInt(value.slice(1), 16) : Number(value);
      if (code <= 0x10ffff) {
        const character = String.fromCodePoint(code);
        if (!forbiddenCharacter.test(character)) return character;
      }
    }
    fail("Geçersiz XML karakter başvurusu");
  });
}

export function parseXml(text) {
  if (typeof text !== "string" || forbiddenCharacter.test(text)) {
    throw new Error("XML metni geçersiz karakter içeriyor.");
  }
  let index = text.startsWith("\uFEFF") ? 1 : 0;
  const documentStart = index;
  let root = null;
  const ancestors = [];
  const parent = () => ancestors.at(-1);
  const fail = message => { throw new Error(message + " (XML konumu " + (index + 1) + ")."); };
  const skipWhitespace = () => {
    while (index < text.length && xmlWhitespace.test(text[index])) index++;
  };
  const readName = () => {
    nameToken.lastIndex = index;
    const match = nameToken.exec(text);
    if (!match) fail("XML adı bekleniyor");
    index = nameToken.lastIndex;
    return match[0];
  };
  const readBlock = (open, close) => {
    const start = index + open.length;
    const end = text.indexOf(close, start);
    if (end < 0) fail("Kapanmamış XML bloğu");
    index = end + close.length;
    return text.slice(start, end);
  };

  while (index < text.length) {
    if (text[index] !== "<") {
      const next = text.indexOf("<", index);
      const end = next < 0 ? text.length : next;
      const value = text.slice(index, end);
      if (!parent() && /[^ \t\r\n]/.test(value)) fail("Kök öğesi dışında XML metni");
      if (value.includes("]]>")) fail("Geçersiz XML metni");
      decodeEntities(value, fail);
      index = end;
      continue;
    }
    if (text.startsWith("<!--", index)) {
      const value = readBlock("<!--", "-->");
      if (value.includes("--") || value.endsWith("-")) fail("Geçersiz XML açıklaması");
      continue;
    }
    if (text.startsWith("<![CDATA[", index)) {
      if (!parent()) fail("CDATA kök öğesinin içinde olmalı");
      readBlock("<![CDATA[", "]]>");
      continue;
    }
    if (text.startsWith("<?", index)) {
      const start = index;
      index += 2;
      const target = readName();
      if (!text.startsWith("?>", index) && !xmlWhitespace.test(text[index] ?? "")) {
        fail("Geçersiz XML işlem talimatı");
      }
      const value = readBlock("", "?>");
      if (target.toLowerCase() === "xml" && (
        target !== "xml" || start !== documentStart ||
        !/^[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(?:"1\.0"|'1\.0')(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(?:"[A-Za-z][\w.-]*"|'[A-Za-z][\w.-]*'))?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(?:"(?:yes|no)"|'(?:yes|no)'))?[ \t\r\n]*$/.test(value)
      )) fail("Geçersiz XML bildirimi");
      continue;
    }
    if (text.startsWith("<!", index)) fail("DTD ve dış varlıklar desteklenmiyor");
    if (text.startsWith("</", index)) {
      const closingStart = index;
      index += 2;
      const tag = readName();
      skipWhitespace();
      const node = ancestors.pop();
      if (node?.tag !== tag || text[index] !== ">") fail("XML kapanış etiketi eşleşmedi");
      const span = spans.get(node);
      span.contentEnd = closingStart;
      span.end = ++index;
      continue;
    }

    const start = index++;
    const tag = readName();
    const owner = parent();
    if (!owner && root) fail("XML dosyasında birden çok kök öğe var");
    if (ancestors.length >= 256) fail("XML öğe derinliği çok büyük");
    const attrs = {};
    const node = { tag, attrs, children: [], key: owner ? owner.key + ":" + owner.children.length : "0" };
    const fields = new Map();
    const span = { start, end: 0, contentEnd: 0, attrEnd: index, fields, owner, selfClosing: false };
    spans.set(node, span);
    if (owner) owner.children.push(node);
    else root = node;

    while (index < text.length) {
      const whitespaceStart = index;
      skipWhitespace();
      if (text.startsWith("/>", index) || text[index] === ">") {
        span.selfClosing = text[index] === "/";
        span.contentEnd = index;
        index += span.selfClosing ? 2 : 1;
        span.end = index;
        if (!span.selfClosing) ancestors.push(node);
        break;
      }
      if (whitespaceStart === index) fail("XML öznitelikleri arasında boşluk bekleniyor");
      const attribute = readName();
      if (fields.has(attribute)) fail("Yinelenen XML özniteliği");
      skipWhitespace();
      if (text[index++] !== "=") fail("XML öznitelik değeri bekleniyor");
      skipWhitespace();
      const quote = text[index++];
      if (quote !== '"' && quote !== "'") fail("XML özniteliği tırnak içinde olmalı");
      const valueStart = index;
      const valueEnd = text.indexOf(quote, valueStart);
      if (valueEnd < 0) fail("Kapanmamış XML özniteliği");
      const raw = text.slice(valueStart, valueEnd);
      if (raw.includes("<")) fail("Geçersiz XML öznitelik değeri");
      const value = decodeEntities(raw.replace(/\r\n?|\n|\t/g, " "), fail);
      Object.defineProperty(attrs, attribute, { value, enumerable: true, writable: true, configurable: true });
      index = valueEnd + 1;
      fields.set(attribute, { start: whitespaceStart, end: index, quote, valueStart, valueEnd });
      span.attrEnd = index;
    }
    if (!span.end) fail("Kapanmamış XML açılış etiketi");
  }
  if (ancestors.length || !root) fail("Eksik XML kök öğesi veya kapanış etiketi");
  return root;
}

function* walk(root) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    yield node;
    for (let index = node.children.length - 1; index >= 0; index--) pending.push(node.children[index]);
  }
}

export function escapeAttribute(value, quote) {
  return value.replace(/[&<"'\t\r\n]/g, character => {
    if (character === quote) return quote === '"' ? "&quot;" : "&apos;";
    return attributeEscapes[character] ?? character;
  });
}

function lineIndent(text, index) {
  const start = Math.max(text.lastIndexOf("\n", index - 1), text.lastIndexOf("\r", index - 1)) + 1;
  const indent = text.slice(start, index);
  return /^[ \t]*$/.test(indent) ? indent : null;
}

function insertion(text, parent, before, fragments, eol) {
  const owner = spans.get(parent);
  const position = before ? spans.get(before).start : owner.contentEnd;
  if (owner.selfClosing) {
    return { start: position, end: position + 2, value: ">" + fragments.join("") + "</" + parent.tag + ">" };
  }
  const indent = lineIndent(text, position);
  if (indent === null) return { start: position, end: position, value: fragments.join("") };
  const child = parent.children.at(-1);
  const childIndent = before ? indent : (child && lineIndent(text, spans.get(child).start)) ?? indent + "  ";
  const line = position - indent.length;
  const value = fragments.map(fragment => childIndent + fragment + eol).join("");
  return { start: line, end: line, value };
}

function editText(text, edits) {
  edits.sort((left, right) => left.start - right.start || left.end - right.end);
  let cursor = 0;
  const parts = [];
  for (const { start, end, value } of edits) {
    if (start < cursor) throw new Error("XML kaynak düzenlemeleri çakışıyor.");
    parts.push(text.slice(cursor, start), value);
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts.join("");
}

export function normalizeLegacyLoader3D(text) {
  if (!text.includes("<loader3d") && !/(?:animationName|skinName)[ \t\r\n]*=/.test(text)) return text;
  let root;
  try { root = parseXml(text); } catch { return text; }
  if (root.tag !== "component") return text;
  const edits = [];
  for (const list of root.children) {
    if (list.tag !== "displayList") continue;
    for (const node of list.children) {
      if (node.tag !== "loader3d" && node.tag !== "loader3D") continue;
      const span = spans.get(node);
      if (node.tag === "loader3d") {
        const start = span.start + 1;
        edits.push({ start, end: start + node.tag.length, value: "loader3D" });
        if (!span.selfClosing) {
          const closing = span.contentEnd + 2;
          edits.push({ start: closing, end: closing + node.tag.length, value: "loader3D" });
        }
      }
      for (const [alias, native] of [["animationName", "animation"], ["skinName", "skin"]]) {
        const field = span.fields.get(alias);
        if (!field) continue;
        if (span.fields.has(native)) {
          edits.push({ start: field.start, end: field.end, value: "" });
        } else {
          let start = field.start;
          while (xmlWhitespace.test(text[start])) start++;
          edits.push({ start, end: start + alias.length, value: native });
        }
      }
    }
  }
  return edits.length ? editText(text, edits) : text;
}

export function applyXmlOperations(text, operations) {
  if (!Array.isArray(operations)) throw new Error("XML düzenleme işlemleri dizi olmalı.");
  const root = parseXml(text);
  const nodes = new Map(Array.from(walk(root), node => [node.key, node]));
  const records = [];
  const relocated = new Map();
  const movedPatches = new Map();
  const modifiedFields = new Set();
  const edits = [];
  const insertions = new Map();
  const eol = /\r\n|\n|\r/.exec(text)?.[0] ?? "\n";

  for (const operation of operations) {
    if (!operation || !["set", "insert", "remove", "move"].includes(operation.type)) {
      throw new Error("Bilinmeyen XML düzenleme işlemi.");
    }
    const node = nodes.get(operation.key);
    if (!node) throw new Error("XML öğesi bulunamadı: " + operation.key);
    const span = spans.get(node);
    let before = null;
    if (operation.type === "move") {
      if (!span.owner) throw new Error("XML kök öğesi taşınamaz.");
      before = operation.before === null ? null : nodes.get(operation.before);
      if (before === undefined || (before && spans.get(before).owner !== span.owner)) {
        throw new Error("XML öğesi aynı üst öğe içinde taşınmalı.");
      }
      const siblings = span.owner.children;
      if (before === node || before === (siblings[siblings.indexOf(node) + 1] ?? null)) continue;
    } else if (operation.type === "insert" && operation.before != null) {
      before = nodes.get(operation.before);
      if (!before || spans.get(before).owner !== node) {
        throw new Error("XML öğesi seçilen üst öğenin çocuğundan önce eklenmeli.");
      }
    }
    const record = { node, operation, before };
    if (operation.type === "remove" || operation.type === "move") {
      if (!span.owner) throw new Error("XML kök öğesi kaldırılamaz.");
      if (relocated.has(node)) throw new Error("XML yapısal işlemleri çakışıyor.");
      relocated.set(node, record);
    }
    records.push(record);
  }

  function assertIndependent(node, record) {
    for (let cursor = node; cursor; cursor = spans.get(cursor).owner) {
      const relocation = relocated.get(cursor);
      if (relocation?.operation.type === "remove" && relocation !== record) {
        throw new Error("XML yapısal işlemleri çakışıyor.");
      }
    }
  }

  function addFragment(parent, before, fragment) {
    const key = before?.key ?? parent.key + ":end";
    if (!insertions.has(key)) insertions.set(key, { parent, before, fragments: [] });
    insertions.get(key).fragments.push(fragment);
  }

  function addPatch(node, patch) {
    for (let owner = node; owner; owner = spans.get(owner).owner) {
      if (relocated.get(owner)?.operation.type !== "move") continue;
      const start = spans.get(owner).start;
      if (!movedPatches.has(owner)) movedPatches.set(owner, []);
      movedPatches.get(owner).push({ ...patch, start: patch.start - start, end: patch.end - start });
      return;
    }
    edits.push(patch);
  }

  for (const record of records) {
    const { node, operation, before } = record;
    const span = spans.get(node);
    assertIndependent(node, record);
    if (before && relocated.has(before)) throw new Error("XML yapısal işlemleri çakışıyor.");
    if (operation.type === "set") {
      const { attribute, value } = operation;
      if (typeof attribute !== "string" || !completeName.test(attribute) ||
          (value !== null && (typeof value !== "string" || forbiddenCharacter.test(value)))) {
        throw new Error("Geçersiz XML özniteliği.");
      }
      const field = span.fields.get(attribute);
      const key = node.key + "|" + attribute;
      if (modifiedFields.has(key)) throw new Error("XML öznitelik işlemleri çakışıyor.");
      modifiedFields.add(key);
      if (field ? node.attrs[attribute] === value : value === null) continue;
      if (attribute === "id" && field) throw new Error("Mevcut FairyGUI kimliği değiştirilemez.");
      let patch;
      if (field && value === null) patch = { start: field.start, end: field.end, value: "" };
      else if (field) patch = {
        start: field.valueStart, end: field.valueEnd, value: escapeAttribute(value, field.quote)
      };
      else patch = {
        start: span.attrEnd, end: span.attrEnd, value: " " + attribute + '="' + escapeAttribute(value, '"') + '"'
      };
      addPatch(node, patch);
    } else if (operation.type === "insert") {
      if (typeof operation.xml !== "string") throw new Error("Eklenecek XML metni eksik.");
      const xml = operation.xml.trim().replace(/\r\n|\r|\n/g, eol);
      const fragment = spans.get(parseXml(xml));
      if (fragment.start || fragment.end !== xml.length) throw new Error("Tek bir XML öğesi eklenebilir.");
      addFragment(node, before, xml);
    } else {
      const patch = { start: span.start, end: span.end, value: "" };
      addPatch(span.owner, patch);
      if (operation.type === "move") addFragment(span.owner, before, node);
    }
  }

  // Apply nested insertions before their moved ancestor's XML is rendered.
  const nestedFirst = [...insertions.values()].sort((a, b) => b.parent.key.length - a.parent.key.length);
  for (const { parent, before, fragments } of nestedFirst) {
    const rendered = fragments.map((fragment) => {
      if (typeof fragment === "string") return fragment;
      const span = spans.get(fragment);
      return editText(text.slice(span.start, span.end), movedPatches.get(fragment) ?? []);
    });
    addPatch(parent, insertion(text, parent, before, rendered, eol));
  }
  if (!edits.length) return text;
  const result = editText(text, edits);
  parseXml(result);
  return result;
}

const projectSettings = ["Adaptation", "Common", "CustomProperties", "i18n", "Publish"];
const simulatorProfilePath = /^plugins\/(?:SafeAreaPreview\/)?SimulatorResources\/(?:DeviceAssets\/)?[^/]+\.device$/i;

function simulatorDevice(profile, sourcePath) {
  const screen = profile?.screens?.[0];
  const name = typeof profile?.friendlyName === "string" ? profile.friendlyName.trim() : "";
  if (!name || !Number.isFinite(screen?.width) || !Number.isFinite(screen?.height) ||
      screen.width <= 0 || screen.height <= 0 || screen.orientations !== undefined && !Array.isArray(screen.orientations)) {
    throw new Error("Cihaz profili ölçüleri geçersiz.");
  }
  const orientations = [];
  for (const item of screen.orientations ?? []) {
    const orientation = item?.orientation;
    if (![1, 2, 3, 4].includes(orientation)) continue;
    const portrait = orientation < 3;
    const screenWidth = portrait ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
    const screenHeight = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    const area = item.safeArea === undefined ? { x: 0, y: 0, width: screenWidth, height: screenHeight } : item.safeArea;
    if (!area || ![area.x, area.y, area.width, area.height].every(Number.isFinite) ||
        area.width <= 0 || area.height <= 0) throw new Error("Cihaz profili güvenli alanı geçersiz.");
    const y = screenHeight - area.y - area.height;
    if (area.x < 0 || y < -1e-6 || area.x + area.width > screenWidth + 1e-6 ||
        y + area.height > screenHeight + 1e-6) throw new Error("Cihaz profili güvenli alanı ekran dışında.");
    orientations.push({ orientation, safeArea: { x: area.x, y: Math.max(0, y), width: area.width, height: area.height } });
  }
  return { name, resolutionX: screen.width, resolutionY: screen.height,
    dpi: Number.isFinite(screen.dpi) && screen.dpi > 0 ? screen.dpi : undefined, orientations, sourcePath };
}
export const referenceAttributes = new Set([
  "icon", "selectedIcon", "url", "defaultItem", "font", "popup", "dropdown", "sound", "showSound", "hideSound", "scrollBarRes", "ptrRes", "header", "footer", "designImage"
]);

export function transitionResourceUrl(tag, attrs, attribute) {
  if (tag !== "item") return undefined;
  if (attrs.type === "Sound" && attribute === "value") return attrs.value.split(",", 1)[0];
  if (attrs.type === "Icon" && ["value", "startValue", "endValue"].includes(attribute)) return attrs[attribute];
  return undefined;
}

export function skeletonRequirementIds({ kind, attrs }) {
  if (kind !== "spine" && kind !== "dragonbones") return null;
  return [...new Set(String(attrs.require ?? "").split(",").filter(Boolean))];
}

function normalizedPath(path) {
  if (typeof path !== "string") throw new Error("FairyGUI dosya yolu geçersiz.");
  const parts = path.replace(/\\/g, "/").split("/");
  if (parts.some(part => !part || part === "." || part === ".." || /[:\u0000-\u001f]/.test(part))) {
    throw new Error("FairyGUI dosya yolu proje içinde olmalı: " + path);
  }
  return parts.join("/");
}

export function resourcePath(folder, attrs) {
  const name = attrs.name;
  if (!name || /[/\\]/.test(name)) throw new Error("Kaynak dosyası adı geçersiz.");
  const subdirectory = (attrs.path ?? "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return normalizedPath(folder + "/" + (subdirectory ? subdirectory + "/" : "") + name);
}

export function readXmlBoolean(value) {
  return value === true || typeof value === "string" && value.trim().toLowerCase() === "true";
}

export function readXmlInt32(value) {
  const source = String(value ?? "").trim();
  const count = Number(source);
  if (/^[+-]?\d+$/.test(source) && count >= -2147483648 && count <= 2147483647) return count;
}

export function listRowCountAttribute({ layout, lineItemCount2 }) {
  return layout === "flow_vt" && readXmlInt32(lineItemCount2) === undefined ? "lineItemCount" : "lineItemCount2";
}

export function readListLayout(attrs) {
  const { layout = "column", lineItemCount } = attrs;
  const columns = layout === "flow_hz" || layout === "pagination" ? readXmlInt32(lineItemCount) : undefined;
  const single = layout === "column" || layout === "row";
  const auto = attrs.autoItemSize ?? attrs.autoResizeItem;
  return { layout, rows: readXmlInt32(attrs[listRowCountAttribute(attrs)]) ?? 0, columns: columns ?? 0,
    singleAutoResize: !single || !["false", "0"].includes(auto), flowAutoResize: !single && ["true", "1"].includes(auto) };
}

export function writeListLayout({ layout, rows, columns, singleAutoResize, flowAutoResize }) {
  const primary = layout === "flow_vt" ? rows : layout === "flow_hz" || layout === "pagination" ? columns : 0;
  const single = layout === "column" || layout === "row";
  return { layout: layout === "column" ? null : layout, lineItemCount: primary ? String(primary) : null,
    lineItemCount2: layout === "pagination" && rows ? String(rows) : null,
    autoItemSize: single ? singleAutoResize ? null : "false" : flowAutoResize ? "true" : null,
    autoResizeItem: null };
}

export function listItemDisplayAttrs(attrs) {
  const fields = ["title", "selectedTitle", "icon", "selectedIcon"];
  if (!fields.some((field) => attrs[field] === "")) return attrs;
  const values = { ...attrs };
  for (const field of fields) if (values[field] === "") delete values[field];
  return values;
}

export function canonicalRelationRule(rule) {
  return rule.toLowerCase().replace(/^(width|height)(%?)$/, "$1-$1$2");
}

const imageFillMethods = new Set(["none", "hz", "vt", "radial90", "radial180", "radial360"]);

export function canonicalImageFillMethod(value) {
  return imageFillMethods.has(value) ? value : undefined;
}

export function imageFillPercentage(value) {
  return Math.max(0, Math.min(100, readXmlInt32(value) ?? 100));
}

export function highResolutionImageStem(path) {
  const stem = path.replace(/\.[^./]+$/, "");
  return /@[234]x$/i.test(stem) ? undefined : stem;
}

export function indexHighResolutionImages(resources) {
  const byStem = new Map();
  for (const resource of resources) {
    if (resource.kind !== "image") continue;
    const match = /^(.*)@([234])x\.[^./]+$/.exec(resource.path);
    if (!match) continue;
    const [, stem, scale] = match;
    if (!byStem.has(stem)) byStem.set(stem, []);
    byStem.get(stem).push({ scale: Number(scale), resource });
  }
  return byStem;
}

export async function inspectProject(paths, readText) {
  const sources = new Map();
  for (const path of paths) {
    const normalized = normalizedPath(path);
    if (sources.has(normalized)) throw new Error("Yinelenen FairyGUI dosya yolu: " + normalized);
    sources.set(normalized, path);
  }
  const entries = [...sources.keys()].filter(path => /\.fairy$/i.test(path)).sort(
    (left, right) => left.split("/").length - right.split("/").length
  );
  const entry = entries[0];
  if (!entry || entries[1]?.split("/").length === entry.split("/").length) {
    throw new Error("Tek bir FairyGUI proje kökü seçilmeli.");
  }
  const projectPrefix = entry.slice(0, entry.lastIndexOf("/") + 1);
  const read = path => readText(sources.get(path));
  const project = parseXml(await read(entry));
  if (project.tag !== "projectDescription" || !project.attrs.id) throw new Error("FairyGUI proje tanımı geçersiz.");
  const warnings = [];
  const warn = (code, path, message) => warnings.push({ code, path, message });
  const settings = {};
  for (const name of projectSettings) {
    const path = projectPrefix + "settings/" + name + ".json";
    settings[name] = null;
    if (!sources.has(path)) continue;
    try {
      settings[name] = JSON.parse((await read(path)).replace(/^\uFEFF/, ""));
    } catch (error) {
      warn("invalid-setting", path, error.message);
    }
  }
  const deviceProfiles = [];
  for (const path of sources.keys()) {
    if (!path.startsWith(projectPrefix) || !simulatorProfilePath.test(path.slice(projectPrefix.length))) continue;
    try {
      deviceProfiles.push(simulatorDevice(JSON.parse((await read(path)).replace(/^\uFEFF/, "")), path));
    } catch (error) {
      warn("invalid-device-profile", path, error.message);
    }
  }
  deviceProfiles.sort((left, right) => left.name.localeCompare(right.name, "en"));

  const indexes = [];
  const branches = new Set();
  for (const path of sources.keys()) {
    if (!path.startsWith(projectPrefix)) continue;
    const relative = path.slice(projectPrefix.length);
    const branch = /^assets_([^/]+)\//.exec(relative)?.[1] ?? "";
    if (branch) branches.add(branch);
    const match = /^assets(?:_([^/]+))?\/([^/]+)\/(package(?:_branch)?\.xml)$/.exec(relative);
    if (!match || match[3] !== (branch ? "package_branch.xml" : "package.xml")) continue;
    indexes.push({ path, branch, name: match[2] });
  }
  indexes.sort((left, right) => Number(Boolean(left.branch)) - Number(Boolean(right.branch)) ||
    left.path.localeCompare(right.path, "en"));
  const packages = [];
  const resources = [];
  const keys = new Set();
  const trunks = new Map();
  for (const index of indexes) {
    try {
      const registry = parseXml(await read(index.path));
      if (registry.tag !== "packageDescription") throw new Error("Paket tanımı bulunamadı.");
      const trunk = trunks.get(index.name);
      const packageId = trunk ?? registry.attrs.id;
      if (!packageId || packageId.includes("/")) throw new Error("Paket kimliği eksik veya geçersiz.");
      if (!index.branch) trunks.set(index.name, packageId);
      if (index.branch && !trunk) warn("missing-trunk", index.path, "Dalın ana paket kaydı bulunamadı.");
      packages.push({ id: packageId, name: index.name, path: index.path, branch: index.branch });
      const folder = index.path.slice(0, index.path.lastIndexOf("/"));
      for (const { tag: kind, attrs } of registry.children.find(node => node.tag === "resources")?.children ?? []) {
        if (kind === "folder" || !attrs.id || !attrs.name) continue;
        const key = index.branch + "/" + packageId + "/" + attrs.id;
        if (attrs.id.includes("/") || keys.has(key)) {
          warn("duplicate-resource-id", index.path, "Kaynak kimliği geçersiz veya birden çok kez kaydedilmiş: " + key);
          continue;
        }
        let path;
        try {
          path = resourcePath(folder, attrs);
        } catch (error) {
          warn("invalid-resource-path", index.path, attrs.id + ": " + error.message);
          continue;
        }
        keys.add(key);
        if (!sources.has(path)) warn("missing-resource", index.path, "Paket kaynağının dosyası bulunamadı: " + path);
        const meta = projectPrefix + ".objs/metas/" + packageId + "/" + attrs.id + ".info";
        resources.push({
          key, id: attrs.id, packageId, packageName: index.name, branch: index.branch,
          kind, name: attrs.name, path, exported: attrs.exported === "true", attrs, extension: null,
          ...(kind === "component" && sources.has(meta) ? { editorMetaPath: meta } : {})
        });
      }
    } catch (error) {
      warn("invalid-package", index.path, error.message);
    }
  }

  const resourceKinds = {};
  const addresses = new Map();
  const indexed = new Map(resources.map((resource) => [resource.key, resource]));
  const references = [];
  for (const resource of resources) {
    const { branch, packageId, id, packageName, kind, name } = resource;
    const requirements = skeletonRequirementIds(resource);
    if (requirements) {
      resource.dependencies = requirements.flatMap(dependency => {
        const key = "/" + packageId + "/" + dependency;
        const target = indexed.get(branch + key) ?? indexed.get(key);
        if (target && ["misc", "image"].includes(target.kind)) return [target.path];
        warn("unresolved-skeleton-dependency", resource.path, "İskelet kaynağının paket bağımlılığı çözülemedi: " + dependency);
        return [];
      });
    }
    Object.defineProperty(resourceKinds, kind, {
      value: (Object.hasOwn(resourceKinds, kind) ? resourceKinds[kind] : 0) + 1,
      configurable: true, enumerable: true
    });
    for (const address of [packageId + id, packageName + "/" + name, packageName + "/" + name.replace(/\.[^.]+$/, "")]) {
      const key = branch + ":" + address;
      if (!addresses.has(key)) addresses.set(key, resource);
    }
  }
  const hasAddress = (branch, address) => addresses.has(branch + ":" + address) || addresses.has(":" + address);
  const hasId = (branch, packageId, id) => keys.has(branch + "/" + packageId + "/" + id) || keys.has("/" + packageId + "/" + id);
  const checkedUrls = new Set();
  function validateUrl(url, branch, path) {
    if (!url.startsWith("ui://") || url.length === 5 || hasAddress(branch, url.slice(5))) return;
    const diagnostic = path + ":" + url;
    if (checkedUrls.has(diagnostic)) return;
    checkedUrls.add(diagnostic);
    warn("unresolved-ui-url", path, "FairyGUI kaynak URL’si bulunamadı: " + url);
  }
  const counts = { packages: packages.length, resources: resources.length,
    components: resourceKinds.component ?? 0, images: resourceKinds.image ?? 0,
    fonts: resourceKinds.font ?? 0, movieclips: resourceKinds.movieclip ?? 0, branches: branches.size,
    displayObjects: 0, buttons: 0, lists: 0, controllers: 0, relations: 0, transitions: 0,
    resourceKinds };
  for (const resource of resources) {
    if (resource.kind !== "component" || !sources.has(resource.path)) continue;
    try {
      const component = parseXml(await read(resource.path));
      if (component.tag !== "component") throw new Error("Bileşen kökü bulunamadı.");
      resource.extension = component.attrs.extention || component.attrs.extension || "Component";
      if (component.attrs.showSound || component.attrs.hideSound) resource.hasStageSound = true;
      const display = component.children.find(node => node.tag === "displayList")?.children ?? [];
      counts.displayObjects += display.length;
      if (resource.extension === "Button") counts.buttons++;
      for (const node of walk(component)) {
        if (["list", "controller", "relation", "transition"].includes(node.tag)) counts[node.tag + "s"]++;
        const { src, pkg } = node.attrs;
        if (src) {
          const id = "/" + (pkg || resource.packageId) + "/" + src;
          const target = indexed.get(resource.branch + id) || indexed.get(id);
          if (target) {
            if (target.kind === "component") references.push({ path: resource.path, key: node.key, target: target.path, attribute: "src" });
          } else if (!hasId(resource.branch, pkg || resource.packageId, src)) {
            warn("unresolved-src", resource.path, "Kaynak kimliği bulunamadı: " + (pkg || resource.packageId) + "/" + src);
          }
        }
        for (const [attribute, value] of Object.entries(node.attrs)) {
          const cueUrl = transitionResourceUrl(node.tag, node.attrs, attribute);
          if (cueUrl || referenceAttributes.has(attribute) ||
              (node.tag === "gearIcon" && (attribute === "values" || attribute === "default")) ||
              (node.tag === "property" && attribute === "value" && node.attrs.propertyId === "1")) {
            const urls = cueUrl ? [cueUrl] : ["scrollBarRes", "ptrRes"].includes(attribute) ? value.split(",") :
              attribute === "values" ? value.split("|") : [value];
            for (const url of urls) {
              validateUrl(url, resource.branch, resource.path);
              if (!url.startsWith("ui://")) continue;
              const address = url.slice(5);
              const target = addresses.get(resource.branch + ":" + address) || addresses.get(":" + address);
              if (target?.kind === "component") references.push({ path: resource.path, key: node.key, target: target.path, attribute });
            }
          }
        }
      }
    } catch (error) {
      warn("invalid-component", resource.path, error.message);
    }
  }
  const common = settings.Common;
  for (const url of [common?.font, common?.buttonClickSound, common?.tipsRes, common?.scrollBars?.vertical, common?.scrollBars?.horizontal]) {
    if (typeof url === "string") validateUrl(url, "", projectPrefix + "settings/Common.json");
  }
  return {
    entry, id: project.attrs.id, name: project.attrs.name || entry.slice(projectPrefix.length, -6),
    engine: project.attrs.type ?? "", version: project.attrs.version ?? "", packages, resources,
    branches: [...branches].sort(), settings, deviceProfiles, warnings, counts, references
  };
}
