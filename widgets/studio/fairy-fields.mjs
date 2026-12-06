import { t } from "./fairy-i18n.mjs";

export const fieldLabels = {
  name: t("Ad", "Name"), xy: t("Konum", "Position"), size: t("Boyut", "Size"), scale: t("Ölçek", "Scale"),
  pivot: "Pivot", rotation: t("Döndürme", "Rotation"),
  alpha: t("Alfa", "Alpha"), color: t("Renk", "Color"), visible: t("Görünür", "Visible"),
  touchable: t("Etkileşim", "Touchable"), grayed: t("Pasif görünüm", "Grayed"),
  opaque: t("Boş alanda etkileşim", "Opaque hit area"), anchor: t("Pivot sabitleme", "Pivot as anchor"),
  restrictSize: t("Boyut sınırları", "Size limits"), skew: t("Eğme", "Skew"),
  initName: t("Varsayılan örnek adı", "Initial instance name"), extention: t("Bileşen uzantısı", "Component extension"),
  mask: t("Maske", "Mask"), reversedMask: t("Maskeyi tersine çevir", "Reverse mask"),
  hitTest: t("Tıklama alanı", "Hit test"),
  bgColorEnabled: t("Tuval arka planı", "Canvas background"), bgColor: t("Arka plan rengi", "Background color"),
  designImage: t("Referans görseli", "Reference image"), designImageOffsetX: t("Referans X", "Reference X"), designImageOffsetY: t("Referans Y", "Reference Y"),
  designImageAlpha: t("Opaklık (%)", "Opacity (%)"), designImageLayer: t("Katman", "Layer"),
  designImageForTest: t("Play modunda göster", "Show in Play"),
  title: t("Başlık", "Title"), selectedTitle: t("Seçili başlık", "Selected title"),
  icon: t("Normal ikon", "Normal icon"), selectedIcon: t("Seçili ikon", "Selected icon"),
  titleColor: t("Başlık rengi", "Title color"), titleFontSize: t("Yazı boyutu", "Font size"),
  mode: t("Düğme kipi", "Button mode"), checked: t("Seçili", "Selected"),
  controller: "Controller", page: t("Bağlı sayfa", "Linked page"), sound: t("Ses", "Sound"),
  showSound: t("Giriş sesi", "Enter Sound"), hideSound: t("Çıkış sesi", "Exit Sound"),
  volume: t("Ses düzeyi", "Volume"), downEffect: t("Basma efekti", "Press effect"),
  downEffectValue: t("Efekt değeri", "Effect value"), text: t("Metin", "Text"), font: t("Yazı tipi", "Font"),
  fontSize: t("Yazı boyutu", "Font size"), autoSize: "Auto Size",
  align: t("Yatay hiza", "Horizontal alignment"), vAlign: t("Dikey hiza", "Vertical alignment"),
  leading: t("Satır aralığı", "Line spacing"), letterSpacing: t("Harf aralığı", "Letter spacing"),
  url: t("Kaynak", "Resource"),
  clearOnPublish: t("Yayımlarken adresi temizle", "Clear URL on publish"),
  animationName: t("Animasyon", "Animation"), skinName: t("Görünüm (Skin)", "Skin"),
  animation: t("Animasyon", "Animation"), skin: t("Görünüm (Skin)", "Skin"),
  loop: t("Döngü", "Loop"),
  bold: t("Kalın", "Bold"), italic: t("İtalik", "Italic"), underline: t("Altı çizili", "Underline"), strike: t("Üstü çizili", "Strikethrough"),
  singleLine: t("Tek satır", "Single line"), ubb: t("UBB biçimlendirme", "UBB formatting"),
  vars: t("Metin şablonu", "Text template"), autoClearText: t("Yayımlarken metni temizle", "Clear text on publish"),
  strokeSize: t("Kontur kalınlığı", "Stroke width"), strokeColor: t("Kontur rengi", "Stroke color"),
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
  scrollItemToViewOnClick: t("Tıklanan öğeyi görünür alana getir", "Scroll clicked item into view"),
  pageController: t("Sayfa controller’ı", "Page controller"),
  treeView: t("Ağaç görünümü", "Tree view"), indent: t("Seviye girintisi", "Indent per level"),
  clickToExpand: t("Klasörü açma", "Expand folders"), level: t("Düğüm seviyesi", "Node level"),
  isFolder: t("Düğüm türü", "Node type"),
  lineItemCount: t("Birincil öğe sayısı", "Primary item count"),
  lineItemCount2: t("Satır sayısı", "Row count"), renderOrder: t("Çizim sırası", "Render order"),
  apex: t("Öndeki öğe dizini", "Front item index"),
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
  corner: t("Köşe yarıçapı", "Corner radius"), points: t("Köşe koordinatları", "Vertex coordinates"),
  sides: t("Kenar sayısı", "Sides"), startAngle: t("Başlangıç açısı", "Start angle"), distances: t("Köşe uzaklıkları", "Vertex distances"),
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

export const textSourceFlags = new Set(["ubb", "vars", "strike", "autoClearText"]);
export const textStyleFields = ["ubb", "vars", "singleLine", "bold", "italic", "underline", "strike", "autoClearText"];
export const textLayoutFields = ["font", "fontSize", "color", "leading", "letterSpacing", "autoSize", "align", "vAlign"];
export const textInputFields = ["maxLength", "password", "restrict", "keyboardType", "prompt"];
const textFields = ["text", ...textStyleFields, ...textLayoutFields, "strokeSize", "strokeColor", "shadowOffset", "shadowColor"];
export const listLayoutFields = ["autoItemSize", "foldInvisibleItems", "scrollItemToViewOnClick"];
export const treeSettingsFields = ["indent", "clickToExpand"];

export function listPropertyFields({ layout = "column", renderOrder, overflow, scrollBarFlags }) {
  const fields = ["layout"];
  if (layout === "pagination") fields.push("lineItemCount2", "lineItemCount");
  else if (layout === "flow_hz" || layout === "flow_vt") fields.push("lineItemCount");
  if (layout !== "row") fields.push("lineGap");
  if (layout !== "column") fields.push("colGap");
  fields.push("align", "vAlign", "overflow", "renderOrder");
  if (renderOrder === "arch") fields.push("apex");
  fields.push("selectionMode", "selectionController");
  if (overflow === "scroll" && (Number(scrollBarFlags) & 8)) fields.push("pageController");
  fields.push("margin", "treeView", "defaultItem");
  return fields;
}
export const imageFillFields = ["fillMethod", "fillOrigin", "fillClockwise", "fillAmount"];

const imageFillMethodAliases = new Map([
  ["horizontal", "hz"], ["1", "hz"], ["vertical", "vt"], ["2", "vt"],
  ["3", "radial90"], ["4", "radial180"], ["5", "radial360"],
]);

function fillMethodForFields(value) {
  const method = String(value ?? "").trim().toLowerCase();
  return imageFillMethodAliases.get(method) ?? method;
}

export function imageFillFieldEnabled(method, attribute) {
  return attribute !== "fillClockwise" || !["hz", "vt"].includes(fillMethodForFields(method));
}

export function imageBrightnessValue(color) {
  const rgb = sourceColor(color)?.rgb.toLowerCase();
  return rgb && rgb.slice(1, 3).repeat(3) === rgb.slice(1) ? parseInt(rgb.slice(1, 3), 16) : 255;
}

export function imageBrightnessColor(value) {
  if (!Number.isInteger(value) || value < 0 || value > 255) return null;
  return "#" + value.toString(16).padStart(2, "0").repeat(3);
}

export function imageFlipAxis(value, axis, enabled) {
  const horizontal = axis === "hz" ? enabled : value === "hz" || value === "both";
  const vertical = axis === "vt" ? enabled : value === "vt" || value === "both";
  return horizontal && vertical ? "both" : horizontal ? "hz" : vertical ? "vt" : null;
}

export function graphInspectorFields(type) {
  if (!type || type === "empty") return ["type"];
  const shape = { rect: ["corner"], polygon: ["points"], regular_polygon: ["sides", "startAngle", "distances"] };
  return [...propertyFields.Graph, ...(Object.hasOwn(shape, type) ? shape[type] : [])];
}
export const initialRangeValues = { value: "50", min: "0", max: "100" };
export const nativeExtensionFields = {
  Button: {
    definition: ["mode", "sound", "volume", "downEffect", "downEffectValue"],
    instance: ["checked", "title", "selectedTitle", "titleColor", "titleFontSize", "icon", "selectedIcon", "sound", "volume", "controller", "page"],
  },
  Label: { definition: [], instance: ["title", "titleColor", "titleFontSize", "icon", "sound", "volume"] },
  Slider: { definition: ["titleType", "reverse", "wholeNumbers", "changeOnClick"], instance: ["min", "max", "value"] },
  ProgressBar: { definition: ["titleType", "reverse"], instance: ["min", "max", "value", "sound", "volume"] },
  ScrollBar: { definition: ["fixedGripSize"], instance: [] },
  ComboBox: {
    definition: ["dropdown"],
    instance: ["title", "titleColor", "icon", "visibleItemCount", "direction", "selectionController", "sound", "volume"],
  },
};

export function nativeExtensionDefault(node, attribute, part) {
  if (node.tag === "graph") {
    const defaults = { type: "empty", lineSize: "1", lineColor: "#000000", fillColor: "#ffffff", sides: "3", startAngle: "0" };
    return Object.hasOwn(defaults, attribute) ? defaults[attribute] : undefined;
  }
  if (node.tag === "image" || node.tag === "loader") {
    const defaults = { fillOrigin: "0", fillAmount: "100" };
    return Object.hasOwn(defaults, attribute) ? defaults[attribute] : undefined;
  }
  if (node.tag === "ComboBox") {
    const defaults = { direction: "auto", selectionController: "", visibleItemCount: "10", volume: "100", autoClearItems: "false" };
    return Object.hasOwn(defaults, attribute) ? defaults[attribute] : undefined;
  }
  if ((node.tag === "Button" || node.tag === "Label") && attribute === "volume") return "100";
  if (node.tag === "Button" && attribute === "downEffectValue") return "0.8";
  if (node.tag === "ScrollBar" && attribute === "fixedGripSize") return "false";
  if (node.tag === "Slider" || node.tag === "ProgressBar") {
    if (part === "instance" && Object.hasOwn(initialRangeValues, attribute)) return node.key === undefined ? initialRangeValues[attribute] : "0";
    const defaults = { titleType: "percent", reverse: "false", wholeNumbers: "false", changeOnClick: "true", volume: "100" };
    return Object.hasOwn(defaults, attribute) ? defaults[attribute] : undefined;
  }
}

export function nativeNumberLimits(node, attribute) {
  if (attribute === "designImageAlpha") return { min: 0, max: 100 };
  if (["designImageOffsetX", "designImageOffsetY"].includes(attribute)) return { min: -2147483648, max: 2147483647 };
  if (attribute === "frame" && ["loader", "loader3d", "loader3D", "movieclip", "jta"].includes(node.tag)) return { min: 0, max: 2147483647 };
  if (node.tag === "list" || node.tag === "tree") {
    if (["lineItemCount", "lineItemCount2", "apex"].includes(attribute)) return { min: 0, max: 32767 };
    if (["lineGap", "colGap", "columnGap"].includes(attribute)) return { min: -32768, max: 32767 };
  }
  const text = ["text", "richtext", "inputtext"].includes(node.tag);
  const titleFont = attribute === "titleFontSize" && ["Button", "Label"].includes(node.tag);
  if (titleFont || text && ["fontSize", "leading", "letterSpacing"].includes(attribute)) {
    return { min: -2147483648, max: 2147483647 };
  }
  if (node.tag === "graph" && attribute === "sides") return { min: 3, max: 100 };
  if (node.tag === "graph" && attribute === "lineSize") return { min: 0, max: 2147483647 };
  if ((node.tag === "Slider" || node.tag === "ProgressBar") && Object.hasOwn(initialRangeValues, attribute)) {
    return { min: -2147483648, max: 2147483647 };
  }
  if (node.tag === "ComboBox" && attribute === "visibleItemCount") return { min: 0, max: 2147483647 };
  if (["Button", "Label", "ProgressBar", "ComboBox"].includes(node.tag) && attribute === "volume") return { min: 0, max: 100 };
  if ((text || node.tag === "Label") && attribute === "maxLength") return { min: 0, max: 2147483647 };
}

export const propertyFields = {
  ComboBoxItem: ["title", "icon", "value"],
  Text: textFields,
  RichText: textFields,
  InputText: [...textFields, ...textInputFields],
  Loader: ["url", "clearOnPublish", "autoSize", "fill", "shrinkOnly", "useResize", "align", "vAlign", "frame", "playing", "color", ...imageFillFields],
  Loader3D: ["url", "clearOnPublish", "autoSize", "fill", "shrinkOnly", "align", "vAlign", "color", "animation", "playing", "frame", "loop", "skin"],
  Image: ["color", "flip", "blend", ...imageFillFields],
  MovieClip: ["frame", "playing", "color"],
  Graph: ["type", "lineSize", "lineColor", "fillColor"],
  Group: ["layout", "lineGap", "colGap"],
  GTreeItem: ["name", "title", "selectedTitle", "icon", "selectedIcon", "url", "level", "isFolder"],
  Controller: ["name", "pages", "selected", "homePageType", "homePage", "exported"],
  Relation: ["target", "sidePair"],
  Transition: ["name", "frameRate", "autoPlay", "autoPlayTimes", "autoPlayDelay"],
  TransitionItem: ["type", "target", "time", "value", "tween", "duration", "ease", "customEase", "repeat", "yoyo", "startValue", "endValue", "path", "label", "label2"],
  Action: ["type", "fromPage", "toPage", "objectId", "controller", "targetPage"],
};

const yesNo = [["true", t("Evet", "Yes")], ["false", t("Hayır", "No")]];
const booleanFields = new Set([
  "visible", "touchable", "grayed", "opaque", "checked", "playing", "password", "bold", "italic", "underline", "singleLine",
  ...textSourceFlags, "exported", "reverse", "autoPlay", "shrinkOnly", "fixedGripSize", "wholeNumbers", "changeOnClick",
  "autoItemSize", "foldInvisibleItems", "scrollItemToViewOnClick", "autoRadioGroupDepth", "pageMode", "pivotAsAnchor",
  "anchor", "aspect", "tween", "yoyo", "loop", "fillClockwise", "useResize", "stopOnExit", "input", "multiLine",
  "excludeInvisibles", "snapToItem", "draggable", "autoClearItems", "treeView",
  "bgColorEnabled", "designImageForTest", "reversedMask", "clearOnPublish",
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
  extention: [["", t("Yok", "None")], ...["Button", "Label", "ComboBox", "ProgressBar", "Slider", "ScrollBar"].map(type => [type, type])],
  designImageLayer: [["0", t("İçeriğin altında", "Behind content")], ["1", t("İçeriğin üstünde", "Above content")]],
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
  blend: [["normal", "Normal"], ["none", t("Yok", "None")], ["add", t("Ekle", "Add")],
    ["multiply", t("Çarp", "Multiply")], ["screen", t("Ekran", "Screen")]],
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
  ["regular_polygon", t("Düzgün çokgen", "Regular polygon")], ["polygon", t("Çokgen", "Polygon")]];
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
  if (attribute === "autoSize") return ["loader", "loader3d", "loader3D"].includes(tag) ? yesNo : textAutoSize;
  if (attribute === "layout") return tag === "group" ? groupLayout : ["list", "tree"].includes(tag) ? listLayout : null;
  if (attribute === "type") {
    if (transitionItem) return transitionActions;
    if (tag === "action") return actionTypes;
    if (tag === "graph") return attrs.type === "ellipse" ? shapeTypes.map(([value, label]) => [value === "eclipse" ? "ellipse" : value, label]) : shapeTypes;
    return null;
  }
  if (attribute === "mode" && tag === "Button") return buttonModes;
  if (tag === "ComboBox" && attribute === "direction") return fixedChoices.popupDirection;
  if (attribute === "ease" && (transitionItem || tag.startsWith("gear"))) return easeTypes;
  if (attribute === "controller" && (tag === "Button" || tag.startsWith("gear") || (tag === "action" && !attrs.objectId)) ||
      ["selectionController", "pageController"].includes(attribute)) {
    const choices = controllers.filter(controller => controller.attrs.name).map(controller => [controller.attrs.name, controller.attrs.name]);
    if (attribute === "pageController" || ["ComboBox", "list", "tree"].includes(tag) && attribute === "selectionController" ||
        tag === "Button" && attribute === "controller") {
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
  if (attribute === "target" && (tag === "relation" || transitionItem)) {
    return transitionItem && attrs.type === "Animation" ? targets : [["", t("Sahip bileşen", "Owner component")], ...targets];
  }
  if (attribute === "fillOrigin") {
    const method = fillMethodForFields(attrs.fillMethod);
    if (method === "hz") return [["0", t("Sol", "Left")], ["1", t("Sağ", "Right")]];
    if (method === "vt") return [["0", t("Üst", "Top")], ["1", t("Alt", "Bottom")]];
    if (method === "radial90") return [
      ["0", t("Sol üst", "Top left")], ["1", t("Sağ üst", "Top right")],
      ["2", t("Sol alt", "Bottom left")], ["3", t("Sağ alt", "Bottom right")]
    ];
    if (method === "radial180" || method === "radial360") return [
      ["0", t("Üst", "Top")], ["1", t("Alt", "Bottom")], ["2", t("Sol", "Left")], ["3", t("Sağ", "Right")]
    ];
    if (tag === "image" || tag === "loader") return [["0", t("Yok", "None")]];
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
  "rotation", "alpha", "fontSize", "titleFontSize", "leading", "letterSpacing", "strokeSize", "frame", "lineGap", "colGap",
  "columnGap", "lineCount", "columnCount", "lineItemCount", "lineItemCount2", "apex", "indent", "lineSize", "sides",
  "startAngle", "visibleItemCount", "maxLength", "volume", "downEffectValue", "fillAmount", "min", "max",
  "autoPlayTimes", "autoPlayRepeat", "autoPlayDelay", "frameRate", "time", "delay", "duration", "repeat", "playTimes", "times", "scrollBarFlags",
]);

export function numericLiteral(value) {
  return typeof value === "string" && /^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(value) && Number.isFinite(Number(value));
}

function integerGeometryTuple(value, count, keepTail = false) {
  const parts = value.split(",");
  if (parts.length < count || !keepTail && parts.length !== count ||
      !parts.slice(0, count).every((part) => numericLiteral(part.trim()))) return value;
  for (let index = 0; index < count; index++) {
    parts[index] = String(Math.max(-2147483648, Math.min(2147483647, Math.trunc(Number(parts[index])))));
  }
  return parts.join(",");
}

export function geometrySourceValue(tag, attribute, value, previous) {
  if (typeof value !== "string" || value === previous) return value;
  if (attribute === "xy" || attribute === "size") return integerGeometryTuple(value, 2);
  if (attribute === "restrictSize") return integerGeometryTuple(value, 4);
  if (tag !== "gearXY" && tag !== "gearSize") return value;
  if (attribute === "default") return integerGeometryTuple(value, 2, true);
  if (attribute !== "values") return value;
  const existing = new Set(previous?.split("|"));
  // FairyGUI reads two integer pixel values before the optional ratios or scales.
  return value.split("|").map((row) => existing.has(row) ? row : integerGeometryTuple(row, 2, true)).join("|");
}

export function numericField(node, attribute, parent) {
  if (["designImageAlpha", "designImageOffsetX", "designImageOffsetY"].includes(attribute)) return true;
  if (attribute === "value" && ["Slider", "ProgressBar"].includes(node.tag)) return true;
  if (parent?.tag === "transition" && ["value", "startValue", "endValue"].includes(attribute) && ["Alpha", "Rotation"].includes(node.attrs.type)) return true;
  return numberFields.has(attribute);
}

export const colorFields = new Set(["color", "titleColor", "fillColor", "lineColor", "strokeColor", "shadowColor", "bgColor"]);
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
  shadowOffset: { labels: ["X", "Y"], defaults: ["1", "1"] },
  margin: edgeFields,
  scrollBarMargin: edgeFields,
  clipSoftness: { labels: ["X", "Y"], defaults: pairDefaults },
  corner: {
    labels: [t("Sol üst", "Top left"), t("Sağ üst", "Top right"), t("Sol alt", "Bottom left"), t("Sağ alt", "Bottom right")],
    defaults: ["0", "0", "0", "0"], minimums: [0, 0, 0, 0], step: "1",
  },
  restrictSize: { labels: [t("Min G", "Min width"), t("Maks G", "Max width"), t("Min Y", "Min height"), t("Maks Y", "Max height")], defaults: ["0", "0", "0", "0"] },
};
