import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { parseXml } from "../lib/fairy-project.mjs";
import { pixelHitPath, pixelHitRuns } from "../widgets/studio/fairy-hit-test.mjs";
import { controllerKey, fairyObjectType, fairyObjectTypes, indexResources, previewObservation, renderPreview } from "../widgets/studio/fairy-preview.mjs";
import { applyJtaPlayCommands, createJtaPlayback, createJtaTimelinePlayback, restoreJtaPlayback } from "../widgets/studio/fairy-jta.mjs";
import { toLinearColor, toLinearVertexColor, toScreenColor } from "../widgets/studio/fairy-blend.mjs";
import { canCombineSkeletonPatches, readSkeletonAsset, skeletonChoices, skeletonColorMatrix, skeletonFrameTime, skeletonPatches,
  unpremultiplyAtlas } from "../widgets/studio/fairy-skeleton.mjs";
import { createRectPaintBranches, paintingClipPoints } from "../widgets/studio/fairy-rect-paint.mjs";

function element(tag) {
  const attrs = new Map();
  return {
    tag, localName: tag, children: [], dataset: {}, style: { setProperty(name, value) { this[name] = value; } },
    get firstElementChild() { return this.children[0]; },
    get childElementCount() { return this.children.length; },
    get id() { return attrs.get("id"); },
    set id(value) { attrs.set("id", value); },
    setAttribute(name, value) { attrs.set(name, String(value)); },
    getAttribute(name) { return attrs.get(name) ?? null; },
    hasAttribute(name) { return attrs.has(name); },
    removeAttribute(name) { attrs.delete(name); },
    append(...nodes) {
      for (const node of nodes) { node.remove(); node.parentNode = this; }
      this.children.push(...nodes);
    },
    prepend(node) { node.remove(); node.parentNode = this; this.children.unshift(node); },
    before(...nodes) {
      const parent = this.parentNode;
      for (const node of nodes) { node.remove(); node.parentNode = parent; }
      parent.children.splice(parent.children.indexOf(this), 0, ...nodes);
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
      this.parentNode = undefined;
    },
    replaceChildren(...nodes) { for (const child of [...this.children]) child.remove(); this.append(...nodes); },
    cloneNode(deep) {
      const copy = element(tag);
      for (const [name, value] of attrs) copy.setAttribute(name, value);
      if (deep) copy.append(...this.children.map(child => child.cloneNode(true)));
      return copy;
    },
    contains(node) { return node === this || this.children.some((child) => child.contains(node)); },
    addEventListener() {},
    querySelector(selector) { return [...descendants(this)].find((node) => node.hasAttribute(selector.slice(1, -1))); },
    querySelectorAll() { return []; },
  };
}

function* descendants(node) {
  for (const child of node.children) {
    yield child;
    yield* descendants(child);
  }
}

function placement(node) {
  for (let ancestor = node.parentNode; ancestor; ancestor = ancestor.parentNode) {
    if (/^translate\([\d. -]+\)$/.test(ancestor.getAttribute("transform"))) return ancestor;
  }
}

const translate = (node) => node.getAttribute("transform").slice(10, -1).split(" ").map(Number);
const measures = (node, keys = ["width", "height"]) => keys.map((key) => Number(node.getAttribute(key)));
const origin = "https://loader-fixture.invalid";
const imageSizes = { odd: [73, 41], cover: [70, 30], right: [41, 73], bottom: [70, 30], square: [180, 180], divider: [32, 1], nested: [32, 1] };
const pixelPath = (id) => "assets/Test/" + id + ".png";
const assetUrl = (path) => origin + "/" + path;
const fixturePart = { path: "assets/Test/Content.xml", root: parseXml(`<component size="73,41">
  <displayList>
    <graph id="fill" size="73,41" type="rect" lineSize="0" fillColor="#102030">
      <relation target="" sidePair="width-width,height-height"/>
    </graph>
    <image id="nested" src="nested" alpha=".627" color="#8096c0e6"/>
  </displayList>
</component>`) };

const skeletonId = "fixture1";
const skeletonAsset = (kind, id, filename, extra = {}) => ({
  kind, id, name: filename, packageId: skeletonId, packageName: "Test", path: "assets/Test/" + filename, ...extra,
});
const texture = skeletonAsset("image", "paint", "rig.png");
const dragonAtlas = skeletonAsset("misc", "dbtex", "rig_tex.json");
const spineAtlas = skeletonAsset("misc", "stex", "rig.atlas");
const dragon = skeletonAsset("dragonbones", "drg", "rig_ske.json", {
  attrs: { width: "0", height: "0", anchor: "0,0" }, dependencies: [dragonAtlas.path, texture.path],
});
const spine = skeletonAsset("spine", "spn", "rig.json", {
  attrs: { width: "8", height: "12", anchor: "7,2" }, dependencies: [spineAtlas.path, texture.path],
});
const spineImage = { ...spine,
  id: "flat", name: "flat.json", path: "assets/Test/flat.json", attrs: { ...spine.attrs, shader: "FairyGUI/Image" },
};
const dragonSource = {
  version: "4.0", frameRate: 30, armature: [{ name: "rig", bone: [{ name: "root" }], slot: [{ name: "box", parent: "root" }],
    skin: [{ name: "", slot: [{ name: "box", display: [{ name: "box", pivot: {} }] }] }],
    animation: [{ name: "stand", duration: 30, bone: [{ name: "root", translateFrame: [
      { duration: 30, tweenEasing: 0 }, { duration: 0, x: 30 },
    ] }] }],
  }],
};
const skeletonFiles = new Map([
  [dragon.path, JSON.stringify(dragonSource)],
  [dragonAtlas.path, JSON.stringify({ imagePath: "rig.png", SubTexture: [{ name: "box", x: 0, y: 0, width: 8, height: 8 }] })],
  [spine.path, JSON.stringify({ skeleton: { spine: "3.8.55" }, bones: [{ name: "root" }],
    slots: [{ name: "box", bone: "root", attachment: "box" }], skins: [{ name: "default", attachments: { box: { box: {} } } }],
    animations: { move: { bones: { root: { translate: [{}, { time: 1, x: 30 }] } } } },
  })],
  [spineAtlas.path, "rig.png\nsize: 16,16\nbox\n  xy: 0,0\n  size: 8,8\n  orig: 8,8\n  offset: 0,0"],
]);
skeletonFiles.set(spineImage.path, skeletonFiles.get(spine.path));

function skeletonPreview({ playing = false, editing = false, components = [], screenMatrix, observe, bitmaps = new Map(),
  plusLighter = false, settings } = {}) {
  const requests = [];
  const frames = [];
  let now = 0;
  const ownerDocument = {
    baseURI: origin + "/", location: { origin },
    defaultView: { async fetch(href) {
      const path = new URL(href).pathname.slice(1);
      requests.push(path);
      if (bitmaps.has(path)) return new Response(bitmaps.get(path));
      return { ok: skeletonFiles.has(path), text: async () => skeletonFiles.get(path) };
    }, performance: { now: () => now }, requestAnimationFrame: (callback) => frames.push(callback),
    CSS: { supports: () => plusLighter },
    FileReader: class {
      async readAsDataURL(blob) {
        this.result = "data:image/png;base64," + Buffer.from(await blob.arrayBuffer()).toString("base64");
        this.onload();
      }
    },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe(target) { observe?.(target, this.callback); }
    } },
    createElement: (tag) => tag === "img" ? { naturalWidth: 16, naturalHeight: 16, async decode() {} } : { getContext: () => null },
    createElementNS: (_uri, tag) => {
      const node = Object.assign(element(tag), { ownerDocument });
      if (screenMatrix) {
        Object.defineProperty(node, "isConnected", { get: () => mount.contains(node) });
        node.getScreenCTM = () => screenMatrix(node);
      }
      return node;
    },
  };
  const mount = Object.assign(element("div"), { ownerDocument });
  const catalog = { engine: "Unity", settings, resources: [texture, dragonAtlas, spineAtlas, dragon, spine, spineImage, ...components] };
  return { mount, requests, frames, time: (ms) => { now = ms; frames.shift()(); },
    draw: (xml, extra = {}, controllers = "", rootAttrs = "", { target = mount, assetsFrom, assetUrls, revision = 1, fileUrl = assetUrl } = {}) => renderPreview({
      mount: target, assetsFrom, assetUrls, component: { path: "assets/Test/Rig.xml", revision,
      root: parseXml(`<component size="200,200" ${rootAttrs}>${controllers}<displayList>${xml}</displayList></component>`) }, catalog, assetUrl: fileUrl,
      loadComponent: (path) => components.find((component) => component.path === path),
      onSelect: editing ? () => {} : undefined,
      options: playing ? { onInteraction() {}, ...extra } : extra }),
  };
}

test("matrix device renders share normalized asset URLs without sharing device geometry", async () => {
  const view = skeletonPreview();
  const assetUrls = new Map();
  const paths = [];
  const fileUrl = (path) => { paths.push(path); return assetUrl(path) + "?rev=1"; };
  const xml = '<image id="paint" src="paint" size="16,16"/>';
  for (const size of [[280, 160], [510, 220]]) {
    const result = await view.draw(xml, { size }, "", "", { assetUrls, fileUrl });
    assert.deepEqual(result.size, size);
    assert.deepEqual(result.diagnostics, []);
    const image = [...descendants(view.mount)].find((node) => node.getAttribute("href")?.includes("rig.png"));
    assert.equal(image?.getAttribute("href"), assetUrl(texture.path) + "?rev=1");
  }
  assert.deepEqual(paths, [texture.path]);
  await view.draw(xml, {}, "", "", { assetUrls: new Map(), revision: 2, fileUrl: (path) => assetUrl(path) + "?rev=2" });
  assert.ok([...descendants(view.mount)].some((node) => node.getAttribute("href") === assetUrl(texture.path) + "?rev=2"));
});

test("Loader3D and legacy JTA use canonical Edit type labels without adding Preview or Play chrome", async () => {
  const xml = `<loader id="loader" size="70,70"/>
    <loader3d id="lower" size="70,70"/>
    <loader3D id="upper" size="70,70"/>
    <jta id="legacy" size="70,70"/>
    <list id="list" size="70,70"/>`;
  const view = skeletonPreview({ editing: true });
  assert.equal((await view.draw(xml)).committed, true);
  const labels = [...descendants(view.mount)].filter((node) => node.hasAttribute("data-fairy-type")).map((node) => {
    const outline = node.children.find((part) => part.getAttribute("class") === "fairy-visual-outline");
    const notch = node.children.find((part) => part.getAttribute("class") === "fairy-type-notch");
    return [node.getAttribute("data-fairy-type"), [...descendants(notch)].find((part) => part.tag === "text").textContent,
      outline.hasAttribute("data-type-outline"), notch.hasAttribute("data-selected-only")];
  });
  assert.deepEqual(labels, [
    ["Loader", "Loader", true, false], ["Loader3D", "3D Loader", true, false], ["Loader3D", "3D Loader", true, false],
    ["MovieClip", "MovieClip", false, true], ["GList", "List", true, false],
  ]);
  for (const playing of [false, true]) {
    const preview = skeletonPreview({ playing });
    assert.equal((await preview.draw(xml)).committed, true);
    assert.equal([...descendants(preview.mount)].some((node) => node.hasAttribute("data-type-outline")), false);
  }
});

test("Edit outlines and Hierarchy resolve the same branch and unsaved component types", async () => {
  const template = { path: "assets/Test/Controls/Cell.xml", packageName: "Test", packageId: "test",
    id: "cell", name: "Cell.xml", kind: "component", extension: "Button",
    root: parseXml('<component size="30,20" extention="Button"/>') };
  const mobile = { ...template, path: "assets_Mobile/Test/Controls/Cell.xml", branch: "Mobile",
    root: parseXml('<component size="30,20" extention="Label"/>') };
  const xml = `<component id="file" fileName="Controls/Cell.xml" size="30,20"/>
    <component id="id" src="cell" size="30,20"/>
    <component id="typed" src="cell" extention="Slider" size="30,20"/>
    <text id="input" input="1" size="30,20"/><list id="tree" treeView="true" size="30,20"/>`;
  const nodes = parseXml("<displayList>" + xml + "</displayList>").children;
  const owner = { path: "assets/Test/Rig.xml", kind: "component", packageId: "test", packageName: "Test", name: "Rig.xml", id: "rig" };
  const branch = { value: "Mobile" };
  const state = { $: () => branch, catalog: { resources: [owner, template, mobile] }, indexResources, fairyObjectType, types: fairyObjectTypes,
    current: { path: owner.path, revision: 3 }, openComponents: new Map([[mobile.path, { revision: 3, componentType: "Label" }]]) };
  const editor = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
  runInNewContext(editor.slice(editor.indexOf("function currentResource("), editor.indexOf("function titleOf(")), state);
  assert.equal(state.referencedComponent(nodes[0]).path, mobile.path);
  const view = skeletonPreview({ editing: true, components: [owner, template, mobile] });
  for (const [selected, expected] of [["Mobile", "Label"], ["", "Button"]]) {
    branch.value = selected;
    assert.equal((await view.draw(xml, { branch: selected })).committed, true);
    const outlineTypes = [...descendants(view.mount)].filter(node => node.hasAttribute("data-fairy-type"))
      .map(node => node.getAttribute("data-fairy-type"));
    assert.deepEqual(outlineTypes, [expected, expected, "Slider", "InputText", "GTree"]);
    assert.deepEqual(nodes.map(node => state.typeOf(node)), outlineTypes);
  }

  const prefix = "Project/";
  const catalog = { entry: prefix + "Project.fairy", resources: [owner, template, mobile].map(asset => ({ ...asset, path: prefix + asset.path })) };
  assert.equal(indexResources(catalog, "Mobile").source(nodes[0].attrs, prefix + owner.path).path, prefix + mobile.path);
  assert.equal(indexResources(catalog, "main").source(nodes[0].attrs, prefix + owner.path).path, prefix + template.path);
});

test("verified PNG dimensions lay out images and loaders before decoding their textures", async () => {
  const sized = skeletonAsset("image", "sized", "sized.png", { pixelSize: [18, 25] });
  const hidden = skeletonAsset("image", "hidden", "hidden.png", { pixelSize: [800, 900] });
  const view = skeletonPreview({ playing: true, components: [sized, hidden] });
  const createElement = view.mount.ownerDocument.createElement;
  const createElementNS = view.mount.ownerDocument.createElementNS;
  const decoded = [];
  let onImageError;
  let warnings;
  view.mount.ownerDocument.createElementNS = (namespace, tag) => {
    const node = createElementNS(namespace, tag);
    if (tag === "svg") node.addEventListener = (event, handler) => {
      if (event === "error") onImageError = handler;
    };
    return node;
  };
  view.mount.ownerDocument.createElement = (tag) => {
    const node = createElement(tag);
    if (tag === "img") node.decode = async () => { decoded.push(node.src); };
    return node;
  };
  await view.draw(`
    <image id="known" src="sized"/>
    <loader id="loader" url="ui://fixture1sized" size="36,50" fill="scale"/>
    <image id="dormant" src="hidden" visible="false"/>
    <image id="legacy" src="paint"/>
  `, { onDiagnosticsChange(items) { warnings = items; } });
  const pictures = [...descendants(view.mount)].filter((node) => node.tag === "image");
  assert.deepEqual(pictures.map((node) => [node.getAttribute("href"), ...measures(node)]), [
    [assetUrl(sized.path), 18, 25], [assetUrl(sized.path), 36, 50], [assetUrl(texture.path), 16, 16],
  ]);
  assert.deepEqual(decoded, [assetUrl(texture.path)]);
  onImageError({ target: pictures[0] });
  assert.deepEqual(warnings.map(({ code }) => code), ["image-read"]);
});

test("SVG Image and Loader use declared package dimensions and decode missing or invalid axes", async () => {
  const svg = (id, attrs, extra = {}) => skeletonAsset("image", id, id + ".svg", { attrs, ...extra });
  const resources = [svg("declared", { width: "80", height: "30" }, { pixelSize: [900, 700] }),
    svg("partial", { width: "40" }), svg("invalid", { width: "0", height: "bad" }),
    svg("oversized", { width: "20000", height: "1" })];
  const view = skeletonPreview({ components: resources });
  const createElement = view.mount.ownerDocument.createElement;
  const decoded = [];
  view.mount.ownerDocument.createElement = tag => {
    const node = createElement(tag);
    if (tag === "img") node.decode = async () => { decoded.push(node.src); };
    return node;
  };
  const result = await view.draw('<image id="declared" src="declared"/>' +
    '<loader id="loader" url="ui://fixture1declared" autoSize="true"/>' +
    '<image id="partial" src="partial"/>' + '<image id="invalid" src="invalid"/>' +
    '<image id="oversized" src="oversized"/>');
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.elements.map(({ bounds: { width, height } }) => [width, height]),
    [[80, 30], [80, 30], [40, 16], [16, 16], [16, 16]]);
  const pictures = [...descendants(view.mount)].filter(node => node.tag === "image");
  assert.deepEqual(pictures.map(node => measures(node)), [[80, 30], [80, 30], [40, 16], [16, 16], [16, 16]]);
  assert.deepEqual(decoded, resources.slice(1).map(resource => assetUrl(resource.path)));
});

test("SVG Slice and Tile geometry uses package dimensions rather than browser intrinsic dimensions", async () => {
  const sliced = skeletonAsset("image", "vectorSlice", "slice.svg", {
    attrs: { width: "12", height: "8", scale: "9grid", scale9grid: "2,1,7,5" },
  });
  const view = skeletonPreview({ components: [sliced] });
  await view.draw('<image id="slice" src="vectorSlice" size="25,17"/>');
  const masks = [...descendants(view.mount)].filter(node => node.tag === "mask");
  assert.deepEqual(masks.map(node => measures(node.firstElementChild, ["x", "y", "width", "height"])),
    [[0, 0, 2, 1], [2, 0, 20, 1], [22, 0, 3, 1],
      [0, 1, 2, 14], [2, 1, 20, 14], [22, 1, 3, 14],
      [0, 15, 2, 2], [2, 15, 20, 2], [22, 15, 3, 2]]);
  const tiled = skeletonAsset("image", "vectorTile", "tile.svg", { attrs: { width: "7", height: "3", scale: "tile" } });
  const tiles = skeletonPreview({ components: [tiled] });
  await tiles.draw('<loader id="tile" url="ui://fixture1vectorTile" size="18,8" fill="scaleFree"/>');
  const nodes = [...descendants(tiles.mount)], uses = nodes.filter(node => node.tag === "use");
  assert.deepEqual(uses.map(node => measures(node, ["x", "y"])),
    [[0, 0], [7, 0], [14, 0], [0, 3], [7, 3], [14, 3], [0, 6], [7, 6], [14, 6]]);
  const clip = nodes.find(node => `url(#${node.id})` === uses[0].parentNode.getAttribute("clip-path"));
  assert.deepEqual(measures(clip.firstElementChild, ["x", "y", "width", "height"]), [0, 0, 18, 8]);
});

test("component margins and overflow apply to instances and Play while the standalone document retains authored coordinates", async () => {
  const field = '<graph id="field" type="rect" xy="13,17" size="20,30" fillColor="#00aa00" lineSize="0"/>';
  const authored = { x: 13, y: 17, width: 20, height: 30 };
  const projected = { ...authored, x: 24, y: 24 };
  const graphAncestry = (view) => {
    const ink = [...descendants(view.mount)].find((node) => node.getAttribute("fill") === "rgba(0,170,0,1)");
    assert.ok(ink);
    const ancestors = [];
    for (let parent = ink.parentNode; parent !== view.mount; parent = parent.parentNode) ancestors.push(parent);
    return ancestors;
  };

  for (const overflow of ["", "visible", "hidden", "scroll"]) {
    const attrs = `margin="7,2,11,3" ${overflow ? `overflow="${overflow}"` : ""}`;
    const clipped = ["hidden", "scroll"].includes(overflow);
    const document = skeletonPreview({ editing: true });
    const { elements: [docField] } = await document.draw(field, {}, "", attrs);
    assert.deepEqual(docField.visualBounds, authored);
    assert.deepEqual(docField.editTransform.matrix.slice(4), [13, 17]);
    assert.ok(graphAncestry(document).every((node) => !node.hasAttribute("clip-path") &&
      node.getAttribute("transform") !== "translate(11 7)"));

    const play = skeletonPreview({ playing: true });
    const { elements: [testField] } = await play.draw(field, {}, "", attrs);
    assert.deepEqual(testField.bounds, authored);
    assert.deepEqual(testField.visualBounds, projected);
    assert.ok(graphAncestry(play).some((node) => node.getAttribute("transform") === "translate(11 7)"));
    assert.equal(graphAncestry(play).some((node) => node.hasAttribute("clip-path")), clipped);

    const child = skeletonAsset("component", "marginChild", "MarginChild.xml", { root: parseXml(`
      <component size="100,80" ${attrs}><displayList>${field}</displayList></component>`),
    });
    const nested = skeletonPreview({ editing: true, components: [child] });
    await nested.draw('<component id="marginChild" src="marginChild"/>');
    assert.ok(graphAncestry(nested).some((node) => node.getAttribute("transform") === "translate(11 7)"));
    assert.equal(graphAncestry(nested).some((node) => node.hasAttribute("clip-path")), clipped);
  }
});

test("Edit snaps drawable origins locally without moving model bounds or Unity Play", async () => {
  const panel = { path: "assets/Test/Viewport.xml", packageId: "test", packageName: "Test", id: "viewport",
    kind: "component", root: parseXml(`<component size="120,80" overflow="scroll"><displayList>
      <loader id="icon" url="ui://testtex" xy="83,23.5" size="67,66" pivot=".5,0" anchor="true" fill="scale"/>
    </displayList></component>`) };
  const xml = `<graph id="plain" xy="84.75,25.75" size="67,66" pivot=".5,.25" anchor="true" type="rect"/>
    <graph id="turned" xy="83.75,24.75" size="67,66" pivot=".5,.25" anchor="true" scale="1.25,.75" rotation="23" type="rect"/>
    <component id="panel" src="viewport" xy="12.75,19.75"/>`;
  const edit = skeletonPreview({ components: [panel] });
  const result = await edit.draw(xml);
  const plain = result.elements.find(({ id }) => id === "plain");
  assert.deepEqual(plain.bounds, { x: 51.25, y: 9.25, width: 67, height: 66 });
  assert.deepEqual(plain.visualBounds, { x: 50, y: 8, width: 67, height: 66 });
  const turned = result.elements.find(({ id }) => id === "turned");
  assert.ok(Math.abs(turned.visualBounds.x - 29.947966) < .0001);
  assert.ok(Math.abs(turned.visualBounds.y + 3.753113) < .0001);
  const transforms = (preview) => Array.from(descendants(preview.mount)).map((node) => node.getAttribute("transform"));
  assert.ok(transforms(edit).includes("translate(83.5 23) rotate(0) scale(1 1) translate(-33.5 0)"));
  const play = skeletonPreview({ playing: true, components: [panel] });
  const playing = await play.draw(xml);
  const playingPlain = playing.elements.find(({ id }) => id === "plain");
  assert.deepEqual(playingPlain.visualBounds, plain.bounds);
  assert.ok(transforms(play).includes("translate(83 23.5) rotate(0) scale(1 1) translate(-33.5 0)"));
});

test("Edit matches the settled FairyGUI pixel position of pivoted HUD text", async () => {
  const xml = `<text id="level" xy="264,127" size="64,39" pivot=".5,.5" autoSize="shrink" fontSize="26" singleLine="true" text="Lv. 15">
    <relation target="" sidePair="center-center,bottom-bottom"/>
  </text>
  <text id="xp" xy="332,125" size="124,39" autoSize="shrink" fontSize="25" singleLine="true" text="Exp. %76.7">
    <relation target="level" sidePair="middle-middle,left-right"/>
  </text>`;
  for (const [playing, visualLevelY] of [[false, 126], [true, 127]]) {
    const { elements } = await skeletonPreview({ playing }).draw(xml);
    const [level, xp] = elements;
    assert.deepEqual([level.bounds.y, level.visualBounds.y], [127, visualLevelY]);
    assert.deepEqual([xp.bounds.y, xp.visualBounds.y], [125, 125]);
  }
});

test("Slice maps the full flipped texture through shared crisp edges and keeps partial tiles clipped", async () => {
  const resource = (gridTile) => skeletonAsset("image", "slice", "slice.png", {
    attrs: { scale: "9grid", scale9grid: "4,0,8,16", gridTile },
  });
  const stretched = skeletonPreview({ playing: true, components: [resource("0")] });
  await stretched.draw('<image id="strip" src="slice" size="48,16" flip="hz"/>');
  const stretchedNodes = [...descendants(stretched.mount)];
  const masks = stretchedNodes.filter(({ tag }) => tag === "mask");
  assert.deepEqual(masks.map((mask) => measures(mask.firstElementChild, ["x", "width"])), [[0, 4], [4, 40], [44, 4]]);
  assert.ok(masks.every((mask) => mask.getAttribute("mask-type") === "alpha" &&
    mask.firstElementChild.getAttribute("shape-rendering") === "crispEdges"));
  assert.deepEqual(stretchedNodes.filter(({ tag }) => tag === "image").map((image) =>
    [Number(image.getAttribute("width")), image.getAttribute("transform")]), [
    [16, "translate(16 0) scale(-1 1)"], [80, "translate(64 0) scale(-1 1)"],
    [16, "translate(48 0) scale(-1 1)"],
  ]);

  const tiled = skeletonPreview({ components: [resource("16")] });
  await tiled.draw('<loader id="strip" url="ui://fixture1slice" size="27,16" fill="scaleFree"/>');
  const tiledNodes = [...descendants(tiled.mount)];
  const uses = tiledNodes.filter(({ tag }) => tag === "use");
  assert.deepEqual(uses.map((node) => measures(node, ["x", "y"])), [[4, 0], [12, 0], [20, 0]]);
  const partial = uses[0].parentNode;
  const sharedBoundary = tiledNodes.find((node) => `url(#${node.id})` === partial.getAttribute("mask"));
  assert.ok(sharedBoundary, "the tiled region must use the same hard edge as its neighboring stretch slices");
  assert.equal(sharedBoundary.firstElementChild.getAttribute("shape-rendering"), "crispEdges");
  assert.deepEqual(measures(sharedBoundary.firstElementChild, ["x", "width"]), [4, 19]);
  const neighbors = tiledNodes.filter((node) => node.tag === "mask" && node !== sharedBoundary);
  assert.ok(neighbors.some((mask) => measures(mask.firstElementChild, ["x", "width"]).join() === "23,4"));

  const plain = skeletonPreview({ components: [skeletonAsset("image", "plain", "plain.png", { attrs: { scale: "tile" } })] });
  await plain.draw('<image id="plain" src="plain" size="27,16"/>');
  const plainTile = [...descendants(plain.mount)].find((node) => node.tag === "use");
  assert.ok(plainTile.parentNode.hasAttribute("clip-path"), "the outer edge of a plain Tile still uses ordinary clipping");

  const decor = skeletonAsset("image", "overlayDecor2", "overlayDecor2.png", {
    pixelSize: [592, 19], attrs: { scale: "9grid", scale9grid: "28,0,20,19", gridTile: "12" },
  });
  const lobby = skeletonPreview({ components: [decor] });
  await lobby.draw('<image id="headerTextDecor" src="overlayDecor2" size="630,45.5"/>');
  const lobbyNodes = [...descendants(lobby.mount)];
  const sides = new Set(lobbyNodes.filter(({ tag }) => tag === "use").map(({ parentNode }) => parentNode));
  assert.deepEqual([...sides].map((side) => {
    const mask = lobbyNodes.find((node) => `url(#${node.id})` === side.getAttribute("mask"));
    return measures(mask.firstElementChild, ["x", "y", "width", "height"]);
  }), [[0, 0, 28, 45.5], [86, 0, 544, 45.5]]);
});

test("large Slice tile fields retain resource smoothing when rasterizing and reusing fractional cells", async () => {
  const resource = skeletonAsset("image", "tiledSlice", "tiledSlice.png", {
    pixelSize: [16, 16], attrs: { scale: "9grid", scale9grid: "2.5,2.5,7.5,7.5", gridTile: "16", smoothing: "false" },
  });
  const view = skeletonPreview({ components: [resource] });
  const doc = view.mount.ownerDocument, createElement = doc.createElement;
  const samples = [];
  doc.createElement = (tag) => {
    if (tag !== "canvas") return createElement(tag);
    const context = {
      translate() {}, scale() {}, getImageData: () => ({ data: [255, 255, 255, 255] }),
      drawImage(image, ...rectangles) {
        if (image.src.endsWith("tiledSlice.png")) samples.push([this.imageSmoothingEnabled, ...rectangles]);
      },
    };
    return { getContext: () => context, toDataURL: () => "data:image/png;base64,AAAA" };
  };
  const xml = '<image id="image" src="tiledSlice" size="200,200"/>' +
    '<loader id="loader" url="ui://fixture1tiledSlice" size="200,200" fill="scaleFree"/>';
  await view.draw(xml);
  const elements = [...descendants(view.mount)];
  assert.equal(elements.filter((node) => node.hasAttribute("data-fairy-tile-image")).length, 2);
  assert.equal(elements.filter((node) => node.tag === "mask").length, 16, "raster tiles do not create an unused SVG cell mask");
  assert.deepEqual(samples, [[false, 2.5, 2.5, 7.5, 7.5, 0, 0, 8, 8]]);
  resource.attrs.smoothing = "true";
  await view.draw(xml);
  assert.deepEqual(samples, [
    [false, 2.5, 2.5, 7.5, 7.5, 0, 0, 8, 8],
    [true, 2.5, 2.5, 7.5, 7.5, 0, 0, 8, 8],
  ]);
  resource.attrs.smoothing = "false";
  await view.draw(xml);
  assert.equal(samples.length, 2, "returning to the prior smoothing mode reuses its own cell");
});

test("Slice and Tile use the native texture-space precision for compressed borders and tile counts", async () => {
  const source = (id, name, pixelSize, attrs = {}) => skeletonAsset("image", id, name, { pixelSize, attrs });
  const slice = { scale: "9grid", scale9grid: "2,1,4,4" };
  const components = [source("slice", "slice.png", [9, 6], slice),
    source("density", "density.png", [9, 6]),
    source("density2", "density@2x.png", [17, 13], { ...slice, scale9grid: "4,3,9,8" }),
    source("repeat", "repeat.png", [9, 6], { ...slice, gridTile: "16" }),
    source("edge", "edge.png", [9, 6], { ...slice, scale9grid: "3,4,6,2" }),
    source("plain", "plain.png", [9, 6], { scale: "tile" })];
  const settings = { Adaptation: { designResolutionX: 200, designResolutionY: 200 }, Publish: { include2x: true } };
  const view = skeletonPreview({ components, settings });
  const edges = () => {
    const masks = [...descendants(view.mount)].filter(node => node.tag === "mask");
    const boxes = masks.map(node => measures(node.firstElementChild, ["x", "y", "width", "height"]));
    return [new Set(boxes.flatMap(([x, , w]) => [x, x + w])), new Set(boxes.flatMap(([, y, , h]) => [y, y + h]))]
      .map(values => [...values].sort((a, b) => a - b));
  };
  await view.draw('<image id="narrow" src="slice" size="3.7,1.4"/>');
  assert.deepEqual(edges(), [[0, 1.4799998998641968, 3.700000047683716], [0, 0.699999988079071, 1.399999976158142]]);
  await view.draw('<image id="flip" src="slice" size="3.7,1.4" flip="hz"/>');
  assert.equal(edges()[0][1], 2.2200000286102295);
  await view.draw('<image id="density" src="density" size="6.83,3.54" flip="vt"/>',
    { device: { resolutionX: 400, resolutionY: 400 }, safeArea: false });
  assert.deepEqual(edges(), [[0, 2.117647171020508, 4.712352752685547, 6.829999923706055],
    [0, 0.923076868057251, 2.1553845405578613, 3.5399999618530273]]);

  await view.draw('<image id="repeated" src="repeat" size="20.0000001,14.0000001"/>');
  const tiles = [...descendants(view.mount)].filter(node => node.tag === "use");
  assert.equal(tiles.length, 12);
  assert.deepEqual(measures(tiles.at(-1), ["x", "y"]), [14, 9]);
  await view.draw('<image id="edge" src="edge" size="1,1"/>');
  assert.equal([...descendants(view.mount)].filter(node => node.tag === "image").length, 0);
  await view.draw('<loader id="plainTile" url="ui://fixture1plain" size="18.0000001,12.0000001" fill="scaleFree"/>');
  assert.equal([...descendants(view.mount)].filter(node => node.tag === "use").length, 4);
});

test("Image and Loader sample collapsed 9-grid regions at the native constant texture coordinates", async () => {
  const slice = (id, attrs) => skeletonAsset("image", id, id + ".png", { pixelSize: [9, 6], attrs: { scale: "9grid", ...attrs } });
  const view = skeletonPreview({ components: [slice("zeroX", { scale9grid: "3,1,0,4" }),
    slice("zeroY", { scale9grid: "2,2,4,0", smoothing: "false" }), slice("empty", {})] });
  const doc = view.mount.ownerDocument;
  const createElement = doc.createElement;
  const samples = [];
  doc.createElement = (tag) => {
    if (tag === "img") return Object.assign(createElement(tag), { naturalWidth: 9, naturalHeight: 6 });
    if (tag !== "canvas") return createElement(tag);
    const context = {
      translate() {}, scale() {},
      drawImage(image, ...rectangles) { samples.push([image.src.split("/").at(-1), this.imageSmoothingEnabled, ...rectangles]); },
    };
    return { getContext: () => context, toDataURL: () => "data:image/png;base64,AAAA" };
  };
  const result = await view.draw('<image id="image" src="zeroX" size="23,16"/>' +
    '<loader id="loader" url="ui://fixture1zeroY" size="23,16" fill="scaleFree" xy="0,30"/>' +
    '<image id="empty" src="empty" size="23,16" xy="0,60"/>');
  assert.deepEqual(result.diagnostics, []);
  assert.ok(samples.some(row => row.join() === "zeroX.png,true,2.5,0,1,6,0,0,1,6"));
  assert.ok(samples.some(row => row.join() === "zeroY.png,false,0,1.5,9,1,0,0,9,1"));
  assert.ok(samples.some(row => row.join() === "empty.png,true,0,0,1,1,0,0,1,1"));
  const images = [...descendants(view.mount)].filter((node) => node.tag === "image" && node.getAttribute("href")?.startsWith("data:"));
  const [x, y, width, height] = ["x", "y", "width", "height"];
  assert.ok(images.some((node) => measures(node, [x, y, width, height]).join() === "3,-2.5,14,21"));
  assert.ok(images.some((node) => measures(node, [x, y, width, height]).join() === "-7,2,40.5,10"));
});

test("device previews use the published texture slot without changing Image, Loader or Slice geometry", async () => {
  const components = [
    skeletonAsset("image", "a", "a.png", { pixelSize: [8, 8] }),
    skeletonAsset("image", "a2", "a@2x.png", { pixelSize: [16, 16], attrs: { scale: "9grid", scale9grid: "6,4,4,8" } }),
    skeletonAsset("image", "a4", "a@4x.png", { pixelSize: [32, 32] }),
    skeletonAsset("image", "b", "b.png", { pixelSize: [8, 8] }),
    skeletonAsset("image", "b3", "b@3x.jpg", { pixelSize: [24, 24] }),
  ];
  const settings = { Adaptation: { designResolutionX: 200, designResolutionY: 200 },
    Publish: { include2x: true, include3x: true, include4x: true } };
  const xml = `<image id="image" src="a" xy="20,20" size="30,14"/>
    <loader id="loader" url="ui://fixture1a" xy="56,20" autoSize="true"/>
    <image id="secondary" src="b" xy="76,20"/>`;
  const draw = async (view, resolution) => {
    const result = await view.draw(xml, { device: { resolutionX: resolution, resolutionY: resolution }, safeArea: false });
    const images = [...descendants(view.mount)].filter(({ tag }) => tag === "image");
    return { result, files: [...new Set(images.map(node => new URL(node.getAttribute("href")).pathname.split("/").at(-1)))] };
  };
  const view = skeletonPreview({ playing: true, components, settings });
  const base = await draw(view, 200);
  assert.deepEqual(base.files, ["a.png", "b.png"]);
  for (const [resolution, names] of [
    [201, ["a@2x.png", "b.png"]], [400, ["a@2x.png", "b.png"]],
    [401, ["a.png", "b@3x.jpg"]], [600, ["a.png", "b@3x.jpg"]],
    [601, ["a@4x.png", "b.png"]], [1000, ["a@4x.png", "b.png"]],
  ]) {
    const { result, files } = await draw(view, resolution);
    assert.deepEqual(files, names);
    assert.deepEqual(result.elements.map(({ bounds }) => bounds), base.result.elements.map(({ bounds }) => bounds));
  }
  const edit = skeletonPreview({ components, settings });
  assert.deepEqual((await draw(edit, 400)).files, ["a@2x.png", "b.png"]);
  const slices = [...descendants(edit.mount)].filter(node => node.tag === "mask")
    .map(node => measures(node.firstElementChild, ["x", "y", "width", "height"]));
  assert.ok(slices.some(slice => slice.join() === "0,0,3,2"));
  assert.ok(slices.some(slice => slice.join() === "3,2,24,10"));
  for (const [Publish, expected] of [
    [{}, ["a.png", "b.png"]],
    [{ includeHighResolution: 7 }, ["a@2x.png", "b.png"]],
    [{ includeHighResolution: 7, include2x: false }, ["a.png", "b.png"]],
    [{ include2x: false, includeHighResolution: 7 }, ["a@2x.png", "b.png"]],
    [{ include2x: true, includeHighResolution: 0 }, ["a.png", "b.png"]],
    [{ includeHighResolution: 0, include2x: true }, ["a@2x.png", "b.png"]],
  ]) {
    const configured = skeletonPreview({ components, settings: { ...settings, Publish } });
    assert.deepEqual((await draw(configured, 400)).files, expected, JSON.stringify(Publish));
  }
  const only2 = skeletonPreview({ components, settings: { ...settings, Publish: { includeHighResolution: 3 } } });
  assert.deepEqual((await draw(only2, 401)).files, ["a@2x.png", "b@3x.jpg"]);
  assert.deepEqual((await draw(only2, 601)).files, ["a@2x.png", "b.png"]);
  const shortSlot = skeletonPreview({ components: components.filter(({ id }) => id !== "a4"), settings });
  assert.deepEqual((await draw(shortSlot, 601)).files, ["a@2x.png", "b.png"]);
});

test("image-based bitmap glyphs select the device density texture without changing glyph width or advance", async () => {
  const font = skeletonAsset("font", "densityFont", "Density.fnt");
  const glyph = skeletonAsset("image", "densityGlyph", "densityGlyph.png", { pixelSize: [8, 10] });
  const glyph2 = skeletonAsset("image", "densityGlyph2", "densityGlyph@2x.png", { pixelSize: [16, 20] });
  const glyph3 = skeletonAsset("image", "densityGlyph3", "densityGlyph@3x.png", { pixelSize: [24, 30] });
  const glyph4 = skeletonAsset("image", "densityGlyph4", "densityGlyph@4x.png", { pixelSize: [32, 40] });
  const bitmap = 'info size=10 colored=false\ncommon lineHeight=10\nchar id=65 img=densityGlyph xadvance=9';
  let baseline;
  for (const [playing, missing3x] of [[true, false], [true, true], [false, false], [false, true]]) {
    const view = skeletonPreview({ playing, components: [font, glyph, glyph2, ...(!missing3x ? [glyph3] : []), glyph4],
      bitmaps: new Map([[font.path, bitmap]]), settings: {
        Adaptation: { designResolutionX: 200, designResolutionY: 200 },
        Publish: { include2x: true, include3x: true, include4x: true },
      } });
    for (const [resolution, expected] of [[200, glyph], [201, glyph2], [401, missing3x ? glyph : glyph3], [601, glyph4], [200, glyph]]) {
      const result = await view.draw('<text id="letters" xy="0,20" autoSize="both" size="100,40" ' +
        'font="ui://fixture1densityFont" text="AA"/>',
      { device: { resolutionX: resolution, resolutionY: resolution }, safeArea: false });
      assert.deepEqual(result.diagnostics, []);
      const pictures = [...descendants(view.mount)].filter(node => node.tag === "image");
      assert.equal(pictures.length, 2);
      assert.ok(pictures.every(node => node.getAttribute("href") === assetUrl(expected.path)),
        `resolution ${resolution} must select ${expected.name}`);
      assert.deepEqual(pictures.map(node => measures(node)), [[8, 10], [8, 10]]);
      const geometry = { bounds: result.elements[0].bounds,
        glyphs: pictures.map(node => measures(node, ["x", "y", "width", "height"])) };
      baseline ??= geometry;
      assert.deepEqual(geometry, baseline, "glyph width, height, text advance and baseline must remain in source units");
    }
  }
});

// Two RGBA texels, including a transparent, non-black first texel.
const hiddenRgbPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGNIdD7AYCQn0gAACzACSeb+EWIAAAAASUVORK5CYII=", "base64");

test("seeking a JTA clip crosses delayed and swing frames and skips complete loops", () => {
  const clip = { interval: 100, repeatDelay: 50, swing: true, frames: [0, 50, 0].map((addDelay) => ({ addDelay })) };
  const cases = [[99, 0], [100, 1], [249, 1], [250, 2], [350, 1], [500, 0], [649, 0], [650, 1], [800, 2], [550000800, 2]];
  for (const [milliseconds, frame] of cases) assert.equal(createJtaPlayback(clip, 0, milliseconds).frame, frame);
  assert.equal(createJtaPlayback({ ...clip, swing: false }, 0, 350).frame, 0);
  assert.equal(createJtaPlayback({ ...clip, swing: false }, 1, 250).frame, 0);
  assert.equal(createJtaPlayback({ ...clip, frames: clip.frames.slice(0, 2) }, 0, 400).frame, 0);
});

test("a nested MovieClip seek distinguishes the authored frame from the displayed frame", () => {
  const clip = { interval: 125, repeatDelay: 0, swing: false, frames: Array.from({ length: 8 }, () => ({ addDelay: 0 })) };
  const start = { frame: 2, milliseconds: 500 };
  const pause = { frame: undefined, milliseconds: 0 };
  assert.equal(createJtaTimelinePlayback(clip, 0, [start, { ...pause, atStart: true }]).frame, 6);
  assert.equal(createJtaTimelinePlayback(clip, 0, [start, pause]).frame, 2);
  assert.equal(createJtaTimelinePlayback(clip, 0, [start, { frame: 6, milliseconds: 0 }, pause]).frame, 2);
  assert.equal(createJtaTimelinePlayback(clip, 0, [start, { frame: 5, milliseconds: 0 }, pause]).frame, 5);
  assert.equal(createJtaTimelinePlayback(clip, 0, [start, { ...pause, milliseconds: 250 }]).frame, 4);
});

test("a live MovieClip checkpoint retains the swing direction, repeat delay and partial frame", () => {
  const clip = { interval: 100, repeatDelay: 50, swing: true, frames: [0, 50, 0].map((addDelay) => ({ addDelay })) };
  const presenter = createJtaPlayback(clip, 0);
  for (const tick of [100, 150, 100, 80]) presenter.advance(tick);
  const checkpoint = presenter.snapshot();
  assert.deepEqual(checkpoint, { frame: 1, elapsed: 80, reversed: true, repeated: true });
  const receiver = restoreJtaPlayback(clip, checkpoint, 160);
  assert.deepEqual(receiver.snapshot(), { frame: 0, elapsed: 90, reversed: false, repeated: true });
  assert.equal(receiver.advance(59), 0);
  assert.equal(receiver.advance(1), 1);
  assert.deepEqual(restoreJtaPlayback(clip, checkpoint, -1000).snapshot(), checkpoint);
  assert.deepEqual(restoreJtaPlayback(clip, checkpoint, 550000160).snapshot(), {
    frame: 0, elapsed: 90, reversed: false, repeated: true,
  });
});

test("normal Play applies repeated frame and pause commands using each MovieClip owner's setters", () => {
  const clip = { frames: Array.from({ length: 8 }, () => ({ addDelay: 0 })), interval: 125, repeatDelay: 0, swing: false };
  const source = { frame: 2, playing: true };
  const sameKey = { frame: 2, playing: true };
  const pause = { playing: false };
  const resume = { playing: true };
  for (const loader of [false, true]) {
    const first = applyJtaPlayCommands(clip, undefined, source, [sameKey], loader);
    first.clock.advance(125);
    first.clock.advance(125);
    const repeat = applyJtaPlayCommands(clip, first, source, [sameKey], loader);
    assert.equal(repeat.clock.frame, loader ? 4 : 2);
    assert.equal(first.clock.frame, 4, "preparing the next render does not mutate the mounted clock");
    repeat.clock.advance(125);
    const stopped = applyJtaPlayCommands(clip, repeat, source, [pause], loader);
    assert.equal(stopped.clock.frame, loader ? 5 : 2);
    assert.equal(stopped.playing, false);
    const continued = applyJtaPlayCommands(clip, stopped, source, [resume], loader);
    assert.equal(continued.clock, stopped.clock);
    assert.equal(continued.playing, true);
    const next = applyJtaPlayCommands(clip, continued, source, [{ frame: 6, playing: false }], loader);
    assert.equal(next.clock.frame, 6);
    assert.equal(next.playing, false);
  }
});

test("None uses straight RGB through image fill and loader fit while stencils keep texture alpha", async () => {
  for (const plusLighter of [true, false]) {
    const view = skeletonPreview({ playing: true, bitmaps: new Map([[texture.path, hiddenRgbPng]]), plusLighter });
    const artwork = `
      <image id="cutout" src="paint" size="18,25" blend="none"/>
      <loader id="draw" url="ui://fixture1paint" xy="23,28" size="44,30" align="center" alpha="0"
        blend="none" fillMethod="hz" fillAmount="50" color="#0096c0e6"/>`;
    await view.draw(artwork, {}, "", 'mask="cutout" overflow="hidden"');
    const nodes = [...descendants(view.mount)];
    const find = (name) => nodes.find(node => node.hasAttribute(name));
    const definition = (ref) => nodes.find(node => node.id === ref.match(/#([^)]+)/)[1]);
    const raw = nodes.find(node => node.getAttribute("href")?.startsWith("data:image/png;base64,"));
    assert.ok(raw);
    // IHDR reports truecolor without alpha in the derived paint texture.
    assert.equal(Buffer.from(raw.getAttribute("href").split(",")[1], "base64")[25], 2);
    const variant = raw.parentNode.parentNode;
    assert.deepEqual(translate(variant), [14, 0]);
    assert.deepEqual(measures(definition(variant.getAttribute("clip-path")).firstElementChild), [8, 16]);
    const tint = definition(raw.parentNode.getAttribute("filter")).firstElementChild;
    assert.equal(tint.getAttribute("values").split(" ")[18], "1");
    assert.equal(find("data-fairy-blend").getAttribute("data-fairy-blend"), "none");
    assert.equal(find("data-fairy-rect-exempt"), find("data-fairy-blend"));
    const input = find("data-fairy-viewport-input");
    assert.ok(input.contains(find("data-fairy-blend")));
    assert.deepEqual(measures(definition(input.getAttribute("clip-path")).firstElementChild), [200, 200]);
    assert.equal(input.parentNode.children.find(node => node.tag === "use").getAttribute("clip-path"), null);
    assert.ok(nodes.some(node => node.tag === "mask" && [...descendants(node)].some(child =>
      child.getAttribute("href") === assetUrl(texture.path))));
    assert.ok(find("data-fairy-canvas-background"));
    if (plusLighter) assert.ok([...descendants(find("data-fairy-blend-layer"))].some(node => node.style.mixBlendMode === "plus-lighter"));
    else assert.equal(find("data-fairy-blend-composite").getAttribute("data-fairy-blend-composite"), "none");
    assert.deepEqual(view.requests, [texture.path]);

    await view.draw(artwork, {}, "", 'mask="cutout" overflow="hidden" bgColorEnabled="true" bgColor="#80406080"');
    assert.deepEqual(view.requests, [texture.path]);
    const authored = [...descendants(view.mount)];
    assert.ok(authored.some(node => node.hasAttribute("data-fairy-design-background")));
    assert.ok(!authored.some(node => node.hasAttribute("data-fairy-canvas-background")));
    await view.draw(`<image id="cutout" src="paint" size="18,25" blend="none"/>`, {}, "", 'mask="cutout"');
    assert.ok(![...descendants(view.mount)].some(node => node.hasAttribute("data-fairy-canvas-background")));
  }
});

function movieFixture({ components = [], ...options } = {}) {
  const shorts = (...values) => {
    const data = Buffer.alloc(values.length * 2);
    values.forEach((value, index) => data.writeInt16BE(value, index * 2));
    return data;
  };
  const movie = skeletonAsset("movieclip", "film", "Film.jta");
  const clip = Buffer.concat([
    Buffer.from([0, 5, 121, 121, 116, 111, 117, 0, 0, 0, 102, 10, 0, 0, 0]),
    shorts(-2, 3, 12, 10), Buffer.from([1, 0, 0]), shorts(3),
    shorts(0, -1, 4, 4, 2, 0), shorts(0, 3, 6, 4, 2, 0), shorts(0, 0, 0, 0, 0, -1),
    shorts(1), shorts(0, hiddenRgbPng.length), hiddenRgbPng,
  ]);
  return skeletonPreview({ components: [movie, ...components], bitmaps: new Map([[movie.path, clip]]), ...options });
}

test("ProgressBar drives its MovieClip indicator in Play and shares the selected frame", async () => {
  const meter = { ...skeletonAsset("component", "meter", "Meter.xml"), root: parseXml(`<component size="24,20" extention="ProgressBar">
    <displayList><movieclip id="clip" name="ani" src="film" size="24,20" frame="0" playing="false"/></displayList>
    <ProgressBar/>
    <transition name="indicator" frameRate="10">
      <item time="0" type="Animation" target="clip" value="-,s"/>
      <item time="2" type="Animation" target="clip" value="0,s"/>
    </transition>
  </component>`) };
  const create = (playing) => movieFixture({ playing, components: [meter], screenMatrix: () => screenMatrix(1, 0, 0, 1, 0, 0) });
  const instance = (value) => `<component id="meter" src="meter">
    <ProgressBar min="10" max="110" value="${value}"/>
  </component>`;
  const draw = (view, value, observation) => view.draw(instance(value), { playSession: "meter", observation });
  const frame = ({ mount }) => {
    const indicator = [...descendants(mount)].find(({ tag }) => tag === "image");
    return indicator.getAttribute("visibility") === "hidden" ? "blank" : Number(indicator.getAttribute("x"));
  };
  const edit = create(false), presenter = create(true), watcher = create(true);
  await draw(edit, 11);
  assert.equal(frame(edit), 10);
  await draw(presenter, 11);
  assert.equal(frame(presenter), 10);
  const observation = () => JSON.parse(JSON.stringify(previewObservation(presenter.mount)));
  assert.equal(observation().movies[0][1].frame, 1);
  await draw(watcher, 11, observation());
  assert.equal(frame(watcher), 10);
  for (const [value, expected, index] of [[12, "blank", 2], [10, 2, 0]]) {
    await draw(presenter, value);
    assert.equal(frame(presenter), expected);
    assert.equal(observation().movies[0][1].frame, index);
    await draw(watcher, value, observation());
    assert.equal(frame(watcher), expected);
  }
  const timeline = `<transition name="outer" frameRate="10">
    <item time="0" type="Transition" target="meter" value="indicator,1"/>
  </transition>`;
  for (const [time, expected] of [[.1, 10], [.2, 2]]) {
    await edit.draw(instance(11), { transition: { name: "outer", time } }, timeline);
    assert.equal(frame(edit), expected, "timeline reads the range frame before applying any explicit key");
  }
});

test("Team View staging reuses the MovieClip asset but starts with its own playback clock", async () => {
  const view = movieFixture({ playing: true, screenMatrix: () => screenMatrix(1, 0, 0, 1, 0, 0) });
  const xml = '<movieclip id="clip" src="film" size="24,20"/>';
  const film = "assets/Test/Film.jta";
  const draw = (stage) => view.draw(xml, { playSession: "team" }, "", "", stage);
  const x = (mount) => Number([...descendants(mount)].find(({ tag }) => tag === "image").getAttribute("x"));
  await draw();
  view.time(100);
  assert.equal(x(view.mount), 10);

  const target = Object.assign(element("div"), { ownerDocument: view.mount.ownerDocument });
  assert.equal((await draw({ target, assetsFrom: view.mount })).committed, true);
  assert.deepEqual(view.requests, [film]);
  assert.equal(x(target), 2);
  assert.equal(x(view.mount), 10);

  assert.equal((await draw({ target, assetsFrom: view.mount, revision: 2 })).committed, true);
  assert.deepEqual(view.requests, [film, film]);
});

test("MovieClip uses one clock for the original and straight RGB frame, including blank frames and Loader fill", async () => {
  const frame = screenMatrix(1, 0, 0, 1, 0, 0);
  const view = movieFixture({ playing: true, plusLighter: true, screenMatrix: () => frame });
  const xml = `<movieclip id="direct" src="film" size="24,20" blend="none"/>
    <loader id="fit" url="ui://fixture1film" xy="40,0" size="48,30" align="center" vAlign="middle"
      blend="none" fillMethod="hz" fillAmount="50" playing="false" frame="1"/>`;
  assert.deepEqual((await view.draw(xml)).diagnostics, []);
  assert.deepEqual(view.requests, ["assets/Test/Film.jta"]);
  const nodes = [...descendants(view.mount)];
  const input = nodes.find(node => node.hasAttribute("data-fairy-blend-input"));
  const originals = [...descendants(input)].filter(node => node.tag === "image");
  const rgb = nodes.filter(node => node.tag === "image" && !input.contains(node));
  assert.equal(rgb.length, 2);
  const box = node => measures(node, ["x", "y", "width", "height"]);
  assert.deepEqual(originals.map(box), [[2, 2, 8, 4], [0, 0, 12, 10]]);
  assert.deepEqual(rgb.map(box), originals.map(box));
  assert.deepEqual(translate(rgb[1].parentNode), [18, 10]);
  const clipPath = nodes.find(node => node.id === rgb[1].parentNode.getAttribute("clip-path").slice(5, -1));
  assert.deepEqual(measures(clipPath.firstElementChild), [6, 10]);
  assert.equal(Buffer.from(rgb[0].getAttribute("href").split(",")[1], "base64")[25], 2);
  assert.equal(view.frames.length, 1);

  view.time(100);
  assert.deepEqual(box(originals[0]), [10, 6, 8, 4]);
  assert.deepEqual(box(rgb[0]), box(originals[0]));
  view.time(200);
  assert.equal(originals[0].getAttribute("visibility"), "hidden");
  assert.equal(rgb[0].getAttribute("visibility"), "hidden");
  assert.equal(rgb[1].getAttribute("visibility"), "visible");
  assert.equal(view.frames.length, 1);

  await view.draw(xml.replaceAll('blend="none"', 'blend="normal"'), { animateMovies: false });
  const normal = [...descendants(view.mount)];
  assert.ok(!normal.some(node => node.hasAttribute("data-fairy-blend-layer")));
  const loader = normal.filter(node => node.tag === "image").at(-1);
  assert.deepEqual(box(loader), [0, 0, 12, 10]);

  const scrub = movieFixture();
  const timeline = `<transition name="seek" frameRate="10">
    <item time="0" type="Animation" target="direct" value="0,p"/>
    <item time="2" type="Animation" target="direct" value="-,s"/>
    <item time="0" type="Animation" target="fit" value="0,p"/>
    <item time="2" type="Animation" target="fit" value="-,s"/>
  </transition>`;
  for (const [time, visible] of [[.1, "visible"], [.2, "hidden"], [.3, "hidden"], [.1, "visible"]]) {
    const result = await scrub.draw(xml.replaceAll('blend="none"', 'blend="normal"'), { transition: { name: "seek", time } }, timeline);
    assert.equal(result.committed, true);
    assert.deepEqual([...descendants(scrub.mount)].filter(({ tag }) => tag === "image")
      .map((image) => image.getAttribute("visibility")), [visible, visible]);
    assert.equal(scrub.frames.length, 0);
  }

  const nested = `<transition name="outer" frameRate="10">
    <item time="0" type="Transition" value="first,1"/>
    <item time="1" type="Transition" value="later,1"/>
  </transition>
  <transition name="first" frameRate="10">
    <item time="0" type="Animation" target="direct" value="0,p"/>
    <item time="5" type="Visible" target="direct" value="true"/>
  </transition>
  <transition name="later" frameRate="10">
    <item time="4" type="Animation" target="direct" value="2,s"/>
  </transition>`;
  await scrub.draw('<movieclip id="direct" src="film" size="24,20"/>', { transition: { name: "outer", time: .2 } }, nested);
  assert.equal([...descendants(scrub.mount)].find(({ tag }) => tag === "image").getAttribute("visibility"), "hidden");
  assert.equal(scrub.frames.length, 0);

  const pause = nested.replace('<item time="5" type="Visible" target="direct" value="true"/>', "")
    .replace('<item time="4" type="Animation" target="direct" value="2,s"/>', '<item time="0" type="Animation" target="direct" value="-,s"/>');
  for (const [time, x] of [[.1, 10], [.2, 2], [.1, 10]]) {
    await scrub.draw('<movieclip id="direct" src="film" size="24,20"/>', { transition: { name: "outer", time } }, pause);
    assert.equal(measures([...descendants(scrub.mount)].find(({ tag }) => tag === "image"), ["x"])[0], x);
    assert.equal(scrub.frames.length, 0);
  }
});

test("a new Team view mount restores the presenter's MovieClip and Loader checkpoints", async () => {
  const scene = () => movieFixture({ playing: true, screenMatrix: () => screenMatrix(1, 0, 0, 1, 0, 0) });
  const epoch = 1_800_000_000_000;
  const presenter = scene();
  presenter.mount.ownerDocument.defaultView.performance.timeOrigin = epoch;
  const xml = '<movieclip id="direct" src="film" size="24,20"/>' +
    '<loader id="fit" url="ui://fixture1film" size="24,20"/>';
  const transitions = `<transition name="auto" frameRate="10" autoPlay="true">
    <item time="0" type="Animation" target="direct" value="0,p"/>
    <item time="0" type="Animation" target="fit" value="0,p"/>
    <item time="3" type="Animation" target="direct" value="-,s"/>
    <item time="3" type="Animation" target="fit" value="-,s"/>
    </transition>`;
  const state = (view) => [...descendants(view.mount)].filter(({ tag }) => tag === "image")
    .map((node) => node.getAttribute("visibility") === "hidden" ? ["hidden"] : ["visible", Number(node.getAttribute("x"))]);
  const observation = () => JSON.parse(JSON.stringify(previewObservation(presenter.mount)));
  const play = { playSession: "MovieClip", playTime: 0 };
  await presenter.draw(xml, play, transitions);
  const active = observation();
  assert.equal(active.movies.length, 2);
  assert.ok(active.movies.every(([, value]) => value.at === epoch));
  presenter.time(100);
  presenter.time(200);
  assert.deepEqual(observation().movies, active.movies, "playing frames do not change the published checkpoint");

  const joined = scene();
  joined.mount.ownerDocument.defaultView.performance.timeOrigin = epoch + 250;
  await joined.draw(xml, { ...play, observation: active }, transitions);
  assert.deepEqual(state(joined), state(presenter), "a later join advances from the last shared checkpoint");
  joined.time(50);
  assert.deepEqual(state(joined).map(([visibility]) => visibility), ["visible", "visible"]);

  const skewed = scene();
  skewed.mount.ownerDocument.defaultView.performance.timeOrigin = epoch + 60_375 + 250;
  await skewed.draw(xml, { ...play, observation: active, movieAge: (at) => epoch + 250 - at }, transitions);
  assert.deepEqual(state(skewed), state(presenter), "the calibrated age overrides the skewed local clock");

  await presenter.draw(xml, { ...play, playTime: .3 }, transitions);
  const paused = observation();
  assert.deepEqual(paused.movies.map(([, value]) => [value.frame, value.at]), [[0, undefined], [2, undefined]]);
  const watcher = scene();
  watcher.mount.ownerDocument.defaultView.performance.timeOrigin = epoch + 600;
  await watcher.draw(xml, { ...play, observation: paused }, transitions);
  assert.deepEqual(state(watcher), state(presenter));
  assert.deepEqual(state(watcher).map(([visibility]) => visibility), ["visible", "hidden"]);
  assert.equal(watcher.frames.length, 0);

  const wrongResource = scene();
  paused.movies[1][1].path = "assets/Test/Other.jta";
  await wrongResource.draw(xml, { ...play, observation: paused }, transitions);
  assert.deepEqual(state(wrongResource).map(([visibility]) => visibility), ["visible", "visible"]);

  const stalled = scene();
  stalled.mount.ownerDocument.defaultView.performance.timeOrigin = epoch;
  let changes = 0;
  await stalled.draw(xml, { ...play, onObservationChange() { changes++; } });
  stalled.time(100);
  assert.equal(changes, 0);
  stalled.time(650);
  assert.ok(previewObservation(stalled.mount).movies.every(([, value]) => value.at === epoch + 650));
  assert.equal(changes, 2);
  stalled.time(950);
  assert.equal(changes, 2, "consecutive stalls coalesce");
  stalled.time(1650);
  assert.ok(previewObservation(stalled.mount).movies.every(([, value]) => value.at === epoch + 1650));
  assert.equal(changes, 4);

  const redrawn = scene();
  let now = 0;
  redrawn.mount.ownerDocument.defaultView.performance.now = () => now;
  await redrawn.draw(xml, play);
  now = 60;
  await redrawn.draw(xml, play);
  now = 100;
  for (const callback of redrawn.frames.splice(0)) callback();
  assert.deepEqual(state(redrawn), [["visible", 10], ["visible", 5]], "a redraw preserves the gap since the last movie tick");
});

test("Graph None keeps emitted zero-alpha fragments and sums overlapping native polygon strokes", async () => {
  const view = skeletonPreview({ playing: true, plusLighter: true });
  const xml = `<graph id="sharp" type="rect" size="12,30" lineSize="8" lineColor="#00402120" fillColor="#00305070" alpha="0" blend="none"/>
    <graph id="round" type="rect" xy="26,0" size="16,20" corner="4" lineSize="0" fillColor="#00305070" alpha="0" blend="none"/>
    <graph id="poly" type="polygon" xy="50,0" size="30,20" points="1,3,26,3,20,17,5,12" lineSize="3"
      lineColor="#00402120" fillColor="#00305070" blend="none"/>
    <graph id="noFill" type="rect" xy="90,0" size="12,16" lineSize="0" fillColor="#00334455" blend="none"/>
    <graph id="zeroRadius" type="rect" xy="110,0" size="12,16" corner="0" lineSize="0" fillColor="#00334455" blend="none"/>`;
  assert.deepEqual((await view.draw(xml)).diagnostics, []);
  const nodes = [...descendants(view.mount)];
  const input = nodes.find(node => node.hasAttribute("data-fairy-blend-input"));
  const shapes = [...descendants(input)].filter(node => node.getAttribute("data-fairy-blend") === "none");
  assert.deepEqual(shapes.map(node => node.getAttribute("opacity")), ["1", "1", "1", "1", "1"]);
  const raw = nodes.filter(node => node.hasAttribute("data-fairy-blend-fragments"));
  assert.deepEqual(raw.map(node => node.childElementCount), [4, 13]);
  assert.ok(raw.every(node => node.style.isolation === "isolate" &&
    node.children.every(part => part.style.mixBlendMode === "plus-lighter" && part.getAttribute("shape-rendering") === "crispEdges")));
  assert.deepEqual(raw[0].children.map(node => node.getAttribute("fill")), Array(4).fill("rgba(64,33,32,1)"));
  assert.equal(raw[1].children[0].getAttribute("d"), "M1 3L26 3L20 17ZM1 3L20 17L5 12Z");
  assert.equal(raw[1].children[1].getAttribute("d"), "M1 4.5L1 1.5L26 1.5L26 4.5Z");
  assert.ok(nodes.some(node => node.tag === "path" && !input.contains(node) && node.getAttribute("fill") === "rgba(48,80,112,1)"));
  assert.ok(nodes.some(node => node.tag === "rect" && !input.contains(node) && node.getAttribute("fill") === "none"));
  assert.ok(nodes.some(node => node.tag === "path" && !input.contains(node) && node.getAttribute("fill") === "rgba(51,68,85,1)"));
});

test("Graph Normal Blur fallback packs inherited opacity into each fill and stroke", async () => {
  const graph = `<graph id="sample" type="rect" size="20,20" lineSize="2" lineColor="#40305070"
    fillColor="#80604020" alpha=".75" blend="normal" filter="blur"/>`;
  const component = skeletonAsset("component", "graphOwner", "GraphOwner.xml", { root: parseXml(`
    <component size="30,30"><displayList>${graph}</displayList></component>`) });
  const { draw, mount } = skeletonPreview({ playing: true, components: [component] });
  assert.deepEqual((await draw('<component id="owner" src="graphOwner" alpha=".5"/>')).diagnostics, []);

  const nodes = [...descendants(mount)];
  assert.ok(!nodes.some(node => node.hasAttribute("data-fairy-blur")));
  const fill = nodes.find(node => node.tag === "rect" && node.getAttribute("fill") === `rgba(96,64,32,${48 / 255})`);
  assert.ok(fill);
  const stroke = fill.parentNode.children.filter(node => node.tag === "path");
  assert.equal(stroke.length, 4);
  assert.ok(stroke.every(node => node.getAttribute("fill") === `rgba(48,80,112,${24 / 255})`));
  assert.equal(fill.parentNode.parentNode.getAttribute("opacity"), "1");
});

test("Graph None ColorFilter captures separately accumulated RGB and alpha and mirrors live fades", async () => {
  const transform = screenMatrix(1, 0, 0, 1, 0, 0);
  let observeStage;
  const { draw, mount } = skeletonPreview({ playing: true, plusLighter: true, screenMatrix: () => transform,
    observe: (node, callback) => { if (node.tag === "svg") observeStage = callback; } });
  await draw(`<graph id="sample" type="rect" size="12,30" lineSize="8" lineColor="#99402120" alpha=".5"
    blend="none" filter="color" filterData="0,0,0,0"/>`);
  const nodes = [...descendants(mount)];
  const graph = nodes.find(node => node.getAttribute("data-fairy-blend") === "normal");
  assert.ok(graph.children.some(node => node.getAttribute("pointer-events") === "fill"));
  assert.equal(graph.hasAttribute("data-fairy-rect-exempt"), false);
  const painter = nodes.find(node => node.hasAttribute("data-fairy-graph-filter-capture"));
  assert.ok(painter.getAttribute("filter"));
  const mask = nodes.find(node => node.id === painter.getAttribute("mask").slice(5, -1));
  assert.deepEqual(measures(mask), [12, 30]);
  const sourcePaint = [...descendants(mask)].filter(node => node.getAttribute("fill") === `rgba(255,255,255,${76 / 255})`);
  assert.equal(sourcePaint.length, 4);
  const wrappers = sourcePaint.map(node => node.parentNode);
  assert.ok(wrappers.every(node => node.parentNode.style.mixBlendMode === "plus-lighter"));
  assert.equal([...descendants(painter)].filter(node => node.getAttribute("fill") === "rgba(64,33,32,1)").length, 4);
  const output = nodes.find(node => node.getAttribute("href") === "#" + painter.id).parentNode;
  graph.setAttribute("mask", "url(#active-fade)");
  observeStage([{ type: "attributes", target: graph, attributeName: "mask" }]);
  assert.ok([...wrappers, output].every(node => node.getAttribute("mask") === "url(#active-fade)"));
  graph.removeAttribute("mask");
  observeStage([{ type: "attributes", target: graph, attributeName: "mask" }]);
  assert.ok([...wrappers, output].every(node => !node.hasAttribute("mask")));
});

test("Graph None ColorFilter retains native cleared-stencil eligibility inside nested masks", async () => {
  const stencil = '<graph id="stencil" type="rect" size="7,12" lineSize="0"/>';
  const filtered = '<graph id="filtered" type="rect" size="20,12" blend="none" filter="color" filterData=".2,0,0,0"/>';
  for (const [stack, visible] of [["", true], ["N", false], ["R", true], ["RR", true], ["NR", false], ["RRR", false]]) {
    const components = [];
    let content = filtered;
    for (const [index, kind] of [...stack].entries()) {
      const id = "mask" + index;
      components.push(skeletonAsset("component", id, id + ".xml", { root: parseXml(`<component size="40,40" mask="stencil"
        reversedMask="${kind === "R"}"><displayList>${stencil}${content}</displayList></component>`) }));
      content = `<component id="${id}" src="${id}"/>`;
    }
    const { draw, mount } = skeletonPreview({ playing: true, components });
    await draw(content);
    const nodes = [...descendants(mount)];
    assert.ok(nodes.some(node => node.getAttribute("data-fairy-blend") === "normal"), stack);
    assert.equal(nodes.some(node => node.hasAttribute("data-fairy-graph-filter-capture")), visible, stack);
  }
});

test("a filtered component combines its child's filtered paint with siblings before applying the owner filter", async () => {
  const shell = skeletonAsset("component", "shell", "Shell.xml", { root: parseXml(`<component size="40,30"><displayList>
    <graph id="back" type="rect" fillColor="#ff8855" size="40,30" alpha=".5"/>
    <graph id="ink" type="rect" size="20,20" blend="none" filter="color" filterData="0,0,0,0" lineSize="0"/>
    </displayList></component>`) });
  const { draw, mount } = skeletonPreview({ playing: true, components: [shell] });
  await draw('<component id="case" src="shell" filter="color" filterData=".4,0,0,0"/>');
  const nodes = [...descendants(mount)];
  const original = nodes.find(node => node.hasAttribute("data-fairy-blend-input"));
  const ownerFilter = [...descendants(original)].find(node => node.hasAttribute("filter")).getAttribute("filter");
  const projected = nodes.filter(node => node.getAttribute("filter") === ownerFilter && !original.contains(node));
  assert.equal(projected.length, 1);
  const localCapture = projected[0].firstElementChild;
  const crop = nodes.find(node => node.id === localCapture.getAttribute("clip-path").slice(5, -1));
  assert.deepEqual(measures(crop.firstElementChild), [40, 30]);
  assert.ok([...descendants(localCapture)].some(node => node.getAttribute("data-fairy-blend-composite") === "normal"));
});

test("RichText captures inline images in order with image alpha before applying ColorFilter", async () => {
  const { draw, mount } = skeletonPreview({ playing: true });
  const image = '&lt;img src=&quot;ui://fixture1paint&quot; width=&quot;8&quot; height=&quot;9&quot;/&gt;';
  await draw(`<richtext id="sample" size="36,24" autoSize="none" filter="color" filterData=".1,0,0,0" text="${image}${image}"/>`);
  const nodes = [...descendants(mount)];
  const painter = nodes.find(node => node.hasAttribute("data-fairy-text-filter-capture"));
  const mask = nodes.find(node => node.id === painter.getAttribute("mask").slice(5, -1));
  const pictures = [...descendants(painter)].filter(node => node.tag === "image");
  assert.equal(pictures.length, 2);
  assert.ok(translate(placement(pictures[0]))[0] < translate(placement(pictures[1]))[0]);
  assert.equal([...descendants(mask)].filter(node => node.getAttribute("data-fairy-blend-composite") === "add").length, 2);

  await draw(`<richtext id="sample" size="36,24" autoSize="none" blend="none" text="${image}"/>`);
  const unfiltered = [...descendants(mount)].find(node => node.hasAttribute("data-fairy-text-filter-capture"));
  assert.equal(unfiltered.hasAttribute("filter"), false);
  assert.ok(unfiltered.hasAttribute("clip-path"));
  assert.equal([...descendants(unfiltered)].filter(node => node.tag === "image").length, 1);
});

test("RichText resolves percentages and native integer fallback for inline image sizes", async () => {
  for (const playing of [false, true]) {
    const odd = skeletonAsset("image", "odd", "odd.png", { pixelSize: [73, 41] });
    const { draw, mount } = skeletonPreview({ playing, editing: !playing, components: [odd] });
    const text = '<img src="ui://fixture1o&#100;d" width="&#51;3%" height="25%"/>' +
      '<img src="ui://fixture1odd" width="12.5" height="0x10"/>' +
      '<img src="ui://fixture1odd" width="0%" height="0"/>';
    const encoded = text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const { elements, diagnostics } = await draw(`<richtext id="sample" autoSize="both" text="${encoded}"/>`);
    assert.deepEqual(diagnostics, []);
    const pictures = [...descendants(mount)].filter((node) => node.tag === "image");
    assert.deepEqual(pictures.map((node) => measures(node)), [[25, 11], [73, 41], [5, 10]]);
    assert.equal(elements[0].bounds.width, 113, "the three native image extents and spacing drive the field width");
  }
});

test("RichText HTML block flow measures like the corresponding explicit line breaks", async () => {
  const html = '<html><head><style>hidden style</style><!-- hidden comment --></head><body>' +
    '<div> Alpha </div>\n<ui><li>Beta</li><li><span>Gamma</span></li></ui>' +
    '<form>hidden form</form><script>hidden script</script>After</body></html>';
  const encode = (text) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\n", "&#xA;");
  for (const playing of [false, true]) {
    const { draw, mount } = skeletonPreview({ playing, editing: !playing });
    async function scene(content) {
      const { elements } = await draw(`<richtext id="caption" size="180,8" autoSize="height" text="${encode(content)}"/>` +
        '<graph id="follower" xy="4,15" size="8,8" type="rect"><relation target="caption" sidePair="top-bottom"/></graph>');
      const glyphs = [...descendants(mount)].filter((node) => node.tag === "tspan" && node.textContent)
        .map((node) => node.textContent).join("");
      return { caption: elements[0].bounds, follower: elements[1].bounds, glyphs };
    }
    const plain = await scene("Alpha\nBeta\nGamma\n\nAfter");
    assert.equal(plain.glyphs, "AlphaBetaGammaAfter");
    assert.deepEqual(await scene(html), plain);
    assert.deepEqual(await scene("One<div>Two</div>\nThree"), await scene("One\nTwo\nThree"));
    assert.equal((await scene("&lt;div&gt;Literal&lt;/div&gt;")).glyphs, "<div>Literal</div>");
  }
});

test("an input's capture intersects the world rectangles before projecting onto a rotated source", () => {
  const stage = element("svg"), parent = element("g"), input = element("g");
  parent.setAttribute("transform", "translate(12 10)");
  input.setAttribute("transform", "matrix(0 1 -1 0 20 4)");
  stage.append(parent);
  parent.append(input);
  const inside = { x: 2, y: 2, width: 16, height: 6 };
  const viewport = { x: 0, y: 0, width: 17, height: 13 };
  assert.deepEqual(paintingClipPoints(input, stage, [[input, inside], [parent, viewport]]),
    [[2, 8], [2, 3], [9, 3], [9, 8]]);
  assert.deepEqual(paintingClipPoints(input, stage, [[input, inside], [parent, { ...viewport, width: 0 }]]), []);
});

test("packed BitmapFont None adds each glyph quad through overlap, space and zero alpha", async () => {
  const font = skeletonAsset("font", "packed", "Packed.fnt");
  const bitmap = `info face="Packed" size=16
common lineHeight=16
page id=0 file="Packed.png"
char id=65 x=0 y=0 width=8 height=10 xadvance=7 chnl=4
char id=66 x=8 y=0 width=5 height=12 xoffset=-1 yoffset=1 xadvance=6 chnl=8`;
  for (const plusLighter of [true, false]) {
    const { draw, mount } = skeletonPreview({ playing: true, components: [font], bitmaps: new Map([[font.path, bitmap]]), plusLighter });
    await draw('<text id="bitmap" size="100,32" font="ui://fixture1packed" text="AA B" color="#004c7733" alpha="0" letterSpacing="-5" blend="none"/>');
    const nodes = [...descendants(mount)];
    const plane = nodes.find(node => node.hasAttribute("data-fairy-blend-input"));
    const artwork = nodes.find(node => node.hasAttribute("data-fairy-blend-fragments"));
    const quads = artwork.children;
    assert.equal(quads.length, 3);
    assert.deepEqual(quads.map(node => measures(node, ["x", "y", "width", "height"])), [[2, 2, 8, 10], [4, 2, 8, 10], [8, 3, 5, 12]]);
    assert.ok(quads.every(node => node.getAttribute("fill") === "rgba(76,119,51,1)"));
    assert.ok([...descendants(plane)].some(node => node.getAttribute("aria-label") === "AA B"));
    const painted = nodes.find(node => node.hasAttribute("data-fairy-blend-layer"));
    assert.equal([...descendants(painted)].filter(node => node.getAttribute("data-fairy-blend-composite") === "none").length,
      plusLighter ? 0 : 3);
  }
});

test("BitmapFont capture samples straight packed red and keeps independent Image coverage", async () => {
  const font = skeletonAsset("font", "sample", "Sample.fnt", { attrs: { texture: "paint" } });
  for (const [channel, sourceMode] of [[8, "text-alpha"], [15, "add"]]) {
    const glyph = `info face="Sample" size=16\ncommon lineHeight=16\nchar id=65 x=0 y=0 width=2 height=1 xadvance=3 chnl=${channel}`;
    const { draw, mount } = skeletonPreview({ playing: true, components: [font], bitmaps: new Map([[font.path, glyph], [texture.path, hiddenRgbPng]]) });
    assert.deepEqual((await draw('<text id="t" size="20,20" font="ui://fixture1sample" text="A" filter="color" filterData=".2,0,0,0"/>')).diagnostics, []);
    let nodes = [...descendants(mount)];
    let painter = nodes.find(node => node.hasAttribute("data-fairy-text-filter-capture"));
    const resolve = (url) => nodes.find(node => node.id === url.slice(5, -1));
    const mask = resolve(painter.getAttribute("mask"));
    assert.ok([...descendants(mask)].some(node => node.getAttribute("data-fairy-blend-composite") === sourceMode));
    const painted = [...descendants(painter)].find(node => node.tag === "image");
    if (channel === 8) {
      const value = resolve(painted.parentNode.getAttribute("filter")).firstElementChild.getAttribute("values");
      assert.deepEqual(value.split(" ").slice(15).map(Number), [1, 0, 0, 0, 0]);
      assert.equal(Buffer.from(painted.getAttribute("href").split(",")[1], "base64")[25], 2);
    } else assert.equal(painted.getAttribute("href"), assetUrl(texture.path));
    await draw('<text id="t" size="20,20" font="ui://fixture1sample" text="A" blend="none" filter="color" filterData=".2,0,0,0"/>');
    nodes = [...descendants(mount)];
    painter = nodes.find(node => node.hasAttribute("data-fairy-text-filter-capture"));
    if (channel === 8) assert.ok([...descendants(painter)].some(node => node.getAttribute("fill") === "rgba(0,0,0,1)"));
    else {
      const straight = [...descendants(painter)].find(node => node.tag === "image");
      assert.equal(Buffer.from(straight.getAttribute("href").split(",")[1], "base64")[25], 2);
    }
  }
});

test("component None blends a size-limited capture of its ordered children once", async () => {
  const child = skeletonAsset("component", "capture", "Capture.xml", { root: parseXml(`
    <component size="40,30" skew="30,0">
      <displayList>
        <graph id="back" type="rect" fillColor="#ff8855" size="40,30" alpha=".5"/>
        <image id="insideAdd" src="paint" size="16,16" xy="30,6" blend="add"/>
      </displayList>
    </component>`) });
  const view = skeletonPreview({ playing: true, components: [child], plusLighter: true });
  await view.draw(`<component id="case" src="capture" xy="18,15" alpha=".4" rotation="25" blend="none"/>`);
  const all = [...descendants(view.mount)];
  const input = all.find(node => node.hasAttribute("data-fairy-blend-input"));
  const owner = [...descendants(input)].find(node => node.getAttribute("data-fairy-blend") === "none");
  const capture = all.find(node => node.hasAttribute("data-fairy-blend-capture"));
  assert.ok(capture && !input.contains(capture));
  assert.match(owner.getAttribute("transform"), /\bmatrix\(/);
  assert.equal(capture.parentNode.getAttribute("transform"), owner.getAttribute("transform"));
  assert.ok(all.some(node => node.style.mixBlendMode === "plus-lighter" && node.contains(capture)));
  const id = capture.getAttribute("clip-path").slice(5, -1);
  assert.deepEqual(measures(all.find(node => node.id === id).firstElementChild), [40, 30]);
  assert.equal([...descendants(capture)].filter(node => node.getAttribute("data-fairy-blend-composite") === "add").length, 1);
  const childGroup = [...descendants(owner)].find(node => node.getAttribute("data-fairy-blend") === "add");
  assert.equal([...descendants(childGroup)].find(node => node.hasAttribute("opacity")).getAttribute("opacity"), "0.4");
});

test("native image blends use the stage backdrop through nested transforms and keep the original hit plane", async () => {
  const child = skeletonAsset("component", "blendChild", "BlendChild.xml", { root: parseXml(`
    <component size="48,38" overflow="hidden">
      <displayList><image id="frame" xy="4,5" size="40,36" src="paint" alpha=".3" blend="multiply"/></displayList>
    </component>`),
  });
  const view = skeletonPreview({ playing: true, components: [child] });
  const backdrop = '<graph id="backdrop" type="rect" size="200,200" fillColor="#194872" alpha=".4"/>';
  const result = await view.draw(`${backdrop}
    <component id="card" xy="26,21" scale="-1,1" rotation="18" src="blendChild"/>
    <loader id="glow" xy="70,60" size="28,28" url="ui://fixture1paint" blend="add"/>
    <image id="shine" xy="84,65" size="24,24" src="paint" blend="screen"/>`);
  assert.deepEqual(result.diagnostics, []);
  const stage = view.mount.firstElementChild;
  const paint = stage.children.find(node => node.hasAttribute("data-fairy-blend-layer"));
  const input = stage.children.find(node => node.hasAttribute("data-fairy-blend-input"));
  const original = [...descendants(input)];
  const painted = [...descendants(paint)];
  assert.equal(paint.getAttribute("pointer-events"), "none");
  assert.deepEqual(original.filter(node => node.hasAttribute("data-fairy-blend"))
    .map(node => node.getAttribute("data-fairy-blend")), ["multiply", "add", "screen"]);
  assert.deepEqual(original.filter(node => node.hasAttribute("data-fairy-blend")).map(node => node.style.mixBlendMode),
    [undefined, undefined, undefined]);
  assert.deepEqual(painted.filter(node => node.hasAttribute("data-fairy-blend-composite"))
    .map(node => node.getAttribute("data-fairy-blend-composite")), ["screen", "add", "multiply"]);
  const parent = original.find(node => node.getAttribute("transform") === "translate(26 21) rotate(18) scale(-1 1) translate(0 0)");
  assert.ok(parent);
  assert.ok(painted.some(node => node.getAttribute("transform") === parent.getAttribute("transform")));
  const viewport = original.find(node => node.hasAttribute("clip-path"));
  assert.ok(viewport && painted.some(node => node.getAttribute("clip-path") === viewport.getAttribute("clip-path")));
  const multiply = painted.find(node => node.getAttribute("data-fairy-blend-composite") === "multiply");
  const target = multiply.firstElementChild.firstElementChild;
  const references = [...descendants(target)].filter(node => node.tag === "use");
  assert.ok(references.some(node => {
    const source = original.find(element => `#${element.id}` === node.getAttribute("href"));
    return source && [...descendants(source)].some(element => element.getAttribute("fill") === "rgba(25,72,114,1)");
  }));
  await view.draw(backdrop);
  assert.equal(view.mount.firstElementChild.children.some(node => node.hasAttribute("data-fairy-blend-layer")), false);
});

test("Linear preview decodes artwork before blending and encodes only the composited paint plane", async () => {
  const view = skeletonPreview({ playing: true });
  const artwork = `
    <image id="tinted" src="paint" size="24,24" color="#8096c0e6" alpha=".627"/>
    <image id="multiply" src="paint" xy="2,3" size="24,24" blend="multiply"/>
    <image id="screen" src="paint" xy="4,5" size="24,24" blend="screen"/>
    <image id="add" src="paint" xy="6,7" size="24,24" blend="add"/>
    <graph id="hot" type="polygon" xy="5,8" size="18,12" points="0,0,18,0,0,12" visible="false"/>`;
  const stage = () => view.mount.firstElementChild;
  const find = (name) => [...descendants(stage())].find(node => node.hasAttribute(name));
  const filterFor = (node) => {
    const id = node.getAttribute("filter")?.match(/^url\(#(.+)\)$/)?.[1];
    return id && [...descendants(stage())].find(element => element.id === id);
  };
  const cssRGB = (paint) => paint.getAttribute("fill").slice(5, -1).split(",").map(Number);
  const readTransfer = (node) => {
    assert.equal(node.tag, "feComponentTransfer");
    assert.deepEqual(node.children.map(channel => channel.tag), ["feFuncR", "feFuncG", "feFuncB"]);
    const tables = node.children.map(channel => channel.getAttribute("tableValues"));
    assert.deepEqual(tables, Array(3).fill(tables[0]));
    return tables[0].split(" ").map(Number);
  };
  const midpoint = (table) => table[Math.floor(table.length / 2)];
  assert.ok(Math.abs(toLinearColor(.5) - .21404114048223255) < 1e-8);

  await view.draw(artwork, { colorSpace: "linear" }, "", 'hitTest="hot"');
  const layer = find("data-fairy-blend-layer");
  const input = find("data-fairy-blend-input");
  const hitPlane = find("data-fairy-hit-test");
  assert.equal(layer.getAttribute("pointer-events"), "none");
  assert.equal(input.getAttribute("filter"), null);
  assert.ok(input.contains(hitPlane) && hitPlane.hasAttribute("clip-path"));
  assert.equal(hitPlane.getAttribute("filter"), null);
  assert.ok([...descendants(input)].some(node => node.getAttribute("data-fairy-blend") === "multiply"));
  const paint = layer.firstElementChild;
  const colors = [find("data-fairy-camera-background"), find("data-fairy-canvas-background")];
  assert.ok(paint.contains(colors[0]) && paint.contains(colors[1]));
  assert.deepEqual(colors.map(cssRGB), [.4, .6].map(channel => [...Array(3).fill(255 * toLinearColor(channel)), 1]));

  const painted = [...descendants(paint)];
  assert.deepEqual(painted.filter(node => node.style.mixBlendMode).map(node => node.style.mixBlendMode), ["multiply", "screen"]);
  assert.deepEqual(painted.filter(node => node.hasAttribute("data-fairy-blend-composite"))
    .map(node => node.getAttribute("data-fairy-blend-composite")), ["add"]);
  const final = filterFor(paint);
  assert.equal(final.getAttribute("color-interpolation-filters"), "sRGB");
  assert.equal(final.childElementCount, 1);
  const screen = readTransfer(final.firstElementChild);
  assert.equal(screen.length, 256);
  assert.deepEqual([screen[0], screen[255]], [0, 1]);
  for (const [inputByte, value] of screen.entries()) {
    const expected = Math.round(toScreenColor(inputByte / 255) * 255);
    const byte = Math.fround(value) * 255;
    assert.deepEqual([Math.floor(byte), Math.round(byte)], [expected, expected], `linear byte ${inputByte}`);
  }
  const transfers = [...descendants(stage())].filter(node => node.tag === "feComponentTransfer");
  assert.deepEqual(transfers.filter(node => midpoint(readTransfer(node)) > .5), [final.firstElementChild]);

  const original = [...descendants(input)];
  const tintedImage = original.find(node => filterFor(node)?.children.some(filter => filter.tag === "feColorMatrix") &&
    [...descendants(node)].some(child => child.tag === "image"));
  assert.ok(tintedImage);
  assert.ok(painted.some(node => node.tag === "use" &&
    original.some(source => node.getAttribute("href") === `#${source.id}` && source.contains(tintedImage))));
  const tint = filterFor(tintedImage);
  assert.deepEqual(tint.children.map(node => node.tag), ["feComponentTransfer", "feColorMatrix"]);
  const decode = readTransfer(tint.firstElementChild);
  assert.equal(decode.length, 257);
  assert.ok(Math.abs(midpoint(decode) - toLinearColor(.5)) < 1e-8);
  const matrix = tint.children[1].getAttribute("values").split(" ").map(Number);
  assert.ok(Math.abs(matrix[0] - toLinearVertexColor(150 / 255)) < 1e-8);
  assert.equal(matrix[18], 80 / 255);

  await view.draw(artwork, { colorSpace: "linear" }, "", 'bgColorEnabled="true" bgColor="#204060"');
  assert.deepEqual(cssRGB(find("data-fairy-canvas-background")), [32, 64, 96].map(channel => 255 * toLinearColor(channel / 255)).concat(1));

  await view.draw(artwork, { colorSpace: "gamma" });
  assert.equal(find("data-fairy-camera-background"), undefined);
  assert.equal(find("data-fairy-canvas-background"), undefined);
  assert.equal([...descendants(stage())].some(node => node.tag === "feComponentTransfer"), false);
  assert.equal([...descendants(find("data-fairy-blend-input"))].some(node => node.getAttribute("data-fairy-blend") === "multiply"), true);
});

test("Linear Screen and Multiply resize straight PNG colors and original alpha independently", async () => {
  const { mount, draw, requests } = skeletonPreview({ playing: true, bitmaps: new Map([[texture.path, hiddenRgbPng]]) });
  const document = mount.ownerDocument;
  const encoded = "data:image/png;base64,AAAA";
  const source = [0, 128, 255, 255, 64, 192, 32, 255];
  let copied;
  document.createElement = (tag) => tag === "img" ? { naturalWidth: 2, naturalHeight: 1, async decode() {} } : {
    getContext(_kind, options) {
      if (!options) return null;
      assert.equal(options.alpha, false);
      return {
        drawImage(image) { assert.equal(Buffer.from(image.src.split(",")[1], "base64")[25], 2); },
        getImageData: () => ({ data: new Uint8ClampedArray(source) }),
        putImageData(pixels) { copied = Array.from(pixels.data); },
      };
    },
    toDataURL: () => encoded,
  };
  const xml = '<image id="frame" src="paint" size="24,12" flip="hz" blend="screen"/>' +
    '<loader id="edge" url="ui://fixture1paint" size="24,24" fill="scale" blend="multiply"/>';
  await draw(xml, { colorSpace: "linear" });
  assert.deepEqual(requests, [texture.path], "both blends share one decoded texture");
  assert.deepEqual(copied, source.map((value, index) => index % 4 === 3 ? value : Math.round(255 * toLinearColor(value / 255))));
  const nodes = [...descendants(mount)];
  const images = nodes.filter(node => node.tag === "image" && node.getAttribute("href") === encoded);
  assert.equal(images.length, 2);
  for (const image of images) {
    const id = image.parentNode.getAttribute("mask").slice(5, -1);
    const mask = nodes.find(node => node.id === id);
    const alpha = [...descendants(mask)].find(node => node.tag === "image");
    assert.equal(mask.getAttribute("mask-type"), "alpha");
    assert.equal(alpha.getAttribute("href"), assetUrl(texture.path));
    assert.deepEqual(measures(alpha), measures(image));
    assert.equal(alpha.getAttribute("transform"), image.getAttribute("transform"));
  }
  await draw(xml, { colorSpace: "gamma" });
  assert.ok(![...descendants(mount)].some(node => node.getAttribute("href") === encoded));
});

test("native image blends retain ancestor movement and recompile after the visible layer is replaced", async () => {
  const child = skeletonAsset("component", "movingBlend", "MovingBlend.xml", { root: parseXml(`
    <component size="32,26"><displayList><image id="ink" size="30,24" src="paint" blend="multiply"/></displayList></component>`),
  });
  const frames = new Map();
  const matrix = screenMatrix(1, 0, 0, 1, 0, 0);
  const view = skeletonPreview({ playing: true, components: [child], screenMatrix: () => matrix,
    observe: (target, callback) => frames.set(target, callback) });
  await view.draw('<component id="panel" xy="26,21" src="movingBlend"/>');
  const stage = view.mount.firstElementChild;
  const mutations = frames.get(stage);
  const find = (attr) => [...descendants(stage)].find(node => node.hasAttribute(attr));
  const overlay = find("data-fairy-blend-layer");
  const source = find("data-fairy-blend");
  const ancestor = [...descendants(find("data-fairy-blend-input"))]
    .find(node => node.contains(source) && node.getAttribute("transform")?.startsWith("translate(26 21)"));
  const transform = "translate(62 33) rotate(9) scale(1 1) translate(0 0)";
  ancestor.setAttribute("transform", transform);
  mutations([{ type: "attributes", target: ancestor, attributeName: "transform" }]);
  assert.ok([...descendants(overlay)].some(node => node.getAttribute("transform") === transform));
  const parent = source.parentNode;
  source.remove();
  mutations([{ type: "childList", target: parent, addedNodes: [], removedNodes: [source] }]);
  assert.equal(find("data-fairy-blend-composite"), undefined);
  assert.ok(stage.contains(ancestor));
});

test("Loader3D keeps the normal shader clips, native hit rectangles and paint order in hidden and scrolling instances", async () => {
  const outline = '<graph id="rect" type="rect" xy="0,0" size="130,150" fillColor="#121314"/>';
  const tint = '<loader3D id="spine" xy="14,65" size="20,20" url="ui://fixture1spn"/>';
  const image = '<loader3D id="flat" xy="14,70" size="20,20" url="ui://fixture1flat"/>';
  const realDragon = '<loader3D id="dragon" xy="14,75" size="20,20" url="ui://fixture1drg"/>';
  const mask = '<graph id="stencil" xy="0,0" size="100,110" type="rect" fillColor="#ffffff"/>';
  for (const overflow of ["hidden", "scroll"]) {
    const fixture = skeletonAsset("component", "owner", "Owner.xml", { root: parseXml(`
      <component size="70,60" overflow="${overflow}" margin="4,3,5,2" mask="stencil" touchable="true">
        <displayList>${outline}${tint}${image}${realDragon}${mask}</displayList>
      </component>`),
    });
    const view = skeletonPreview({ playing: true, components: [fixture] });
    assert.deepEqual((await view.draw('<component id="owner" xy="20,20" src="owner" size="70,60"/>')).diagnostics, []);
    const all = [...descendants(view.mount)];
    const actors = all.filter((node) => node.hasAttribute("data-fairy-skeleton"));
    const hasAncestor = (node, attribute) => {
      for (let parent = node.parentNode; parent; parent = parent.parentNode) if (parent.hasAttribute(attribute)) return true;
      return false;
    };
    assert.deepEqual(actors.map((node) => node.hasAttribute("data-fairy-rect-exempt")), [true, false, false]);
    assert.deepEqual(actors.map((node) => hasAncestor(node, "data-fairy-viewport-branch")), [false, true, true]);
    assert.ok(actors.every((node) => hasAncestor(node, "mask")));
    assert.equal(actors[0].getAttribute("pointer-events"), "none");
    const hit = [...descendants(actors[0].parentNode)].find((node) => node.tag === "rect" && node.getAttribute("pointer-events") === "all");
    assert.equal(hit.getAttribute("pointer-events"), "all");
    assert.ok(hasAncestor(hit, "data-fairy-viewport-branch"));
    const clips = all.filter((node) => node.getAttribute("data-fairy-viewport-branch") === "");
    assert.ok(clips.length >= 4);
  }
});

function screenMatrix(a, b, c, d, e, f) {
  return { a, b, c, d, e, f,
    inverse() {
      const det = a * d - b * c;
      return screenMatrix(d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det);
    },
    multiply(m) { return screenMatrix(a * m.a + c * m.b, b * m.a + d * m.b, a * m.c + c * m.d,
      b * m.c + d * m.d, a * m.e + c * m.f + e, b * m.e + d * m.f + f); },
  };
}

function separatedViewport(mount) {
  const nodes = [...descendants(mount)];
  const input = nodes.find((node) => node.hasAttribute("data-fairy-input-plane"));
  assert.ok(input);
  const artwork = input.parentNode.children.find((child) => child.tag === "use");
  assert.ok(artwork);
  assert.equal(input.parentNode.getAttribute("clip-path"), null);
  const rect = (node) => nodes.find((candidate) => candidate.id === node.getAttribute("clip-path").slice(5, -1)).children[0];
  return { painted: rect(artwork), hit: rect(input) };
}

test("rotated FairyGUI/Image overflow projects the paint rectangle and keeps a local hit rectangle", async () => {
  const cosine = Math.SQRT1_2;
  const frame = screenMatrix(1, 0, 0, 1, 0, 0);
  const rotated = screenMatrix(cosine, cosine, -cosine, cosine, 45, 45);
  const owner = skeletonAsset("component", "rotated", "Rotated.xml", { root: parseXml(`<component size="40,30" overflow="hidden">
    <displayList><loader3D id="flat" size="20,20" url="ui://fixture1flat"/></displayList></component>`) });
  const { mount, draw, time } = skeletonPreview({ playing: true, components: [owner], screenMatrix(node) {
    return node.tag === "svg" ? frame : rotated;
  } });
  assert.deepEqual((await draw('<component id="rotated" xy="45,45" rotation="45" src="rotated"/>')).diagnostics, []);
  time(0);
  const { painted, hit } = separatedViewport(mount);
  assert.equal(painted.getAttribute("x"), "24");
  assert.equal(painted.getAttribute("width"), "49");
  assert.deepEqual([hit.getAttribute("x"), hit.getAttribute("y"), hit.getAttribute("width"), hit.getAttribute("height")], ["0", "0", "40", "30"]);
  assert.match(painted.getAttribute("transform"), /^matrix\(/);
  assert.equal(hit.getAttribute("transform"), null);
});

test("a pixel-snapped viewport keeps the full fractional edge in its hit area", async () => {
  const frame = screenMatrix(.5, 0, 0, .5, .25, .25);
  const owner = skeletonAsset("component", "fractional", "Fractional.xml", { root: parseXml(`<component size="100,60" overflow="hidden">
    <displayList><graph id="box" size="100,60" type="rect"/></displayList></component>`) });
  const { mount, draw, time } = skeletonPreview({ playing: true, components: [owner], screenMatrix: () => frame });
  await draw('<component id="fractional" src="fractional"/>');
  time(0);
  const { painted, hit } = separatedViewport(mount);
  assert.deepEqual(measures(painted, ["x", "y", "width", "height"]), [1.5, 1.5, 98, 58]);
  assert.deepEqual(measures(hit, ["x", "y", "width", "height"]), [0, 0, 100, 60]);
});

test("a default Spine shader in a refresh header bypasses its outer scroll paint rectangle", async () => {
  const header = skeletonAsset("component", "head", "Header.xml", { root: parseXml(`<component size="100,50"><displayList>
    <graph id="shape" xy="0,-10" size="220,60" type="rect" fillColor="#123456"/>
    <loader3D id="rig" xy="0,-10" size="20,20" url="ui://fixture1spn" playing="false"/>
  </displayList></component>`) });
  const { mount, draw } = skeletonPreview({ playing: true, components: [header] });
  await draw('<graph id="body" size="40,40" type="rect"/>', { observation: { scroll: [["root:component", [0, -20]]] } },
    "", 'overflow="scroll" margin="5,5,5,5" ptrRes="ui://fixture1head," scrollBar="hidden"');
  const nodes = [...descendants(mount)];
  const viewport = nodes.find((node) => node.getAttribute("data-fairy-scroll-gesture") === "root:component");
  const refresh = nodes.find((node) => node.getAttribute("data-fairy-scroll-refresh") === "header");
  const inside = [...descendants(refresh)];
  const rig = inside.find((node) => node.hasAttribute("data-fairy-skeleton"));
  assert.ok(viewport.contains(rig));
  assert.equal(viewport.getAttribute("clip-path"), null);
  assert.equal(refresh.firstElementChild.getAttribute("overflow"), "visible");
  assert.ok(inside.some((node) => node.hasAttribute("data-fairy-viewport-branch")));
  const input = nodes.find(node => node.hasAttribute("data-fairy-viewport-input") && node.contains(rig));
  assert.ok(input.hasAttribute("clip-path"));
  const painted = input.parentNode.children.find(node => node.tag === "use");
  assert.equal(painted.getAttribute("clip-path"), null);
  const source = nodes.find(node => node.id && `#${node.id}` === painted.getAttribute("href"));
  assert.ok(source.contains(rig));
  for (let parent = rig.parentNode; parent !== input; parent = parent.parentNode) {
    assert.equal(parent.getAttribute("clip-path"), null);
  }
});

test("nested viewport clips reconcile without multiplying wrappers and follow parent transforms", () => {
  const stage = element("g"), content = element("g"), inner = element("g"), view = element("g");
  const normal = element("g"), skeleton = element("g"), defs = element("defs");
  stage.append(content);
  content.append(inner);
  inner.append(view);
  view.append(normal, skeleton);
  view.setAttribute("transform", "translate(10 20)");
  const rect = element("rect");
  rect.setAttribute("width", 50); rect.setAttribute("height", 60);
  let serial = 0;
  const inputs = { create(tag, attrs = {}) {
    const node = element(tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }, appendDefinition: (path) => defs.append(path), nextId: () => "test-" + ++serial,
  copies: new WeakMap(), exempt: new WeakSet([skeleton]), wrapped: new WeakMap(), rectangle: rect };
  const first = createRectPaintBranches({ ...inputs, viewport: stage, content });
  const second = createRectPaintBranches({ ...inputs, viewport: inner, content: view });
  second.reconcile();
  first.reconcile();
  second.reconcile();
  first.reconcile();
  assert.equal(defs.children.length, 2);
  assert.equal(view.children[1], skeleton);
  assert.equal(normal.parentNode.parentNode.parentNode, view);
  const polygon = defs.children[1].children[0];
  assert.equal(polygon.getAttribute("points"), "-10,-20 40,-20 40,40 -10,40");
  view.setAttribute("transform", "translate(20 30)");
  first.position();
  assert.equal(polygon.getAttribute("points"), "-20,-30 30,-30 30,30 -20,30");
  skeleton.remove();
  assert.equal(second.reconcile(), false);
  assert.equal(first.reconcile(), false);
  assert.deepEqual(view.children, [normal]);
  assert.equal(defs.children.length, 0);
});

test("Spine tint-black maps black and white independently of Loader tint and preserves alpha", () => {
  const matrix = skeletonColorMatrix([.8, 1, .25], [.4, .2, .75], [.5, 1, .8]);
  const input = [0, 1, .5, .25, 1];
  const output = Array.from({ length: 4 }, (_, row) => input.reduce((sum, channel, index) => sum + channel * matrix[row * 5 + index], 0));
  assert.deepEqual(output, [.4, 1, .475, .25]);
  assert.equal(skeletonColorMatrix(undefined, [0, 0, 0]), undefined);
});

test("Loader3D grayed keeps shader color and authored ColorFilters clip the captured paint", async () => {
  const rig = skeletonAsset("component", "rig", "RigChild.xml", { root: parseXml(`
    <component size="50,40"><displayList>
      <loader3D id="rig" xy="5,30" size="20,20" url="ui://fixture1spn"/>
    </displayList></component>`),
  });
  const filteredRig = skeletonAsset("component", "rigFiltered", "RigFiltered.xml", { root: parseXml(`
    <component size="50,40" colorFilter="0,0,0,0"><displayList>
      <loader3D id="rig" xy="5,30" size="20,20" url="ui://fixture1spn"/>
    </displayList></component>`),
  });
  const owner = skeletonAsset("component", "filterOwner", "FilterOwner.xml", { root: parseXml(`
    <component size="50,40" overflow="hidden"><displayList>
      <loader3D id="gray" grayed="true" xy="5,30" size="20,20" url="ui://fixture1spn"/>
      <loader3D id="grayDragon" grayed="true" xy="5,30" size="20,20" url="ui://fixture1drg"/>
      <loader3D id="filtered" grayed="true" filter="color" filterData=".25,0,0,0" xy="5,30" size="20,20" url="ui://fixture1spn"/>
      <loader3D id="neutral" colorFilter="0,0,0,0" xy="5,30" size="20,20" url="ui://fixture1spn"/>
      <component id="instanceFiltered" src="rig" colorFilter="0,0,0,0"/>
      <component id="definitionFiltered" src="rigFiltered"/>
      <component id="plain" src="rig"/>
    </displayList></component>`),
  });
  const view = skeletonPreview({ playing: true, components: [rig, filteredRig, owner] });
  assert.deepEqual((await view.draw('<component id="owner" src="filterOwner"/>')).diagnostics, []);
  const nodes = [...descendants(view.mount)];
  const actors = nodes.filter(node => node.hasAttribute("data-fairy-skeleton"));
  assert.deepEqual(actors.map(node => node.hasAttribute("data-fairy-rect-exempt")), [true, false, false, false, true, true, true]);
  const hasClippedAncestor = (node) => {
    for (let parent = node.parentNode; parent; parent = parent.parentNode) {
      if (parent.hasAttribute("data-fairy-viewport-branch")) return true;
    }
    return false;
  };
  assert.deepEqual(actors.map(hasClippedAncestor), [false, true, true, true, true, true, false]);
  assert.equal(actors[0].hasAttribute("filter"), false);
  assert.equal(actors[1].hasAttribute("filter"), false);
  const values = (actor) => {
    const id = actor.getAttribute("filter").slice(5, -1);
    return nodes.find(node => node.id === id).children[0].getAttribute("values").split(" ").map(Number);
  };
  assert.deepEqual(values(actors[2]).slice(0, 10), [1, 0, 0, 0, .25, 0, 1, 0, 0, .25]);
  assert.deepEqual(values(actors[3]), [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]);
});

test("Loader3D renders native XML names, fit and signed seeks from actual atlas textures", async () => {
  assert.deepEqual(skeletonChoices(dragonSource, "dragonbones"), { animation: ["stand"], skin: ["default"] });
  const { model } = await readSkeletonAsset(dragon, (path) => skeletonFiles.get(path));
  assert.equal(skeletonFrameTime(model, dragon.kind, "stand", -42), 0);
  assert.equal(skeletonFrameTime(model, dragon.kind, "stand", 30), 0.9999989867210388);
  assert.equal(skeletonFrameTime(model, dragon.kind, "stand", 31), 0.03333330154418945);

  const view = skeletonPreview({ playing: true });
  const result = await view.draw(`<loader3D id="dragon" xy="10,20" size="50,30" url="ui://fixture1drg"
    autoSize="true" fill="scale" align="center" animation="stand" skin="default" playing="false" frame="15"/>
    <loader3D id="spine" size="25,31" url="ui://fixture1spn" fill="scale" shrinkOnly="true" align="center" vAlign="middle"
      animation="move" animationName="legacy" playing="false" frame="50"/>`);
  assert.deepEqual(result.diagnostics, []);
  const actors = [...descendants(view.mount)].filter((node) => node.hasAttribute("data-fairy-skeleton"));
  assert.deepEqual(actors.map((node) => node.getAttribute("transform")), ["translate(0 0) scale(1 1)", "translate(8.5 9.5) scale(1 1)"]);
  assert.equal(actors[1].children[0].getAttribute("transform"), "translate(7 2)");
  for (const actor of actors) {
    const images = [...descendants(actor)].filter(({ tag }) => tag === "image");
    assert.equal(images.length, 1);
    assert.equal(images[0].getAttribute("href"), assetUrl(texture.path));
    const x = Number(images[0].getAttribute("transform").slice(7, -1).split(" ")[4]);
    assert.ok(Math.abs(x - (actor === actors[0] ? 15 : 11)) < 1e-6);
  }
  assert.equal(view.frames.length, 0);
});

test("Loader3D shares an authored Spine clipping contour through its inclusive end slot and clears it on a keyframe", async () => {
  const masked = skeletonAsset("spine", "masked", "masked.json", { attrs: spine.attrs, dependencies: spine.dependencies });
  const maskedImage = skeletonAsset("spine", "maskedImage", "maskedImage.json", { attrs: spineImage.attrs, dependencies: spine.dependencies });
  skeletonFiles.set(masked.path, JSON.stringify({ skeleton: { spine: "4.2.22" }, bones: [{ name: "root" }], slots: [
    { name: "mask", bone: "root", attachment: "mask" }, { name: "first", bone: "root", attachment: "box", blend: "multiply" },
    { name: "last", bone: "root", attachment: "box", blend: "additive" }, { name: "outside", bone: "root", attachment: "box", blend: "screen" },
  ], skins: [{ name: "default", attachments: {
    mask: { mask: { type: "clipping", end: "last", vertexCount: 4, vertices: [0, 0, 4, 0, 4, 8, 0, 8] } },
    first: { box: {} }, last: { box: {} }, outside: { box: {} },
  } }], animations: { open: { slots: { mask: { attachment: [{ time: .5, name: null }] } } } } }));
  skeletonFiles.set(maskedImage.path, skeletonFiles.get(masked.path));
  const view = skeletonPreview({ playing: true, components: [masked, maskedImage] });
  const result = await view.draw(`<loader3D id="masked" size="20,20" url="ui://fixture1masked" animation="open"/>
    <loader3D id="maskedImage" size="20,20" url="ui://fixture1maskedImage" animation="open"/>`);
  assert.deepEqual(result.diagnostics, []);
  const nodes = [...descendants(view.mount)];
  const [slots, imageSlots] = nodes.filter(node => node.hasAttribute("data-fairy-skeleton"))
    .map(actor => actor.firstElementChild.children);
  const mask = slots[0].getAttribute("clip-path");
  assert.ok(mask);
  assert.deepEqual(slots.map(slot => slot.getAttribute("clip-path")), [mask, mask, null]);
  assert.deepEqual(slots.map(slot => slot.style.mixBlendMode), ["", "plus-lighter", ""]);
  assert.ok(imageSlots[0].getAttribute("clip-path"));
  assert.deepEqual(imageSlots.slice(1).map(slot => slot.getAttribute("clip-path")), [null]);
  assert.deepEqual(imageSlots.map(slot => slot.style.mixBlendMode), ["", ""]);
  const corners = nodes.find(node => node.id === mask.slice(5, -1)).firstElementChild.getAttribute("points")
    .split(/[ ,]+/).map(value => Number(Number(value).toFixed(6)));
  assert.deepEqual(corners, [0, 0, 4, 0, 4, -8, 0, -8]);
  view.mount.children[0].isConnected = true;
  view.time(500);
  assert.deepEqual(slots.map(slot => slot.getAttribute("clip-path")), [null, null, null]);
  assert.deepEqual(imageSlots.map(slot => slot.getAttribute("clip-path")), [null, null]);
});

test("a collapsed Loader3D pose renders in Play and a later invalid curve leaves its neighbor running", async () => {
  const invalidRig = skeletonAsset("spine", "bad", "bad-curve.json", { attrs: spine.attrs, dependencies: spine.dependencies });
  skeletonFiles.set(invalidRig.path, JSON.stringify({ skeleton: { spine: "4.2.22" },
    bones: [{ name: "root" }, { name: "upper", parent: "root", length: 10, scaleX: 1, scaleY: 0 },
      { name: "lower", parent: "upper", x: 10, length: 10 }, { name: "target", parent: "root", x: 10, y: 15 }],
    slots: [{ name: "box", bone: "lower", attachment: "box" }],
    ik: [{ name: "collapse", bones: ["upper", "lower"], target: "target" }],
    skins: [{ name: "default", attachments: { box: { box: {} } } }],
    animations: { malformed: { bones: { upper: { scale: [
      { x: 1, y: 1, curve: [.2, 1, .7, 1] }, { time: 1, x: 1, y: 0 },
    ] } } } },
  }));
  const view = skeletonPreview({ playing: true, components: [invalidRig] });
  const result = await view.draw('<loader3D id="bad" size="20,20" url="ui://fixture1bad" animation="malformed"/>' +
    '<loader3D id="working" size="20,20" url="ui://fixture1spn" animation="move"/>');
  assert.equal(result.committed, true);
  assert.deepEqual(result.diagnostics, []);
  const [collapsed, working] = [...descendants(view.mount)].filter(node => node.hasAttribute("data-fairy-skeleton"));
  const collapsedImage = [...descendants(collapsed)].find(node => node.tag === "image");
  assert.ok(collapsedImage?.getAttribute("transform")?.slice(7, -1).split(" ").map(Number).every(Number.isFinite));
  const image = [...descendants(working)].find(node => node.tag === "image");
  assert.ok(image);
  const before = image.getAttribute("transform");
  view.mount.children[0].isConnected = true;
  view.time(250);
  assert.deepEqual(result.diagnostics.map(({ code }) => code), ["skeleton-pose"]);
  assert.match(result.diagnostics[0].message, /Incomplete Spine 4.2 channel curve/);
  assert.notEqual(image.getAttribute("transform"), before);
});

test("Loader3D advances across redraws, stops a non-looping clip and wraps a looping clip", async () => {
  for (const loop of [false, true]) {
    const view = skeletonPreview({ playing: true });
    const xml = `<loader3D id="rig" size="50,30" url="ui://fixture1spn" animation="move" loop="${loop}"/>`;
    const x = () => {
      const node = [...descendants(view.mount)].find(({ tag }) => tag === "image");
      return Math.round(Number(node.getAttribute("transform").slice(7, -1).split(" ")[4]) * 1e6) / 1e6;
    };
    await view.draw(xml);
    view.mount.children[0].isConnected = true;
    assert.equal(x(), -4);
    view.time(500);
    assert.equal(x(), 11);
    view.mount.children[0].isConnected = false;
    view.frames.shift()();
    await view.draw(xml);
    view.mount.children[0].isConnected = true;
    assert.equal(x(), 11);
    view.time(1000);
    assert.equal(x(), loop ? -4 : 26);
    assert.equal(view.frames.length, Number(loop));
    assert.deepEqual(view.requests, [spine.path, spineAtlas.path]);
  }
});

test("Team view restores Loader3D poses across clock skew, redraws, pause and clip completion", async () => {
  const epoch = 1_800_000_000_000;
  const fixture = () => skeletonPreview({ playing: true, screenMatrix: () => screenMatrix(1, 0, 0, 1, 0, 0) });
  const presenter = fixture();
  let now = 0;
  let changes = 0;
  Object.assign(presenter.mount.ownerDocument.defaultView.performance, { timeOrigin: epoch, now: () => now });
  const source = {
    playSession: "loader3d",
    onObservationChange() { changes++; },
  };
  const spineXml = '<loader3D id="spine" size="50,30" url="ui://fixture1spn" animation="move" loop="true"/>';
  const dragonXml = '<loader3D id="dragon" size="50,30" url="ui://fixture1drg" animation="stand" loop="false"/>';
  const scene = spineXml + dragonXml;
  const paused = spineXml.replace('/>', ' playing="false" frame="25"/>') + dragonXml;
  const observation = () => JSON.parse(JSON.stringify(previewObservation(presenter.mount)));
  const pose = (view) => [...descendants(view.mount)].filter(({ tag }) => tag === "image")
    .map((image) => Math.round(Number(image.getAttribute("transform").slice(7, -1).split(" ")[4]) * 1e6) / 1e6);
  const tick = (at) => {
    now = at;
    for (const callback of presenter.frames.splice(0)) callback();
  };
  await presenter.draw(scene, source);
  const initial = observation();
  assert.deepEqual(initial.skeletons.map(([, { animation, time, at }]) => [animation, time, at]),
    [["move", 0, epoch], ["stand", 0, epoch]]);
  now = 200;
  await presenter.draw(scene, source);
  tick(500);
  assert.deepEqual(pose(presenter), [11, 15]);
  assert.deepEqual(observation().skeletons, initial.skeletons, "running poses keep stable checkpoints through redraws");
  assert.equal(changes, 0);

  const viewer = fixture();
  viewer.mount.ownerDocument.defaultView.performance.timeOrigin = epoch + 60_375 + 500;
  const skewed = { playSession: source.playSession, movieAge: (at) => epoch + 500 - at };
  await viewer.draw(scene, { ...skewed, observation: initial });
  assert.deepEqual(pose(viewer), pose(presenter));

  const slowViewer = fixture();
  let viewerNow = 0;
  const document = slowViewer.mount.ownerDocument;
  const createElementNS = document.createElementNS;
  document.defaultView.performance.now = () => viewerNow;
  document.createElementNS = (namespace, tag) => {
    if (tag === "image") viewerNow = 80;
    return createElementNS(namespace, tag);
  };
  await slowViewer.draw(spineXml, { ...skewed, observation: initial, movieAge: (at) => epoch + 500 + viewerNow - at });
  viewerNow = 100;
  for (const callback of slowViewer.frames.splice(0)) callback();
  assert.deepEqual(pose(slowViewer), [14], "time spent building the follower mesh contributes to its first tick");

  const oldViewer = fixture();
  await oldViewer.draw(scene, { ...skewed, observation: { ...initial, skeletons: undefined } });
  assert.deepEqual(pose(oldViewer), [-4, 0], "an older payload retains the authored starting pose");
  const wrongSource = structuredClone(initial);
  wrongSource.skeletons[0][1].path = "assets/Test/other.json";
  const replaced = fixture();
  await replaced.draw(scene, { ...skewed, observation: wrongSource });
  assert.deepEqual(pose(replaced), [-4, 15]);

  await presenter.draw(paused, source);
  assert.deepEqual(observation().skeletons.map(([, { time, at }]) => [time, at]),
    [[.25, undefined], [0, epoch]]);
  tick(1000);
  assert.deepEqual(pose(presenter), [3.5, 30]);
  assert.equal(changes, 1, "the non-looping clip publishes its terminal pose once");
  assert.deepEqual(observation().skeletons.map(([, { time, at }]) => [time, at]),
    [[.25, undefined], [1, undefined]]);
  const completed = fixture();
  await completed.draw(paused, { ...skewed, observation: observation() });
  assert.deepEqual(pose(completed), [3.5, 30]);
  assert.equal(completed.frames.length, 0);

  await presenter.draw(scene, source);
  const resumed = observation();
  assert.deepEqual(resumed.skeletons.map(([, { time, at }]) => [time, at]),
    [[.25, epoch + 1000], [1, undefined]]);
  tick(1250);
  const resumedViewer = fixture();
  await resumedViewer.draw(scene, { playSession: source.playSession, observation: resumed, movieAge: (at) => epoch + 1250 - at });
  assert.deepEqual(pose(resumedViewer), [11, 30]);
  assert.deepEqual(pose(resumedViewer), pose(presenter));
});

test("Loader3D timeline seeks use authored poses at the key and hold accumulated poses after a pause", async () => {
  const view = skeletonPreview();
  const xml = `<loader3D id="rig" size="50,30" url="ui://fixture1spn" animation="move" playing="false" frame="50"/>`;
  const transition = `<transition name="seek" frameRate="10">
    <item time="0" type="Animation" target="rig" value="50,s,move,-"/>
    <item time="1" type="Animation" target="rig" value="-,p"/>
    <item time="3" type="Animation" target="rig" value="-,s"/>
    <item time="4" type="Animation" target="rig" value="-,s,,-"/>
    <item time="5" type="Animation" target="rig" value="75,s,move,-"/>
  </transition>`;
  for (const [time, x] of [[0, 11], [.1, 11], [.2, -1], [.3, 2], [.4, 2], [.5, 18.5], [.2, -1], [.4, -1]]) {
    const result = await view.draw(xml, { transition: { name: "seek", time } }, transition);
    assert.deepEqual(result.diagnostics, []);
    const image = [...descendants(view.mount)].find(({ tag }) => tag === "image");
    assert.ok(Math.abs(Number(image.getAttribute("transform").slice(7, -1).split(" ")[4]) - x) < 1e-6);
    assert.equal(view.frames.length, 0);
  }
});

test("Spine timeline caps elapsed time at the clip end before sampling the loop boundary", async () => {
  const view = skeletonPreview();
  const transition = `<transition name="seek" frameRate="10">
    <item time="0" type="Animation" target="rig" value="0,p"/>
    <item time="15" type="Visible" target="rig" value="true"/>
  </transition>`;
  for (const [loop, time, x] of [[true, .9, 23], [true, 1, -4], [true, 1.3, -4], [false, 1.3, 26]]) {
    await view.draw(`<loader3D id="rig" size="50,30" url="ui://fixture1spn" animation="move" loop="${loop}"/>`,
      { transition: { name: "seek", time } }, transition);
    const image = [...descendants(view.mount)].find(({ tag }) => tag === "image");
    assert.ok(Math.abs(Number(image.getAttribute("transform").slice(7, -1).split(" ")[4]) - x) < 1e-6);
  }
});

test("DragonBones Loader3D timeline retains authored frames through elapsed playing intervals", async () => {
  const view = skeletonPreview();
  const xml = '<loader3D id="rig" size="50,30" url="ui://fixture1drg" animation="stand" playing="false" frame="15"/>';
  const transition = `<transition name="seek" frameRate="10">
    <item time="0" type="Animation" target="rig" value="15,p"/>
    <item time="4" type="Animation" target="rig" value="-,s"/>
  </transition>`;
  for (const time of [0, .2, .4, .1]) {
    const result = await view.draw(xml, { transition: { name: "seek", time } }, transition);
    assert.deepEqual(result.diagnostics, []);
    const image = [...descendants(view.mount)].find(({ tag }) => tag === "image");
    assert.ok(Math.abs(Number(image.getAttribute("transform").slice(7, -1).split(" ")[4]) - 15) < 1e-6);
    assert.equal(view.frames.length, 0);
  }
});

test("skeletal atlases resolve only registered textures and deforming quads keep both affine faces", async () => {
  for (const page of ["../rig.png", "other.png"]) {
    await assert.rejects(readSkeletonAsset(spine, (path) => skeletonFiles.get(path).replace("rig.png", page)), /skeleton atlas page/);
  }
  const quad = { vertices: [[1, 2, 0, 0], [5, 2, 4, 0], [5, 6, 4, 4], [1, 6, 0, 4]], triangles: [0, 1, 2, 0, 2, 3] };
  assert.deepEqual([...skeletonPatches(quad)].map(({ matrix }) => matrix), [[1, 0, 0, 1, 1, 2]]);
  quad.vertices[3][0] = 3;
  assert.deepEqual([...skeletonPatches(quad)].map(({ matrix }) => matrix), [[1, 0, 0, 1, 1, 2], [.5, 0, .5, 1, 1, 2]]);
  const pixels = new Uint8ClampedArray([64, 18, 128, 128, 0, 0, 0, 0, 80, 31, 230, 255]);
  unpremultiplyAtlas(pixels);
  assert.deepEqual([...pixels], [128, 36, 255, 128, 0, 0, 0, 0, 80, 31, 230, 255]);
});

test("mesh coverage combines only for disjoint faces with a simple outline", () => {
  const triangles = [0, 1, 2, 0, 2, 3];
  const quad = [[0, 0], [8, 0], [11, 8], [0, 8]];
  assert.equal(canCombineSkeletonPatches({ vertices: quad, triangles }), true);
  assert.equal(canCombineSkeletonPatches({ vertices: quad.map(([x, y]) => [-x, y]), triangles }), true);
  assert.equal(canCombineSkeletonPatches({ vertices: [...quad.slice(0, 3), [3, 1]], triangles }), false);
  assert.equal(canCombineSkeletonPatches({ vertices: quad, triangles: [...triangles, 0, 1, 2] }), false);
  const star = [[0, 0], ...Array.from({ length: 5 }, (_, index) => {
    const angle = index * 4 * Math.PI / 5;
    return [Math.cos(angle), Math.sin(angle)];
  })];
  assert.equal(canCombineSkeletonPatches({ vertices: star, triangles: [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 1] }), false);
});

test("Loader3D combines static mesh coverage without changing slot opacity, tint or blend", async () => {
  const makeMesh = (vertices) => ({ type: "mesh", vertices, uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3] });
  const mesh = skeletonAsset("spine", "coverage", "coverage.json", { attrs: spine.attrs, dependencies: spine.dependencies });
  skeletonFiles.set(mesh.path, JSON.stringify({ skeleton: { spine: "4.2.22" }, bones: [{ name: "root" }], slots: [
    { name: "flat", bone: "root", attachment: "box", color: "80ffff80", blend: "additive" },
    { name: "folded", bone: "root", attachment: "box" },
  ], skins: [{ name: "default", attachments: {
    flat: { box: makeMesh([0, 0, 8, 0, 11, 8, 0, 8]) },
    folded: { box: makeMesh([0, 0, 8, 0, 11, 8, 3, 1]) },
  } }], animations: {
    fold: { attachments: { default: { flat: { box: { deform: [{ time: 0 }, { time: .5, offset: 6, vertices: [3, -7] }] } } } } },
    settle: { bones: { root: { translate: [{ time: 0, x: 0 }, { time: .5, x: 2 }] } } },
    square: { attachments: { default: { flat: { box: { deform: [{ time: 0 }, { time: .5, offset: 4, vertices: [-3, 0] }] } } } } },
  } }));
  const { model } = await readSkeletonAsset(mesh, (path) => skeletonFiles.get(path));
  const outlineFor = (mount, image) => {
    const reference = image.getAttribute("clip-path");
    return [...descendants(mount)].find((node) => "url(#" + node.id + ")" === reference).firstElementChild;
  };
  for (const plusLighter of [false, true]) {
    const view = skeletonPreview({ components: [mesh], plusLighter });
    const rig = '<loader3D id="rig" url="ui://fixture1coverage" size="20,32" animation="fold"';
    const result = await view.draw(rig + ' playing="false"/>');
    assert.deepEqual(result.diagnostics, []);
    const actor = [...descendants(view.mount)].find((node) => node.hasAttribute("data-fairy-skeleton"));
    const [flat, folded] = actor.firstElementChild.children;
    assert.equal(flat.children.length, 2);
    assert.equal(flat.style.mixBlendMode, "plus-lighter");
    assert.equal(Number(flat.getAttribute("opacity")), 128 / 255);
    assert.ok(flat.hasAttribute("filter"));
    assert.equal(flat.style.isolation ?? "", plusLighter ? "isolate" : "");
    assert.deepEqual(flat.children.map(({ style }) => style.mixBlendMode ?? ""), Array(2).fill(plusLighter ? "plus-lighter" : ""));
    assert.equal(folded.children.length, 2);
    assert.equal(folded.style.isolation ?? "", "");
    assert.ok(folded.children.every(({ style }) => !style.mixBlendMode));
    await view.draw(rig + '/>');
    const moving = [...descendants(view.mount)].find((node) => node.hasAttribute("data-fairy-skeleton")).firstElementChild.children[0];
    assert.equal(moving.style.isolation ?? "", "");
    assert.ok(moving.children.every(({ style }) => !style.mixBlendMode));
    const images = moving.children.map(({ firstElementChild }) => firstElementChild);
    const outlines = images.map((image) => outlineFor(view.mount, image));
    let outlineWrites = 0;
    for (const outline of outlines) {
      const set = outline.setAttribute.bind(outline);
      outline.setAttribute = (name, value) => {
        if (name === "points") outlineWrites++;
        return set(name, value);
      };
    }
    const before = images.map((image) => image.getAttribute("transform"));
    view.mount.children[0].isConnected = true;
    view.time(500);
    assert.equal(outlineWrites, 0);
    assert.notDeepEqual(images.map((image) => image.getAttribute("transform")), before);
    const [ending] = model.sample({ animationName: "fold", time: .5 });
    const patches = [...skeletonPatches(ending)];
    for (const [index, image] of images.entries()) {
      const [a, b, c, d, e, f] = image.getAttribute("transform").slice(7, -1).split(" ").map(Number);
      for (const [vertex, point] of outlines[index].getAttribute("points").split(" ").entries()) {
        const [u, v] = point.split(",").map(Number);
        const [x, y] = patches[index].points[vertex];
        assert.ok(Math.abs(a * u + c * v + e - x) < 1e-8);
        assert.ok(Math.abs(b * u + d * v + f - y) < 1e-8);
      }
    }
    assert.equal(moving.style.isolation ?? "", "");
    assert.ok(moving.children.every(({ style }) => !style.mixBlendMode));
    assert.equal(moving.style.mixBlendMode, "plus-lighter");
    await view.draw(rig.replace('animation="fold"', 'animation="settle"') + '/>');
    const settling = [...descendants(view.mount)].find((node) => node.hasAttribute("data-fairy-skeleton")).firstElementChild.children[0];
    assert.ok(settling.children.every(({ style }) => !style.mixBlendMode));
    view.mount.children[0].isConnected = true;
    view.time(1000);
    assert.equal(settling.style.isolation ?? "", plusLighter ? "isolate" : "");

    await view.draw(rig.replace('animation="fold"', 'animation="square"') + '/>');
    const squaring = [...descendants(view.mount)].find((node) => node.hasAttribute("data-fairy-skeleton")).firstElementChild.children[0];
    const first = squaring.firstElementChild;
    const clip = first.firstElementChild.getAttribute("clip-path");
    assert.ok(clip);
    view.mount.children[0].isConnected = true;
    view.time(1500);
    assert.equal(first.firstElementChild.getAttribute("clip-path"), null);
    assert.equal(first.getAttribute("clip-path"), clip);
    assert.equal(squaring.children[1].getAttribute("display"), "none");
  }
});

test("the Editor's missing-size fallback differs from Unity and Loader3D gears honor native tuple lengths", async () => {
  const xml = '<loader3D id="dragon" size="67,74" url="ui://fixture1drg" autoSize="true" playing="false"/>';
  assert.deepEqual((await skeletonPreview().draw(xml)).elements[0].bounds, { x: 0, y: 0, width: 50, height: 30 });
  assert.deepEqual((await skeletonPreview({ playing: true }).draw(xml)).elements[0].bounds, { x: 0, y: 0, width: 67, height: 74 });

  const view = skeletonPreview({ playing: true });
  const controls = '<controller name="pose" pages="p0,Base,p1,Full,p2,Short,p3,Extra"/>';
  const controlled = `<loader3D id="rig" size="50,30" url="ui://fixture1spn" animation="move" playing="false">
    <gearAni controller="pose" pages="p1,p2,p3" values="50,s,move,default|50,s,move|50,s,move,default,legacy" default="25,s"/>
  </loader3D>`;
  for (const [page, expected] of [["p0", 3.5], ["p1", 11], ["p2", -4], ["p3", -4]]) {
    const result = await view.draw(controlled, { pages: { pose: page } }, controls);
    assert.deepEqual(result.diagnostics, []);
    const image = [...descendants(view.mount)].find(({ tag }) => tag === "image");
    const x = Number(image.getAttribute("transform").slice(7, -1).split(" ")[4]);
    assert.ok(Math.abs(x - expected) < 1e-6, `${page}: ${x}`);
  }
});

test("empty Auto Size loaders retain their authored geometry and only Edit Loader3D uses a missing-resource placeholder", async () => {
  for (const playing of [false, true]) {
    for (const tag of ["loader", "loader3D"]) {
      const view = skeletonPreview({ playing });
      const xml = (size, url) => `<${tag} id="sample" xy="57,65" ${size} ${url} autoSize="true"/>`;
      for (const url of ["", 'url="ui://fixture1missing"']) {
        const placeholder = !playing && tag === "loader3D" && url;
        const fixed = await view.draw(xml('size="90,60" pivot="0.5,0.5" anchor="true"', url));
        assert.deepEqual(fixed.elements[0].bounds, placeholder ?
          { x: 32, y: 50, width: 50, height: 30 } : { x: 12, y: 35, width: 90, height: 60 });
        const implicit = await view.draw(xml("", url));
        assert.deepEqual(implicit.elements[0].bounds, placeholder ?
          { x: 57, y: 65, width: 50, height: 30 } : { x: 57, y: 65, width: 0, height: 0 });
      }
    }
  }
});

test("2D Loader Auto Size installs Relations after the XML resource and retains the last size when a controller clears it", async () => {
  const part = { ...skeletonAsset("component", "part", "Content.xml"), root: parseXml(`<component size="73,41"/>`) };
  const controllerView = {};
  const controls = `<controller name="icon" pages="0,Image,1,Part,2,Blank,3,Missing"/>
    <relation target="icon" sidePair="width-width,height-height"/>`;
  const xml = `<loader id="icon" xy="130,110" pivot=".5,.5" anchor="true" size="90,60" autoSize="true" url="ui://fixture1paint">
      <gearIcon controller="icon" pages="1,2,3" values="ui://fixture1part||ui://fixture1missing"/>
    </loader>
    <graph id="follower" xy="175,140" size="20,20" type="rect"><relation target="icon" sidePair="left-right,top-bottom"/></graph>
    <loader id="outside" xy="100,100" pivot=".5,.5" autoSize="true" url="ui://fixture1paint">
      <relation sidePair="right-right,bottom-bottom"/>
    </loader>
    <loader id="fixed" xy="10,10" autoSize="true" url="ui://fixture1paint">
      <relation sidePair="width-width,height-height"/>
    </loader>`;
  for (const playing of [false, true]) {
    const view = skeletonPreview({ playing, components: [part] });
    view.mount.isConnected = true;
    async function check(target, page, [width, height], [x, y], observation) {
      const frame = await target.draw(xml, { controllerView, pages: { icon: page }, observation }, controls);
      const bounds = (id) => frame.elements.find((entry) => entry.id === id).bounds;
      assert.deepEqual(frame.diagnostics.map(({ code }) => code), page === "3" ? ["resource"] : []);
      assert.deepEqual(bounds("icon"), { x: 130 - width / 2, y: 110 - height / 2, width, height });
      assert.deepEqual(bounds("follower"), { x, y, width: 20, height: 20 });
      const [dw, dh] = [width - 16, height - 16];
      assert.deepEqual(bounds("outside"), { x: 92 + dw, y: 92 + dh, width: 16, height: 16 });
      assert.deepEqual(bounds("fixed"), { x: 10, y: 10, width: 16, height: 16 });
      assert.equal(target.mount.children.find(({ tag }) => tag === "svg").getAttribute("viewBox"), `0 0 ${200 + dw} ${200 + dh}`);
    }
    await check(view, "0", [16, 16], [175, 140]);
    await check(view, "1", [73, 41], [203.5, 152.5]);
    await check(view, "2", [73, 41], [203.5, 152.5]);
    const observed = JSON.parse(JSON.stringify(previewObservation(view.mount)));
    assert.deepEqual(observed.loaderSizes?.[0]?.[1]?.[0]?.[1], [73, 41]);
    await check(skeletonPreview({ playing, components: [part] }), "2", [73, 41], [203.5, 152.5], observed);
    await check(view, "0", [16, 16], [175, 140]);
    await check(view, "3", [16, 16], [175, 140]);
  }
});

test("Loader reports the resource used for the painted controller page, including empty pages", async () => {
  const part = { ...skeletonAsset("component", "part", "Content.xml"), root: parseXml(`<component size="73,41"/>`) };
  const view = skeletonPreview({ components: [part] });
  const controller = `<controller name="icon" pages="0,Image,1,Part,2,Blank,3,Missing"/>`;
  const xml = `<loader id="icon" size="100,80" url="ui://fixture1paint">
    <gearIcon controller="icon" pages="1,2,3" default="ui://fixture1paint" values="ui://fixture1part||ui://fixture1missing"/>
  </loader>`;
  for (const [page, resource] of [["0", texture], ["1", part], ["2", null], ["3", null]]) {
    const frame = await view.draw(xml, { pages: { icon: page } }, controller);
    assert.equal(frame.elements[0].resourcePath, resource?.path ?? null);
    assert.equal(frame.elements[0].resourceId, resource?.id ?? null);
  }
});

test("Loader applies Use Resize after Home and only reapplies it on a Loader layout change", async () => {
  const root = parseXml(`<component size="100,80">
    <controller name="width" homePageType="specific" homePage="1" pages="0,Small,1,Home,2,Wide"/>
    <displayList>
      <graph id="driver" type="rect" size="40,20">
        <gearSize controller="width" pages="0,1,2" values="40,20,1,1|60,20,1,1|90,20,1,1"/>
      </graph>
      <graph id="body" type="rect" xy="0,25" size="100,30" lineSize="0" fillColor="#55aaff"><relation sidePair="width-width"/></graph>
    </displayList>
    <relation target="driver" sidePair="width-width%"/>
  </component>`);
  const parts = ["card", "other"].map((id) => ({ ...skeletonAsset("component", id, id + ".xml"), root }));
  const controls = { controllerView: {}, interactions: new Map(), playSession: Symbol() };
  const play = skeletonPreview({ playing: true, components: parts });
  const edit = skeletonPreview({ components: parts });
  edit.mount.isConnected = true;
  const page = controllerKey("root/0:0:0", "width");
  async function check(view, attrs, expected, extra = {}) {
    const result = await view.draw(`<loader id="preview" xy="20,20" fill="scaleFree" ${attrs}/>`, {
      ...controls, onInteraction: view === edit ? undefined : ({ key, value }) => {
        if (value === null) controls.interactions.delete(key);
      }, ...extra,
    });
    const body = [...descendants(view.mount)].find((node) => node.getAttribute("fill") === "rgba(85,170,255,1)");
    assert.deepEqual(result.diagnostics, []);
    assert.equal(Boolean(body), expected !== undefined);
    if (body) assert.ok(Math.abs(measures(body)[0] - expected) < .001, `body width ${measures(body)[0]} instead of ${expected}`);
  }
  const normal = 'url="ui://fixture1card" size="100,80"';
  const enlarged = 'url="ui://fixture1card" size="240,126"';
  const forced = ' useResize="true"';
  await check(edit, normal, 100);
  await check(edit, enlarged + forced, 240);
  await check(edit, enlarged, 100);
  await check(play, normal, 150);
  await check(play, normal + forced, 100);
  controls.interactions.set(page, "2");
  await check(play, normal + forced, 150);
  await check(play, normal + forced, 150, { device: { resolutionX: 1600, resolutionY: 900 } });
  await check(play, normal + forced + ' align="center"', 100);
  await check(play, enlarged + forced, 240);
  await check(play, enlarged, 240);
  const observation = JSON.parse(JSON.stringify(previewObservation(play.mount)));
  await check(skeletonPreview({ playing: true, components: parts }), enlarged, 240, { observation });
  await check(play, enlarged.replace("card", "other"), 150);
  assert.equal(controls.interactions.has(page), false);
  controls.interactions.set(page, "2");
  await check(play, enlarged.replace("card", "other"), 225);
  await check(play, 'size="240,126"', undefined);
  await check(play, enlarged.replace("card", "other"), 150);
});

test("bitmap hit tests sample full 2 by 2 blocks and crop at the component's authored bounds", () => {
  const rgba = new Uint8ClampedArray(7 * 5 * 4).fill(255);
  const alpha = [[0, 10, 11], [255, 11, 0]];
  for (const [y, row] of alpha.entries()) for (const [x, opacity] of row.entries()) {
    rgba[((2 * y + 1) * 7 + 2 * x + 1) * 4 + 3] = opacity;
  }
  const runs = pixelHitRuns(rgba, 7, 5);
  assert.deepEqual(runs, [[4, 0, 2], [0, 2, 4]]);
  assert.equal(pixelHitPath(runs, [-1, 1], [4, 4]), "M3 1H4V3H3ZM0 3H3V4H0Z");
});

test("Play clips a component's input to its native Graph shape while keeping its artwork visible", async () => {
  const root = parseXml(`<component size="100,60" overflow="hidden" hitTest="hot">
    <displayList>
      <graph id="paint" type="rect" xy="0,0" size="100,60" fillColor="#00aa00"/>
      <graph id="hot" type="polygon" xy="25,15" size="18,12" points="0,0,18,0,0,12" visible="false"/>
    </displayList>
  </component>`);
  const ownerDocument = {
    baseURI: origin + "/", location: { origin },
    createElement: () => ({ getContext: () => null }),
    createElementNS: (_uri, tag) => element(tag),
  };
  const component = { path: "assets/Test/Hit.xml", root };
  const mount = Object.assign(element("div"), { ownerDocument });
  const draw = (options) => renderPreview({ mount, component, catalog: { engine: "Unity", resources: [] }, assetUrl, options });
  await draw({});
  assert.equal([...descendants(mount)].some((node) => node.hasAttribute("data-fairy-hit-test")), false);
  const preview = await draw({ onInteraction() {} });
  assert.deepEqual(preview.diagnostics, []);
  const nodes = [...descendants(mount)];
  const plane = nodes.find((node) => node.getAttribute("data-fairy-hit-test") === "hot");
  const clipId = plane.getAttribute("clip-path").slice(5, -1);
  const clip = nodes.find((node) => node.id === clipId);
  assert.equal(clip.children[0].getAttribute("d"), "M0 0L18 0L0 12Z");
  assert.equal(clip.children[0].getAttribute("transform"), "matrix(1 0 0 1 25 15)");
  const copy = plane.parentNode.children[0];
  assert.equal(copy.tag, "use");
  assert.equal(copy.getAttribute("pointer-events"), "none");
  assert.notEqual(copy.getAttribute("clip-path"), plane.getAttribute("clip-path"));
  assert.equal(plane.children[0].children[1].getAttribute("clip-path"), null);
});

test("Play uses the bitmap's published alpha geometry when its component is resized", async () => {
  const width = 7, height = 5;
  const rgba = new Uint8ClampedArray(width * height * 4);
  rgba[(1 * width + 5) * 4 + 3] = 11;
  rgba[(3 * width + 1) * 4 + 3] = 255;
  const resource = { kind: "image", id: "alpha", packageId: "fixture1", packageName: "Test", path: pixelPath("alpha"), name: "alpha.png" };
  const root = parseXml(`<component size="10,8" hitTest="hot"><displayList>
    <image id="hot" src="alpha" xy="1,2" size="8,6" rotation="45" scale="2,2"/>
  </displayList></component>`);
  const ownerDocument = {
    baseURI: origin + "/", location: { origin },
    createElement(tag) {
      if (tag === "img") return { naturalWidth: width, naturalHeight: height, async decode() {} };
      const canvas = { getContext: () => ({ clearRect() {}, drawImage() {}, getImageData: () => ({ data: rgba }) }) };
      return canvas;
    },
    createElementNS: (_uri, tag) => element(tag),
  };
  const mount = Object.assign(element("div"), { ownerDocument });
  const result = await renderPreview({ mount, component: { path: "assets/Test/ImageHit.xml", root },
    catalog: { engine: "Unity", resources: [resource] }, assetUrl, options: { size: [20, 16], onInteraction() {} } });
  assert.deepEqual(result.diagnostics, []);
  const nodes = [...descendants(mount)];
  const plane = nodes.find((node) => node.getAttribute("data-fairy-hit-test") === "hot");
  const path = nodes.find((node) => node.id === plane.getAttribute("clip-path").slice(5, -1)).children[0];
  assert.equal(path.getAttribute("d"), "M5 2H7V4H5ZM1 4H3V6H1Z");
  assert.equal(path.getAttribute("transform"), "matrix(2 0 0 2 0 0)");
});

test("component reference is editor chrome, honors its Test switch, and stays out of child instances", async () => {
  const guide = { kind: "image", id: "odd", packageId: "fixture1", packageName: "Test", path: pixelPath("odd"), name: "odd.png" };
  const child = { kind: "component", id: "child", packageId: "fixture1", packageName: "Test", path: "assets/Test/Child.xml", name: "Child.xml" };
  const guideAttrs = 'bgColorEnabled="true" bgColor="#204050" designImage="ui://fixture1odd" designImageOffsetX="-12" designImageOffsetY="5" designImageAlpha="44"';
  const ownerDocument = {
    baseURI: origin + "/", location: { origin },
    createElement(tag) {
      if (tag === "canvas") return { getContext: () => null };
      assert.equal(tag, "img");
      return { async decode() { [this.naturalWidth, this.naturalHeight] = imageSizes.odd; } };
    },
    createElementNS: (_uri, tag) => element(tag),
  };
  const childTemplate = { path: child.path, root: parseXml(`<component size="25,20" ${guideAttrs} designImageForTest="true"/>`) };
  for (const { mode, above, forTest, defaultBackground } of [
    { mode: "Edit", above: false }, { mode: "Edit", above: true },
    { mode: "Preview", above: true, forTest: true }, { mode: "Play", above: true },
    { mode: "Play", above: true, forTest: true, defaultBackground: true },
  ]) {
    const attrs = defaultBackground ? guideAttrs.replace(' bgColor="#204050"', '') : guideAttrs;
    const root = parseXml(`<component size="50,30" ${attrs} designImageLayer="${Number(above)}" designImageForTest="${Boolean(forTest)}">
      <displayList><component id="child" src="child" xy="0,0"/></displayList></component>`);
    const options = mode === "Play" ? { onInteraction() {} } : {};
    const mount = Object.assign(element("div"), { ownerDocument });
    const result = await renderPreview({ mount, component: { path: "assets/Test/Host.xml", root },
      catalog: { engine: "Unity", resources: [guide, child] }, assetUrl, loadComponent: () => childTemplate,
      onSelect: mode === "Edit" ? () => {} : undefined, options });
    const art = mount.children[0];
    const rendered = [...descendants(art)];
    const backgrounds = rendered.filter((item) => item.hasAttribute("data-fairy-design-background"));
    const guides = rendered.filter((item) => item.hasAttribute("data-fairy-design-image"));
    assert.deepEqual(result.containerSize, [50, 30]);
    assert.equal(backgrounds.length, Number(mode !== "Preview"));
    if (defaultBackground) assert.equal(backgrounds[0].getAttribute("fill"), "#ffffff");
    assert.equal(guides.length, Number(mode === "Edit" || mode === "Play" && Boolean(forTest)));
    if (mode === "Edit") assert.deepEqual(result.editorOverflow, [0, 11, 16, 12]);
    if (guides.length) {
      assert.deepEqual(measures(guides[0], ["x", "y", "width", "height", "opacity"]), [-12, 5, 73, 41, .44]);
      assert.equal(guides[0].getAttribute("pointer-events"), "none");
      const scene = art.children.find((item) => item.tag === "g");
      assert.equal(art.children.indexOf(guides[0]) > art.children.indexOf(scene), above);
    }
  }
});

test("fitting component size uses the children's authored anchor positions and signed scale", async () => {
  const ownerDocument = {
    baseURI: origin + "/", location: { origin },
    createElement: () => ({ getContext: () => null }),
    createElementNS: (_uri, tag) => element(tag),
  };
  const mount = Object.assign(element("div"), { ownerDocument });
  const component = {
    path: "assets/Test/Fixture.xml",
    root: parseXml(`<component size="80,60"><displayList>
      <graph id="hidden" type="rect" xy="12,10" size="5,8" scale="2,1" visible="false"/>
      <graph id="mirrored" type="rect" xy="40,30" size="10,12" scale="-2,2" pivot="0.5,0.5" anchor="true" rotation="90"/>
      <graph id="overhang" type="rect" xy="-7,-1" size="1,1"/>
    </displayList></component>`),
  };
  const result = await renderPreview({ mount, component, catalog: { engine: "Unity", resources: [] }, assetUrl,
    onSelect: () => {}, measureFrom: mount, options: { measureFitSize: true } });
  assert.deepEqual(result.fitContentSize, [22, 54]);
  assert.deepEqual(result.containerSize, [80, 60]);
  assert.equal(mount.children.length, 0);
});

test("instance and list properties traverse nested children by name and preserve row-specific text and icons", async () => {
  const address = (id) => "ui://fixture1" + id;
  const properties = (caption, icon) => `<property target="body.caption" propertyId="0" value="${caption}"/>
    <property target="body.icon" propertyId="1" value="${address(icon)}"/>`;
  const templates = {
    detail: `<component size="150,42"><displayList>
      <text id="first" name="caption" text="Original" size="135,22" autoSize="none"/>
      <text id="duplicate" name="caption" text="Other caption" xy="0,20" size="135,22" autoSize="none"/>
      <loader id="icon" name="icon" xy="130,0" size="20,20" url="${address("odd")}" fill="scaleFree"/>
      <image id="art" name="art" xy="0,41" size="32,1" src="divider"/>
    </displayList><customProperty target="caption" propertyId="0"/></component>`,
    wrapper: `<component size="150,42"><displayList>
      <component id="details" name="body" src="detail"><property target="caption" propertyId="0" value="Inner value"/></component>
    </displayList><customProperty target="body.caption" propertyId="0"/><customProperty target="body.icon" propertyId="1"/></component>`,
    panel: `<component size="150,100"><displayList>
      <list id="members" name="members" size="150,100" layout="column" defaultItem="${address("detail")}">
        <item name="lead"/><item name="lead"/>
      </list>
    </displayList><customProperty target="members.lead.caption" propertyId="0"/>
    <customProperty target="members.lead.art" propertyId="1"/>
    <customProperty target="members.lead.icon" propertyId="0"/></component>`,
  };
  const resources = Object.keys(templates).map((id) => ({
    packageId: "fixture1", packageName: "Test", id, path: `assets/Test/${id}.xml`, name: `${id}.xml`, kind: "component",
  }));
  const loaded = new Map(resources.map(({ path, id }) => [path, { path, root: parseXml(templates[id]) }]));
  for (const id of ["odd", "right", "bottom", "divider", "square"]) resources.push({ packageId: "fixture1", packageName: "Test", id,
    path: pixelPath(id), name: `${id}.png`, kind: "image" });
  const component = { path: "assets/Test/Host.xml", root: parseXml(`<component size="350,260"><displayList>
    <component id="default" src="wrapper"/>
    <component id="instance" src="wrapper" xy="170,0">${properties("Outer value", "right")}</component>
    <list id="list" xy="0,70" size="150,140" layout="column" defaultItem="${address("wrapper")}">
      <item>${properties("Row one", "bottom")}</item><item>${properties("Row two", "right")}</item>
    </list>
    <component id="nestedList" src="panel" xy="170,70">
      <property target="members.lead.caption" propertyId="0" value="Nested row"/>
      <property target="members.lead.icon" propertyId="1" value="${address("bottom")}"/>
      <property target="members.lead.art" propertyId="1" value="${address("square")}"/>
    </component>
  </displayList></component>`) };
  const ownerDocument = {
    baseURI: origin + "/", location: { origin },
    createElement(tag) {
      if (tag === "canvas") return { getContext: () => null };
      assert.equal(tag, "img");
      return { async decode() { [this.naturalWidth, this.naturalHeight] = imageSizes[this.src.split("/").at(-1).slice(0, -4)]; } };
    },
    createElementNS: (_uri, tag) => element(tag),
  };
  for (const playing of [false, true]) {
    const mount = Object.assign(element("div"), { ownerDocument });
    const result = await renderPreview({ mount, component, catalog: { engine: "Unity", resources }, assetUrl,
      loadComponent: (path) => loaded.get(path), options: { onInteraction: playing ? () => {} : undefined } });
    assert.equal(result.committed, true);
    assert.deepEqual(result.diagnostics, []);
    const drawn = [...descendants(mount)];
    assert.deepEqual(drawn.filter(({ tag, textContent }) => tag === "tspan" && textContent).map(({ textContent }) => textContent), [
      "Inner value", "Other caption", "Outer value", "Other caption", "Row one", "Other caption", "Row two", "Other caption",
      "Nested row", "Other caption", "Original", "Other caption",
    ]);
    const images = ["odd", "divider", "right", "divider", "bottom", "divider", "right", "divider",
      "odd", playing ? "divider" : "square", "odd", "divider"];
    assert.deepEqual(drawn.filter(({ tag }) => tag === "image").map((node) => node.getAttribute("href")),
      images.map((id) => assetUrl(pixelPath(id))));
  }
});

test("Play keeps detached instance controllers and applies parent actions while hidden", async () => {
  const input = { path: "assets/Test/Input.xml", packageId: "test", packageName: "Test",
    id: "input", kind: "component", root: parseXml(`<component size="80,25">
      <controller name="mode" pages="vending,Vending,numPad,Number pad">
        <action type="change_page" toPage="numPad" controller="background" targetPage="gray"/>
      </controller>
      <controller name="background" pages="blue,Blue,gray,Gray"/>
      <displayList><graph id="frame" size="80,25" type="rect" fillColor="#0000ff">
        <gearColor controller="background" pages="gray" values="#888888"/>
      </graph></displayList>
    </component>`) };
  const xml = `<component id="input" src="input"><gearDisplay controller="layout" pages="shown"/></component>
    <component id="sibling" src="input"/>`;
  const controllers = `<controller name="layout" pages="shown,Shown,hidden,Hidden"/>
    <controller name="command" pages="idle,Idle,activate,Activate,restore,Restore">
      <action type="change_page" toPage="activate" objectId="input" controller="mode" targetPage="numPad"/>
      <action type="change_page" toPage="restore" objectId="input" controller="mode" targetPage="vending"/>
    </controller>`;
  const { mount, draw } = skeletonPreview({ playing: true, components: [input] });
  const [first, second] = parseXml(`<component size="200,200" >${controllers}<displayList>${xml}</displayList></component>`)
    .children.find(({ tag }) => tag === "displayList").children.map(({ key }) => "root/" + key);
  const pages = new Map();
  const interactions = new Map();
  const playSession = Symbol();
  const frame = async (layout, command = "idle", mode) => {
    pages.set("layout", layout);
    pages.set("command", command);
    if (mode !== undefined) interactions.set(controllerKey(first, "mode"), mode);
    const result = await draw(xml, { playSession, interactions, pages }, controllers);
    assert.ok(result.committed);
    assert.deepEqual(result.diagnostics, []);
    return new Map(previewObservation(mount).controllers);
  };
  const blue = [["mode", "vending"], ["background", "blue"]];
  const gray = [["mode", "vending"], ["background", "gray"]];
  assert.deepEqual((await frame("shown")).get(first), blue);
  await frame("shown", "idle", "numPad");
  assert.deepEqual((await frame("shown", "idle", "vending")).get(first), gray);
  assert.equal((await frame("hidden")).has(first), false);
  assert.deepEqual((await frame("shown")).get(first), gray);

  const next = skeletonPreview({ playing: true, components: [input] });
  const drawNext = async (layout, command) => {
    const result = await next.draw(xml, { pages: new Map([["layout", layout], ["command", command]]) }, controllers);
    assert.ok(result.committed);
    return new Map(previewObservation(next.mount).controllers);
  };
  assert.deepEqual((await drawNext("shown", "idle")).get(first), blue);
  assert.equal((await drawNext("hidden", "activate")).has(first), false);
  assert.equal((await drawNext("hidden", "restore")).has(first), false);
  const resumed = await drawNext("shown", "restore");
  assert.deepEqual(resumed.get(first), gray);
  assert.deepEqual(resumed.get(second), blue);
});

test("Play discards a detached Loader's controller state when its component URL changes", async () => {
  const input = (id) => ({ path: `assets/Test/${id}.xml`, packageId: "test", packageName: "Test", id, kind: "component",
    root: parseXml(`<component size="80,25">
      <controller name="mode" pages="home,Home,custom,Custom"/>
      <displayList><graph id="frame" size="80,25" type="rect"/></displayList>
    </component>`) });
  const xml = `<loader id="slot" url="ui://testfirst" size="80,25">
    <gearDisplay controller="layout" pages="shown"/>
    <gearIcon controller="resource" pages="other" values="ui://testsecond" default="ui://testfirst"/>
  </loader>`;
  const controllers = `<controller name="layout" pages="shown,Shown,hidden,Hidden"/>
    <controller name="resource" pages="first,First,other,Other"/>`;
  const { mount, draw } = skeletonPreview({ playing: true, components: [input("first"), input("second")] });
  const loader = parseXml(`<component size="200,200" >${controllers}<displayList>${xml}</displayList></component>`)
    .children.find(({ tag }) => tag === "displayList").children[0];
  const scope = "root/" + loader.key;
  const key = controllerKey(scope, "mode");
  const interactions = new Map();
  const onInteraction = ({ key, value }) => { if (value === null) interactions.delete(key); };
  const frame = async (layout, resource) => {
    const pages = new Map([["layout", layout], ["resource", resource]]);
    const result = await draw(xml, { interactions, onInteraction, pages }, controllers);
    assert.ok(result.committed);
    return new Map(previewObservation(mount).controllers).get(scope);
  };
  assert.deepEqual(await frame("shown", "first"), [["mode", "home"]]);
  interactions.set(key, "custom");
  assert.deepEqual(await frame("shown", "first"), [["mode", "custom"]]);
  assert.equal(await frame("hidden", "first"), undefined);
  assert.deepEqual(await frame("shown", "first"), [["mode", "custom"]]);
  assert.equal(await frame("hidden", "other"), undefined);
  assert.equal(interactions.has(key), false);
  assert.equal(await frame("hidden", "first"), undefined);
  assert.deepEqual(await frame("shown", "first"), [["mode", "home"]]);
});

test("owner Text and Icon transitions update Label roles and leave generic component children alone", async () => {
  const children = `<text id="caption" name="title" size="150,25" autoSize="none" text="Original"/>
    <loader id="art" name="icon" xy="0,30" size="20,20" url="ui://fixture1paint"/>`;
  const transition = `<transition name="content" frameRate="24">
    <item time="0" type="Text" value="Updated"/>
    <item time="0" type="Icon" value=""/>
  </transition>`;
  for (const [extension, expectedText, iconCount] of [['extention="Label"', "Updated", 0], ["", "Original", 1]]) {
    const { draw, mount } = skeletonPreview();
    assert.equal((await draw(children, { transition: { name: "content", time: 0 } }, transition, extension)).committed, true);
    const nodes = [...descendants(mount)];
    assert.ok(nodes.some(({ tag, textContent }) => tag === "tspan" && textContent === expectedText));
    assert.equal(nodes.filter(({ tag }) => tag === "image").length, iconCount);
  }
});

test("instance and list Text and Icon properties keep the Gear page active when assigned", async () => {
  const url = (id) => "ui://fixture1" + id;
  const declarations = (path = "") => `<customProperty target="${path}caption" propertyId="0"/>
    <customProperty target="${path}badge" propertyId="1"/>`;
  const properties = (path, text, icon) => `<property target="${path}caption" propertyId="0" value="${text}"/>
    <property target="${path}badge" propertyId="1" value="${url(icon)}"/>`;
  const innerSeed = ["Inner seed", "right"];
  const outerOverride = ["Outer override", "bottom"];
  const authoredOne = ["Authored 1", "cover"];
  const authoredTwo = ["Authored 2", "square"];
  const defaultValue = ["Default", "divider"];
  const leaf = parseXml(`<component size="130,54">
    <controller name="view" pages="0,Zero,1,One,2,Two,3,Unlisted" selected="1" homePageType="specific" homePage="2" exported="true"/>
    <displayList>
      <text id="text" name="caption" size="120,25" autoSize="none" text="Authored 2">
        <gearText controller="view" pages="0,1,2" values="Authored 0|Authored 1|Authored 2" default="Default"/>
      </text>
      <loader id="icon" name="badge" xy="0,29" size="20,20" url="${url("square")}" fill="scaleFree">
        <gearIcon controller="view" pages="0,1,2" values="${["odd", "cover", "square"].map(url).join("|")}" default="${url("divider")}"/>
      </loader>
    </displayList>${declarations()}
  </component>`);
  const shell = parseXml(`<component size="130,54">
    <controller name="shellMode" pages="0,Ordinary,1,ActivateInner" exported="true">
      <action type="change_page" toPage="1" objectId="child" controller="view" targetPage="1"/>
    </controller>
    <displayList><component id="child" name="inner" src="leaf" controller="view,0">
      ${properties("", ...innerSeed)}
    </component></displayList>${declarations("inner.")}
  </component>`);
  const override = properties("inner.", ...outerOverride);
  const component = { path: "assets/Test/GearHost.xml", revision: 1, root: parseXml(`<component size="330,190"><displayList>
    <component id="noAction" src="shell">${override}</component>
    <component id="withAction" src="shell" xy="0,55" controller="shellMode,1">${override}</component>
    <component id="peer" src="shell" xy="0,110" controller="shellMode,1"/>
    <list id="list" defaultItem="${url("shell")}" xy="150,0" size="140,180" layout="column" autoItemSize="false">
      <item>${override}</item>
      <item controllers="shellMode,1">${override}</item>
      <item controllers="shellMode,1"/>
    </list>
  </displayList></component>`) };
  const templates = [skeletonAsset("component", "leaf", "Leaf.xml"), skeletonAsset("component", "shell", "Shell.xml")];
  const loaded = new Map(templates.map(({ path }, index) => [path, { path, root: [leaf, shell][index] }]));
  const resources = [...templates, ...Object.keys(imageSizes).map((id) => skeletonAsset("image", id, id + ".png"))];
  const ownerDocument = {
    baseURI: origin + "/", location: { origin },
    createElement(tag) {
      if (tag === "canvas") return { getContext: () => null };
      assert.equal(tag, "img");
      return { async decode() { [this.naturalWidth, this.naturalHeight] = imageSizes[this.src.split("/").at(-1).slice(0, -4)]; } };
    },
    createElementNS: (_uri, tag) => element(tag),
  };
  const createMount = () => Object.assign(element("div"), { ownerDocument });
  const mount = createMount();
  const interactions = new Map();
  const playSession = Symbol();
  const render = (target, options) => renderPreview({ mount: target, component, catalog: { engine: "Unity", resources }, assetUrl,
    loadComponent: (path) => loaded.get(path), options });
  async function check(target, options, expected, stage) {
    const result = await render(target, options);
    assert.equal(result.committed, true);
    assert.deepEqual(result.diagnostics, []);
    const drawn = [...descendants(target)];
    const both = [...expected, ...expected];
    assert.deepEqual({
      text: drawn.filter(({ tag, textContent }) => tag === "tspan" && textContent).map(({ textContent }) => textContent),
      icons: drawn.filter(({ tag }) => tag === "image").map((node) => node.getAttribute("href")),
    }, { text: both.map(([text]) => text), icons: both.map(([, icon]) => assetUrl(pixelPath(icon))) }, stage);
  }
  const [noAction, withAction, peer, list] = component.root.children[0].children;
  const inner = shell.children.find(({ tag }) => tag === "displayList").children[0].key;
  const scopes = [noAction, withAction, peer].map(({ key }) => `root/${key}/${inner}`)
    .concat(list.children.map((_, row) => `root/${list.key}/${row}/${inner}`));
  const play = { interactions, playSession, onInteraction() {} };
  const initial = [outerOverride, outerOverride, authoredOne];
  await check(createMount(), {}, initial, "Edit construction");
  await check(mount, play, initial, "Play construction");
  for (const [page, expected] of [
    ["2", [authoredTwo, authoredTwo, authoredTwo]],
    ["0", [outerOverride, innerSeed, innerSeed]],
    ["3", [defaultValue, defaultValue, defaultValue]],
    ["1", [authoredOne, outerOverride, authoredOne]],
  ]) {
    for (const scope of scopes) interactions.set(controllerKey(scope, "view"), page);
    await check(mount, play, expected, `Play page ${page}`);
  }
  await check(createMount(), { onInteraction() {}, observation: previewObservation(mount) },
    [authoredOne, outerOverride, authoredOne], "Fresh follower on a different page from construction");
  for (const [index, scope] of scopes.entries()) interactions.set(controllerKey(scope, "view"), index % 3 === 0 ? "0" : "1");
  await check(mount, play, initial, "Return to each instance's starting page");
});

test("a checked Button writes its Text and Icon on the active Gear page and shares those values", async () => {
  const url = (id) => "ui://fixture1" + id;
  const button = skeletonAsset("component", "button", "Button.xml");
  const template = parseXml(`<component size="160,45" extention="Button">
    <controller name="view" pages="0,Zero,1,One" exported="true"/>
    <controller name="button" pages="0,up,1,down"/>
    <displayList>
      <text id="t" name="title" text="Source 0" size="156,25" autoSize="none">
        <gearText controller="view" pages="0,1" values="Source 0|Source 1"/>
      </text>
      <loader id="i" name="icon" xy="0,25" size="20,20" url="${url("odd")}" fill="scaleFree">
        <gearIcon controller="view" pages="0,1" values="${url("odd")}|${url("cover")}"/>
      </loader>
    </displayList><Button mode="Check"/>
    <customProperty target="title" propertyId="0"/><customProperty target="icon" propertyId="1"/>
  </component>`);
  const component = { path: "assets/Test/Host.xml", revision: 1, root: parseXml(`<component size="160,45"><displayList>
    <component id="pick" src="button" controller="view,1">
      <Button checked="true" title="Normal" selectedTitle="Selected" icon="${url("right")}" selectedIcon="${url("bottom")}"/>
      <property target="title" propertyId="0" value="Custom"/><property target="icon" propertyId="1" value="${url("square")}"/>
    </component>
  </displayList></component>`) };
  const ownerDocument = {
    baseURI: origin + "/", location: { origin },
    createElement(tag) {
      if (tag === "canvas") return { getContext: () => null };
      assert.equal(tag, "img");
      return { async decode() { [this.naturalWidth, this.naturalHeight] = imageSizes[this.src.split("/").at(-1).slice(0, -4)]; } };
    },
    createElementNS: (_uri, tag) => element(tag),
  };
  const resources = [button, ...["odd", "cover", "right", "bottom", "square"].map((id) => skeletonAsset("image", id, id + ".png"))];
  const newMount = () => Object.assign(element("div"), { ownerDocument });
  const scope = "root/" + component.root.children[0].children[0].key;
  const interactions = new Map();
  const play = { onInteraction() {}, interactions, playSession: Symbol() };
  async function check(mount, options, [text, icon]) {
    const result = await renderPreview({ mount, component, catalog: { engine: "Unity", resources }, options, assetUrl,
      loadComponent: () => ({ path: button.path, root: template }) });
    assert.ok(result.committed);
    const nodes = [...descendants(mount)];
    assert.equal(nodes.find(({ tag, textContent }) => tag === "tspan" && textContent)?.textContent, text);
    assert.equal(nodes.find(({ tag }) => tag === "image")?.getAttribute("href"), assetUrl(pixelPath(icon)));
  }
  await check(newMount(), {}, ["Custom", "square"]);
  const mount = newMount();
  await check(mount, play, ["Selected", "bottom"]);
  interactions.set(controllerKey(scope, "view"), "0");
  await check(mount, play, ["Source 0", "odd"]);
  interactions.set(scope, false);
  await check(mount, play, ["Normal", "right"]);
  interactions.set(controllerKey(scope, "view"), "1");
  await check(mount, play, ["Selected", "bottom"]);
  const observed = previewObservation(mount);
  assert.deepEqual(observed.buttonProperties, [[scope, { checked: false, pages: [["text", "0", false], ["icon", "0", false]] }]]);
  await check(newMount(), { ...play, observation: observed }, ["Selected", "bottom"]);
  interactions.set(scope, true);
  await check(mount, play, ["Selected", "bottom"]);
  interactions.set(controllerKey(scope, "view"), "0");
  await check(mount, play, ["Normal", "right"]);
  await check(newMount(), { ...play, observation: previewObservation(mount) }, ["Normal", "right"]);
});

async function fixture(playing, { fillMethod = "hz", fillOrigin, fillAmount = 50 } = {}) {
  const resources = Object.keys(imageSizes).map((id) => ({
    packageId: "fixture1", packageName: "Test", id, path: pixelPath(id), name: id + ".png", kind: "image",
  }));
  resources.push({ packageId: "fixture1", packageName: "Test", id: "content", path: fixturePart.path,
    name: "Content.xml", kind: "component" });
  const originAttr = fillOrigin === undefined ? "" : `fillOrigin="${fillOrigin}"`;
  const fillAttrs = `fillMethod="${fillMethod}" fillAmount="${fillAmount}" ${originAttr}`;
  const component = { path: "assets/Test/Loader.xml", root: parseXml(`<component size="900,500"><displayList>
    <loader id="odd" size="100,60" url="ui://fixture1odd" align="center" vAlign="middle" ${fillAttrs}/>
    <loader id="cover" xy="130,0" size="100,100" url="ui://fixture1cover" fill="scaleNoBorder" align="center" vAlign="middle"/>
    <loader id="right" xy="260,0" size="100,100" url="ui://fixture1right" fill="scaleMatchHeight" align="right"/>
    <loader id="bottom" xy="390,0" size="100,60" url="ui://fixture1bottom" fill="scaleMatchWidth" vAlign="bottom" alpha=".81"/>
    <loader id="resize" xy="520,0" size="100,60" url="ui://fixture1content" fill="scaleMatchWidth" align="center" vAlign="middle" useResize="true" alpha=".5"/>
    <image id="divider" xy="640,0" src="divider" alpha=".467" ${originAttr && fillAttrs}/>
    <loader id="square" xy="720,0" size="92,92" url="ui://fixture1square" fill="scaleFree" align="center" vAlign="middle"/>
  </displayList></component>`) };
  const ownerDocument = {
    baseURI: origin + "/", location: { origin },
    createElement(tag) {
      if (tag === "canvas") return { getContext: () => null };
      assert.equal(tag, "img");
      return { async decode() {
        const name = this.src.slice(this.src.lastIndexOf("/") + 1, -4);
        [this.naturalWidth, this.naturalHeight] = imageSizes[name];
      } };
    },
    createElementNS(_uri, tag) { return element(tag); },
  };
  const mount = Object.assign(element("div"), { ownerDocument });
  const result = await renderPreview({ mount, component, catalog: { resources }, assetUrl, loadComponent: () => fixturePart,
    onSelect: playing ? undefined : () => {},
    options: { device: { resolutionX: 1600, resolutionY: 900 }, onInteraction: playing ? () => {} : undefined },
  });
  assert.equal(result.committed, true);
  assert.deepEqual(result.diagnostics, []);
  return [...descendants(mount)];
}

test("Loader layout reads authored XML like FairyGUI Editor and its Unity publisher", async () => {
  const child = { kind: "component", id: "box", packageId: "fixture1", packageName: "Test",
    path: "assets/Test/Box.xml", name: "Box.xml", root: parseXml(`<component size="80,24"><displayList>
      <graph id="shape" size="80,24" type="rect" lineSize="0" fillColor="#345678">
        <relation sidePair="width-width,height-height"/>
      </graph>
    </displayList></component>`) };
  const original = [10, 23, 80, 24, 1, 1];
  const stretch = [0, 0, 80, 24, 1.25, Math.fround(70 / 24)];
  const natural = [0, 0, 80, 24, 1, 1];
  const samples = [
    ...["1", "Scale", " scale ", "", "unrecognized"].map((fill) => [`fill="${fill}" align="center" vAlign="middle"`, stretch, original]),
    ['fill="scale" align="center" vAlign="middle"', [0, 20, 80, 24, 1.25, 1.25]],
    ['fill="none" align="2" vAlign="Middle"', natural],
    ['align="right" vAlign="bottom"', [20, 46, 80, 24, 1, 1]],
    ['fill="scaleFree" shrinkOnly="1"', stretch],
    ['fill="scaleFree" shrinkOnly=" True " align="center" vAlign="middle"', original],
    ['fill="scaleFree" useResize="1"', stretch],
    ['fill="scaleFree" useResize="True"', [0, 0, 100, 70, 1, 1]],
    ['fill="scaleFree" autoSize="1"', stretch],
    ['fill="scaleFree" autoSize=" TRUE "', natural],
  ];
  const placementPattern = /^translate\(([^)]*)\)(?: scale\(([^)]*)\))?$/;
  for (const playing of [false, true]) {
    const view = skeletonPreview({ playing, editing: !playing, components: [child] });
    const result = await view.draw(samples.map(([attrs], i) =>
      `<loader id="v${i}" size="100,70" url="ui://fixture1box" ${attrs}/>`).join(""));
    assert.deepEqual(result.diagnostics, []);
    const shapes = [...descendants(view.mount)].filter((node) => node.getAttribute("fill") === "rgba(52,86,120,1)");
    assert.equal(shapes.length, samples.length);
    for (const [i, [attrs, edit, play = edit]] of samples.entries()) {
      const shape = shapes[i];
      let layer = shape.parentNode;
      while (layer && !placementPattern.test(layer.getAttribute("transform"))) layer = layer.parentNode;
      assert.ok(layer, attrs);
      const [, position, scale = "1 1"] = placementPattern.exec(layer.getAttribute("transform"));
      assert.deepEqual([...position.split(" ").map(Number), ...measures(shape), ...scale.split(" ").map(Number)],
        playing ? play : edit, `${playing ? "Play" : "Edit"} ${attrs}`);
    }
  }
});

function fixtureFillClip(art, id) {
  let layer = art.find((node) => node.tag === "image" && node.getAttribute("href") === assetUrl(pixelPath(id)));
  while (layer && !layer.hasAttribute("clip-path")) layer = layer.parentNode;
  return art.find((node) => node.tag === "clipPath" && `url(#${node.id})` === layer?.getAttribute("clip-path"))?.firstElementChild;
}

test("horizontal Image and Loader fill use the native left edge for a stale radial origin", async () => {
  for (const playing of [false, true]) {
    for (const origin of ["1", "3", "-1"]) {
      const art = await fixture(playing, { fillOrigin: origin });
      for (const [id, halfWidth, height] of [["odd", 36.5, 41], ["divider", 16, 1]]) {
        const clip = fixtureFillClip(art, id);
        assert.ok(clip, id);
        assert.deepEqual(measures(clip, ["x", "y", "width", "height"]),
          [origin === "1" ? halfWidth : 0, 0, halfWidth, height]);
      }
    }
  }
});

test("linear Image and Loader fill match FairyGUI's single-precision mesh edges", async () => {
  const divider = skeletonAsset("image", "divider", "divider.png", {
    pixelSize: [1002, 19], attrs: { scale: "9grid", scale9grid: "455,0,125,19" },
  });
  const cases = [
    ["hz", [1002, 19], 56, 0, [0, 0, 561.1199951171875, 19]],
    ["hz", [1002, 19], 56, 1, [440.8800048828125, 0, 561.1199951171875, 19]],
    ["vt", [33, 349], 23, 0, [0, 0, 33, 80.27000427246094]],
    ["vt", [33, 349], 23, 1, [0, 268.72998046875, 33, 80.27001953125]],
  ];
  for (const playing of [false, true]) {
    const view = skeletonPreview({ components: [divider], playing });
    for (const [tag, resource] of [["image", 'src="divider" flip="hz"'], ["loader", 'url="ui://fixture1divider" fill="scaleFree"']]) {
      for (const [method, size, amount, origin, expected] of cases) {
        await view.draw(`<${tag} ${resource} size="${size}" fillMethod="${method}" fillAmount="${amount}" fillOrigin="${origin}"/>`);
        const clip = fixtureFillClip([...descendants(view.mount)], "divider");
        assert.ok(clip, tag);
        assert.deepEqual(measures(clip, ["x", "y", "width", "height"]), expected);
      }
    }
  }
});

test("Image and Loader read source fills as integer percentages and clamp them like the Editor", async () => {
  const divider = skeletonAsset("image", "divider", "divider.png", { pixelSize: [100, 70] });
  const cases = [
    ["01", "30", [70, 0, 30, 70]], ["1.0", "30", [0, 0, 30.000001907348633, 70]],
    ["right", "30", [0, 0, 30.000001907348633, 70]], ["0", "-7", "empty"],
    ["0", "47.5", undefined], ["1", "120", undefined],
  ];
  for (const playing of [false, true]) {
    const view = skeletonPreview({ components: [divider], playing });
    for (const [tag, resource] of [["image", 'src="divider"'], ["loader", 'url="ui://fixture1divider" fill="scaleFree"']]) {
      for (const [origin, amount, expected] of cases) {
        await view.draw(`<${tag} ${resource} size="100,70" fillMethod="hz" fillOrigin="${origin}" fillAmount="${amount}"/>`);
        const art = [...descendants(view.mount)];
        const painted = art.some(node => node.tag === "image" && node.getAttribute("href") === assetUrl(pixelPath("divider")));
        const clip = fixtureFillClip(art, "divider");
        assert.deepEqual(painted ? clip && measures(clip, ["x", "y", "width", "height"]) : "empty", expected, `${tag} ${origin} ${amount}`);
      }
      for (const method of ["horizontal", "1", "Hz"]) {
        await view.draw(`<${tag} ${resource} size="100,70" fillMethod="${method}" fillAmount="30"/>`);
        assert.equal(fixtureFillClip([...descendants(view.mount)], "divider"), undefined);
      }
    }
  }
});

test("ProgressBar retains a fractional runtime fill after loading its integer authored fill", async () => {
  const divider = skeletonAsset("image", "divider", "divider.png", { pixelSize: [100, 70] });
  const meter = { ...skeletonAsset("component", "meter", "Meter.xml"), root: parseXml(`<component size="100,70" extention="ProgressBar">
    <displayList><image name="bar" id="bar" src="divider" size="100,70" fillMethod="hz" fillAmount="80"/></displayList>
    <ProgressBar/>
  </component>`) };
  const view = skeletonPreview({ components: [meter, divider], playing: true });
  await view.draw('<component id="meter" src="meter" size="100,70"><ProgressBar min="0" max="8" value="3"/></component>');
  const clip = fixtureFillClip([...descendants(view.mount)], "divider");
  assert.ok(clip);
  assert.deepEqual(measures(clip, ["x", "y", "width", "height"]), [0, 0, 37.5, 70]);
});

test("radial Image and Loader fill use FairyGUI's measured sweep endpoint", async () => {
  const divider = skeletonAsset("image", "divider", "divider.png", { pixelSize: [1002, 19] });
  const cases = [
    ["image", 'src="divider"', [137, 83], "radial90", 0, true, 23, [137, 51.76799011230469]],
    ["image", 'src="divider"', [137, 83], "radial180", 1, false, 50, [68.5, 0]],
    ["loader", 'url="ui://fixture1divider" fill="scaleFree"', [53, 149], "radial180", 0, true, 50, [26.4999942779541, 149]],
    ["loader", 'url="ui://fixture1divider" fill="scaleFree"', [53, 149], "radial360", 2, true, 25, [26.500003814697266, 0]],
  ];
  for (const playing of [false, true]) {
    const view = skeletonPreview({ components: [divider], playing });
    for (const [tag, resource, size, method, origin, clockwise, amount, endpoint] of cases) {
      await view.draw(`<${tag} ${resource} size="${size}" fillMethod="${method}" fillOrigin="${origin}"
        fillClockwise="${clockwise}" fillAmount="${amount}"/>`);
      const polygon = fixtureFillClip([...descendants(view.mount)], "divider");
      assert.deepEqual(polygon.getAttribute("points").split(" ").at(-1).split(",").map(Number), endpoint);
    }
  }
});

test("radial Image and Loader fill use the native empty mesh for an invalid 180 or 360 origin", async () => {
  for (const playing of [false, true]) {
    for (const fillMethod of ["radial180", "radial360"]) for (const fillAmount of [45, 100]) {
      const art = await fixture(playing, { fillMethod, fillOrigin: "4", fillAmount });
      for (const id of ["odd", "divider"]) {
        const clip = fixtureFillClip(art, id);
        assert.equal(clip?.tag, "rect");
        assert.deepEqual(measures(clip), [0, 0]);
      }
    }
    const quarterPoints = async (fillOrigin) => {
      const art = await fixture(playing, { fillMethod: "radial90", fillOrigin });
      return ["odd", "divider"].map((id) => fixtureFillClip(art, id)?.getAttribute("points"));
    };
    const defaultPoints = await quarterPoints("0");
    assert.ok(defaultPoints.every(Boolean));
    assert.deepEqual(await quarterPoints("4"), defaultPoints);
  }
});

for (const mode of ["Edit", "Play"]) {
  const playing = mode === "Play";
  test(`${mode} uses its native centered Loader offsets and preserves the fitted size and fill clip`, async () => {
    const artwork = await fixture(playing);
    const picture = (id) => artwork.find((node) => node.tag === "image" && node.getAttribute("href") === assetUrl(pixelPath(id)));
    const odd = picture("odd");
    const placed = placement(odd);
    assert.deepEqual(translate(placed), playing ? [13.5, 9.5] : [13, 9]);
    assert.deepEqual(measures(odd), [73, 41]);
    const clip = artwork.find((node) => node.tag === "clipPath" && `url(#${node.id})` === placed.getAttribute("clip-path"));
    assert.deepEqual(measures(clip.children[0], ["x", "y", "width", "height"]), [0, 0, 36.5, 41]);
    const cover = picture("cover");
    assert.deepEqual(translate(placement(cover)), playing ? [-66.66666412353516, 0] : [-67, 0]);
    assert.deepEqual(measures(cover), [233.3333282470703, 100]);
    const right = picture("right");
    assert.deepEqual(translate(placement(right)), [43.83561706542969, 0]);
    assert.deepEqual(measures(right), [56.16438293457031, 100]);
    const bottom = picture("bottom");
    assert.deepEqual(translate(placement(bottom)), [0, 17.14285659790039]);
    assert.deepEqual(measures(bottom), [100, 42.85714340209961]);
    const square = picture("square");
    const margin = playing ? (92 - 92.00000762939453) / 2 : -1;
    assert.deepEqual(translate(placement(square)), [margin, margin]);
    assert.deepEqual(measures(square), [92.00000762939453, 92.00000762939453]);

    const shape = artwork.find((node) => node.tag === "rect" && node.getAttribute("fill") === "rgba(16,32,48,1)");
    assert.deepEqual(translate(placement(shape)), playing ? [0, 1.9178085327148438] : [0, 1]);
    assert.deepEqual(measures(shape), [100, 56.16438293457031]);
  });

  test(`${mode} applies packed vertex opacity to bitmap Images and Loaders`, async () => {
    const artwork = await fixture(mode === "Play");
    function bitmapOpacity(id) {
      const image = artwork.find((node) => node.tag === "image" && node.getAttribute("href") === assetUrl(pixelPath(id)));
      assert.ok(image, id);
      let opacity = 1;
      for (let layer = image; layer; layer = layer.parentNode) {
        opacity *= Number(layer.getAttribute("opacity") ?? 1);
        const ref = layer.getAttribute("filter");
        if (ref) {
          const filter = artwork.find((node) => node.tag === "filter" && `url(#${node.id})` === ref);
          const matrix = filter.children.find((child) => child.tag === "feColorMatrix").getAttribute("values").split(" ").map(Number);
          assert.deepEqual([matrix[0], matrix[6], matrix[12]], [150 / 255, 192 / 255, 230 / 255]);
          opacity *= matrix[18];
        }
      }
      return opacity;
    }

    assert.equal(bitmapOpacity("bottom"), 206 / 255);
    assert.equal(bitmapOpacity("divider"), 119 / 255);
    assert.equal(bitmapOpacity("nested"), 40 / 255);
  });
}
