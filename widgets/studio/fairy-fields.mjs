import { t } from "./fairy-i18n.mjs";

export const fieldLabels = {
  name: t("Ad", "Name"), xy: t("Konum", "Position"), size: t("Boyut", "Size"), scale: t("Ölçek", "Scale"),
  pivot: "Pivot", rotation: t("Döndürme", "Rotation"),
  alpha: t("Alfa", "Alpha"), color: t("Renk", "Color"), visible: t("Görünür", "Visible"),
  touchable: t("Etkileşim", "Touchable"), grayed: t("Pasif görünüm", "Grayed"),
  opaque: t("Boş alanda etkileşim", "Opaque hit area"), anchor: t("Pivot sabitleme", "Pivot as anchor"),
  restrictSize: t("Boyut sınırları", "Size limits"), skew: t("Eğme", "Skew"),
  title: t("Başlık", "Title"), selectedTitle: t("Seçili başlık", "Selected title"),
  icon: t("Normal ikon", "Normal icon"), selectedIcon: t("Seçili ikon", "Selected icon"),
  titleColor: t("Başlık rengi", "Title color"), titleFontSize: t("Yazı boyutu", "Font size"),
  mode: t("Düğme kipi", "Button mode"), checked: t("Seçili", "Selected"),
  controller: "Controller", page: t("Bağlı sayfa", "Linked page"), sound: t("Ses", "Sound"),
  volume: t("Ses düzeyi", "Volume"), downEffect: t("Basma efekti", "Press effect"),
  downEffectValue: t("Efekt değeri", "Effect value"), text: t("Metin", "Text"), font: t("Yazı tipi", "Font"),
  fontSize: t("Yazı boyutu", "Font size"), autoSize: "Auto Size",
  align: t("Yatay hiza", "Horizontal alignment"), vAlign: t("Dikey hiza", "Vertical alignment"),
  leading: t("Satır aralığı", "Line spacing"), letterSpacing: t("Harf aralığı", "Letter spacing"),
  url: t("Kaynak", "Resource"),
  bold: t("Kalın", "Bold"), italic: t("İtalik", "Italic"), underline: t("Altı çizili", "Underline"),
  singleLine: t("Tek satır", "Single line"), ubb: t("Zengin metin", "Rich text"),
  stroke: t("Kontur kalınlığı", "Stroke width"), strokeColor: t("Kontur rengi", "Stroke color"),
  shadowColor: t("Gölge rengi", "Shadow color"), shadowOffset: t("Gölge konumu", "Shadow offset"),
  defaultItem: t("Satır şablonu", "Item template"), layout: t("Yerleşim", "Layout"),
  selectionMode: t("Seçim kipi", "Selection mode"),
  selectionController: t("Seçim controller’ı", "Selection controller"),
  lineGap: t("Satır boşluğu", "Row gap"), columnGap: t("Sütun boşluğu", "Column gap"),
  colGap: t("Sütun boşluğu", "Column gap"), overflow: t("Taşma", "Overflow"),
  scroll: t("Kaydırma yönü", "Scroll direction"),
  scrollBar: t("Kaydırma çubuğu", "Scroll bar"), scrollBarMargin: t("Çubuk kenar payı", "Scroll bar margin"),
  clipSoftness: t("Yumuşak kırpma", "Clip softness"),
  margin: t("Kenar payı", "Margin"),
  autoItemSize: t("Satırı alana uydur", "Fit items to available space"),
  foldInvisibleItems: t("Gizli satırları atla", "Skip hidden items"),
  pageController: t("Sayfa controller’ı", "Page controller"),
  treeView: t("Ağaç görünümü", "Tree view"), indent: t("Seviye girintisi", "Indent per level"),
  clickToExpand: t("Klasörü açma", "Expand folders"), level: t("Düğüm seviyesi", "Node level"),
  isFolder: t("Düğüm türü", "Node type"),
  lineItemCount: t("Birincil öğe sayısı", "Primary item count"),
  lineItemCount2: t("İkincil öğe sayısı", "Secondary item count"), renderOrder: t("Çizim sırası", "Render order"),
  target: t("Hedef", "Target"), sidePair: t("Bağlantı", "Relation"),
  pages: t("Sayfa ID ve adları", "Page IDs and names"), selected: t("Başlangıç sayfası", "Initial page"),
  homePage: t("Yayın başlangıcı", "Published home page"),
  homePageType: t("Sayfa belirleme", "Home page strategy"), exported: t("Dışa aktar", "Exported"),
  type: t("Tür", "Type"), direction: t("Yön", "Direction"),
  value: t("Değer", "Value"), max: t("Azami değer", "Maximum value"), min: t("Asgari değer", "Minimum value"),
  prompt: t("Yer tutucu", "Placeholder"), maxLength: t("Karakter sınırı", "Character limit"),
  password: t("Parola alanı", "Password field"),
  keyboardType: t("Klavye türü", "Keyboard type"), restrict: t("İzin verilen karakterler", "Allowed characters"),
  fill: t("Ölçekleme", "Scaling"), fillMethod: t("Dolgu yöntemi", "Fill method"),
  fillOrigin: t("Dolgu başlangıcı", "Fill origin"), fillAmount: t("Dolgu oranı", "Fill amount"),
  fillClockwise: t("Saat yönünde", "Clockwise"), flip: t("Yansıtma", "Flip"), blend: t("Karışım kipi", "Blend mode"),
  shrinkOnly: t("Yalnız küçült", "Shrink only"), useResize: t("Boyutla uydur", "Fit by resizing"),
  frame: t("Kare", "Frame"), playing: t("Oynat", "Play"), popupDirection: t("Açılış yönü", "Popup direction"),
  visibleItemCount: t("Görünür öğe sayısı", "Visible item count"),
  dropdown: t("Açılır liste şablonu", "Dropdown template"), autoClearItems: t("Yayımlarken öğeleri temizle", "Clear items on publish"),
  titleType: t("Başlık biçimi", "Title format"), reverse: t("Ters yön", "Reverse"),
  wholeNumbers: t("Tam sayı", "Whole numbers"), changeOnClick: t("Tıklayarak değiştir", "Change on click"),
  fixedGripSize: t("Sabit tutamaç", "Fixed grip size"), lineSize: t("Çizgi kalınlığı", "Line width"),
  lineColor: t("Çizgi rengi", "Line color"), fillColor: t("Dolgu rengi", "Fill color"),
  autoPlay: t("Otomatik oynat", "Autoplay"), autoPlayTimes: t("Oynatma sayısı", "Play count"), autoPlayRepeat: t("Oynatma sayısı", "Play count"),
  autoPlayDelay: t("Oynatma gecikmesi", "Playback delay"),
  time: t("Zaman", "Time"), duration: t("Süre", "Duration"), delay: t("Gecikme", "Delay"),
  frameRate: t("Kare hızı (FPS)", "Frame rate (FPS)"),
  ease: t("Geçiş eğrisi", "Easing"), tween: t("Ara değer", "Tween"), repeat: t("Tekrar", "Repeat"),
  yoyo: t("İleri geri", "Yoyo"), startValue: t("Başlangıç değeri", "Start value"),
  endValue: t("Bitiş değeri", "End value"), label: t("Etiket", "Label"), label2: t("Bitiş etiketi", "End label"),
  objectId: t("Hedef bileşen", "Target component"), targetPage: t("Hedef sayfa", "Target page"),
  fromPage: t("Önceki sayfalar", "From pages"), toPage: t("Sonraki sayfalar", "To pages"),
  transition: t("Geçiş", "Transition"), stopOnExit: t("Çıkışta durdur", "Stop on exit"),
  playTimes: t("Oynatma sayısı", "Play count"), propertyId: t("Özellik türü", "Property type")
};

const textFields = ["text", "font", "fontSize", "color", "align", "vAlign", "autoSize", "singleLine", "bold", "italic", "underline", "leading", "letterSpacing", "stroke", "strokeColor"];
const listFields = ["defaultItem", "layout", "align", "vAlign", "selectionMode", "selectionController", "autoItemSize",
  "overflow", "scroll", "scrollBar", "margin", "clipSoftness", "lineGap", "colGap", "lineItemCount", "lineItemCount2", "renderOrder", "treeView"];
const fillFields = ["fillMethod", "fillOrigin", "fillAmount", "fillClockwise"];
export const initialRangeValues = { value: "50", min: "0", max: "100" };
export const nativeExtensionFields = {
  Slider: { definition: ["titleType", "wholeNumbers", "changeOnClick", "reverse"], instance: ["value", "min", "max"] },
  ProgressBar: { definition: ["titleType", "reverse"], instance: ["value", "min", "max", "sound", "volume"] },
  ComboBox: {
    definition: ["dropdown"],
    instance: ["title", "icon", "titleColor", "direction", "selectionController", "visibleItemCount", "sound", "volume", "autoClearItems"],
  },
};

export function nativeExtensionDefault(node, attribute, part) {
  if (node.tag === "ComboBox") {
    const defaults = { direction: "auto", selectionController: "", visibleItemCount: "10", volume: "100", autoClearItems: "false" };
    return Object.hasOwn(defaults, attribute) ? defaults[attribute] : undefined;
  }
  if (node.tag === "Slider" || node.tag === "ProgressBar") {
    if (part === "instance" && Object.hasOwn(initialRangeValues, attribute)) return node.key === undefined ? initialRangeValues[attribute] : "0";
    const defaults = { titleType: "percent", reverse: "false", wholeNumbers: "false", changeOnClick: "true", volume: "100" };
    return Object.hasOwn(defaults, attribute) ? defaults[attribute] : undefined;
  }
}

export function nativeExtensionNumber(node, attribute) {
  if ((node.tag === "Slider" || node.tag === "ProgressBar") && Object.hasOwn(initialRangeValues, attribute)) {
    return { min: -2147483648, max: 2147483647 };
  }
  if (node.tag === "ComboBox" && attribute === "visibleItemCount") return { min: 0, max: 2147483647 };
  if ((node.tag === "ProgressBar" || node.tag === "ComboBox") && attribute === "volume") return { min: 0, max: 100 };
}

export const propertyFields = {
  Label: ["title", "icon", "titleColor", "titleFontSize", "prompt", "maxLength", "password"],
  Button: ["icon", "selectedIcon", "title", "selectedTitle", "mode", "checked", "controller", "page", "titleColor", "titleFontSize", "downEffect", "downEffectValue", "sound", "volume"],
  ComboBoxItem: ["title", "value", "icon"],
  ScrollBar: ["fixedGripSize"],
  Text: textFields,
  RichText: [...textFields, "ubb"],
  InputText: [...textFields, "prompt", "maxLength", "password", "restrict", "keyboardType"],
  Loader: ["url", "align", "vAlign", "fill", "shrinkOnly", "autoSize", "frame", "playing", "color"],
  Loader3D: ["url", "align", "vAlign", "fill", "shrinkOnly", "autoSize", "playing"],
  Image: ["color", "flip", "blend", ...fillFields],
  MovieClip: ["frame", "playing", "color"],
  Graph: ["type", "lineSize", "lineColor", "fillColor"],
  Group: ["layout", "lineGap", "colGap"],
  GList: listFields,
  GTree: [...listFields, "indent", "clickToExpand"],
  GTreeItem: ["name", "title", "selectedTitle", "icon", "selectedIcon", "url", "level", "isFolder"],
  Controller: ["name", "pages", "selected", "homePageType", "homePage", "exported"],
  Relation: ["target", "sidePair"],
  Transition: ["name", "frameRate", "autoPlay", "autoPlayTimes", "autoPlayDelay"],
  TransitionItem: ["type", "target", "time", "value", "tween", "duration", "ease", "repeat", "yoyo", "startValue", "endValue", "label", "label2"],
  Action: ["type", "fromPage", "toPage", "objectId", "controller", "targetPage"],
};

const yesNo = [["true", t("Evet", "Yes")], ["false", t("Hayır", "No")]];
const booleanFields = new Set([
  "visible", "touchable", "grayed", "opaque", "checked", "playing", "password", "bold", "italic", "underline", "singleLine",
  "ubb", "exported", "reverse", "autoPlay", "shrinkOnly", "fixedGripSize", "wholeNumbers", "changeOnClick",
  "autoItemSize", "foldInvisibleItems", "scrollItemToViewOnClick", "autoRadioGroupDepth", "pageMode", "pivotAsAnchor",
  "anchor", "aspect", "tween", "yoyo", "loop", "fillClockwise", "useResize", "stopOnExit", "input", "multiLine",
  "excludeInvisibles", "snapToItem", "draggable", "autoClearItems", "treeView"
]);

const horizontal = [["left", t("Sol", "Left")], ["center", t("Orta", "Center")], ["right", t("Sağ", "Right")]];
const vertical = [["top", t("Üst", "Top")], ["middle", t("Orta", "Middle")], ["bottom", t("Alt", "Bottom")]];
const groupLayout = [["none", t("Serbest", "Free")], ["hz", t("Yatay", "Horizontal")], ["vt", t("Dikey", "Vertical")]];
const listLayout = [
  ["column", t("Tek sütun", "Single column")], ["row", t("Tek satır", "Single row")],
  ["flow_hz", t("Yatay akış", "Horizontal flow")], ["flow_vt", t("Dikey akış", "Vertical flow")],
  ["pagination", t("Sayfalı", "Pagination")]
];
const buttonModes = [["Common", t("Common · Normal", "Common")], ["Check", t("Check · İşaretli", "Check")], ["Radio", t("Radio · Tek seçim", "Radio")]];
const textAutoSize = [
  ["none", t("None · Sabit", "None · Fixed")], ["both", t("Both · Genişlik ve yükseklik", "Both · Width and height")],
  ["height", t("Height · Yükseklik", "Height only")], ["shrink", t("Shrink · Küçült", "Shrink")],
  ["ellipsis", t("Ellipsis · Üç nokta", "Ellipsis")]
];
const fixedChoices = {
  align: horizontal,
  vAlign: vertical,
  overflow: [["visible", t("Görünür", "Visible")], ["hidden", t("Kırp", "Clip")], ["scroll", t("Kaydır", "Scroll")]],
  scroll: [["vertical", t("Dikey", "Vertical")], ["horizontal", t("Yatay", "Horizontal")], ["both", t("Her iki yön", "Both directions")]],
  scrollBar: [["default", t("Projeden al", "Project default")], ["visible", t("Her zaman görünür", "Always visible")],
    ["auto", t("Otomatik", "Automatic")], ["hidden", t("Gizli", "Hidden")]],
  clickToExpand: [["0", t("Kapalı", "Off")], ["1", t("Tek tıklama", "Single click")], ["2", t("Çift tıklama", "Double click")]],
  isFolder: [["true", t("Klasör", "Folder")], ["false", t("Yaprak", "Leaf")]],
  selectionMode: [["none", t("Seçim yok", "No selection")], ["single", t("Tek seçim", "Single selection")],
    ["multiple", t("Çoklu · Shift", "Multiple · Shift")], ["multipleSingleClick", t("Çoklu · Tıklama", "Multiple · Click")]],
  renderOrder: [["ascent", t("Artan", "Ascending")], ["descent", t("Azalan", "Descending")], ["arch", t("Öne çıkan öğe", "Apex item")]],
  fill: [["none", t("Özgün boyut", "Original size")], ["scale", t("Orantılı sığdır", "Fit proportionally")], ["scaleNoBorder", t("Orantılı kapla", "Cover proportionally")],
    ["scaleMatchHeight", t("Yüksekliğe sığdır", "Fit height")], ["scaleMatchWidth", t("Genişliğe sığdır", "Fit width")], ["scaleFree", t("Serbest ölçekle", "Stretch")]],
  flip: [["none", t("Yansıtma yok", "No flip")], ["hz", t("Yatay", "Horizontal")], ["vt", t("Dikey", "Vertical")], ["both", t("Her iki yön", "Both directions")]],
  blend: [["normal", "Normal"], ["add", t("Ekle", "Add")], ["multiply", t("Çarp", "Multiply")], ["screen", t("Ekran", "Screen")], ["erase", t("Sil", "Erase")],
    ["mask", t("Maske", "Mask")], ["below", t("Altta", "Below")], ["off", t("Kapalı", "Off")]],
  fillMethod: [["none", t("Yok", "None")], ["hz", t("Yatay", "Horizontal")], ["vt", t("Dikey", "Vertical")], ["radial90", t("Dairesel 90°", "Radial 90°")],
    ["radial180", t("Dairesel 180°", "Radial 180°")], ["radial360", t("Dairesel 360°", "Radial 360°")]],
  titleType: [["percent", t("Yüzde", "Percentage")], ["valueAndmax", t("Değer / maksimum", "Value / maximum")], ["value", t("Değer", "Value")], ["max", t("Maksimum", "Maximum")]],
  downEffect: [["none", t("Yok", "None")], ["dark", t("Karart", "Darken")], ["scale", t("Ölçekle", "Scale")]],
  popupDirection: [["auto", t("Otomatik", "Automatic")], ["up", t("Yukarı", "Up")], ["down", t("Aşağı", "Down")]],
  homePageType: [["specific", t("Belirli sayfa", "Specific page")], ["branch", t("Dal adına göre", "By branch name")], ["variable", t("Değişkene göre", "By variable")]],
  keyboardType: [["0", t("Standart klavye", "Default keyboard")], ["1", "ASCII"],
    ["2", t("Sayı ve noktalama", "Numbers and punctuation")], ["3", "URL"], ["4", t("Sayı tuşları", "Number pad")],
    ["5", t("Telefon", "Phone")], ["6", t("Ad ve telefon", "Name and phone")], ["7", t("E-posta", "Email")],
    ["9", t("Sosyal", "Social")], ["10", t("Arama", "Search")], ["11", t("Ondalık", "Decimal")]],
  propertyId: [["0", t("Metin", "Text")], ["1", t("İkon", "Icon")], ["2", t("Renk", "Color")], ["3", t("Kontur rengi", "Stroke color")], ["4", t("Oynat", "Play")],
    ["5", t("Kare", "Frame")], ["6", t("Zaman farkı", "Time delta")], ["7", t("Zaman ölçeği", "Time scale")], ["8", t("Yazı boyutu", "Font size")], ["9", t("Seçili", "Selected")]],
};

const transitionActions = [
  ["XY", t("Konum", "Position")], ["Size", t("Boyut", "Size")], ["Scale", t("Ölçek", "Scale")], ["Pivot", "Pivot"],
  ["Alpha", t("Alfa", "Alpha")], ["Rotation", t("Döndürme", "Rotation")], ["Color", t("Renk", "Color")],
  ["Animation", t("Animasyon", "Animation")], ["Visible", t("Görünürlük", "Visibility")], ["Sound", t("Ses", "Sound")],
  ["Transition", t("Geçiş", "Transition")], ["Shake", t("Sarsıntı", "Shake")], ["ColorFilter", t("Renk filtresi", "Color filter")],
  ["Skew", t("Eğme", "Skew")], ["Text", t("Metin", "Text")], ["Icon", t("İkon", "Icon")]
];
const actionTypes = [["change_page", t("Sayfayı değiştir", "Change page")], ["play_transition", t("Geçişi oynat", "Play transition")]];
const shapeTypes = [["empty", t("Boş", "Empty")], ["rect", t("Dikdörtgen", "Rectangle")], ["eclipse", t("Elips", "Ellipse")],
  ["polygon", t("Çokgen", "Polygon")], ["regular_polygon", t("Düzgün çokgen", "Regular polygon")]];
const easeTypes = [
  ["Linear", "Linear"],
  ...["Sine", "Quad", "Cubic", "Quart", "Quint", "Expo", "Circ", "Elastic", "Back", "Bounce"].flatMap(family =>
    ["In", "Out", "InOut"].map(direction => [family + "." + direction, family + " " + direction])),
  ["Custom", t("Custom · Özel", "Custom")]
];

function controllerPages(controller) {
  const tokens = (controller?.attrs.pages ?? "").split(",");
  const pages = [];
  for (let index = 0; index + 1 < tokens.length; index += 2) {
    const id = tokens[index];
    if (id) pages.push({ id, label: (tokens[index + 1] || id) + " · " + id, index: String(index / 2) });
  }
  return pages;
}

export function fieldChoices(node, attribute, { controllers = [], parent, targets = [], transitions = [] } = {}) {
  const { tag, attrs } = node;
  const transitionItem = tag === "item" && parent?.tag === "transition";
  const ownerController = controllers.find(controller => controller.attrs.name === attrs.controller);
  if (booleanFields.has(attribute)) return yesNo;
  if (attribute === "autoSize") return ["loader", "loader3D"].includes(tag) ? yesNo : textAutoSize;
  if (attribute === "layout") return tag === "group" ? groupLayout : ["list", "tree"].includes(tag) ? listLayout : null;
  if (attribute === "type") {
    if (transitionItem) return transitionActions;
    if (tag === "action") return actionTypes;
    if (tag === "graph") return shapeTypes;
    return null;
  }
  if (attribute === "mode" && tag === "Button") return buttonModes;
  if (tag === "ComboBox" && attribute === "direction") return fixedChoices.popupDirection;
  if (attribute === "ease" && (transitionItem || tag.startsWith("gear"))) return easeTypes;
  if (attribute === "controller" && (tag === "Button" || tag.startsWith("gear") || (tag === "action" && !attrs.objectId)) ||
      ["selectionController", "pageController"].includes(attribute)) {
    const choices = controllers.filter(controller => controller.attrs.name).map(controller => [controller.attrs.name, controller.attrs.name]);
    if (attribute === "pageController" || tag === "ComboBox" && attribute === "selectionController") {
      choices.unshift(["", t("Controller yok", "No controller")]);
    }
    return choices;
  }
  if (tag === "Button" && attribute === "page") return controllerPages(ownerController).map(({ id, label }) => [id, label]);
  if (tag === "controller" && attribute === "selected") return controllerPages(node).map(({ index, label }) => [index, label]);
  if (tag === "controller" && attribute === "homePage") return controllerPages(node).map(({ id, label }) => [id, label]);
  if (tag === "action" && attribute === "targetPage" && !attrs.objectId) {
    return [["~1", t("Aynı sayfa sırası", "Same page index")], ["~2", t("Aynı sayfa adı", "Same page name")], ...controllerPages(ownerController).map(({ id, label }) => [id, label])];
  }
  if (tag === "action" && attribute === "transition") return transitions;
  if (attribute === "objectId" && tag === "action") return [["", t("Sahip bileşen", "Owner component")], ...targets];
  if (attribute === "target" && (tag === "relation" || transitionItem)) return [["", t("Sahip bileşen", "Owner component")], ...targets];
  if (attribute === "fillOrigin") {
    if (["hz", "horizontal"].includes(attrs.fillMethod)) return [["0", t("Sol", "Left")], ["1", t("Sağ", "Right")]];
    if (["vt", "vertical"].includes(attrs.fillMethod)) return [["0", t("Üst", "Top")], ["1", t("Alt", "Bottom")]];
    if (attrs.fillMethod === "radial90") return [
      ["0", t("Sol üst", "Top left")], ["1", t("Sağ üst", "Top right")],
      ["2", t("Sol alt", "Bottom left")], ["3", t("Sağ alt", "Bottom right")]
    ];
    if (["radial180", "radial360"].includes(attrs.fillMethod)) return [
      ["0", t("Üst", "Top")], ["1", t("Alt", "Bottom")], ["2", t("Sol", "Left")], ["3", t("Sağ", "Right")]
    ];
    return null;
  }
  if (attribute === "value" && transitionItem && attrs.type === "Visible") return yesNo;
  return Object.hasOwn(fixedChoices, attribute) ? fixedChoices[attribute] : null;
}

export function sourceChoices(choices, value) {
  const entries = [...choices];
  if (value === null) entries.unshift([null, t("Seçilmedi", "Not set")]);
  else if (!choices.some(([key]) => key === value)) entries.push([value, value || t("Boş değer", "Empty value")]);
  return entries;
}

export const safeAreaChoices = [["0", t("Kapalı", "Off")], ["1", t("Her iki eksen", "Both axes")], ["2", t("Yalnız X", "X only")], ["3", t("Yalnız Y", "Y only")]];
const safeAreaAliases = { none: "0", apply: "1", onlyX: "2", onlyY: "3" };

export function safeAreaData(raw) {
  if (raw != null && typeof raw !== "string") return null;
  const text = raw?.trim() ? raw : "{}";
  let values;
  try { values = JSON.parse(text); } catch { return null; }
  if (!values || typeof values !== "object" || Array.isArray(values)) return null;
  const fields = [];
  let depth = 0, start = 0, end = 0;
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\],]/g)) {
    const [part] = token;
    if (depth === 1 && (part === "," || part === "}")) {
      end = token.index;
      const segment = text.slice(start, end);
      if (segment.trim()) {
        const property = /^\s*("(?:[^"\\]|\\.)*")\s*:\s*/.exec(segment);
        if (!property) return null;
        fields.push({
          key: JSON.parse(property[1]), start, end,
          valueStart: start + property[0].length,
          valueEnd: start + segment.trimEnd().length,
        });
      }
      start = end + 1;
    }
    if (part === "{" || part === "[") {
      depth++;
      if (depth === 1) start = token.index + 1;
    } else if (part === "}" || part === "]") depth--;
  }
  if (["safeArea", "applyToChildren"].some(key => fields.filter(field => field.key === key).length > 1)) return null;
  const mode = values.safeArea;
  const toChildren = values.applyToChildren;
  const display = value => value === undefined ? undefined : typeof value === "object" ? JSON.stringify(value) : String(value);
  return {
    raw, text, fields, end, values,
    mode: typeof mode === "string" && Object.hasOwn(safeAreaAliases, mode) ? safeAreaAliases[mode] : display(mode),
    toChildren: display(toChildren),
  };
}

export function patchSafeArea(data, key, value) {
  if (!["safeArea", "applyToChildren"].includes(key)) return data.raw;
  if (value !== null && (key === "safeArea" ? ![0, 1, 2, 3].includes(value) : typeof value !== "boolean")) return data.raw;
  const { raw, text, fields, end } = data;
  const index = fields.findIndex(field => field.key === key);
  if (index >= 0) {
    const field = fields[index];
    if (value === null) {
      const start = index === fields.length - 1 && index > 0 ? field.start - 1 : field.start;
      const stop = index < fields.length - 1 ? field.end + 1 : field.end;
      return text.slice(0, start) + text.slice(stop);
    }
    if (data.values[key] === value) return raw;
    return text.slice(0, field.valueStart) + JSON.stringify(value) + text.slice(field.valueEnd);
  }
  if (value === null) return raw;
  if (key === "applyToChildren" && !raw?.trim()) return JSON.stringify({ safeArea: 1, applyToChildren: value });
  const position = fields.at(-1)?.valueEnd ?? end;
  return text.slice(0, position) + (fields.length ? "," : "") + JSON.stringify(key) + ":" + JSON.stringify(value) + text.slice(position);
}

const numberFields = new Set([
  "rotation", "alpha", "fontSize", "titleFontSize", "leading", "letterSpacing", "stroke", "frame", "lineGap", "colGap",
  "columnGap", "lineCount", "columnCount", "lineItemCount", "lineItemCount2", "apex", "indent", "lineSize", "sides",
  "startAngle", "visibleItemCount", "maxLength", "volume", "downEffectValue", "fillAmount", "min", "max",
  "autoPlayTimes", "autoPlayRepeat", "autoPlayDelay", "frameRate", "time", "delay", "duration", "repeat", "playTimes", "times", "scrollBarFlags",
]);

export function numericLiteral(value) {
  return typeof value === "string" && /^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(value) && Number.isFinite(Number(value));
}

export function numericField(node, attribute, parent) {
  if (attribute === "value" && ["Slider", "ProgressBar"].includes(node.tag)) return true;
  if (parent?.tag === "transition" && ["value", "startValue", "endValue"].includes(attribute) && ["Alpha", "Rotation"].includes(node.attrs.type)) return true;
  return numberFields.has(attribute);
}

export const colorFields = new Set(["color", "titleColor", "fillColor", "lineColor", "strokeColor", "shadowColor"]);
export function sourceColor(value) {
  const match = /^(#?)([\da-f]{2})?([\da-f]{6})$/i.exec(value ?? "");
  return match ? { prefix: match[1], alpha: match[2] || "", rgb: "#" + match[3] } : null;
}

const pairDefaults = ["0", "0"];
const edgeFields = { labels: [t("Üst", "Top"), t("Alt", "Bottom"), t("Sol", "Left"), t("Sağ", "Right")], defaults: ["0", "0", "0", "0"] };
export const tupleFields = {
  xy: { labels: ["X", "Y"], defaults: pairDefaults },
  size: { labels: [t("Genişlik", "Width"), t("Yükseklik", "Height")] },
  scale: { labels: ["X", "Y"], defaults: ["1", "1"] },
  pivot: { labels: ["X", "Y"], defaults: pairDefaults },
  skew: { labels: ["X", "Y"], defaults: pairDefaults },
  shadowOffset: { labels: ["X", "Y"], defaults: pairDefaults },
  margin: edgeFields,
  scrollBarMargin: edgeFields,
  clipSoftness: { labels: ["X", "Y"], defaults: pairDefaults },
  restrictSize: { labels: [t("Min G", "Min width"), t("Maks G", "Max width"), t("Min Y", "Min height"), t("Maks Y", "Max height")], defaults: ["0", "0", "0", "0"] },
};
