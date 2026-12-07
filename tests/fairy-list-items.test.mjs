import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { applyXmlOperations, parseXml } from "../lib/fairy-project.mjs";
import { geometrySourceValue } from "../widgets/studio/fairy-fields.mjs";
import { buildCanvasGroups } from "../widgets/studio/fairy-hierarchy.mjs";
import { inheritedListItemProperties, listItemOperations, openListItemsDialog, readListItems, showListItemDraft } from "../widgets/studio/fairy-list-items.mjs";
import { isTreeList } from "../widgets/studio/fairy-tree.mjs";

const template = parseXml(`<component>
  <customProperty target="caption" propertyId="0"/>
  <customProperty target="status.icon" propertyId="1"/>
  <customProperty target="status.icon" propertyId="1"/>
  <customProperty target="unsupported" propertyId="4"/>
</component>`);

function xmlTag(tag, attrs, content = "") {
  const fields = Object.entries(attrs).map(([key, value]) => ` ${key}="${value.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"`).join("");
  return content ? `<${tag}${fields}>${content}</${tag}>` : `<${tag}${fields}/>`;
}

function author(row, target, value) {
  const field = inheritedListItemProperties(row, template).find(({ attrs }) => attrs.target === target);
  field.attrs.value = value;
  row.properties.push(field);
}

test("list item property declarations stay inherited until a row value is authored", () => {
  const source = parseXml(`<list><item/></list>`);
  const [row] = readListItems(source);
  assert.deepEqual(inheritedListItemProperties(row, template).map(({ attrs }) => attrs.target), ["caption", "status.icon"]);
  assert.deepEqual(listItemOperations(source, [row], xmlTag), []);

  author(row, "status.icon", "ui://testicon");
  author(row, "caption", "Ready & waiting");
  assert.equal(new Set(row.properties.map(({ key }) => key)).size, 2);
  assert.deepEqual(inheritedListItemProperties(row, template), []);
  showListItemDraft(source, [row]);
  assert.deepEqual(readListItems(source), [row]);
});

test("new row overrides survive simultaneous moves and fresh rows in source XML", () => {
  const foreign = "<futureData token='retain-me'><nested/></futureData>";
  const xml = `<tree treeView="true">
  <item name="first" level="0" title="Old title">
    <property target="caption" propertyId="0" value="Old caption"/>
    ${foreign}
  </item>
  <item name="second" level="0"><property target="retired" propertyId="0" value="Old"/><foreignChild/></item>
  <item name="third" level="0"/>
  <extension data='keep'/>
</tree>`;
  const root = parseXml(xml);
  const [first, second, third] = readListItems(root);
  const added = { key: "0:item-draft-1", attrs: { name: "added", level: "0" }, properties: [] };
  first.attrs.title = "New title";
  first.properties[0].attrs.value = "Edited caption";
  author(first, "status.icon", "ui://new-icon");
  second.properties = [];
  author(second, "caption", "Second & revised");
  author(added, "caption", "Fresh row");
  const wanted = [third, first, second, added];
  const operations = listItemOperations(root, wanted, xmlTag);
  assert.ok(operations.some(({ type, key }) => type === "move" && key === second.key));
  assert.ok(operations.some(({ type, key }) => type === "insert" && key === second.key));
  const foreignChild = root.children.find(({ key }) => key === second.key).children.find(({ tag }) => tag === "foreignChild");
  const withoutForeignChild = applyXmlOperations(xml, [...operations, { type: "remove", key: foreignChild.key }]);
  assert.ok(!withoutForeignChild.includes("<foreignChild/>"));
  assert.ok(withoutForeignChild.includes(foreign));

  const preview = structuredClone(root);
  showListItemDraft(preview, wanted);
  const written = applyXmlOperations(xml, operations);
  assert.ok(written.includes(foreign));
  assert.ok(written.includes("<foreignChild/>"));
  assert.ok(written.includes("<extension data='keep'/>"));
  assert.ok(!written.includes('target="retired"'));
  const saved = parseXml(written);
  const model = (list) => readListItems(list).map(({ attrs, properties }) => [attrs, properties.map((property) => property.attrs)]);
  assert.deepEqual(model(saved), model(preview));
  assert.deepEqual(model(saved).map(([attrs]) => attrs.name), ["third", "first", "second", "added"]);
});

function element(tag, className = "", textContent = "") {
  const events = new Map();
  const attrs = new Map();
  return {
    tag, className, textContent, children: [], dataset: {},
    classList: { add() {} }, style: { setProperty() {} },
    append(...children) { this.children.push(...children); },
    prepend(...children) { this.children.unshift(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(name, value) { attrs.set(name, value); },
    getAttribute(name) { return attrs.get(name); },
    removeAttribute(name) { attrs.delete(name); },
    contains(node) { return node === this || [...descendants(this)].includes(node); },
    get options() { return this.children; },
    addEventListener(name, callback) { events.set(name, [...(events.get(name) ?? []), callback]); },
    fire(name, event) { for (const callback of events.get(name) ?? []) callback(event); },
    focus() {},
    querySelector(selector) {
      const match = /^\[data-list-item-(key|text)="([^"]*)"\]$/.exec(selector);
      return match ? [...descendants(this)].find(({ dataset }) => dataset[match[1] === "key" ? "listItemKey" : "listItemText"] === match[2]) : null;
    },
    showModal() { this.open = true; },
  };
}

function* descendants(node) {
  for (const child of node.children) {
    yield child;
    yield* descendants(child);
  }
}

test("pending list submission freezes editing, announces progress, blocks discard and stale pickers, and recovers for retry", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { body: element("body") };
  try {
    const list = parseXml('<list defaultItem="ui://fixture00row"><item title="Before"/></list>');
    const submissions = [];
    const picks = [];
    const panel = element("div");
    panel.replaceWith = () => {};
    const resource = element("button");
    resource.dataset.listItemResourceSource = "assets/Row.xml";
    resource.closest = () => resource;
    panel.append(resource);
    let resolve, reject;
    const modal = openListItemsDialog({ list, canEdit: true, element,
      button: (text, click) => Object.assign(element("button", "", text), { click }),
      resourceFor: () => undefined,
      library: { panel, render() {}, resolve: () => "ui://fixture00drag" },
      pickResource(_title, _field, _value, picked) { picks.push(picked); },
      submit(value) {
        submissions.push(structuredClone(value));
        return new Promise((done, fail) => { resolve = done; reject = fail; });
      },
    });
    let closes = 0, focusRestored = 0;
    modal.close = () => { closes++; modal.open = false; };
    const controls = [...descendants(modal)];
    const [header, body, footer] = modal.children;
    const [flags, feedback, actions] = footer.children;
    const locked = [header, body, flags, actions];
    const namedButton = (names) => controls.find((node) => node.tag === "button" && names.includes(node.textContent));
    const title = controls.find((node) => node.dataset.listItemText === "title");
    title.focus = () => { focusRestored++; };
    globalThis.document.activeElement = title;
    const template = controls.find((node) => node.dataset.listItemChoice === "list-template");
    template.click();
    const transfer = { types: ["application/x-atolye-list-resource"], setData() {}, getData: () => "assets/Row.xml" };
    const cell = element("td");
    cell.closest = () => ({ dataset: { listItemKey: list.children[0].key } });
    panel.fire("dragstart", { target: resource, dataTransfer: transfer, preventDefault() {} });
    modal.fire("dragover", { target: { closest: () => cell }, dataTransfer: transfer, preventDefault() {} });
    assert.equal(modal.getAttribute("data-list-item-drag"), "");
    assert.equal(cell.getAttribute("data-list-item-drop"), "");
    title.value = "Saved";
    title.fire("input");
    const save = namedButton(["Save", "Kaydet"]);
    const pending = save.click();
    assert.ok(locked.every(region => region.inert));
    assert.equal(body.getAttribute("aria-busy"), "true");
    assert.ok(!modal.inert && !feedback.inert && !footer.inert);
    assert.match(feedback.textContent, /^(Saving|Kaydediliyor)/);
    assert.equal(modal.getAttribute("data-list-item-drag"), undefined);
    assert.equal(cell.getAttribute("data-list-item-drop"), undefined);
    for (const labels of [["Close", "Kapat"], ["Cancel", "İptal"]]) namedButton(labels).click();
    let cancelPrevented = false;
    modal.fire("cancel", { preventDefault() { cancelPrevented = true; } });
    assert.equal(cancelPrevented, true);
    assert.equal(closes, 0);
    template.click();
    assert.equal(picks.length, 1);
    picks[0]("ui://fixture00stale");
    await save.click();
    assert.equal(submissions.length, 1);
    reject(new Error("Retry this save"));
    await pending;
    assert.equal(modal.open, true);
    assert.ok(locked.every(region => !region.inert));
    assert.equal(body.getAttribute("aria-busy"), undefined);
    assert.equal(focusRestored, 1);
    assert.equal(title.value, "Saved");
    assert.ok([...descendants(modal)].some((node) => node.textContent === "Retry this save"));
    picks[0]("ui://fixture00late");
    modal.fire("drop", { target: { closest: () => cell }, dataTransfer: transfer, preventDefault() {} });
    const retry = save.click();
    assert.equal(submissions.length, 2);
    assert.deepEqual(submissions[1], submissions[0]);
    assert.equal(submissions[1].defaultItem, "ui://fixture00row");
    assert.equal(submissions[1].rows[0].attrs.title, "Saved");
    resolve();
    await retry;
    assert.equal(closes, 1);
    assert.equal(modal.open, false);
    assert.ok(locked.every(region => !region.inert));
    assert.equal(focusRestored, 1);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("Edit Items preserves NPC-style line breaks and accepts new lines when saving list text", async () => {
  const source = `<list name="listDefaultDescription" defaultItem="ui://dvek2qrmub611bc">
    <item title="Embark on a daring voyage across the Azure Seas.&#xA;Discover hidden islands and ancient shipwrecks."
      name="description" selectedTitle="First&#xA;Second">
      <property target="caption" propertyId="0" value="Third&#xA;Fourth"/>
    </item>
  </list>`;
  const root = parseXml(source);
  const previousDocument = globalThis.document;
  const previousCSS = globalThis.CSS;
  globalThis.document = { body: element("body") };
  globalThis.CSS = { escape: (value) => value };
  try {
    let written;
    const modal = openListItemsDialog({ list: root, canEdit: true, element,
      button: (text, click) => Object.assign(element("button", "", text), { click }),
      resourceFor: () => undefined,
      submit({ rows, save }) {
        assert.equal(save, true);
        written = applyXmlOperations(source, listItemOperations(root, rows, xmlTag));
      },
    });
    modal.close = () => { modal.open = false; };
    const [inlineTitle, detailTitle] = [...descendants(modal)].filter(({ dataset }) => dataset.listItemText === "title");
    const [inlineName] = [...descendants(modal)].filter(({ dataset }) => dataset.listItemText === "name");
    const selectedTitle = [...descendants(modal)].find((node) => ["Selected title", "Seçili başlık"].includes(node.getAttribute("aria-label")));
    const customText = [...descendants(modal)].find((node) => node.getAttribute("aria-label") === "caption");
    const original = readListItems(root)[0];
    assert.equal(inlineName.tag, "input");
    assert.equal(inlineTitle.tag, "textarea");
    assert.equal(inlineTitle.value, original.attrs.title);
    inlineTitle.value += "\nInline addition";
    inlineTitle.fire("input");
    for (const [control, value] of [[detailTitle, inlineTitle.value], [selectedTitle, original.attrs.selectedTitle], [customText, original.properties[0].attrs.value]]) {
      assert.equal(control.tag, "textarea");
      assert.equal(control.value, value);
      control.value += "\nNext & last";
      control.fire("input");
    }
    const save = [...descendants(modal)].find((node) => ["Save", "Kaydet"].includes(node.textContent));
    assert.equal(inlineTitle.value, detailTitle.value);
    await save.click();
    assert.equal(modal.open, false);
    assert.equal((written.match(/&#10;/g) || []).length, 7);
    const [saved] = readListItems(parseXml(written));
    assert.equal(saved.attrs.title, original.attrs.title + "\nInline addition\nNext & last");
    assert.equal(saved.attrs.selectedTitle, "First\nSecond\nNext & last");
    assert.equal(saved.properties[0].attrs.value, "Third\nFourth\nNext & last");
    const clear = openListItemsDialog({ list: parseXml(written), canEdit: true, element,
      button: (text, click) => Object.assign(element("button", "", text), { click }),
      resourceFor: () => undefined,
      submit({ rows }) {
        assert.equal(rows[0].attrs.title, undefined);
        assert.equal(rows[0].attrs.selectedTitle, undefined);
        assert.equal(rows[0].properties[0].attrs.value, "");
      },
    });
    clear.close = () => { clear.open = false; };
    const controls = [...descendants(clear)];
    for (const input of controls.filter(({ tag }) => tag === "textarea")) {
      input.value = "";
      input.fire("input");
    }
    await controls.find((node) => ["Save", "Kaydet"].includes(node.textContent)).click();
    assert.equal(clear.open, false);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousCSS === undefined) delete globalThis.CSS;
    else globalThis.CSS = previousCSS;
  }
});

test("Edit Items writes exported Controller pages to the FairyGUI list item attribute", async () => {
  const source = '<list defaultItem="ui://fixture00row"><item controller="Style,1" controllers="Style,0,Style,unknown,Internal,1"/></list>';
  const list = parseXml(source);
  const template = parseXml('<component><controller name="Style" exported="true" pages="0,Home,1,Alt"/>' +
    '<controller name="Internal" pages="0,Home,1,Alt"/></component>');
  const before = globalThis.document;
  globalThis.document = { body: element("body") };
  try {
    let written;
    const modal = openListItemsDialog({ list, canEdit: true, element,
      button: (label, click) => Object.assign(element("button", "", label), { click }),
      resourceFor: () => ({ kind: "component", name: "Row" }), async loadTemplate() { return { root: template }; },
      submit({ rows }) { written = parseXml(applyXmlOperations(source, listItemOperations(list, rows, xmlTag))).children[0].attrs; },
    });
    await new Promise(setImmediate);
    const controls = [...descendants(modal)];
    const style = controls.find((node) => node.getAttribute("aria-label") === "Style");
    assert.equal(style.value, "0");
    assert.equal(controls.some((node) => node.getAttribute("aria-label") === "Internal"), false);
    const apply = controls.find(({ textContent }) => ["Apply", "Uygula"].includes(textContent));
    style.value = "1";
    style.fire("change");
    await apply.click();
    assert.deepEqual(written, { controller: "Style,1", controllers: "Style,1,Internal,1" });
    style.value = "";
    style.fire("change");
    await apply.click();
    assert.deepEqual(written, { controller: "Style,1", controllers: "Internal,1" });
  } finally {
    if (before === undefined) delete globalThis.document;
    else globalThis.document = before;
  }
});

test("Edit Items uses draft template types for selected fields, even when a stale row finishes loading", async () => {
  const source = `<list defaultItem="ui://fixture00draft">
    <item/><item url="ui://fixture00plain"/><item url="ui://fixture00missing"/>
  </list>`;
  const list = parseXml(source);
  const before = globalThis.document;
  globalThis.document = { body: element("body") };
  try {
    const pending = [];
    let written;
    const modal = openListItemsDialog({ list, canEdit: true, element,
      button: (label, click) => Object.assign(element("button", "", label), { click }),
      resourceFor: (url) => url && { kind: "component", name: url, extension: url === list.attrs.defaultItem ? "Component" : "Button" },
      loadTemplate: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
      submit({ rows }) { written = applyXmlOperations(source, listItemOperations(list, rows, xmlTag)); },
    });
    const controls = () => [...descendants(modal)];
    const select = (index) => controls().find(({ dataset }) => dataset.listItemKey === list.children[index].key).fire("click");
    const field = (...labels) => controls().find((node) => node.tag === "label" && labels.includes(node.children[0]?.textContent));
    const selectedTitle = () => field("Selected title", "Seçili başlık");
    const selectedIcon = () => field("Selected icon", "Seçili ikon");
    const button = parseXml('<component extention="Button"/>');
    const plain = parseXml('<component/>');

    select(1);
    pending.shift().resolve({ root: button });
    await new Promise(setImmediate);
    assert.equal(selectedTitle().hidden, true);
    pending.shift().resolve({ root: plain });
    await new Promise(setImmediate);
    assert.equal(selectedIcon().hidden, true);

    select(2);
    pending.shift().reject(new Error("Template unavailable"));
    await new Promise(setImmediate);
    assert.equal(selectedTitle().hidden, false);

    select(0);
    pending.shift().resolve({ root: button });
    await new Promise(setImmediate);
    assert.equal(selectedIcon().hidden, false);
    assert.equal(selectedTitle().hidden, false);
    const input = selectedTitle().children[1];
    input.value = "Draft button state";
    input.fire("input");
    await controls().find(({ textContent }) => ["Apply", "Uygula"].includes(textContent)).click();
    assert.equal(parseXml(written).children[0].attrs.selectedTitle, "Draft button state");
  } finally {
    if (before === undefined) delete globalThis.document;
    else globalThis.document = before;
  }
});

test("Edit Items resets Party list text and icon overrides to their template while preserving explicit blanks", async () => {
  const source = `<list name="listPartyMembers" defaultItem="ui://dvek2qrmcrew45" overflow="hidden">
    <relation target="n13_crew" sidePair="top-bottom"/>
    <item name="partyMember2" controllers="cMemberState,0">
      <property target="titleName" propertyId="0" value="playerName2"/>
      <property target="memberNumber" propertyId="0" value="2"/>
      <property target="memberPlatter" propertyId="1" value="ui://dvek2qrmv2129bebd91a"/>
      <property target="memberDivider" propertyId="1" value="ui://dvek2qrmjd4k1ay"/>
      <futureData token='retain-me'/>
    </item>
  </list>`;
  const root = parseXml(source);
  const [original] = readListItems(root);
  const definition = parseXml(`<component>
    <controller name="cMemberState" exported="true" pages="0,Member,1,Leader"/>
    <displayList><text name="titleName" text="playerName1"/>
      <loader name="memberPlatter" url="ui://dvek2qrmv2125f78fbcb"/></displayList>
    <customProperty target="titleName" propertyId="0"/>
    <customProperty target="memberNumber" propertyId="0"/>
    <customProperty target="memberPlatter" propertyId="1"/>
    <customProperty target="memberDivider" propertyId="1"/>
  </component>`);
  const previousDocument = globalThis.document;
  globalThis.document = { body: element("body") };
  try {
    let submitted;
    const modal = openListItemsDialog({ list: root, canEdit: true, element,
      button: (text, click) => Object.assign(element("button", "", text), { click }),
      resourceFor: (url) => url === root.attrs.defaultItem ? { kind: "component", packageName: "GamePackage", name: "labelPartyMember" } : undefined,
      async loadTemplate() { return { root: definition }; },
      submit(values) { submitted = structuredClone(values); },
    });
    const control = (target) => [...descendants(modal)].find((node) => node.getAttribute("aria-label") === target);
    const reset = (target) => [...descendants(modal)].find((node) => node.tag === "button" &&
      node.getAttribute("aria-label")?.startsWith(target + " ·"));
    const apply = [...descendants(modal)].find((node) => ["Apply", "Uygula"].includes(node.textContent));
    await new Promise(setImmediate);
    assert.equal(control("titleName").value, "playerName2");
    assert.equal(control("memberPlatter").title, "ui://dvek2qrmv2129bebd91a");
    reset("titleName").click();
    await new Promise(setImmediate);
    assert.equal(reset("titleName").hidden, true);
    assert.ok(control("titleName").placeholder);
    reset("memberPlatter").click();
    await new Promise(setImmediate);
    assert.equal(reset("memberPlatter").hidden, true);
    assert.notEqual(control("memberPlatter").title, "ui://dvek2qrmv2129bebd91a");
    await apply.click();
    const preview = structuredClone(root);
    showListItemDraft(preview, submitted.rows);
    assert.deepEqual(readListItems(preview), submitted.rows);
    const changes = listItemOperations(root, submitted.rows, xmlTag);
    assert.deepEqual(changes, [0, 2].map(index => ({ type: "remove", key: original.properties[index].key })));
    const saved = applyXmlOperations(source, changes);
    assert.ok(saved.includes("<futureData token='retain-me'/>"));
    const [restored] = readListItems(parseXml(saved));
    assert.deepEqual(restored.attrs, original.attrs);
    assert.deepEqual(restored.properties.map(({ attrs }) => attrs.target), ["memberNumber", "memberDivider"]);
    const title = control("titleName");
    title.value = "";
    title.fire("input");
    assert.equal(reset("titleName").hidden, false);
    await apply.click();
    const blank = applyXmlOperations(source, listItemOperations(root, submitted.rows, xmlTag));
    const [reauthored] = readListItems(parseXml(blank));
    assert.equal(reauthored.properties.find(({ attrs }) => attrs.target === "titleName")?.attrs.value, "", blank);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

function createListFromEditor(type, common, at = null) {
  const source = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
  const showAdd = source.slice(source.indexOf("function showAdd("), source.indexOf("function pauseTimeline("));
  const writeXml = source.slice(source.indexOf("function escapeXml("), source.indexOf("function pendingControllerPlan("));
  const xml = `<component><displayList><list id="old" autoClearItems="false" future='keep'/></displayList></component>`;
  const root = parseXml(xml);
  let form, operation;
  runInNewContext(writeXml + showAdd + "\nshowAdd(at ? type : 'instance', at);", {
    type, at, current: { root }, effectiveRoot: () => root, busy: false, opening: false, activeKey: root.key, groupScope: null,
    catalog: { settings: { Common: common } },
    t: (_tr, en) => en, displayType: (name) => name,
    editable: () => true, isCanvasEdit: () => true, typeOf: () => "Component",
    findNode: (node, key) => [node, ...descendants(node)].find((entry) => entry.key === key),
    child: (node, tag) => node.children.find((entry) => entry.tag === tag),
    buildCanvasGroups, geometrySourceValue, isTreeList, element,
    options: (_values, value) => ({ value }),
    button: (_text, click) => ({ click }),
    dialog: (_title, fields) => { form = fields; },
    structural: (change) => { operation = change; },
    newNodeId: () => "created",
    $: () => ({ close() {} }),
  });
  assert.ok(form);
  const [selector, name, , add] = form;
  if (!at) {
    selector.value = type;
    name.value = "New list";
  }
  add.click();
  assert.equal(operation?.type, "insert");
  const saved = applyXmlOperations(xml, [operation]);
  assert.ok(saved.includes("future='keep'"));
  const [existing, created] = parseXml(saved).children[0].children;
  assert.equal(existing.attrs.autoClearItems, "false");
  return created;
}

test("existing list publish flags are independent of the project default and untouched XML stays intact", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { body: element("body") };
  try {
    for (const [tree, value, projectDefault, expected] of [
      [false, null, true, false],
      [false, "false", true, false],
      [false, "true", false, true],
      [false, " TrUe ", false, true],
      [false, "1", true, false],
      [true, null, true, false],
    ]) {
      const attrs = { ...(tree && { treeView: "true" }), ...(value !== null && { autoClearItems: value }), future: "retain" };
      const xml = xmlTag("list", attrs, "<extension data='keep'/>");
      const list = parseXml(xml);
      let submitted;
      const button = (label, click) => Object.assign(element("button", "", label), { click });
      const modal = openListItemsDialog({ list, canEdit: true, common: { listClearOnPublish: projectDefault },
        element, button, submit(values) { submitted = values; } });
      const controls = [...descendants(modal)];
      const checkbox = controls.find(({ type }) => type === "checkbox");
      const apply = controls.find(({ textContent }) => ["Apply", "Uygula"].includes(textContent));
      assert.equal(checkbox.checked, expected);
      await apply.click();
      assert.equal(submitted.autoClearItems, value);

      checkbox.checked = !expected;
      checkbox.fire("change");
      await apply.click();
      const saved = applyXmlOperations(xml, [{ type: "set", key: list.key, attribute: "autoClearItems", value: submitted.autoClearItems }]);
      assert.equal(parseXml(saved).attrs.future, "retain");
      assert.ok(saved.includes("<extension data='keep'/>"));
      assert.equal(submitted.autoClearItems, expected ? null : "true");
      assert.equal(parseXml(saved).attrs.autoClearItems, expected ? undefined : "true");

      checkbox.checked = expected;
      checkbox.fire("change");
      await apply.click();
      assert.equal(submitted.autoClearItems, value);
    }
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("new lists and trees use the project publish default through the editor's actual insert command", () => {
  for (const [type, common, at, flag] of [
    ["list", { listClearOnPublish: true }, null, "true"],
    ["list", { listClearOnPublish: true }, [10, 20], "true"],
    ["list", { listClearOnPublish: false }, null, undefined],
    ["list", undefined, null, undefined],
    ["tree", { listClearOnPublish: true }, null, "true"],
    ["tree", { listClearOnPublish: false }, null, undefined],
  ]) {
    const created = createListFromEditor(type, common, at);
    assert.equal(created.tag, "list");
    assert.equal(created.attrs.treeView, type === "tree" ? "true" : undefined);
    assert.equal(created.attrs.autoClearItems, flag);
    assert.equal(created.attrs.xy, at ? "10,20" : "0,0");
  }
});
