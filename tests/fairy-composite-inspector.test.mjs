import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { applyXmlOperations, parseXml } from "../lib/fairy-project.mjs";
import { fairyObjectType } from "../widgets/studio/fairy-preview.mjs";
import { colorFields, fieldChoices, fieldLabels, nativeExtensionDefault, nativeExtensionFields, nativeNumberLimits,
  numericField, numericLiteral, propertyFields, sourceChoices } from "../widgets/studio/fairy-fields.mjs";

const source = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");

test("composite Inspector follows the native definition and instance field order", () => {
  assert.deepEqual(nativeExtensionFields, {
    Button: {
      definition: ["mode", "sound", "volume", "downEffect", "downEffectValue"],
      instance: ["checked", "title", "selectedTitle", "titleColor", "titleFontSize", "icon", "selectedIcon", "sound", "volume", "controller", "page"],
    },
    Label: { definition: [], instance: ["title", "titleColor", "titleFontSize", "icon", "sound", "volume"] },
    Slider: { definition: ["titleType", "reverse", "wholeNumbers", "changeOnClick"], instance: ["min", "max", "value"] },
    ProgressBar: { definition: ["titleType", "reverse"], instance: ["min", "max", "value", "sound", "volume"] },
    ScrollBar: { definition: ["fixedGripSize"], instance: [] },
    ComboBox: {
      definition: ["dropdown"], instance: ["title", "titleColor", "icon", "visibleItemCount", "direction", "selectionController", "sound", "volume"],
    },
  });
  assert.deepEqual(propertyFields.ComboBoxItem, ["title", "icon", "value"]);
  assert.equal(nativeExtensionDefault(parseXml("<ScrollBar/>"), "fixedGripSize", "definition"), "false");
  assert.equal(nativeExtensionDefault(parseXml('<Button downEffect="scale"/>'), "downEffectValue", "definition"), "0.8");
});

function inspector() {
  const element = (tag) => ({ tag, children: [], handlers: {},
    append(...children) { this.children.push(...children); },
    setAttribute() {},
    addEventListener(name, callback) { this.handlers[name] = callback; },
  });
  const models = new Map();
  const state = {
    t: (_tr, en) => en, element, fieldLabels, fieldChoices, sourceChoices,
    field: (label, control, reset) => ({ label, control, reset }),
    options: (choices, value) => Object.assign(element("select"), { choices, value }),
    renderInspector() {},
    propertyInput: (_node, _attribute, _change, context) => Object.assign(element("div"), { context }),
    catalog: { settings: { Common: { textColor: "#123456", fontSize: 16, buttonClickSound: "ui://audio" } } },
    child: (node, name) => node?.children.find(child => child.tag === name), fairyObjectType,
    referencedComponent: ({ attrs }) => models.get(attrs.src),
    loadComponent: async path => models.get(path),
  };
  runInNewContext(source.slice(source.indexOf("const labelInputFields ="), source.indexOf("function labelInputSettings(")), state);
  return { state, models };
}

test("ComboBox starting title follows edits and can only identify the first matching row", () => {
  const { state } = inspector();
  let xml = '<component extention="ComboBox"><ComboBox><item value="first"/><item title="Alpha" value="second"/>' +
    '<item title="Beta" value="third"/></ComboBox></component>';
  let panels;
  Object.assign(state, {
    current: { path: "ComboBox.xml" }, editable: () => true, isCanvasEdit: () => true, typeOf: () => "ComboBox",
    effectiveRoot: () => parseXml(xml), findNode: (root) => root,
    propertyFields, propertyInput: (_node, attribute, change) => ({ attribute, change }),
    button: (label, click) => ({ label, click, hidden: false }),
    dialog: (_title, content) => { panels = content; },
    prepareSet(key, attribute, value) {
      xml = applyXmlOperations(xml, [{ type: "set", key, attribute, value }]);
      return true;
    },
  });
  runInNewContext(source.slice(source.indexOf("function openComboBoxItems("), source.indexOf("const typedTransitionValues")),
    state);
  state.openComboBoxItems("0");
  const rows = panels.filter(({ tag }) => tag === "details");
  const start = (index) => rows[index].children[2].children.find((button) => button.label === "Use as starting title");
  const available = () => Array.from(rows, (_, index) => Boolean(start(index) && !start(index).hidden));
  const rename = (index, title) => rows[index].children[1].children.find((field) => field.attribute === "title").change("title", title);
  assert.deepEqual(available(), [false, true, true]);
  rename(0, "Alpha");
  rename(2, "Alpha");
  assert.deepEqual(available(), [true, false, false]);
  start(2).click();
  assert.equal(parseXml(xml).children[0].attrs.title, undefined);
  rename(0, null);
  rename(2, "Delta");
  assert.deepEqual(available(), [false, true, true]);
  start(2).click();
  const metadata = parseXml(xml).children[0];
  assert.equal(metadata.attrs.title, "Delta");
  assert.deepEqual(metadata.children.map(({ attrs }) => attrs.value), ["first", "second", "third"]);
});

test("Button override switches preserve inherited values and allow clearing each override", () => {
  const { state } = inspector();
  const settings = parseXml('<Button volume="60" titleColor="#abcdef"/>');
  const calls = [];
  const change = (attribute, value) => calls.push([attribute, value]);
  const context = { extensionDefaults: { titleColor: "#123456", titleFontSize: "16", sound: "ui://audio", volume: "100" } };
  const color = state.compositeOverrideField(settings, "titleColor", change, context, true);
  const font = state.compositeOverrideField(settings, "titleFontSize", change, context, true);
  const sound = state.compositeOverrideField(settings, "sound", change, context, true);
  assert.equal(color.context.fieldEditable, true);
  assert.equal(font.context.fieldEditable, false);
  color.children[0].checked = false;
  color.children[0].handlers.change();
  for (const field of [font, sound]) {
    field.children[0].checked = true;
    field.children[0].handlers.change();
  }
  assert.deepEqual(calls, [["titleColor", null], ["titleFontSize", "16"], ["sound", "ui://audio"]]);

  const flag = state.compositeCheck(parseXml("<Slider/>"), "changeOnClick", change, true, "true");
  assert.equal(flag.control.checked, true);
  flag.control.checked = false;
  flag.control.handlers.change();
  assert.deepEqual(calls.at(-1), ["changeOnClick", "false"]);
});

test("Label input settings inherit the named text input through nested component templates", async () => {
  const { state, models } = inspector();
  for (const [path, xml] of [
    ["outer", '<component extention="Label"><displayList><component name="title" src="nested"><Label titleColor="#ff0000" maxLength="3"/></component></displayList></component>'],
    ["nested", '<component extention="Label"><displayList><text name="title" input="true" password="true" fontSize="22" maxLength="10"/></displayList></component>'],
    ["plain", '<component extention="Label"><displayList><text name="title"/></displayList></component>'],
  ]) {
    models.set(path, { path, kind: "component", extension: "Label", root: parseXml(xml) });
  }
  const { defaults, input } = await state.compositeTemplateDefaults(models.get("outer"), state.loadComponent);
  assert.equal(input, true);
  assert.equal(defaults.titleColor, "#ff0000");
  assert.equal(defaults.titleFontSize, "22");
  assert.equal(defaults.maxLength, "3");
  assert.equal(defaults.password, "true");
  assert.equal((await state.compositeTemplateDefaults(models.get("plain"), state.loadComponent)).input, false);
});

test("inherited Inspector values use the same open template drafts as the canvas", async () => {
  const { state, models } = inspector();
  const outer = '<component extention="Button"><Button volume="50"/><displayList><component name="title" src="nested"/></displayList></component>';
  const inner = '<component extention="Label"><displayList><text name="title" text="Saved" fontSize="16"/></displayList></component>';
  const saved = new Map();
  const views = new Map();
  function add(path, xml, edits) {
    const root = parseXml(xml);
    const resource = { path, root, kind: "component", hash: path + "-saved" };
    saved.set(root, xml);
    models.set(path, resource);
    views.set(path, { hash: resource.hash, draft: new Map(edits(root).map((edit) => [edit.attribute, { type: "set", ...edit }])) });
    return resource;
  }
  const resource = add("outer", outer, (root) => [{ key: root.children[0].key, attribute: "volume", value: "75" }]);
  const template = add("nested", inner, (root) => {
    const key = root.children[0].children[0].key;
    return [{ key, attribute: "text", value: "Draft" }, { key, attribute: "fontSize", value: "24" }, { key, attribute: "input", value: "true" }];
  });
  Object.assign(state, {
    workspace: {}, historicalRevision: null, openComponents: views, tabHasDraft: (view) => Boolean(view?.draft.size),
    controllerEdits: () => [],
    rootWithFields: (_apply, _transient, root, draft) => parseXml(applyXmlOperations(saved.get(root), [...draft.values()])),
  });
  runInNewContext(source.slice(source.indexOf("const previewDraftRoots ="), source.indexOf("function loadEditorMetadata(")), state);
  const draft = await state.compositeTemplateDefaults(resource, state.previewComponentLoader(22));
  assert.deepEqual([draft.defaults.title, draft.defaults.titleFontSize, draft.defaults.volume, draft.input], ["Draft", "24", "75", true]);
  assert.equal(template.root.children[0].children[0].attrs.text, "Saved");

  state.historicalRevision = 21;
  const historical = await state.compositeTemplateDefaults(resource, state.previewComponentLoader(21));
  assert.deepEqual([historical.defaults.title, historical.defaults.titleFontSize, historical.defaults.volume, historical.input],
    ["Saved", "16", "50", false]);
});

test("a nested title override of zero is inherited and can be explicitly copied or reset", async () => {
  const { state, models } = inspector();
  models.set("nested", { path: "nested", kind: "component", extension: "Label",
    root: parseXml('<component extention="Label"><displayList><text name="title" fontSize="24"/></displayList></component>') });
  for (const extension of ["Button", "Label"]) {
    assert.deepEqual(nativeNumberLimits(parseXml(`<${extension}/>`), "titleFontSize"),
      nativeNumberLimits(parseXml("<text/>"), "fontSize"));
    const resource = { path: extension, kind: "component", extension, root: parseXml(`
      <component extention="${extension}"><displayList>
        <component name="title" src="nested"><Label titleFontSize="0"/></component>
      </displayList></component>`) };
    models.set(resource.path, resource);
    const { defaults } = await state.compositeTemplateDefaults(resource, state.loadComponent);
    assert.equal(defaults.titleFontSize, "0");

    let xml = `<${extension}/>`;
    function field() {
      return state.compositeOverrideField(parseXml(xml), "titleFontSize", (attribute, value) => {
        xml = applyXmlOperations(xml, [{ type: "set", key: "0", attribute, value }]);
      }, { extensionDefaults: defaults }, true);
    }
    const inherited = field();
    assert.equal(inherited.context.fieldEditable, false);
    inherited.children[0].checked = true;
    inherited.children[0].handlers.change();
    assert.equal(parseXml(xml).attrs.titleFontSize, "0");

    const overridden = field();
    assert.equal(overridden.context.fieldEditable, true);
    overridden.children[0].checked = false;
    overridden.children[0].handlers.change();
    assert.equal(parseXml(xml).attrs.titleFontSize, undefined);
  }
});

test("Button and Label title controls inherit template text and preserve authored empty overrides", async () => {
  const { state, models } = inspector();
  Object.assign(state, { colorFields, nativeNumberLimits, numericField, numericLiteral, paintReference: new Set(),
    tupleFields: {}, isSkeletonLoader: () => false, editable: () => true, isCanvasEdit: () => true });
  runInNewContext(source.slice(source.indexOf("function propertyInput("), source.indexOf("async function setDropdownTemplate(")), state);

  const cases = [
    { extension: "Button", template: '<text name="title" text="Filter Items"/>', expected: "Filter Items", control: "input" },
    { extension: "Label", template: '<component name="title" src="nested"/>', expected: "First line\nSecond line", control: "textarea" },
  ];
  models.set("nested", { path: "nested", kind: "component", extension: "Label",
    root: parseXml('<component extention="Label"><displayList><text name="title" text="First line&#xA;Second line"/></displayList></component>') });
  for (const { extension, template, expected, control } of cases) {
    const resource = { path: extension, kind: "component", extension,
      root: parseXml(`<component extention="${extension}"><displayList>${template}</displayList></component>`) };
    models.set(resource.path, resource);
    const { defaults } = await state.compositeTemplateDefaults(resource, state.loadComponent);
    let xml = `<${extension}/>`;
    const titleField = (canEdit = true) => state.propertyInput(parseXml(xml), "title", (attribute, value) => {
      xml = applyXmlOperations(xml, [{ type: "set", key: "0", attribute, value }]);
    }, { extensionDefaults: defaults, fieldEditable: canEdit });
    const inherited = titleField();
    assert.equal(inherited.control.tag, control);
    assert.equal(inherited.control.value, expected);
    assert.equal(inherited.reset, null);
    assert.equal(titleField(false).control.disabled, true);

    inherited.control.value = "";
    inherited.control.handlers.change();
    assert.equal(parseXml(xml).attrs.title, "");
    assert.equal(titleField().control.value, "");
    titleField().reset();
    assert.equal(parseXml(xml).attrs.title, undefined);
    assert.equal(titleField().control.value, expected);
  }
});
