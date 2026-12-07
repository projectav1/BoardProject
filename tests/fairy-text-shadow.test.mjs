import assert from "node:assert/strict";
import test from "node:test";
import { parseXml } from "../lib/fairy-project.mjs";
import { previewObservation, renderPreview } from "../widgets/studio/fairy-preview.mjs";

function* descendants(node) {
  for (const child of node.children) {
    yield child;
    yield* descendants(child);
  }
}

function element(tag) {
  const attrs = new Map();
  return {
    tag, children: [], style: {}, listeners: new Map(),
    get id() { return attrs.get("id"); },
    get firstElementChild() { return this.children[0] ?? null; },
    setAttribute(name, value) { attrs.set(name, String(value)); },
    getAttribute(name) { return attrs.get(name) ?? null; },
    hasAttribute(name) { return attrs.has(name); },
    removeAttribute(name) { attrs.delete(name); },
    append(...nodes) {
      for (const node of nodes) node.parentNode = this;
      this.children.push(...nodes);
    },
    prepend(node) { node.parentNode = this; this.children.unshift(node); },
    replaceChildren(...nodes) { this.children.length = 0; this.append(...nodes); },
    contains(node) { return node === this || [...descendants(this)].includes(node); },
    addEventListener(name, handler) { this.listeners.set(name, handler); },
    querySelectorAll(selector) {
      const attrs = [...selector.matchAll(/\[([\w-]+)\]/g)];
      assert.equal(attrs.map(([match]) => match).join(""), selector);
      return [...descendants(this)].filter((node) => attrs.every(([, attr]) => node.hasAttribute(attr)));
    },
    cloneNode(deep) {
      const copy = element(tag);
      for (const [name, value] of attrs) copy.setAttribute(name, value);
      copy.textContent = this.textContent;
      copy.style = { ...this.style };
      if (deep) copy.append(...this.children.map((node) => node.cloneNode(true)));
      return copy;
    },
  };
}

function glyphPaints(mount, { includeOpacity = false } = {}) {
  const ids = new Map([...descendants(mount)].filter(({ id }) => id).map((node) => [node.id, node]));
  const layers = [];
  function visit(node, x = 0, y = 0, inheritedFill, parentOpacity = 1) {
    if (node.tag === "defs") return;
    const offset = node.getAttribute("transform")?.match(/^translate\(([-\d.]+)[ ,]+([-\d.]+)\)/);
    if (offset) { x += Number(offset[1]); y += Number(offset[2]); }
    const fill = node.getAttribute("fill") ?? inheritedFill;
    const opacity = parentOpacity * Number(node.getAttribute("opacity") ?? 1);
    const paint = { fill, x, y, ...(includeOpacity && { opacity }) };
    if (node.tag === "use") {
      const source = ids.get(node.getAttribute("href").slice(1));
      assert.ok(source, "paint reference resolves to an SVG definition");
      visit(source, x + Number(node.getAttribute("x")), y + Number(node.getAttribute("y")), fill, opacity);
    } else if (node.tag === "tspan" && node.textContent) {
      layers.push({ text: node.textContent, ...paint });
    } else if (node.tag === "image") {
      layers.push({ image: node.getAttribute("href"), ...paint, filter: node.getAttribute("filter") });
    } else {
      for (const child of node.children) visit(child, x, y, fill, opacity);
    }
  }
  visit(mount);
  return layers;
}

function filterSample(mount, filter, rgba) {
  if (!filter) return rgba;
  const element = [...descendants(mount)].find((node) => node.tag === "filter" && `url(#${node.id})` === filter);
  const values = element.children[0].getAttribute("values").split(" ").map(Number);
  const sample = [...rgba, 1];
  return [0, 5, 10, 15].map((row) => sample.reduce((sum, value, column) => sum + values[row + column] * value, 0));
}

const origin = "https://shadow-fixture.invalid";
const icon = { id: "icon", name: "icon.png", packageId: "fixture1", packageName: "Test", kind: "image", path: "assets/Test/icon.png" };
const bitmap = { id: "bitmap", name: "Bitmap.fnt", packageId: "fixture1", packageName: "Test", kind: "font", path: "assets/Test/Bitmap.fnt" };
const trueType = { id: "ttf", name: "Test.ttf", packageId: "fixture1", packageName: "Test", kind: "font", path: "assets/Test/Test.ttf" };
const assetUrl = (path) => origin + "/" + path;
const shadowColor = "rgba(64,32,16,0.5019607843137255)";
const inkColor = "rgba(170,187,204,1)";
const outlineColor = "rgba(16,32,48,1)";

function textMount({ gradientTextures, measure } = {}) {
  return Object.assign(element("div"), {
    ownerDocument: {
      baseURI: origin + "/", location: { origin },
      fonts: { add() {} },
      defaultView: {
        async fetch(href) {
          if (href === assetUrl(trueType.path)) return new Response(new Uint8Array());
          assert.equal(href, assetUrl(bitmap.path));
          return new Response("info creator=UIBuilder size=24 colored=false\nchar id=65 img=icon xadvance=12");
        },
        FontFace: class { async load() {} },
      },
      createElement(tag) {
        if (tag === "canvas") return {
          getContext: () => ({
            measureText(character) {
              return { width: measure?.(character, this.font) ?? 12, fontBoundingBoxAscent: 24, fontBoundingBoxDescent: 6,
                actualBoundingBoxLeft: 0, actualBoundingBoxAscent: 20, actualBoundingBoxRight: 12, actualBoundingBoxDescent: 4 };
            },
            createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
            putImageData(image) { gradientTextures?.push(image); },
          }),
          toDataURL: () => "data:image/png;base64,gradient-" + (gradientTextures?.length ?? 0),
        };
        if (tag === "img") return { naturalWidth: 16, naturalHeight: 16, async decode() {} };
        assert.equal(tag, "input");
        return Object.assign(element(tag), { scrollWidth: 0, clientWidth: 0, scrollLeft: 0, scrollTop: 0 });
      },
      createElementNS(_ns, tag) { return element(tag); },
    },
  });
}

async function fixture(xml, playing = false, {
  mount = textMount(), parentAlpha = 1, controllers = "", pages, previewOptions = {},
} = {}) {
  const component = { path: "assets/Test/Shadow.xml", root: parseXml(`<component size="300,120" alpha="${parentAlpha}">
    ${controllers}<displayList>${xml}</displayList></component>`) };
  const actions = [];
  const result = await renderPreview({ mount, component, catalog: {
    engine: "Unity", settings: { Common: { font: "Arial" } }, resources: [icon, bitmap, trueType],
  }, assetUrl,
    options: { ...previewOptions, pages, onInteraction: playing ? (action) => actions.push(action) : undefined },
  });
  assert.equal(result.committed, true);
  assert.deepEqual(result.diagnostics, []);
  return { mount, bounds: result.elements[0].bounds, actions };
}

test("device redraws reuse browser glyph metrics and invalidate them when font availability changes", async () => {
  let measured = 0, advance = 12;
  const mount = textMount({ measure() { measured++; return advance; } });
  const fonts = Object.assign(new EventTarget(), { size: 0, status: "loaded" });
  mount.ownerDocument.fonts = fonts;
  const xml = '<text id="caption" font="Arial" fontSize="24" autoSize="both" text="ALARGA"/>';
  const draw = (size) => fixture(xml, false, { mount, previewOptions: { size } });
  const original = (await draw([300, 120])).bounds.width;
  const cold = measured;
  assert.ok(cold > 0);
  assert.equal((await draw([320, 140])).bounds.width, original);
  assert.equal(measured, cold);

  advance = 19;
  fonts.size++;
  const afterAdded = (await draw([360, 160])).bounds.width;
  assert.ok(afterAdded > original);
  assert.equal(measured, cold * 2);
  advance = 20;
  fonts.dispatchEvent(new Event("loadingdone"));
  const afterLoad = (await draw([340, 150])).bounds.width;
  assert.ok(afterLoad > afterAdded);
  assert.equal(measured, cold * 3);

  advance = 21;
  fonts.status = "loading";
  assert.ok((await draw([340, 150])).bounds.width > afterLoad);
  const duringLoad = measured;
  await draw([340, 150]);
  assert.ok(measured > duringLoad, "pending fonts may still change the metrics");

  const other = textMount({ measure: () => 9 });
  assert.ok((await fixture(xml, false, { mount: other })).bounds.width < original);
});

test("plain text resolves template defaults before UBB and keeps publish samples in source preview", async () => {
  const stats = `id="stats" fontSize="24" color="#aabbcc" text="HP {bonus=[color=#feab1a]+250[/color]}" vars="true" autoClearText="true"`;
  for (const playing of [false, true]) {
    const formatted = await fixture(`<text ${stats} ubb="true"/>`, playing);
    assert.deepEqual(glyphPaints(formatted.mount).map(({ text, fill }) => [text, fill]), [
      ["HP ", inkColor], ["+250", "rgba(254,171,26,1)"],
    ]);
    assert.equal(formatted.bounds.width, playing ? 88 : 71);
    const literal = await fixture(`<text ${stats}/>`, playing);
    assert.equal(glyphPaints(literal.mount)[0].text, "HP [color=#feab1a]+250[/color]");
  }
});

test("template changes remeasure Auto Size when a text controller changes pages", async () => {
  const source = `<text id="count" text="HP {count=1}" vars="true"><gearText controller="amount" pages="0,1"
    values="HP {count=1}|HP {count=100}"/></text>`;
  const controllers = '<controller name="amount" pages="0,Small,1,Large"/>';
  const first = await fixture(source, true, { controllers, pages: new Map([["amount", "0"]]) });
  const second = await fixture(source, true, { mount: first.mount, controllers, pages: new Map([["amount", "1"]]) });
  assert.equal(first.bounds.width, 52);
  assert.equal(second.bounds.width, 76);
  assert.equal(glyphPaints(second.mount)[0].text, "HP 100");
});

test("input preview expands authoring defaults and Play uses the Unity input value", async () => {
  const source = `<text id="input" input="true" singleLine="true" autoSize="none" size="260,36" fontSize="24"
    text="{value=Example}" vars="true"/>`;
  const author = await fixture(source);
  assert.equal(glyphPaints(author.mount)[0].text, "Example");
  const play = await fixture(source, true);
  assert.equal(glyphPaints(play.mount)[0].text, "{value=Example}");
  const withPrompt = await fixture(source.replace("value=Example", "value").replace("vars=", 'prompt="Write here" vars='));
  assert.equal(glyphPaints(withPrompt.mount)[0].text, "Write here");
});

test("the authored strike and underline decorate generated text at the same layout size", async () => {
  const raw = `<text id="caption" text="Large" fontSize="24"/>`;
  const plain = await fixture(raw);
  const decorated = await fixture(raw.replace("/>", ' underline="true" strike="true"/>'));
  const label = [...descendants(decorated.mount)].find(({ tag }) => tag === "text");
  assert.equal(label.getAttribute("text-decoration"), "underline line-through");
  assert.deepEqual(decorated.bounds, plain.bounds);
});

test("native UBB and RichText restore nested scripts and recognize FairyGUI strike syntax", async () => {
  const ubb = `<text id="caption" fontSize="24" ubb="true" text="A[sup]2[sub]3[/sub]4[/sup][strike]B[/strike]C"/>`;
  const html = `<richtext id="caption" fontSize="24" text="A&lt;sup&gt;2&lt;sub&gt;3&lt;/sub&gt;4&lt;/sup&gt;&lt;strike&gt;B&lt;/strike&gt;C"/>`;
  for (const playing of [false, true]) {
    const read = ({ mount }) => [...descendants(mount)].filter((node) => node.tag === "tspan" && node.textContent)
      .map((node) => [node.textContent, node.getAttribute("y"), node.getAttribute("text-decoration")]);
    const [plain, rich] = await Promise.all([fixture(ubb, playing), fixture(html, playing)]);
    const glyphs = read(plain);
    assert.deepEqual(read(rich), glyphs);
    assert.deepEqual(glyphs.map(([text]) => text), ["A", "2", "3", "4", "B", "C"]);
    assert.equal(glyphs[1][1], glyphs[3][1]);
    assert.ok(Number(glyphs[1][1]) < Number(glyphs[2][1]));
    assert.equal(glyphs[4][2], "line-through");
    const legacy = read(await fixture(ubb.replace(/A\[sup\].*?C/, "A[s]B[/s]C"), playing));
    assert.deepEqual(legacy, [["A[s]B[/s]C", null, null]]);
  }
});

function texturePixel(image, u, v) {
  const offset = (Math.round(v * (image.height - 1)) * image.width + Math.round(u * (image.width - 1))) * 4;
  return Array.from(image.data.slice(offset, offset + 4));
}

test("native two-color UBB and HTML paint each glyph from top to bottom without changing text layout", async () => {
  for (const [tag, attrs, text] of [
    ["text", 'ubb="true"', "[color=#ff0000,#0000ff]AB[/color]"],
    ["richtext", "", "&lt;font color=&quot;#ff0000,#0000ff&quot;&gt;AB&lt;/font&gt;"],
  ]) {
    const gradientTextures = [], mount = textMount({ gradientTextures });
    const source = `<${tag} id="caption" size="120,42" fontSize="24" ${attrs} text="${text}"/>`;
    const colored = await fixture(source, true, { mount });
    const plain = await fixture(`<${tag} id="caption" size="120,42" fontSize="24" ${attrs} text="AB"/>`, true);
    assert.deepEqual(colored.bounds, plain.bounds);
    assert.equal(gradientTextures.length, 1, "both glyphs reuse the same native color texture");
    const image = gradientTextures[0];
    assert.deepEqual([texturePixel(image, 0, 0), texturePixel(image, 1, 0), texturePixel(image, 0, 1), texturePixel(image, 1, 1)],
      [[255, 0, 0, 255], [255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 255, 255]]);
    const glyphs = glyphPaints(mount).filter(({ text }) => text);
    assert.deepEqual(glyphs.map(({ text }) => text), ["A", "B"]);
    assert.ok(glyphs.every(({ fill }) => /^url\(#/.test(fill)), "each glyph samples its own positioned pattern");
    const patterns = [...descendants(mount)].filter(node => node.tag === "pattern" && node.hasAttribute("data-fairy-text-gradient"));
    assert.equal(patterns.length, 2);
    assert.ok(patterns.every(node => Number(node.getAttribute("width")) > 0 && Number(node.getAttribute("height")) > 0));
    assert.notEqual(patterns[0].getAttribute("x"), patterns[1].getAttribute("x"));
  }
});

test("four native corner colors use the triangle diagonal and restore nested scalar formats", async () => {
  const gradientTextures = [], mount = textMount({ gradientTextures });
  await fixture(`<richtext id="caption" size="180,42" fontSize="24" color="#aabbcc"
    text="&lt;font color=&quot;#ff0000,#0000ff,#00ff00,#ffffff&quot;&gt;A&lt;font color=&quot;#123456&quot;&gt;B&lt;/font&gt;C&lt;/font&gt;D"/>`, true, { mount });
  assert.equal(gradientTextures.length, 1);
  const image = gradientTextures[0];
  assert.deepEqual([texturePixel(image, 0, 0), texturePixel(image, 1, 0), texturePixel(image, 1, 1), texturePixel(image, 0, 1), texturePixel(image, .5, .5)],
    [[255, 0, 0, 255], [0, 255, 0, 255], [255, 255, 255, 255], [0, 0, 255, 255], [0, 128, 128, 255]]);
  const glyphs = glyphPaints(mount).filter(({ text }) => text);
  assert.deepEqual(glyphs.map(({ text }) => text), ["A", "B", "C", "D"]);
  assert.match(glyphs[0].fill, /^url\(#/);
  assert.equal(glyphs[1].fill, "rgba(18,52,86,1)");
  assert.match(glyphs[2].fill, /^url\(#/);
  assert.equal(glyphs[3].fill, inkColor);
});

test("native gradient ink preserves scalar outlines and shadows and the authored bounds", async () => {
  const gradientTextures = [], mount = textMount({ gradientTextures });
  const attrs = 'id="caption" size="120,42" fontSize="24" color="#aabbcc" strokeSize="2" strokeColor="#102030" shadowColor="#80402010" shadowOffset="6,-4"';
  const colored = await fixture(`<text ${attrs} ubb="true" text="[color=#ff0000,#0000ff]AB[/color]"/>`, true, { mount });
  const baseline = await fixture(`<text ${attrs} text="AB"/>`, true);
  assert.deepEqual(colored.bounds, baseline.bounds);
  const paints = glyphPaints(mount).filter(({ text }) => text);
  assert.equal(paints.filter(({ fill }) => fill === shadowColor).length, 10);
  assert.equal(paints.filter(({ fill }) => fill === outlineColor).length, 8);
  assert.deepEqual(paints.slice(-2).map(({ text }) => text), ["A", "B"]);
  assert.ok(paints.slice(-2).every(({ fill }) => /^url\(#/.test(fill)));
  assert.equal(gradientTextures.length, 1);
});

test("three-color text expands the final corner and quantizes inherited alpha per vertex", async () => {
  const gradientTextures = [], mount = textMount({ gradientTextures });
  await fixture(`<text id="caption" size="120,42" fontSize="24" ubb="true" alpha=".5"
    shadowColor="#80402010" shadowOffset="1,1" text="[color=#80ff0000,#400000ff,#ff00ff00]A[/color]"/>`, true,
  { mount, parentAlpha: .5 });
  assert.equal(gradientTextures.length, 1);
  const image = gradientTextures[0];
  assert.deepEqual([texturePixel(image, 0, 0), texturePixel(image, 1, 0), texturePixel(image, 1, 1), texturePixel(image, 0, 1)],
    [[255, 0, 0, 32], [0, 255, 0, 63], [0, 255, 0, 63], [0, 0, 255, 16]]);
});

test("bitmap gradients tint only fonts that permit tinting and multiply their glyph coverage", async () => {
  for (const canTint of [false, true]) {
    const gradientTextures = [], mount = textMount({ gradientTextures });
    mount.ownerDocument.defaultView.fetch = async (href) => {
      assert.equal(href, assetUrl(bitmap.path));
      return new Response(`info creator=UIBuilder size=24 colored=${canTint}\nchar id=65 img=icon xadvance=12`);
    };
    const { bounds } = await fixture(`<text id="caption" font="ui://fixture1bitmap" fontSize="24"
      ubb="true" text="[color=#ff0000,#0000ff]A[/color]"/>`, true, { mount });
    const baseline = await fixture(`<text id="caption" font="ui://fixture1bitmap" fontSize="24" text="A"/>`, true);
    assert.deepEqual(bounds, baseline.bounds);
    assert.equal(gradientTextures.length, canTint ? 1 : 0);
    const gradients = [...descendants(mount)].filter(node => node.hasAttribute("data-fairy-text-gradient"));
    assert.equal(gradients.length, canTint ? 1 : 0);
    if (canTint) {
      const filter = [...descendants(mount)].find(node => node.tag === "filter" && `url(#${node.id})` === gradients[0].getAttribute("filter"));
      assert.ok(filter);
      assert.deepEqual(filter.children.map(node => node.tag), ["feImage", "feComposite"]);
      assert.equal(filter.children[1].getAttribute("operator"), "arithmetic");
      assert.equal(filter.children[1].getAttribute("k1"), "1");
    }
  }
});

test("text shadows paint signed offsets and translucent color without changing logical bounds", async () => {
  const render = (shadow = "") => fixture(`<text id="caption" size="120,42" fontSize="24" color="#aabbcc" text="A" ${shadow}/>`);
  const baseline = await render();
  const result = await render('shadowColor="#80402010" shadowOffset="-3,5"');
  assert.deepEqual(result.bounds, baseline.bounds);
  assert.deepEqual(glyphPaints(result.mount), [
    { text: "A", fill: shadowColor, x: -3, y: 5 },
    { text: "A", fill: inkColor, x: 0, y: 0 },
  ]);
  for (const [attrs, offset, fill = shadowColor] of [
    ['shadowColor="#80402010"', [1, 1]],
    ['shadowColor=""', [1, 1], "rgba(0,0,0,1)"],
    ['shadowColor="#80402010" shadowOffset="-4"', [-4, 0]],
    ['shadowColor="#80402010" shadowOffset="0,0"', null],
    ['shadowOffset="4,5"', null],
  ]) {
    const variant = await render(attrs);
    const expected = offset ? [{ text: "A", fill, x: offset[0], y: offset[1] }] : [];
    expected.push({ text: "A", fill: inkColor, x: 0, y: 0 });
    assert.deepEqual(glyphPaints(variant.mount), expected, attrs);
  }
});

test("FairyGUI text applies the native default outline for authored color and ignores a legacy stroke attribute", async () => {
  const text = (attrs) => `<text id="caption" size="120,42" fontSize="24" color="#aabbcc" text="A" ${attrs}/>`;
  for (const playing of [false, true]) {
    for (const attrs of ['strokeColor="#102030"', 'strokeColor="#102030" stroke="2"', 'strokeColor="#102030" strokeSize="invalid"']) {
      const { mount } = await fixture(text(attrs), playing);
      assert.deepEqual(glyphPaints(mount).filter(({ fill }) => fill === outlineColor).map(({ x, y }) => [x, y]),
        [[-1, 0], [1, 0], [0, 1], [0, -1]], attrs);
    }
    for (const attrs of ['strokeSize="2"', 'strokeColor="#102030" strokeSize="0"']) {
      const { mount } = await fixture(text(attrs), playing);
      assert.deepEqual(glyphPaints(mount), [{ text: "A", fill: inkColor, x: 0, y: 0 }], attrs);
    }
    const { mount } = await fixture(`<text id="caption" size="120,42" text="A">
      <gearColor controller="paint" pages="0" values="#aabbcc,#102030"/>
    </text>`, playing, { controllers: '<controller name="paint" pages="0,Default"/>' });
    assert.deepEqual(glyphPaints(mount), [{ text: "A", fill: inkColor, x: 0, y: 0 }]);
  }
});

test("outlined rich text casts the outline and glyph shadow below the ink without duplicating inline imagery", async () => {
  const body = `id="caption" size="120,42" fontSize="24" color="#aabbcc" strokeSize="2" strokeColor="#102030"
    text="A&lt;img src=&quot;ui://fixture1icon&quot; width=&quot;10&quot; height=&quot;12&quot;/&gt;"`;
  const result = await fixture(`<richtext ${body} shadowColor="#80402010" shadowOffset="6,-4"/>`, true);
  const baseline = await fixture(`<richtext ${body}/>`, true);
  assert.deepEqual(result.bounds, baseline.bounds);
  const paints = glyphPaints(result.mount);
  const text = paints.filter(({ text }) => text);
  const marker = ([x, y]) => ({ text: "A", fill: shadowColor, x, y });
  const offsets = [[4, -4], [8, -4], [6, -2], [6, -6], [6, -4]].map(marker);
  assert.deepEqual(text.slice(0, 5), offsets);
  assert.deepEqual(text.slice(5), glyphPaints(baseline.mount).filter(({ text }) => text));
  assert.deepEqual(text.slice(-1), [{ text: "A", fill: inkColor, x: 0, y: 0 }]);
  assert.equal(text.filter(({ fill }) => fill === outlineColor).length, 4);
  assert.deepEqual(paints.filter(({ image }) => image), glyphPaints(baseline.mount).filter(({ image }) => image));
  assert.equal(paints.filter(({ image }) => image).length, 1);
});

test("Play input repaints its authored text shadow as the existing control value changes", async () => {
  const { mount, bounds, actions } = await fixture(`<text id="input" input="true" autoSize="none"
    singleLine="true" size="80,36" fontSize="24" color="#aabbcc" text="A" shadowColor="#80402010" shadowOffset="-3,5"/>`, true);
  const input = [...descendants(mount)].find(({ tag }) => tag === "input");
  assert.ok(input);
  assert.deepEqual(glyphPaints(mount), [
    { text: "A", fill: shadowColor, x: -3, y: 5 },
    { text: "A", fill: inkColor, x: 0, y: 0 },
  ]);
  input.value = "BC";
  input.listeners.get("input")({ isComposing: false });
  assert.deepEqual(glyphPaints(mount), [
    { text: "BC", fill: shadowColor, x: -3, y: 5 },
    { text: "BC", fill: inkColor, x: 0, y: 0 },
  ]);
  assert.deepEqual([Number(input.parentNode.getAttribute("width")), Number(input.parentNode.getAttribute("height"))],
    [bounds.width, bounds.height]);
  assert.deepEqual(actions.map(({ value, refresh }) => [value, refresh]), [["BC", false]]);
});

test("an untintable bitmap glyph keeps its original ink and casts a recolored shadow", async () => {
  const render = (shadow = "") => fixture(`<text id="glyph" font="ui://fixture1bitmap" fontSize="24" text="A" ${shadow}/>`, true);
  const baseline = await render();
  const { mount, bounds } = await render('shadowColor="#80402010" shadowOffset="-3,5"');
  assert.deepEqual(bounds, baseline.bounds);
  const images = glyphPaints(mount).filter(({ image }) => image);
  assert.equal(images.length, 2);
  const [shadow, main] = images;
  assert.deepEqual(main, glyphPaints(baseline.mount).find(({ image }) => image));
  assert.equal(main.filter, null);
  assert.equal(shadow.image, main.image);
  assert.deepEqual([shadow.x, shadow.y], [-3, 5]);
  assert.deepEqual(filterSample(mount, shadow.filter, [1, 1, 1, .5]), [64 / 255, 32 / 255, 16 / 255, 64 / 255]);

  const semi = await fixture(`<text id="glyph" font="ui://fixture1bitmap" fontSize="24" text="A" alpha=".5"
    shadowColor="#80402010" shadowOffset="-3,5"/>`, true, { parentAlpha: .5 });
  const samples = glyphPaints(semi.mount, { includeOpacity: true }).filter(({ image }) => image).map(({ filter, opacity }) => {
    const [red, green, blue, alpha] = filterSample(semi.mount, filter, [1, 1, 1, 1]);
    return [red, green, blue, alpha * opacity];
  });
  assert.deepEqual(samples, [[64 / 255, 32 / 255, 16 / 255, 32 / 255], [1, 1, 1, 63 / 255]]);
});

const coloredEffects = 'color="#81aabbcc" strokeSize="2" strokeColor="#c1102030" shadowColor="#83402010" shadowOffset="-3,5"';
const rgba = (rgb, byte) => `rgba(${rgb.join(",")},${byte / 255})`;
const inheritedInk = rgba([170, 187, 204], 32);
const inheritedOutline = rgba([16, 32, 48], 48);
const inheritedShadow = rgba([64, 32, 16], 32);

function assertInheritedPaint(mount, characters, mainFills) {
  const text = glyphPaints(mount, { includeOpacity: true }).filter(({ text }) => text);
  const copies = (fill, repeats) => Array.from({ length: repeats }, () => characters.map(() => fill)).flat();
  assert.deepEqual(text.map(({ fill }) => fill), [
    ...copies(inheritedShadow, 5), ...copies(inheritedOutline, 4), ...mainFills,
  ]);
  assert.deepEqual(text.slice(-characters.length).map(({ text }) => text), characters);
  assert.ok(text.every(({ opacity }) => opacity === 1), "covered glyph passes are not flattened under a shared opacity");
}

test("rich text quantizes inherited and own alpha per styled glyph and effect paint", async () => {
  const { mount } = await fixture(`<richtext id="caption" size="120,42" fontSize="24" alpha=".5" ubb="true" ${coloredEffects}
    text="A[color=#40112233]B[/color]&lt;img src=&quot;ui://fixture1icon&quot; width=&quot;10&quot; height=&quot;12&quot;/&gt;"/>`,
  true, { parentAlpha: .5 });
  assertInheritedPaint(mount, ["A", "B"], [inheritedInk, rgba([17, 34, 51], 16)]);
  assert.deepEqual(glyphPaints(mount, { includeOpacity: true }).filter(({ image }) => image).map(({ opacity }) => opacity), [63 / 255]);

  const rounding = await fixture(`<text id="caption" text="A" fontSize="24" alpha=".45" color="#faaabbcc"
    shadowColor="#fa402010" shadowOffset="1,1"/>`, true, { parentAlpha: .4 });
  // Rounding the inherited product to Float32 before the byte cast gives 44, whereas the double calculation gives 45.
  assert.deepEqual(glyphPaints(rounding.mount, { includeOpacity: true }).map(({ fill, opacity }) => [fill, opacity]), [
    [rgba([64, 32, 16], 44), 1], [rgba([170, 187, 204], 44), 1],
  ]);
});

test("Play input retains per-paint alpha after group GearLook changes its authored value", async () => {
  const { mount, actions } = await fixture(`<group id="group" size="80,36" advanced="true" alpha=".9">
      <gearLook controller="look" pages="0,1" values=".9,0,0,1|.5,0,0,1"/>
    </group>
    <text id="input" group="group" input="true" autoSize="none" alpha=".8" singleLine="true"
      size="80,36" fontSize="24" text="A" ${coloredEffects}/>`, true, {
    parentAlpha: .5, controllers: '<controller name="look" pages="0,Home,1,Dim"/>', pages: { look: "1" },
  });
  assertInheritedPaint(mount, ["A"], [inheritedInk]);
  const input = [...descendants(mount)].find(({ tag }) => tag === "input");
  input.value = "BC";
  input.listeners.get("input")({ isComposing: false });
  assertInheritedPaint(mount, ["BC"], [inheritedInk]);
  assert.deepEqual(actions.map(({ value, refresh }) => [value, refresh]), [["BC", false]]);
});

function faceByte({ fill, opacity }) {
  const alpha = Number(fill.slice(fill.lastIndexOf(",") + 1, -1));
  return alpha * opacity * 255;
}

const historyFaces = (value, width = 80) => `<text id="face" text="${value}" fontSize="24" color="#80aabbcc" autoSize="none" size="${width},36"/>
  <text id="effect" text="S${value}" xy="0,40" fontSize="24" color="#80aabbcc" strokeSize="2" strokeColor="#80102030"
    shadowColor="#80402010" shadowOffset="1,1"/>
  <text id="hidden-shadow" text="H${value}" xy="0,80" fontSize="24" color="#80aabbcc"
    shadowColor="#00402010" shadowOffset="1,1"/>`;

function assertFaceFrame(mount, value, face, effect) {
  const paints = glyphPaints(mount, { includeOpacity: true });
  assert.deepEqual(paints.filter(({ text }) => text === value).map(faceByte), [face]);
  assert.deepEqual(paints.filter(({ text }) => text === "S" + value).map(faceByte), Array(10).fill(effect));
  // The native mesh saves authored alpha for a generated shadow even if the shadow color is transparent.
  assert.deepEqual(paints.filter(({ text }) => text === "H" + value).map(faceByte).filter(Boolean), [effect]);
}

test("effect-free face alpha preserves its native redraw history in a Play scene", async () => {
  const mount = textMount();
  const playSession = Symbol();
  const device = { resolutionX: 600, resolutionY: 240 };
  for (const [parentAlpha, value, face, effect, fitted, width] of [
    [.5, "A", 127, 64],
    [.5, "A", 127, 64],
    [.5, "A", 127, 64, device],
    [.25, "A", 63, 32, device],
    [.25, "B", 32, 32, device],
    [.25, "B", 32, 32],
    [.75, "C", 191, 96],
    // A width change rebuilds word-wrapped text even when the displayed string stays the same.
    [.75, "C", 96, 96, undefined, 90],
  ]) {
    await fixture(historyFaces(value, width), true, { mount, parentAlpha, previewOptions: { playSession, device: fitted } });
    assertFaceFrame(mount, value, face, effect);
  }
});

test("a fresh follower uses the presenter's face-alpha history from the observation", async () => {
  const mount = textMount();
  const follower = textMount();
  const query = mount.querySelectorAll.bind(mount);
  let alphaScans = 0;
  mount.querySelectorAll = (selector) => {
    if (selector === "[data-fairy-face-alpha]") alphaScans++;
    return query(selector);
  };
  const playSession = Symbol();
  const render = (value, parentAlpha) => fixture(historyFaces(value), true, { mount, parentAlpha, previewOptions: { playSession } });
  const snapshot = () => JSON.parse(JSON.stringify(previewObservation(mount)));
  const follow = (value, observation, viewerMount = follower) => fixture(historyFaces(value), true, {
    mount: viewerMount, parentAlpha: .25, previewOptions: { observation },
  });
  await render("A", .5);
  await render("A", .25);
  const fallback = snapshot();
  assert.deepEqual(fallback.textAlpha, [[JSON.stringify(["root", "assets/Test/Shadow.xml", "text", "face"]), true]]);
  assert.equal(alphaScans, 1);
  await follow("A", fallback);
  assertFaceFrame(follower, "A", 63, 32);

  await render("B", .25);
  assertFaceFrame(mount, "B", 32, 32);
  const authored = snapshot();
  assert.equal(authored.textAlpha, undefined);
  assert.equal(alphaScans, 1);
  await follow("B", authored);
  assertFaceFrame(follower, "B", 32, 32);
  const freshFollower = await follow("B", authored, textMount());
  assertFaceFrame(freshFollower.mount, "B", 32, 32);
  const fresh = await fixture(historyFaces("B"), true, { parentAlpha: .25 });
  assertFaceFrame(fresh.mount, "B", 63, 32);
});

test("Play input rebuilds its effect-free face before the accepted value rerenders", async () => {
  const mount = textMount();
  const playSession = Symbol();
  const inputSource = '<text id="input" input="true" singleLine="true" autoSize="none" size="80,36" fontSize="24" color="#80aabbcc" text="A"/>';
  const render = (interactions) => fixture(inputSource, true, {
    mount, parentAlpha: .25, previewOptions: { playSession, interactions },
  });
  const assertInk = (text, byte) => assert.deepEqual(
    glyphPaints(mount, { includeOpacity: true }).map((paint) => [paint.text, faceByte(paint)]), [[text, byte]],
  );
  const { actions } = await render();
  assertInk("A", 63);
  const input = [...descendants(mount)].find(({ tag }) => tag === "input");
  assert.ok(input);
  input.value = "BC";
  input.listeners.get("input")({ isComposing: false });
  assertInk("BC", 32);
  const [{ key, value, refresh }] = actions;
  assert.deepEqual([value, refresh], ["BC", false]);
  await render(new Map([[key, value]]));
  assertInk("BC", 32);
});

const budgetOutline = 'strokeSize="2" strokeColor="#80102030"';
const budgetShadow = 'shadowColor="#80402010" shadowOffset="1,1"';
const bothEffects = budgetOutline + " " + budgetShadow;
const budgetText = (value, attrs = "") => fixture(`<text id="budget" fontSize="24" singleLine="true" autoSize="both"
  color="#80aabbcc" text="${value}" ${attrs}/>`, true, { parentAlpha: .5 });

test("text applies outline before admitting shadow to the native vertex budget", async () => {
  const [shadowInk, outlineInk, faceInk] = [[64, 32, 16], [16, 32, 48], [170, 187, 204]].map((rgb) => rgba(rgb, 64));
  const results = [];
  for (const [count, effects] of [
    [1625, bothEffects],
    [1626, bothEffects],
    [3250, bothEffects],
    [3251, bothEffects],
    [3251, budgetOutline],
    [8125, budgetShadow],
    [8126, budgetShadow],
  ]) {
    const value = "A".repeat(count);
    const { mount } = await budgetText(value, effects);
    const paints = glyphPaints(mount);
    assert.ok(paints.every(({ text }) => text === value));
    results.push(paints.map(({ fill }) => fill));
  }
  const outlined = Array(4).fill(outlineInk);
  assert.deepEqual(results, [
    [...Array(5).fill(shadowInk), ...outlined, faceInk],
    [...outlined, faceInk],
    [...outlined, faceInk],
    [shadowInk, faceInk],
    [rgba([170, 187, 204], 127)],
    [shadowInk, faceInk],
    [rgba([170, 187, 204], 127)],
  ]);
});

test("text clips the base glyph mesh at the native limit and keeps its full AutoSize width", async () => {
  const results = [];
  for (const count of [16250, 16251]) {
    const { mount, bounds } = await budgetText("A".repeat(count));
    const paints = glyphPaints(mount);
    assert.deepEqual(paints.map(({ text }) => text.length), [16250]);
    results.push(bounds.width);
  }
  assert.equal(results[1] - results[0], 12);
});

test("text counts dynamic spaces, tabs and underline quads toward the native effect limit", async () => {
  const letters = "A".repeat(1624);
  const spaced = letters + " &#9;";
  const cases = [
    [spaced, bothEffects],
    [spaced, bothEffects + ' font="ui://fixture1bitmap"'],
    [letters, bothEffects + ' underline="true"'],
    [letters + "A", bothEffects + ' underline="true"'],
  ];
  const copies = [];
  for (const [value, attrs] of cases) {
    const { mount } = await budgetText(value, attrs);
    copies.push(glyphPaints(mount).length);
  }
  assert.deepEqual(copies, [5, 1624 * 10, 10, 5]);
});

test("text counts registered TrueType software bold as five quads per glyph", async () => {
  const bold = bothEffects + ' bold="true"';
  const cases = [
    [325, bold + ' font="ui://fixture1ttf"'],
    [326, bold + ' font="ui://fixture1ttf"'],
    [326, bold + ' font="Arial"'],
  ];
  const copies = [];
  for (const [count, attrs] of cases) {
    const { mount } = await budgetText("A".repeat(count), attrs);
    copies.push(glyphPaints(mount).length);
  }
  assert.deepEqual(copies, [10, 5, 10]);
});
