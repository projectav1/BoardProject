import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { inspectProject, parseXml } from "../lib/fairy-project.mjs";
import { createFontAtlas, loadFontAtlas } from "../widgets/studio/fairy-font-atlas.mjs";
import { readOpenTypeFont, trueTypeSubpixelScale } from "../widgets/studio/fairy-font.mjs";
import { renderPreview } from "../widgets/studio/fairy-preview.mjs";

function fontFixture({ cff = false, variable = false, zeroAdvance = false, alternateFace = false, outlineFormat, components } = {}) {
  const cmap = Buffer.alloc(62);
  cmap.writeUInt16BE(1, 2);
  cmap.writeUInt16BE(3, 4);
  cmap.writeUInt16BE(1, 6);
  cmap.writeUInt32BE(12, 8);
  const format4 = cmap.subarray(12);
  format4.writeUInt16BE(4, 0);
  format4.writeUInt16BE(format4.length, 2);
  format4.writeUInt16BE(8, 6);
  // Space and A use a direct delta. The second letter uses an array entry.
  for (const [index, code] of [32, 65, alternateFace ? 67 : 66, 65535].entries()) {
    format4.writeUInt16BE(code, 14 + index * 2);
    format4.writeUInt16BE(code, 24 + index * 2);
  }
  [-30, -64, 1, 1].forEach((delta, index) => format4.writeInt16BE(delta, 32 + index * 2));
  format4.writeUInt16BE(4, 44);
  format4.writeUInt16BE(2, 48);

  const tables = { head: Buffer.alloc(54), hhea: Buffer.alloc(36), maxp: Buffer.alloc(6), hmtx: Buffer.alloc(14), cmap };
  tables.head.writeUInt16BE(1000, 18);
  tables.hhea.writeUInt16BE(3, 34);
  tables.maxp.writeUInt16BE(4, 4);
  tables.hmtx.writeUInt16BE(alternateFace ? 750 : 479, 4);
  tables.hmtx.writeUInt16BE(zeroAdvance ? 0 : 500, 8);
  if (outlineFormat !== undefined) {
    const simple = Buffer.alloc(30), empty = Buffer.alloc(12), composite = Buffer.alloc(10 + (components?.length ?? 8));
    [1, -27, -50, 486, 720, 2, 0].forEach((value, index) => simple.writeInt16BE(value, index * 2));
    simple.fill(1, 14, 17);
    [-27, 513, -128, -50, 0, 770].forEach((value, index) => simple.writeInt16BE(value, 17 + index * 2));
    [-1, -59, -34, 454, 736].forEach((value, index) => composite.writeInt16BE(value, index * 2));
    if (components) components.copy(composite, 10);
    else [3, 1, -32, 16].forEach((value, index) => composite.writeInt16BE(value, 10 + index * 2));
    tables.hmtx.writeInt16BE(-27, 6);
    tables.hmtx.writeInt16BE(-59, 12);
    tables.glyf = Buffer.concat([simple, empty, composite]);
    tables.loca = Buffer.alloc(outlineFormat ? 20 : 10);
    const offsets = [0, 0, simple.length, simple.length + empty.length, tables.glyf.length];
    for (const [glyph, offset] of offsets.entries()) {
      if (outlineFormat) tables.loca.writeUInt32BE(offset, glyph * 4);
      else tables.loca.writeUInt16BE(offset / 2, glyph * 2);
    }
    tables.head.writeInt16BE(outlineFormat, 50);
  }
  if (cff) tables["CFF "] = Buffer.from([1, 0, 4, 4]);
  if (variable) tables.fvar = Buffer.from([0, 1, 0, 0, 0, 16, 0, 2, 0, 0, 0, 20, 0, 0, 0, 4]);
  const entries = Object.entries(tables);
  let offset = 12 + entries.length * 16;
  const font = Buffer.alloc(offset + entries.reduce((length, [, bytes]) => length + bytes.length, 0));
  font.writeUInt32BE(cff ? 0x4f54544f : 0x00010000, 0);
  font.writeUInt16BE(entries.length, 4);
  entries.forEach(([tag, bytes], index) => {
    const record = 12 + index * 16;
    font.write(tag, record, "ascii");
    font.writeUInt32BE(offset, record + 8);
    font.writeUInt32BE(bytes.length, record + 12);
    bytes.copy(font, offset);
    offset += bytes.length;
  });
  return font.buffer;
}

function collectionFixture(...faces) {
  const originals = faces.map((face) => Buffer.from(face));
  const directories = originals.map((font) => Buffer.from(font.subarray(0, 12 + 16 * font.readUInt16BE(4))));
  const header = Buffer.alloc(12 + 4 * directories.length);
  header.write("ttcf");
  header.writeUInt32BE(0x00010000, 4);
  header.writeUInt32BE(directories.length, 8);
  let directoryOffset = header.length;
  let tableOffset = header.length + directories.reduce((size, directory) => size + directory.length, 0);
  const chunks = [header, ...directories];
  const shared = new Map();
  for (const [index, directory] of directories.entries()) {
    header.writeUInt32BE(directoryOffset, 12 + 4 * index);
    directoryOffset += directory.length;
    for (let record = 12; record < directory.length; record += 16) {
      const tag = directory.toString("ascii", record, record + 4);
      const start = directory.readUInt32BE(record + 8);
      const length = directory.readUInt32BE(record + 12);
      const bytes = originals[index].subarray(start, start + length);
      const existing = shared.get(tag);
      if (existing?.bytes.equals(bytes)) {
        directory.writeUInt32BE(existing.offset, record + 8);
        continue;
      }
      shared.set(tag, { bytes, offset: tableOffset });
      directory.writeUInt32BE(tableOffset, record + 8);
      const padding = (4 - bytes.length % 4) % 4;
      chunks.push(bytes, Buffer.alloc(padding));
      tableOffset += bytes.length + padding;
    }
  }
  return Uint8Array.from(Buffer.concat(chunks)).buffer;
}

function fontChecksum(bytes) {
  const view = new DataView(bytes);
  let checksum = 0;
  for (let offset = 0; offset < view.byteLength; offset += 4) {
    checksum = (checksum + view.getUint32(offset)) >>> 0;
  }
  return checksum;
}

test("TrueType advances quantize twice and read shared widths for trailing glyphs", () => {
  const font = fontFixture();
  const { advance: measure } = readOpenTypeFont(font);
  assert.equal(measure(65, 24), 12);
  assert.equal(measure(65, 24, false), 11.5);
  assert.equal(measure(66, 25), 13);
  assert.equal(measure(67, 24), undefined);
  const scale = trueTypeSubpixelScale(1, 128);
  assert.deepEqual([-1, 0, 1].map(scale), [-1, 0, 1]);
  assert.equal(readOpenTypeFont(font.slice(0, -1))?.advance, undefined);
});

test("a Unicode format 12 cmap maps characters outside the BMP", () => {
  const font = fontFixture();
  const view = new DataView(font);
  const cmap = view.getUint32(12 + 4 * 16 + 8);
  view.setUint16(cmap + 6, 10);
  const groupTable = cmap + 12;
  const code = 0x1f642;
  view.setUint16(groupTable, 12);
  view.setUint16(groupTable + 2, 0);
  view.setUint32(groupTable + 4, 28);
  view.setUint32(groupTable + 8, 0);
  view.setUint32(groupTable + 12, 1);
  view.setUint32(groupTable + 16, code);
  view.setUint32(groupTable + 20, code);
  view.setUint32(groupTable + 24, 2);
  const { advance: measure, hasGlyph: covered } = readOpenTypeFont(font);
  assert.equal(measure(code, 25), 13);
  assert.equal(measure(code - 1, 25), undefined);
  assert.equal(covered(code), true);
  assert.equal(covered(code - 1), false);
});

test("static TrueType outlines expose signed local bounds and distinguish empty or malformed glyphs", () => {
  const simple = { xMin: -27, yMin: -50, xMax: 486, yMax: 720 };
  const composite = { xMin: -59, yMin: -34, xMax: 454, yMax: 736 };
  const short = fontFixture({ outlineFormat: 0 });
  const long = fontFixture({ outlineFormat: 1, alternateFace: true });
  for (const [source, letter] of [[short, "B"], [long, "C"], [collectionFixture(short, long), "B"]]) {
    const { unitsPerEm, glyphBounds, glyphPoints, glyphSubpixels } = readOpenTypeFont(source);
    assert.equal(unitsPerEm, 1000);
    assert.deepEqual(glyphBounds("A"), simple);
    assert.deepEqual(glyphBounds(letter.codePointAt(0)), composite);
    assert.equal(glyphBounds(" "), null);
    assert.equal(glyphBounds("D"), undefined);
    assert.equal(glyphBounds("AB"), undefined);
    assert.deepEqual(glyphPoints("A"), [-27, -50, 486, -50, 358, 720]);
    assert.deepEqual(glyphPoints(letter), [-59, -34, 454, -34, 326, 736]);
    assert.equal(glyphPoints(" "), null);
    assert.equal(glyphPoints("D"), undefined);
    assert.deepEqual(glyphSubpixels("A", 2), [-3, -6, 62, -6, 46, 92]);
    assert.deepEqual(glyphSubpixels(letter, 2), [-7, -4, 58, -4, 42, 94]);
    assert.equal(glyphSubpixels(" ", 2), null);
    assert.equal(glyphSubpixels(letter, 0), undefined);
  }

  const bytes = Buffer.from(short.slice(0));
  const locaRecord = 12 + 6 * 16;
  assert.equal(bytes.toString("ascii", locaRecord, locaRecord + 4), "loca");
  const loca = bytes.readUInt32BE(locaRecord + 8);
  bytes.writeUInt16BE(15, loca + 6);
  assert.equal(readOpenTypeFont(bytes.buffer).glyphBounds(" "), null);
  bytes.writeUInt16BE(0xffff, loca + 8);
  const unreadable = readOpenTypeFont(bytes.buffer);
  assert.equal(unreadable.glyphBounds("B"), undefined);
  assert.equal(unreadable.glyphPoints("B"), undefined);
  assert.deepEqual(unreadable.glyphBounds("A"), simple);
  assert.equal(readOpenTypeFont(fontFixture({ outlineFormat: 0, variable: true })).glyphBounds, undefined);
  assert.equal(readOpenTypeFont(fontFixture({ cff: true })).glyphBounds, undefined);
});

test("TrueType points expand packed deltas, component transforms and point attachment lazily", () => {
  const components = Buffer.alloc(26);
  [0x08a2, 1, 0xf806, 8192, 4096, -8192, 16384, 0x0041, 1, 2, 1, 8192, 16384]
    .forEach((value, index) => components.writeUInt16BE(value & 0xffff, index * 2));
  const bytes = Buffer.from(fontFixture({ outlineFormat: 1, components }));
  const glyfRecord = 12 + 5 * 16;
  assert.equal(bytes.toString("ascii", glyfRecord, glyfRecord + 4), "glyf");
  const start = bytes.readUInt32BE(glyfRecord + 8);
  bytes.set([0x27, 0x1e, 1, 12, 20, 20, 8, 5, 5], start + 14);
  const { glyphBounds, glyphPoints, glyphSubpixels, glyphContours } = readOpenTypeFont(bytes.buffer);
  assert.deepEqual(glyphPoints("A"), [-12, 8, 8, 3, 28, -2]);
  assert.deepEqual(glyphPoints("B"), [-17, 9, -4.5, 9, 8, 9, -2, 14, 8, 9, 18, 4]);
  assert.deepEqual(glyphSubpixels("B", 100), [-103, 70, -22, 70, 59, 70, -6, 102, 59, 70, 123, 38]);
  bytes.writeUInt16BE(0x00a2, start + 42 + 10);
  assert.deepEqual(glyphSubpixels("B", 2), [-3, 1, 0, 1, 1, 2, -1, 3, 1, 2, 2, 2]);
  assert.deepEqual(glyphContours("B", 2), { points: [-3, 1, 0, 1, 1, 2, -1, 3, 1, 2, 2, 2],
    onCurve: [1, 0, 0, 1, 0, 0], ends: [2, 5] });
  assert.equal(glyphContours(" ", 2), null);

  bytes.writeUInt16BE(3, start + 42 + 12);
  assert.equal(glyphPoints("B"), undefined);
  assert.deepEqual(glyphPoints("A"), [-12, 8, 8, 3, 28, -2]);
  bytes[start + 16] = 3;
  assert.equal(glyphPoints("A"), undefined);
  assert.deepEqual(glyphBounds("A"), { xMin: -27, yMin: -50, xMax: 486, yMax: 720 });
});

test("scaled TrueType component offsets agree with FreeType on both axes after skew", async () => {
  const atlas = await createFontAtlas(await readFile(new URL("../widgets/studio/fairy-font-atlas.wasm", import.meta.url)));
  const font = (flags, offset) => {
    const components = Buffer.alloc(26);
    [flags, 1, offset, 8192, 4096, -8192, 16384, 0x0041, 1, 2, 1, 8192, 16384]
      .forEach((value, index) => components.writeUInt16BE(value & 0xffff, index * 2));
    return fontFixture({ outlineFormat: 1, components });
  };
  const scaled = font(0x08a2, 0x926a); // (-110, 106)
  const unscaled = font(0x10a2, 0x926a);
  const resolved = font(0x10a2, 0xb26d); // (-78, 109)
  const scaledFont = readOpenTypeFont(scaled);
  const resolvedFont = readOpenTypeFont(resolved);
  const sample = (source, size) => {
    const glyph = atlas.glyph(source, "B", size);
    assert.ok(glyph);
    return [glyph.width, glyph.height, Buffer.from(glyph.alpha)];
  };
  for (const size of [12, 25, 71, 100, 143]) {
    assert.deepEqual(scaledFont.glyphContours("B", size), resolvedFont.glyphContours("B", size));
    assert.deepEqual(sample(scaled, size), sample(resolved, size));
  }
  assert.notDeepEqual(sample(scaled, 100), sample(unscaled, 100));
});

test("TrueType USE_MY_METRICS shares the native advance and origin of the last designated component", () => {
  const font = (records, nestedMetric) => {
    const components = Buffer.alloc(records.length * 8);
    records.forEach(([glyph, inherits], index) => {
      components.writeUInt16BE(3 | (inherits ? 0x0200 : 0) | (index < records.length - 1 ? 0x0020 : 0), index * 8);
      components.writeUInt16BE(glyph, index * 8 + 2);
    });
    const bytes = Buffer.from(fontFixture({ outlineFormat: 1, components }));
    const hmtx = bytes.readUInt32BE(12 + 3 * 16 + 8);
    bytes.writeInt16BE(0, hmtx + 6);
    bytes.writeInt16BE(0, hmtx + 12);
    if (nestedMetric !== undefined) {
      const glyph = bytes.readUInt32BE(12 + 5 * 16 + 8);
      bytes.writeInt16BE(-1, glyph);
      bytes.writeUInt16BE(0x0203, glyph + 10);
      bytes.writeUInt16BE(nestedMetric, glyph + 12);
      bytes.writeUInt32BE(0, glyph + 14);
    }
    return readOpenTypeFont(bytes.buffer);
  };
  const stored = font([[1, false]]);
  const delegated = font([[1, true]]);
  const last = font([[1, true], [0, true]]);
  const ordinary = font([[1, true], [0, false]]);
  const nested = font([[1, true]], 0);
  for (const [size, width] of [[12, 5.75], [25, 11.96875], [71, 34.015625], [100, 47.90625], [143, 68.5]]) {
    assert.equal(stored.advance(66, size, false), size / 2);
    assert.equal(delegated.advance(66, size, false), width);
    assert.equal(last.advance(66, size, false), 0);
    assert.equal(nested.advance(66, size, false), 0);
    assert.equal(ordinary.advance(66, size, false), width);
    assert.deepEqual(delegated.glyphSubpixels("B", size), delegated.glyphSubpixels("A", size));
    assert.deepEqual(delegated.glyphPoints("B"), stored.glyphPoints("B"));
  }
  assert.equal(Math.min(...stored.glyphSubpixels("B", 100).filter((_, i) => i % 2 === 0)), 205);
  assert.equal(Math.min(...last.glyphSubpixels("B", 100).filter((_, i) => i % 2 === 0)), -173);
});

test("TrueType collection metrics use face zero and collection-relative table offsets", () => {
  const first = fontFixture();
  const second = fontFixture({ alternateFace: true });
  const collection = collectionFixture(first, second);
  const summarize = (font) => {
    const { hasGlyph, advance } = readOpenTypeFont(font);
    return [hasGlyph?.(66), hasGlyph?.(67), advance?.(65, 24)];
  };
  assert.deepEqual(summarize(first), [true, false, 12]);
  assert.deepEqual(summarize(second), [false, true, 18]);
  assert.deepEqual(summarize(collection), summarize(first));
});

test("the selected TrueType collection face becomes a checksummed standalone font", () => {
  const bytes = collectionFixture(fontFixture(), fontFixture({ alternateFace: true }));
  const original = bytes.slice(0);
  const { source } = readOpenTypeFont(bytes);
  assert.deepEqual(bytes, original);
  assert.ok(source instanceof ArrayBuffer);
  const standalone = new DataView(source);
  assert.equal(standalone.getUint32(0), 0x00010000);
  assert.equal(standalone.byteLength % 4, 0);
  assert.equal(fontChecksum(source), 0xb1b0afba);
  for (let index = 0; index < standalone.getUint16(4); index++) {
    const record = 12 + index * 16;
    const tag = standalone.getUint32(record);
    const offset = standalone.getUint32(record + 8);
    const length = standalone.getUint32(record + 12);
    assert.equal(offset % 4, 0);
    assert.ok(offset + length <= standalone.byteLength);
    const table = new Uint8Array(Math.ceil(length / 4) * 4);
    table.set(new Uint8Array(source, offset, length));
    // The head record checksum treats checksumAdjustment as zero.
    if (tag === 0x68656164) new DataView(table.buffer).setUint32(8, 0);
    assert.equal(fontChecksum(table.buffer), standalone.getUint32(record + 4));
  }
});

test("malformed TrueType collection indices yield no metrics", () => {
  const collection = collectionFixture(fontFixture(), fontFixture({ alternateFace: true }));
  const offsetOutsideFile = collection.slice(0);
  new DataView(offsetOutsideFile).setUint32(12, offsetOutsideFile.byteLength + 4);
  const directoryWithNoRecords = collection.slice(0, new DataView(collection).getUint32(12) + 12);
  for (const bytes of [collection.slice(0, 15), collection.slice(0, 19), offsetOutsideFile, directoryWithNoRecords]) {
    const { hasGlyph, advance, source } = readOpenTypeFont(bytes);
    assert.equal(hasGlyph, undefined);
    assert.equal(advance, undefined);
    assert.equal(source, undefined);
  }
});

function packagedFontFixture(bytes, extension = "ttf", builtin, atlas, fontAttrs) {
  const origin = "https://fixture.invalid";
  const file = { path: "assets/Test/Test." + extension, name: "Test." + extension, packageId: "fixture1", packageName: "Test", id: "font", kind: "font", attrs: fontAttrs };
  let fetches = 0;
  const fallback = [];
  const fontSources = [];
  const tiles = [];
  function node(tag) {
    const attributes = new Map();
    return {
      tag, children: [], style: { setProperty(name, value) { this[name] = value; } },
      setAttribute(name, value) { attributes.set(name, String(value)); },
      getAttribute(name) { return attributes.get(name) ?? null; },
      hasAttribute(name) { return attributes.has(name); },
      removeAttribute(name) { attributes.delete(name); },
      append(...children) { for (const child of children) child.parentNode = this; this.children.push(...children); },
      prepend(child) { child.parentNode = this; this.children.unshift(child); },
      replaceChildren(...children) { this.children = []; this.append(...children); },
      contains(child) { return [...descendants(this)].includes(child); },
      addEventListener() {},
      querySelectorAll(selector) {
        return [...descendants(this)].filter((child) => child.hasAttribute(selector.slice(1, -1)));
      },
      cloneNode(deep) {
        const copy = node(tag);
        for (const [name, value] of attributes) copy.setAttribute(name, value);
        copy.textContent = this.textContent;
        if (deep) copy.append(...this.children.map((child) => child.cloneNode(true)));
        return copy;
      },
    };
  }
  function* descendants(parent) {
    for (const child of parent.children) {
      yield child;
      yield* descendants(child);
    }
  }
  const ownerDocument = {
    baseURI: origin + "/",
    location: { origin },
    fonts: { add() {} },
    createElement(tag) {
      if (tag === "canvas") return {
        getContext: () => ({
          measureText(character) {
            fallback.push(character);
            return { width: 37, actualBoundingBoxLeft: 0, actualBoundingBoxAscent: 24,
              actualBoundingBoxRight: 20, actualBoundingBoxDescent: 2 };
          },
          ...(atlas && {
            createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
            putImageData: (tile) => tiles.push(tile),
          }),
        }),
        toDataURL: () => "data:image/png;base64,AA==",
      };
      assert.equal(tag, "input");
      return Object.assign(node(tag), { scrollWidth: 0, clientWidth: 0, scrollLeft: 0, scrollTop: 0 });
    },
    createElementNS: (_namespace, tag) => node(tag),
    defaultView: {
      async fetch(href) {
        if (atlas && href.endsWith("/fairy-font-atlas.wasm")) return new Response(atlas);
        assert.equal(href, builtin?.href ?? origin + "/" + file.path);
        fetches++;
        return new Response(bytes);
      },
      FontFace: class {
        constructor(_family, source) { fontSources.push(source); }
        async load() {}
      },
    },
  };
  async function renderDocument(xml, options = {}, mount = Object.assign(node("div"), { ownerDocument })) {
    const component = { path: "assets/Test/Example.xml", root: parseXml(xml) };
    const sample = await renderPreview({ mount, component, options,
      catalog: { engine: "Unity", resources: [file] }, assetUrl: (path) => origin + "/" + path });
    assert.equal(sample.committed, true);
    assert.deepEqual(sample.diagnostics, []);
    return { sample, mount, rendered: [...descendants(mount)] };
  }
  return {
    fallback,
    fontSources,
    tiles,
    renderDocument,
    get fetches() { return fetches; },
    async render(text, attrs = "", options = {}, size = 24) {
      const { sample, rendered } = await renderDocument(`<component size="150,80"><displayList>
        <text id="caption" ${builtin ? "" : 'font="ui://fixture1font"'} fontSize="${size}" text="${text}" ${attrs}/>
      </displayList></component>`, options);
      return {
        width: sample.elements[0].bounds.width,
        height: sample.elements[0].bounds.height,
        glyphs: rendered.filter(({ tag, textContent }) => tag === "tspan" && textContent),
        copies: rendered.filter(({ tag }) => tag === "use"),
        images: rendered.filter(({ tag }) => tag === "image"),
        labels: rendered.filter((child) => child.getAttribute("role") === "img").map((child) => child.getAttribute("aria-label")),
        decorations: rendered.map((child) => child.getAttribute("text-decoration")).filter(Boolean),
        input: rendered.find(({ tag }) => tag === "input"),
      };
    },
  };
}

test("packaged TrueType caches font bytes and omits absent glyphs before measurement and painting", async () => {
  const fixture = packagedFontFixture(fontFixture());
  for (let frame = 0; frame < 2; frame++) {
    const { width, glyphs } = await fixture.render("ACB", 'letterSpacing="3"');
    assert.equal(width, 31);
    assert.deepEqual(glyphs.map((node) => [node.textContent, node.getAttribute("x")]), [["AB", "2 20"]]);
  }
  assert.equal(fixture.fetches, 1);
  assert.deepEqual(fixture.fallback, []);
  assert.deepEqual(fixture.fontSources, [fontFixture()]);
});

test("Text stencil keeps opaque effect quads outside the field and clips interaction to its rectangle", async () => {
  const fixture = packagedFontFixture(fontFixture({ outlineFormat: 0 }));
  const xml = (reverse, alpha) => `<component size="120,80" mask="writer" reversedMask="${reverse}"><displayList>
    <text id="writer" xy="24,16" size="24,12" autoSize="none" singleLine="true" font="ui://fixture1font"
      fontSize="30" text="A" alpha="${alpha}" color="#00000000" strokeColor="#000000" strokeSize="7"
      shadowColor="#00000000" shadowOffset="-13,-10"/>
    <graph id="target" size="120,80" type="rect" lineSize="0" fillColor="#ffffff"/>
  </displayList></component>`;
  let mesh;
  for (const reversed of [false, true]) for (const alpha of [0, 1]) {
    const { rendered } = await fixture.renderDocument(xml(reversed, alpha), { onInteraction() {} });
    const quadPath = rendered.find((node) => node.hasAttribute("data-fairy-text-stencil"));
    assert.ok(quadPath);
    const path = quadPath.getAttribute("d");
    assert.equal(path.match(/M/g).length, 10);
    assert.equal(path, mesh ??= path);
    const mask = rendered.find(({ tag }) => tag === "mask");
    assert.ok(mask.contains(quadPath));
    const layer = rendered.find((node) => node.getAttribute("mask") === `url(#${mask.getAttribute("id")})`);
    assert.equal(layer.hasAttribute("clip-path"), false);
    const plane = layer.children.find((node) => node.hasAttribute("data-fairy-input-plane"));
    const hit = rendered.find((node) => plane.getAttribute("clip-path") === `url(#${node.getAttribute("id")})`);
    assert.match(hit.children[0].getAttribute("d"), /M0 0H24V12H0Z$/);
    const filter = rendered.find((node) => mask.children[0].getAttribute("filter") === `url(#${node.getAttribute("id")})`);
    if (reversed) assert.ok(filter.children.some((node) => node.tag === "feComposite" && node.getAttribute("operator") === "out"));
    else assert.ok(Number(filter.getAttribute("x")) < 24 && Number(filter.getAttribute("height")) > 12);
  }
});

test("large synthetic-bold TrueType text draws the stencil mesh in Play", async () => {
  const fixture = packagedFontFixture(fontFixture({ outlineFormat: 0 }), "ttf", undefined, undefined, { renderMode: "HintedSmooth" });
  const { rendered } = await fixture.renderDocument(`<component size="240,120" mask="writer"><displayList>
    <text id="writer" xy="12,8" size="200,100" autoSize="none" singleLine="true"
      font="ui://fixture1font" fontSize="64" bold="true" text="AB"/>
    <graph id="target" size="240,120" type="rect" lineSize="0" fillColor="#ffffff"/>
  </displayList></component>`, { onInteraction() {} });
  const mesh = rendered.find((node) => node.hasAttribute("data-fairy-text-stencil"));
  const mask = rendered.find(({ tag }) => tag === "mask");
  assert.ok(mask?.contains(mesh));
  assert.equal(mesh.getAttribute("d").match(/M/g)?.length, 2);
});

test("an alpha-zero system font uses measured stencil geometry", async () => {
  const fixture = packagedFontFixture(fontFixture());
  const { rendered } = await fixture.renderDocument(`<component size="120,80" mask="writer"><displayList>
    <text id="writer" size="50,38" autoSize="none" font="Arial" fontSize="30" text="A" alpha="0"/>
    <graph id="target" size="120,80" type="rect" lineSize="0" fillColor="#ffffff"/>
  </displayList></component>`, { onInteraction() {} });
  const path = rendered.find((node) => node.hasAttribute("data-fairy-text-stencil"));
  assert.match(path?.getAttribute("d"), /^M1 [\d.]+L23 [\d.]+L23 [\d.]+L1 [\d.]+Z$/);
  assert.ok(fixture.fallback.includes("A"));
});

test("RichText and InputText keep their draw order behind a reversed empty stencil", async () => {
  const fixture = packagedFontFixture(fontFixture({ outlineFormat: 0 }));
  for (const tag of ["richtext", "inputtext"]) for (const reversed of [false, true]) {
    const { rendered } = await fixture.renderDocument(`<component size="120,80" mask="writer" reversedMask="${reversed}">
      <displayList><graph id="target" size="120,80" type="rect" lineSize="0" fillColor="#ffffff"/>
      <${tag} id="writer" xy="20,15" size="30,24" autoSize="none" font="ui://fixture1font" text="A"/>
      </displayList></component>`, { onInteraction() {} });
    const mask = rendered.find(({ tag }) => tag === "mask");
    assert.equal(mask.children[0].children.length, 0);
    const plane = rendered.find((node) => node.hasAttribute("data-fairy-input-plane"));
    assert.equal(plane.children[0].children.length, reversed ? 2 : 1);
    const glyph = rendered.find((node) => node.tag === "tspan" && node.textContent === "A");
    assert.equal(Boolean(glyph), reversed);
    assert.equal(rendered.some((node) => node.tag === "input"), false);
  }
});

test("device profiles keep logical glyph positions and word wrapping in Unity Play and Edit", async () => {
  const fixture = packagedFontFixture(fontFixture());
  const attrs = 'size="39,80" autoSize="height"';
  const phone = { name: "Phone", resolutionX: 105, resolutionY: 56 };
  const tablet = { name: "Tablet", resolutionX: 188, resolutionY: 100 };
  const glyphGeometry = ({ glyphs }) => glyphs.map((run) =>
    [run.textContent, run.getAttribute("x"), run.getAttribute("font-size")]);
  const reference = glyphGeometry(await fixture.render("BBB", attrs));
  assert.deepEqual(reference.map(([text]) => text), ["BB", "B"]);
  for (const mode of [{}, { onInteraction() {} }]) {
    for (const device of [undefined, phone, tablet]) {
      assert.deepEqual(glyphGeometry(await fixture.render("BBB", attrs, { ...mode, device })), reference);
    }
  }
});

test("Unity Play preserves AutoSize text paint and Relations on a device switch", async () => {
  const fixture = packagedFontFixture(fontFixture());
  const xml = `<component size="150,80"><displayList>
    <text id="caption" xy="20,5" size="40,35" pivot="0.5,0.5" font="ui://fixture1font" fontSize="24" text="BBB"/>
    <graph id="follower" xy="75,5" size="8,8"><relation target="caption" sidePair="left-right"/></graph>
  </displayList></component>`;
  const options = { playSession: Symbol(), onInteraction() {} };
  const { sample: before, mount } = await fixture.renderDocument(xml, options);
  const phone = { ...options, device: { name: "Phone", resolutionX: 105, resolutionY: 56 } };
  const { sample: after } = await fixture.renderDocument(xml, phone, mount);
  const { sample: fresh } = await fixture.renderDocument(xml, phone);
  const [beforeCaption, beforeFollower] = before.elements;
  const [afterCaption, afterFollower] = after.elements;
  assert.deepEqual(afterCaption.bounds, beforeCaption.bounds);
  assert.deepEqual(afterCaption.visualBounds, beforeCaption.visualBounds);
  assert.deepEqual(afterCaption.visualBounds, fresh.elements[0].visualBounds);
  assert.equal(afterFollower.bounds.x, beforeFollower.bounds.x);
});

test("packaged TrueType collection prepares and measures the same first face in preview", async () => {
  const bytes = collectionFixture(fontFixture(), fontFixture({ alternateFace: true }));
  const fixture = packagedFontFixture(bytes, "ttc");
  const { width, glyphs } = await fixture.render("ACB");
  assert.equal(width, 28);
  assert.deepEqual(glyphs.map(({ textContent }) => textContent), ["AB"]);
  assert.deepEqual(fixture.fallback, []);
  assert.equal(fixture.fetches, 1);
  assert.equal(fixture.fontSources.length, 1);
  const [source] = fixture.fontSources;
  assert.deepEqual(source, readOpenTypeFont(bytes).source);
  const { hasGlyph, advance } = readOpenTypeFont(source);
  assert.deepEqual([hasGlyph(66), hasGlyph(67), advance(65, 24)], [true, false, 12]);
});

test("Unity Play measures a platform fallback and retains mapped zero-advance glyphs and the input value", async () => {
  const fixture = packagedFontFixture(fontFixture({ zeroAdvance: true }));
  const { width, glyphs, input } = await fixture.render("ACBA", 'letterSpacing="3" input="true" singleLine="true"', { onInteraction() {} });
  assert.equal(width, 71);
  assert.deepEqual(glyphs.map((node) => [node.textContent, node.getAttribute("x"), node.hasAttribute("filter")]),
    [["A", "2", false], ["C", "17", true], ["BA", "57 60", false]]);
  assert.equal(input.value, "ACBA");
  assert.deepEqual(fixture.fallback.filter((character) => character !== "M"), ["C"]);
});

test("Unity Play tints only the fallback coverage with the face, outline and shadow colors", async () => {
  const fixture = packagedFontFixture(fontFixture());
  const { rendered } = await fixture.renderDocument(`<component size="155,70"><displayList>
    <text id="caption" font="ui://fixture1font" fontSize="24" ubb="true" color="#222222"
      text="A[color=#80feab1a]C[/color]B" strokeColor="#123456" strokeSize="1"
      shadowColor="#893c0e" shadowOffset="2,2"/>
  </displayList></component>`, { onInteraction() {} });
  const fragments = rendered.filter((node) => node.hasAttribute("data-fairy-platform-glyph"));
  assert.equal(fragments.length, 3);
  const matrices = fragments.map((node) => {
    assert.equal(node.textContent, "C");
    const id = node.getAttribute("filter").slice(5, -1);
    const filter = rendered.find((node) => node.getAttribute("id") === id);
    return filter.children[0].getAttribute("values").split(" ").map(Number);
  });
  const colors = [[137, 60, 14, 255], [18, 52, 86, 255], [254, 171, 26, 128]];
  for (const [index, [red, green, blue, alpha]] of colors.entries()) {
    assert.deepEqual(matrices[index], [0, 0, 0, 0, red / 255, 0, 0, 0, 0, green / 255,
      0, 0, 0, 0, blue / 255, 0, 0, 0, alpha / 255, 0]);
  }
});

test("packaged OpenType and variable fonts use cmap coverage with Canvas advances", async () => {
  for (const [bytes, extension] of [
    [fontFixture({ cff: true }), "otf"],
    [fontFixture({ variable: true }), "ttf"],
  ]) {
    const { hasGlyph: covered, advance } = readOpenTypeFont(bytes);
    assert.deepEqual([covered(65), covered(66), covered(67)], [true, true, false]);
    assert.equal(advance, undefined);
    const fixture = packagedFontFixture(bytes, extension);
    const { width, glyphs } = await fixture.render("ACB");
    assert.equal(width, 78);
    assert.deepEqual(glyphs.map(({ textContent }) => textContent), ["AB"]);
    assert.deepEqual(fixture.fallback, ["A", "B"]);
  }
});

test("unreadable coverage for a packaged font keeps Canvas measurement and drawing", async () => {
  const bytes = fontFixture().slice(0, 12);
  assert.equal(readOpenTypeFont(bytes)?.hasGlyph, undefined);
  const fixture = packagedFontFixture(bytes);
  const { width, glyphs } = await fixture.render("ACB");
  assert.equal(width, 115);
  assert.deepEqual(glyphs.map(({ textContent }) => textContent), ["ACB"]);
  assert.deepEqual(fixture.fallback, ["A", "C", "B"]);
});

test("one absent packaged glyph cannot push an outlined face shadow over the native vertex budget", async () => {
  const fixture = packagedFontFixture(fontFixture());
  const value = "A".repeat(1625);
  const { glyphs, copies } = await fixture.render(value + "C", 'strokeSize="2" strokeColor="#000000" shadowColor="#000000" shadowOffset="1,1"');
  assert.equal(copies.length, 9);
  assert.ok(glyphs.length && glyphs.every(({ textContent }) => textContent === value));
});

test("an external font with no underscore omits text decoration and its vertices", async () => {
  const fixture = packagedFontFixture(fontFixture());
  const styled = await fixture.render("[strike]AB[/strike]", 'ubb="true" underline="true"');
  assert.deepEqual(styled.glyphs.map(({ textContent }) => textContent), ["AB"]);
  assert.deepEqual(styled.decorations, []);
  const { copies } = await fixture.render("A".repeat(1625),
    'underline="true" strokeSize="2" strokeColor="#000000" shadowColor="#000000" shadowOffset="1,1"');
  assert.equal(copies.length, 9);
});

test("entirely absent packaged glyphs leave Edit empty and keep the Play input value with fallback", async () => {
  const fixture = packagedFontFixture(fontFixture());
  const attrs = 'autoSize="none" singleLine="true" size="90,38" strokeSize="2" strokeColor="#000000" shadowColor="#000000" shadowOffset="1,1"';
  const caption = await fixture.render("CCC", attrs);
  const control = await fixture.render("CCC", attrs + ' input="true"', { onInteraction() {} });
  assert.equal(caption.width, 90);
  assert.deepEqual(caption.glyphs, []);
  assert.deepEqual(caption.copies, []);
  assert.equal(control.width, 90);
  assert.ok(control.glyphs.length && control.glyphs.every(({ textContent }) => textContent === "CCC"));
  assert.equal(control.input.value, "CCC");
});

test("explicit fonts retain their family order while only Edit inherits the Unity project font", async () => {
  const expected = [
    '"Verdana", "Segoe UI", Arial, sans-serif',
    '"Noto Sans", "Arial", Arial, sans-serif',
    "Arial, sans-serif",
    '"Calibri Light (Body)", Arial, sans-serif',
  ];
  const measured = new Set();
  const widths = new Map(expected.map((family, index) => [`30px ${family}`, 11 + 4 * index]));
  const context = {
    measureText() {
      measured.add(this.font);
      return { width: widths.get(this.font) ?? 1 };
    },
  };
  let mounted;
  const mount = {
    ownerDocument: {
      createElement: () => ({ getContext: () => context }),
      createElementNS(_namespace, tag) {
        const attributes = new Map();
        return {
          tag, children: [], style: {},
          setAttribute(name, value) { attributes.set(name, String(value)); },
          getAttribute(name) { return attributes.get(name) ?? null; },
          append(...children) { this.children.push(...children); },
          prepend(...children) { this.children.unshift(...children); },
        };
      },
    },
    replaceChildren(root) { mounted = root; },
    contains(node) { return mounted && [...nodes(mounted)].includes(node); },
  };
  const component = { path: "assets/Test/Families.xml", root: parseXml(`<component size="450,180"><displayList>
    <text id="explicit" font="Verdana, Segoe UI" text="AA" fontSize="24"/>
    <text id="common" text="BB" fontSize="24" xy="0,40"/>
    <text id="missing" font="ui://missing1font" text="CC" fontSize="24" xy="0,80"/>
    <text id="punctuation" font="Calibri Light (Body)" text="DD" fontSize="24" xy="0,120"/>
  </displayList></component>`) };
  const catalog = { engine: "Unity", settings: { Common: { font: "Noto Sans , Arial" } }, resources: [] };
  const result = await renderPreview({ mount, component, catalog });
  assert.equal(result.committed, true);

  function* nodes(node) {
    yield node;
    for (const child of node.children) yield* nodes(child);
  }
  const families = () => [...nodes(mounted)].filter(({ tag }) => tag === "text").map((node) => node.getAttribute("font-family"));
  assert.deepEqual(families(), expected);
  assert.deepEqual(measured, new Set(widths.keys()));
  assert.deepEqual(result.elements.map(({ bounds }) => bounds.width), [22, 28, 34, 41]);
  assert.deepEqual(result.diagnostics.map(({ code }) => code), ["font-reference"]);
  assert.match(result.diagnostics[0].message, /ui:\/\/missing1font/);

  const sdkFont = '"Arial", Arial, sans-serif';
  for (const [index, family] of expected.entries()) widths.set(`24px ${family}`, 11 + 4 * index);
  widths.set(`24px ${sdkFont}`, 13);
  const play = await renderPreview({ mount, component, catalog, options: { onInteraction() {} } });
  assert.equal(play.committed, true);
  assert.deepEqual(families(), [expected[0], sdkFont, expected[2], expected[3]]);
  assert.deepEqual(play.elements.map(({ bounds }) => bounds.width), [26, 30, 42, 50]);
  assert.deepEqual(play.diagnostics, result.diagnostics);

  const files = new Map([
    ["Test.fairy", '<projectDescription id="test" type="Unity"/>'],
    ["settings/Common.json", '{"font":"ui://missing1font"}'],
  ]);
  const missingDefault = await inspectProject(files.keys(), (path) => files.get(path));
  assert.deepEqual(missingDefault.warnings.map(({ code, path }) => [code, path]), [["unresolved-ui-url", "settings/Common.json"]]);
  const edit = await renderPreview({ mount, component, catalog: missingDefault });
  assert.equal(edit.committed, true);
  assert.deepEqual(families(), [expected[0], expected[2], expected[2], expected[3]]);
  assert.deepEqual(edit.elements.map(({ bounds }) => bounds.width), [22, 34, 34, 41]);
  assert.deepEqual(edit.diagnostics, result.diagnostics);
});

test("blank Edit defaults and _sans share the native Source Han face, including software-bold advances", async () => {
  const font = new URL("../widgets/studio/source-han-sans-cn-medium.otf", import.meta.url);
  const fixture = packagedFontFixture(await readFile(font), "otf", font);
  const sizeOf = ({ width, height }) => [width, height];
  for (const [size, tiny, level] of [[19, [42, 27], [55, 27]], [32, [70, 44], [93, 44]]]) {
    assert.deepEqual(sizeOf(await fixture.render("Tiny", "", {}, size)), tiny);
    assert.deepEqual(sizeOf(await fixture.render("Lv. 99", 'font="_sans"', {}, size)), level);
  }
  const sample = "AabemotwW fgy AV 09";
  const regular = await fixture.render(sample, 'font="UIDefault"', {}, 19);
  const bold = await fixture.render(sample, 'font="_sans" bold="true" italic="true"', {}, 19);
  assert.deepEqual([regular.height, bold.height], [27, 27]);
  const end = ({ glyphs }) => Number(glyphs[0].getAttribute("x").split(" ").at(-1));
  assert.ok(Math.abs(end(bold) - end(regular) - (sample.length - 1) * .8) < .0001);
  assert.deepEqual(fixture.fallback, []);
  assert.equal(fixture.fetches, 1);
  await fixture.render("Tiny", "", { onInteraction() {} }, 19);
  assert.deepEqual(fixture.fallback, ["T", "i", "n", "y"]);
  assert.equal(fixture.fetches, 1);
});

test("the Editor atlas minimum gives size zero and one the same metrics in Edit and Play", async () => {
  const font = new URL("../widgets/studio/source-han-sans-cn-medium.otf", import.meta.url);
  const fixture = packagedFontFixture(await readFile(font), "otf", font);
  for (const options of [{}, { onInteraction() {} }]) {
    for (const size of [0, 1]) {
      const sample = await fixture.render("Sample", "", options, size);
      assert.deepEqual([sample.width, sample.height], [8, 5]);
      assert.ok(Math.abs(Number(sample.glyphs[0].getAttribute("font-size")) - .8) < .00001);
      const zeroAdvance = await fixture.render("iiiii", "", options, size);
      assert.deepEqual([zeroAdvance.width, zeroAdvance.height], [0, 5]);
    }
  }
  assert.deepEqual(fixture.fallback, []);
  assert.equal(fixture.fetches, 1);
});

test("ordinary Edit text paints a shared FreeType tile with exact coverage and per-fragment alpha", async () => {
  // A generated font with a single triangular A outline, bearings at 50 and 550 of 1000 units.
  const font = inflateSync(Buffer.from([
    "eNqFUrtKA0EUPbOziQ+CgloIImwhIRZBiCAWAQk+WkERBAuzxDURNiYkG0gsxFKsLPwBWx8/oBaCIBYWljY2amFpI0hA1rO7w7oRwTsMc8899zkz",
    "EAB6sQcJY3F5IjOP2WtApGjNF8pmFQ2sER8RZ4t2a3P4PH1K/Eg8XLLMjdGui3fqZ9xTJRpiO+KW+iv3WKnsNGMnyNB/nzhhVwomElwQD8TdZbNZ",
    "RYwLopvY2DbL1sjz3jExc4pYtVJ3MM7OoH2ST8HrlTt/kz1Y789+QMo3WvB0f3kSnqymJbUrQgkNgTBGGu40mVXyGS3pZ4qK9C1SnQgjIx7iRRyy",
    "Vx3/S0f2GYo3HXJBD9LA3S9/w+8s6K4d1ufcGFIdDbGu9yZxnoIss7lukNV13Wf3uqOmd8civAnmmhwczLTb2tXXnP/au8pbMC/CibuIhLqNAYwoXY",
    "/4xH07O9J7aEkhrXQNfVhRusQYCkrXIz5xz55zKnbLMnKObdaNha2m06hZS1axYZu1gPIZRSAHBxXYaMHyBiWyYaJOfQFbaBI3UCO3xF2k7rG1jqi",
    "fmM6IP1/494/gD4b8BoQUbXU=",
  ].join(""), "base64"));
  const atlas = await readFile(new URL("../widgets/studio/fairy-font-atlas.wasm", import.meta.url));
  const fixture = packagedFontFixture(font, "ttf", undefined, atlas);
  const frame = await fixture.render("AAA", 'color="#80cc1122"');
  assert.equal(frame.width, 47);
  assert.deepEqual(frame.glyphs, []);
  assert.deepEqual(frame.labels, ["AAA"]);
  assert.equal(frame.images.length, 1);
  assert.equal(frame.copies.length, 3);
  assert.equal(new Set(frame.copies.map((node) => node.getAttribute("href"))).size, 1);
  assert.ok(frame.copies.every((node) => Number(node.getAttribute("opacity")) === 128 / 255));
  const [{ width, height, data }] = fixture.tiles;
  assert.deepEqual([width, height], [18, 23]);
  const alpha = [];
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) alpha.push(data[(y * width + x) * 4 + 3]);
  assert.equal(createHash("sha256").update(Uint8Array.from(alpha)).digest("hex"),
    "72913cc59a5c79f942cfdc4f9704d47d7eb6ae46996456c521390f499af90474");

  const styled = await fixture.render("AAA", 'bold="true" italic="true"');
  assert.equal(styled.width, 50);
  assert.equal(styled.images.length, 1);
  assert.equal(styled.copies.length, 15);
  assert.notEqual(styled.copies[0].getAttribute("transform"), frame.copies[0].getAttribute("transform"));
  const unspecified = await fixture.render("A", 'color=""');
  assert.ok(unspecified.copies[0].getAttribute("filter"), "An empty authored color uses the default black tint");
  assert.equal(fixture.tiles.length, 1);
  assert.equal(fixture.fetches, 1);

  const { rendered, sample } = await fixture.renderDocument(`<component size="150,80"><displayList>
    <text id="caption" font="ui://fixture1font" fontSize="24" ubb="true" text="[color=#ff0000,#0000ff]AAA[/color]"/>
  </displayList></component>`);
  assert.equal(sample.elements[0].bounds.width, frame.width);
  assert.equal(rendered.filter((node) => node.tag === "g" && node.hasAttribute("data-fairy-text-gradient")).length, 3);
  const masks = rendered.filter((node) => node.tag === "mask" && node.getAttribute("mask-type") === "alpha");
  assert.equal(masks.length, 3);
  assert.equal(new Set(masks.map(({ children }) => children[0].getAttribute("href"))).size, 1);
  assert.equal(fixture.tiles.length, 2, "the glyph coverage and gradient are each rasterized once");
  const gradient = fixture.tiles[1];
  assert.deepEqual(Array.from(gradient.data.slice(0, 4)), [255, 0, 0, 255]);
  assert.deepEqual(Array.from(gradient.data.slice(-4)), [0, 0, 255, 255]);
});

test("the font atlas retries an unavailable asset and shares a successful load", async () => {
  const binary = await readFile(new URL("../widgets/studio/fairy-font-atlas.wasm", import.meta.url));
  let requests = 0;
  const view = { fetch: async () => ++requests === 1 ? new Response(null, { status: 503 }) : new Response(binary) };

  assert.deepEqual(await Promise.all([loadFontAtlas(view), loadFontAtlas(view)]), [undefined, undefined]);
  const atlas = await loadFontAtlas(view);
  assert.equal(typeof atlas?.glyph, "function");
  assert.equal(await loadFontAtlas(view), atlas);
  assert.equal(requests, 2);
});
