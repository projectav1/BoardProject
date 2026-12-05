import { t } from "./fairy-i18n.mjs";
import { fieldChoices, numericLiteral, sourceColor } from "./fairy-fields.mjs";
import { isSkeletonLoader, skeletonOptions } from "./fairy-skeleton.mjs";
import { defaultEaseCurve } from "./fairy-curve.mjs";

const gearTypes = [
  ["gearDisplay", "Display"], ["gearDisplay2", "Display-2"], ["gearXY", "Position"],
  ["gearSize", "Size"], ["gearColor", "Color"], ["gearLook", "Look"], ["gearText", "Text"],
  ["gearIcon", "Icon"], ["gearAni", "Animation"], ["gearFontSize", "Font Size"],
];
const lookFields = [
  [t("Opaklık", "Opacity"), "opacity"], [t("Dönüş", "Rotation"), "int"],
  [t("Gri tonlama", "Grayed"), "bool"], [t("Dokunulabilir", "Touchable"), "bool"]
];
const positionFields = [["X", "int"], ["Y", "int"]];
const schemas = {
  gearXY: positionFields,
  gearSize: [[t("Genişlik", "Width"), "size"], [t("Yükseklik", "Height"), "size"], [t("Ölçek X", "Scale X")], [t("Ölçek Y", "Scale Y")]],
  gearColor: [[t("Renk", "Color"), "color"], [t("Kontur rengi", "Stroke color"), "color"]],
  gearLook: lookFields,
  gearText: [[t("Metin", "Text"), "text"]],
  gearIcon: [[t("İkon", "Icon"), "icon"]],
  gearAni: [[t("Kare", "Frame"), "size"], [t("Oynat", "Play"), "playing"]],
  gearFontSize: [[t("Yazı boyutu", "Font size"), "size"]],
};
const skeletonAnimationFields = [...schemas.gearAni, [t("Animasyon", "Animation"), "animation"], [t("Skin", "Skin"), "skin"]];
const scalar = new Set(["gearText", "gearIcon", "gearFontSize"]);
const tweenable = new Set(["gearXY", "gearSize", "gearColor", "gearLook"]);
const booleanChoices = [["1", t("Evet", "Yes")], ["0", t("Hayır", "No")]];
const basePage = "base";
let lastSelection;
let copiedGear;

const nativeTag = (tag) => tag === "gearAnimation" ? "gearAni" : tag;
const valueParts = (type, value) => scalar.has(type) ? [value] : value.split(",");
const splitPair = (value) => value?.split(",") || [];
const nativeBoolean = (value, fallback) => value === undefined ? fallback : ["1", "true"].includes(value) ? "1" : "0";

export function isControlGear(tag) {
  return gearTypes.some(([type]) => type === nativeTag(tag));
}

function controlPages(controller) {
  const tokens = splitPair(controller?.attrs.pages);
  const pages = [];
  for (let index = 0; index + 1 < tokens.length; index += 2) {
    const [id, name] = tokens.slice(index, index + 2);
    if (id && !pages.some((page) => page.id === id)) pages.push({
      id,
      label: name ? `${name} · ${id}` : t(`Sayfa ${id}`, `Page ${id}`)
    });
  }
  return pages;
}

export function gearOwnerValue(type, node, owner, definition, intrinsicSize, defaults = {}) {
  const attrs = node.attrs;
  const isTextExtension = ({ tag }) => ["Button", "Label", "ComboBox"].includes(tag);
  const settings = node.children.find(isTextExtension);
  const templateSettings = definition?.children.find(isTextExtension);
  const displayList = definition?.children.find(({ tag }) => tag === "displayList")?.children;
  const title = displayList?.find(({ attrs }) => attrs.name === "title");
  const titleSettings = title?.children.find(isTextExtension);
  const icon = displayList?.find(({ attrs }) => attrs.name === "icon");
  const text = ["text", "richtext", "inputtext"].includes(node.tag);
  const [x = "0", y = "0"] = splitPair(attrs.xy);
  const [width, height] = splitPair(attrs.size || definition?.attrs.size || intrinsicSize);
  const [scaleX = "1", scaleY = "1"] = splitPair(attrs.scale);
  const [parentWidth, parentHeight] = splitPair(owner.attrs.size).map(Number);
  switch (type) {
    case "gearXY": return [x, y, parentWidth > 0 ? String(Number(x) / parentWidth) : undefined,
      parentHeight > 0 ? String(Number(y) / parentHeight) : undefined];
    case "gearSize": return [width, height, scaleX, scaleY];
    case "gearLook": return [attrs.alpha ?? "1", attrs.rotation ?? "0", nativeBoolean(attrs.grayed, "0"), nativeBoolean(attrs.touchable, "1")];
    case "gearColor": return [
      attrs.color ?? attrs.fillColor ?? settings?.attrs.titleColor ?? templateSettings?.attrs.titleColor ?? titleSettings?.attrs.titleColor ??
        title?.attrs.color ?? (text || title ? defaults.textColor || "#000000" : settings || templateSettings ? "#000000" : "#ffffff"),
      attrs.strokeColor ?? title?.attrs.strokeColor ?? "#000000",
    ];
    case "gearText": return [attrs.text ?? settings?.attrs.title ?? templateSettings?.attrs.title ?? titleSettings?.attrs.title ?? title?.attrs.text ?? ""];
    case "gearIcon": return [attrs.url ?? settings?.attrs.icon ?? templateSettings?.attrs.icon ?? icon?.attrs.url ?? ""];
    case "gearAni": {
      const fields = [attrs.frame ?? "0", nativeBoolean(attrs.playing, "1") === "1" ? "p" : "s"];
      if (isSkeletonLoader(node.tag)) {
        const { animationName, skinName } = skeletonOptions(attrs);
        fields.push(animationName ?? "", skinName ?? "");
      }
      return fields;
    }
    case "gearFontSize": return [attrs.fontSize ?? settings?.attrs.titleFontSize ?? templateSettings?.attrs.titleFontSize ?? titleSettings?.attrs.titleFontSize ??
      title?.attrs.fontSize ?? (text || title ? String(defaults.fontSize ?? 12) : "0")];
    default: return [];
  }
}

function pageRecords(attrs) {
  const ids = attrs.pages ? attrs.pages.split(",") : [];
  const values = attrs.values?.split("|") ?? [];
  const editable = (ids.length === 0 && attrs.values === "" || values.length <= ids.length) &&
    ids.every(Boolean) && new Set(ids).size === ids.length;
  return { ids, values, editable };
}

// Native FairyGUI stores controller page IDs and values in parallel lists.
export function setControlPageValue(attrs, page, value) {
  const { ids, values, editable } = pageRecords(attrs);
  if (!editable || !page || value?.includes("|")) return null;
  if (!ids.includes(page)) {
    if (value === null) return null;
    ids.push(page);
  }
  const index = ids.indexOf(page);
  if (value === null) {
    ids.splice(index, 1);
    values.splice(index, 1);
  } else {
    while (values.length < index) values.push("");
    values[index] = value;
  }
  return { pages: ids.join(",") || null, values: values.length ? values.join("|") : null };
}

export function createControlPanel({ node, owner, controllers, identity, preferredGear, canEdit, stage, bindNumber, resolveOwner, defaults,
  pickIcon, skeletonChoices, element, options, field, section, button }) {
  const ownGears = new Map();
  for (const gear of node.children) {
    if (isControlGear(gear.tag) && !ownGears.has(nativeTag(gear.tag))) ownGears.set(nativeTag(gear.tag), gear);
  }
  if (!controllers.length && !ownGears.size) return null;
  const remembered = lastSelection?.identity === identity ? lastSelection : null;
  let type = preferredGear ? nativeTag(preferredGear.tag) : remembered?.type ?? ownGears.keys().next().value ?? "gearDisplay";
  let pageKey = remembered?.type === type ? remembered.pageKey : basePage;
  let details = {};
  let curveDialog;
  const body = element("div", "property-stack");
  const panel = section("Control", [body]);

  function render() {
    const gear = ownGears.get(type);
    const attrs = gear?.attrs ?? {};
    const tag = gear?.tag ?? type;
    const display = type === "gearDisplay" || type === "gearDisplay2";
    const controller = controllers.find((entry) => entry.attrs.name === attrs.controller);
    const pages = controlPages(controller);
    const pageIds = pages.map(({ id }) => id);
    const pageOptions = pages.map(({ id, label }) => [`page:${id}`, label]);
    if (!display) pageOptions.unshift([basePage, t("Temel değer", "Base value")]);
    if (!pageOptions.some(([key]) => key === pageKey)) {
      const active = pages[Number(controller?.attrs.selected || 0)];
      pageKey = display && active ? `page:${active.id}` : pageOptions[0]?.[0];
    }
    lastSelection = { identity, type, pageKey };
    const page = pageKey?.startsWith("page:") ? pageKey.slice(5) : null;
    const records = pageRecords(attrs);
    const changed = (patch) => {
      if (!canEdit || !patch || !stage(gear, tag, patch)) return false;
      for (const [name, value] of Object.entries(patch)) {
        if (value === null) delete attrs[name];
        else attrs[name] = value;
      }
      if (!gear) ownGears.set(type, { key: node.key + ":draft", tag, attrs, children: [] });
      return true;
    };

    const note = element("p", "empty-note");
    note.hidden = true;
    note.setAttribute("role", "status");
    const showIssue = (text) => { note.textContent = text; note.hidden = !text; };
    const fields = [];
    const numberField = (label, kind, value, enabled, write, attribute, patch) => {
      const input = gearInput(kind, value, enabled, element, write, showIssue, Boolean(bindNumber));
      const row = field(label, input);
      if (enabled && input.type === "number") bindNumber?.(input, row.firstElementChild, {
        gear, tag, attribute, write, patch, increment: ["int", "size"].includes(kind) ? 1 : .01,
      });
      return row;
    };
    const choose = (label, choices, value, onChange, enabled = canEdit, reset) => {
      const entries = value !== undefined && !choices.some(([key]) => key === value) ? [...choices, [value, t(`Kaynak · ${value}`, `Source · ${value}`)]] : choices;
      const select = options(entries, value);
      select.disabled = !enabled;
      select.addEventListener("change", () => { if (!select.disabled) onChange(select.value, select); });
      return field(label, select, reset);
    };
    const nameCounts = new Map();
    for (const { attrs: data } of controllers) {
      if (data.name) nameCounts.set(data.name, (nameCounts.get(data.name) ?? 0) + 1);
    }
    const controllerOptions = [["", t("Bağ yok", "Unbound")], ...[...nameCounts].filter(([, count]) => count === 1).map(([name]) => [name, name])];
    const gearOptions = gearTypes.map(([key, label]) => [key,
      ownGears.get(key)?.attrs.controller ? t(`${label} · Bağlı`, `${label} · Linked`) : label
    ]);
    fields.push(choose(t("Özellik", "Property"), gearOptions, type, (value) => {
      type = value;
      pageKey = basePage;
      render();
    }, true));
    fields.push(choose("Controller", controllerOptions, attrs.controller ?? "", (value, select) => {
      if (value === (attrs.controller ?? "")) return;
      const hasPages = Boolean(value && (attrs.pages || attrs.values));
      if (hasPages && !globalThis.confirm(t(
        "Controller değiştiğinde bu özelliğin sayfa eşlemeleri kaldırılacak. Devam edilsin mi?",
        "Changing the controller clears this property's page mappings. Continue?"
      ))) {
        select.value = attrs.controller ?? "";
        return;
      }
      if (changed(hasPages ? { controller: value, pages: null, values: null } : { controller: value || null })) {
        pageKey = basePage;
        render();
      }
    }, canEdit && (Boolean(gear) || controllerOptions.length > 1)));

    if (controller && pageOptions.length) fields.push(choose(t("Sayfa", "Page"), pageOptions, pageKey, (value) => {
      pageKey = value;
      render();
    }, true));

    if (display && controller) {
      const shown = !records.ids.length || records.ids.includes(page);
      if (page !== null) fields.push(choose(t("Görünürlük", "Visibility"), [["1", t("Görünür", "Visible")], ["0", t("Gizli", "Hidden")]], shown ? "1" : "0", (value, select) => {
        const ids = records.ids.length ? [...records.ids] : [...pageIds];
        const next = value === "1" ? [...new Set([...ids, page])] : ids.filter((id) => id !== page);
        if (!next.length) {
          select.value = shown ? "1" : "0";
          showIssue(t(
            "Boş sayfa listesi FairyGUI'de her sayfayı görünür yapar. En az bir sayfayı görünür bırak.",
            "An empty page list makes every page visible in FairyGUI. Keep at least one page visible."
          ));
        } else if (changed({ pages: next.join(",") })) render();
      }, canEdit && records.editable));
      if (type === "gearDisplay2") fields.push(choose(t("Display ile birleştir", "Combine with Display"), [["0", t("VE", "AND")], ["1", t("VEYA", "OR")]], attrs.condition ?? "0", (value) => {
        if (value !== (attrs.condition ?? "0")) changed({ condition: value });
      }));
      if (canEdit && records.ids.length && records.editable) fields.push(button(t("Her sayfada göster", "Show on every page"), () => { if (changed({ pages: null })) render(); }, null, "quiet"));
    }

    if (!display && controller) {
      const percent = type === "gearXY" && ["true", "1"].includes(attrs.positionsInPercent);
      const skeletalAnimation = type === "gearAni" && isSkeletonLoader(node.tag);
      const schema = skeletalAnimation ? skeletonAnimationFields :
        percent ? [...positionFields, [t("Oran X", "X ratio")], [t("Oran Y", "Y ratio")]] : schemas[type];
      let detailSource;
      let inherited;
      const ownerFields = () => {
        if (detailSource !== details) {
          detailSource = details;
          inherited = gearOwnerValue(type, node, owner, details.definition, details.intrinsicSize, defaults).slice(0, schema.length);
        }
        return inherited;
      };
      const parentSize = splitPair(owner.attrs.size).map(Number);
      const ratio = (position, axis) => numericLiteral(position) && parentSize[axis] > 0 ? String(Number(position) / parentSize[axis]) : undefined;
      const ignoresEmpty = !["gearText", "gearIcon"].includes(type);
      const hasValue = (value) => value !== undefined && (!ignoresEmpty || value !== "" && value !== "-");
      const read = () => {
        const { ids, values } = pageRecords(attrs);
        const index = ids.indexOf(page);
        const raw = page === null ? attrs.default : index < 0 ? undefined : values[index] ?? "";
        const base = hasValue(attrs.default) ? valueParts(type, attrs.default) : ownerFields();
        const stored = hasValue(raw);
        return { raw, stored, parts: stored ? valueParts(type, raw) : base };
      };
      // Unspecified fields in an older tuple inherit from its owner, not from another page.
      const valueAt = (index) => {
        const { parts, stored } = read();
        // The publisher writes both skeleton names only for a complete four-field tuple.
        if (skeletalAnimation && index >= 2 && index < 4 && parts.length !== 4) {
          return page !== null && stored ? "" : ownerFields()[index];
        }
        return parts[index] ?? (percent && index >= 2 ? ratio(parts[index - 2], index - 2) : ownerFields()[index]);
      };
      const enabled = canEdit && (page === null || records.editable);
      const pending = new Map();
      const reset = button(page === null ? t("Özel temel değeri kaldır", "Clear base override") : t("Sayfa değerini kaldır", "Clear page value"), () => {
        if (changed(page === null ? { default: null } : setControlPageValue(attrs, page, null))) render();
      }, null, "quiet");
      reset.disabled = !enabled || read().raw === undefined;
      const partPatch = (index, value) => {
        const { parts, stored } = read();
        const hasExtraPosition = percent && parts.length >= 4;
        const preserveLegacyAnimation = skeletalAnimation && stored && index < 2 && parts.length !== 4;
        const required = type === "gearColor" ? index + 1 :
          preserveLegacyAnimation || type === "gearXY" && !hasExtraPosition && index < 2 ? 2 : schema.length;
        const count = skeletalAnimation && !stored ? required : Math.max(required, parts.length);
        const next = Array.from({ length: count }, (_, item) => item === index ? value :
          pending.get(item) ?? (preserveLegacyAnimation && item >= 2 ? parts[item] : valueAt(item)));
        const axis = index % 2;
        if (percent && parentSize[axis] > 0) {
          if (index < 2 && hasExtraPosition) next[index + 2] = ratio(value, index);
          if (index >= 2) next[axis] = String(Math.round(Number(value) * parentSize[axis]));
        }
        if (next.some((item) => item === undefined)) return null;
        const encoded = next.join(",");
        return page === null ? { default: encoded } : setControlPageValue(attrs, page, encoded);
      };
      const editPart = (index, value) => {
        if (!enabled || value === valueAt(index)) return false;
        if (skeletalAnimation && index >= 2 && value.includes(",")) {
          showIssue(t("Virgül, FairyGUI animasyon alanlarını ayırır.", "FairyGUI uses a comma to separate animation fields."));
          return false;
        }
        if (page !== null && value.includes("|")) {
          showIssue(t("Dikey çizgi (|), FairyGUI sayfa değerlerini ayırır.", "FairyGUI uses the vertical bar (|) to separate page values."));
          return false;
        }
        const patch = partPatch(index, value);
        if (!patch) {
          pending.set(index, value);
          showIssue(t("Değeri kaydetmek için önce öğenin kaynak boyutlarını doldur.", "Enter the item's source dimensions before saving this value."));
          return false;
        }
        if (!changed(patch)) return false;
        pending.clear();
        reset.disabled = false;
        showIssue("");
        if (percent) render();
        return true;
      };

      const dimensions = element("div", type === "gearColor" || schema.length === 1 ? "property-stack" : "tuple-fields");
      schema.forEach(([label, kind], index) => {
        const value = valueAt(index);
        const update = (next) => editPart(index, next);
        if (kind === "bool" || kind === "playing") {
          const choices = kind === "playing" ? [["p", t("Oynat", "Play")], ["s", t("Durdur", "Stop")]] : booleanChoices;
          dimensions.append(choose(label, choices, value, update, enabled));
        } else if (kind === "animation" || kind === "skin") {
          const { parts, stored } = read();
          const editableNames = enabled && !(stored && parts.length > 4);
          const input = gearInput("name", value, editableNames, element, update, showIssue);
          const row = field(label, input);
          dimensions.append(row);
          if (skeletonChoices) void skeletonChoices.then((names) => {
            if (!names || !row.isConnected || row.ownerDocument?.activeElement === input) return;
            const entries = names[kind].map((name) => [name, name]);
            if (kind === "animation") entries.unshift(["", t("Yok", "None")]);
            const current = valueAt(index);
            const clear = kind === "skin" && editableNames && current ? () => { if (update("")) render(); } : undefined;
            row.replaceWith(choose(label, entries, kind === "skin" && !current ? undefined : current,
              (next, select) => {
                if (!update(next)) select.value = valueAt(index);
                else if (kind === "skin") render();
              }, editableNames && entries.length > 0, clear));
          });
        } else if (kind === "color") {
          const color = element("div", "color-field");
          const swatch = element("input", "color-picker");
          const hex = element("input", "field-input");
          swatch.type = "color";
          swatch.setAttribute("aria-label", t(`${label} seçici`, `${label} picker`));
          swatch.value = sourceColor(value)?.rgb ?? "#000000";
          swatch.disabled = !enabled;
          hex.value = value ?? "";
          hex.readOnly = !enabled;
          hex.addEventListener("change", () => {
            const parsed = sourceColor(hex.value);
            if (!parsed) { showIssue(t("Altı veya sekiz haneli HEX renk değeri gir.", "Enter a six- or eight-digit hex color value.")); return; }
            swatch.value = parsed.rgb;
            update(hex.value);
          });
          swatch.addEventListener("change", () => {
            const previous = sourceColor(valueAt(index));
            hex.value = (previous?.prefix ?? "#") + (previous?.alpha ?? "") + swatch.value.slice(1);
            update(hex.value);
          });
          color.append(hex, swatch);
          dimensions.append(field(label, color, null, hex));
        } else if (kind === "text" || kind === "icon") {
          const input = gearInput(kind, value, enabled, element, update, showIssue);
          if (kind === "icon" && pickIcon) {
            const row = element("div", "property-actions");
            const picker = button(t("İkon seç", "Choose icon"), () => pickIcon(valueAt(index), (next) => { input.value = next; update(next); }), "image", "quiet");
            picker.disabled = !enabled;
            row.append(input, picker);
            dimensions.append(field(label, row, null, input));
          } else dimensions.append(field(label, input));
        } else dimensions.append(numberField(label, kind, value, enabled, update,
          `${tag}-${index}`, (next) => partPatch(index, next)));
      });
      fields.push(dimensions, reset);
      if (!records.editable) showIssue(t("Kaynak sayfa ve değer listeleri eşleşmiyor. Sayfa değerleri korunuyor.", "The source page and value lists do not match. Existing page values are preserved."));
      else if (skeletalAnimation && read().stored && read().parts.length > 4) showIssue(t(
        "FairyGUI, dört alanlı animasyon kayıtlarında animasyon ve skin adlarını yayınlar.",
        "FairyGUI publishes animation and skin names for animation records with exactly four fields."
      ));
    }

    if (controller && (tweenable.has(type) || attrs.tween !== undefined)) {
      const active = attrs.tween ? "1" : "0";
      fields.push(choose("Tween", [["0", t("Kapalı", "Off")], ["1", t("Açık", "On")]], active, (value) => {
        if (value !== active && changed({ tween: value === "1" ? "true" : null })) render();
      }));
      if (active === "1") {
        fields.push(choose(t("Geçiş eğrisi", "Easing"), fieldChoices({ tag, attrs }, "ease"), attrs.ease || "Quad.Out", (value) => {
          if (changed({ ease: value })) render();
        }));
        for (const [attribute, label, fallback] of [["duration", t("Süre (sn)", "Duration (s)"), "0.3"], ["delay", t("Gecikme (sn)", "Delay (s)"), "0"]]) {
          const patch = (value) => ({ [attribute]: value });
          fields.push(numberField(label, "seconds", attrs[attribute] ?? fallback, canEdit,
            (value) => changed(patch(value)), `${tag}-${attribute}`, patch));
        }
        if (attrs.ease === "Custom") {
          const gearType = type;
          const title = t("Özel geçiş eğrisi", "Custom easing");
          const trigger = button(canEdit ? t("Eğriyi düzenle", "Edit curve") : t("Eğriyi görüntüle", "View curve"), async () => {
            const value = attrs.customEase ?? "";
            const current = () => body.isConnected && type === gearType && ownGears.get(gearType) === gear &&
              attrs.tween && attrs.ease === "Custom" && (attrs.customEase ?? "") === value;
            if (!current() || curveDialog?.open) return;
            try {
              const { openCurveEditor } = await import("./fairy-curve-editor.mjs");
              if (!current() || curveDialog?.open) return;
              const maySave = () => canEdit && current();
              curveDialog = openCurveEditor({
                value, kind: "ease", title, canEdit: maySave, seed: defaultEaseCurve, element, button,
                onSave: (next) => maySave() && (next === value || changed({ customEase: next || null })),
              });
            } catch {
              if (current()) showIssue(t("Eğri düzenleyicisi açılamadı.", "Could not open the curve editor."));
            }
          }, null, "quiet");
          trigger.setAttribute("aria-haspopup", "dialog");
          fields.push(field(title, trigger));
        }
      }
    }

    if (gear || copiedGear) {
      const actions = element("div", "property-actions");
      const copy = button(t("Kopyala", "Copy"), () => { copiedGear = { type, attrs: { ...attrs } }; render(); }, null, "quiet");
      copy.disabled = !gear;
      const paste = button(t("Yapıştır", "Paste"), () => {
        const source = copiedGear.attrs;
        const target = source.controller && nameCounts.get(source.controller) === 1 ? controllers.find(({ attrs }) => attrs.name === source.controller) : null;
        const known = new Set(controlPages(target).map(({ id }) => id));
        const records = pageRecords(source);
        if (source.controller && !target || !records.editable || records.ids.some((id) => !known.has(id))) {
          showIssue(t("Kopyalanan özellik için aynı Controller adı ve sayfa kimlikleri gerekli.", "Pasting requires the same controller name and page IDs."));
          return;
        }
        const names = ["controller", "pages", "values", "default", "condition", "tween", "ease", "customEase", "duration", "delay", "positionsInPercent"];
        const payload = Object.fromEntries(names.map((name) => [name, source[name] ?? null]));
        for (const [name, value] of Object.entries(source)) if (name !== "id") payload[name] = value;
        if (changed(payload)) render();
      }, null, "quiet");
      paste.disabled = !canEdit || copiedGear?.type !== type;
      actions.append(copy, paste);
      fields.push(actions);
    }
    body.replaceChildren(...fields, note);
  }

  render();
  if (resolveOwner) resolveOwner().then((loaded) => {
    if (!panel.isConnected) return;
    details = loaded;
    if (!panel.contains(document.activeElement) && !panel.querySelector("[data-scrubbing]")) render();
  }).catch(() => {});
  return panel;
}

function gearInput(kind, value, enabled, element, update, showIssue, live = false) {
  const plain = kind === "text" || kind === "icon" || kind === "name";
  const input = element(kind === "text" ? "textarea" : "input", "field-input");
  const number = !plain && (value === undefined || numericLiteral(value));
  const whole = kind === "size" || kind === "int";
  const min = ["size", "opacity", "seconds"].includes(kind) ? 0 : undefined;
  if (number) {
    input.type = "number";
    input.step = whole ? "1" : "any";
    if (min !== undefined) input.min = String(min);
    if (kind === "opacity") input.max = "1";
  } else if (!plain) input.inputMode = "decimal";
  input.value = value ?? "";
  input.readOnly = !enabled;
  if (number && live) return input;
  input.addEventListener("change", () => {
    if (!enabled) return;
    const next = input.value;
    const numeric = Number(next);
    if (!plain && (!numericLiteral(next) || whole && !Number.isInteger(numeric) || min !== undefined && numeric < min || kind === "opacity" && numeric > 1)) {
      input.reportValidity();
      showIssue(t("Bu alan için geçerli bir sayı gir.", "Enter a valid number for this field."));
      return;
    }
    showIssue("");
    update(next);
  });
  return input;
}
