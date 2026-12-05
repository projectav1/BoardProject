import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { applyXmlOperations, parseXml } from "../lib/fairy-project.mjs";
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
    child: (node, name) => node?.children.find(child => child.tag === name),
    referencedComponent: ({ attrs }) => models.get(attrs.src),
    loadComponent: async path => models.get(path),
  };
  runInNewContext(source.slice(source.indexOf("const labelInputFields ="), source.indexOf("function labelInputSettings(")), state);
  return { state, models };
}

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
  const { defaults, input } = await state.compositeTemplateDefaults(models.get("outer"), 22);
  assert.equal(input, true);
  assert.equal(defaults.titleColor, "#ff0000");
  assert.equal(defaults.titleFontSize, "22");
  assert.equal(defaults.maxLength, "3");
  assert.equal(defaults.password, "true");
  assert.equal((await state.compositeTemplateDefaults(models.get("plain"), 22)).input, false);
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
    const { defaults } = await state.compositeTemplateDefaults(resource, 31);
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
    const { defaults } = await state.compositeTemplateDefaults(resource, 31);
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
