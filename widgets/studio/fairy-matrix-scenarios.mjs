import { readController } from "./fairy-controller-data.mjs";
import { t } from "./fairy-i18n.mjs";

const settingsCase = (title, section, document = "0", view = "1", deleteAccount = "1") =>
  ["Ayarlar / " + title, "compSettings.xml", [["controllerSettings", section], ["controllerAccountDelete", deleteAccount],
    ["controllerLegalOptions", document], ["controllerLegalView", view]]];

// Workbook recipes and distinct screens authored in the host components.
export const matrixScenarioPackages = {
  LobbyPackage: { host: "pageHome.xml", cases: [
    ["Ana menü", "pageHome.xml", [["controllerHomeFlow", "10"]]],
    ["Sunucu seçimi", "compServer.xml", [["controllerHomeFlow", "10"], ["c1", "1"]]],
    ["Giriş", "compLogin.xml", [["controllerHomeFlow", "0"]]],
    ["Kayıt", "compRegister.xml", [["controllerHomeFlow", "15"]]],
    ["Kanal seçimi", "compChannel.xml", [["controllerHomeFlow", "7"]]],
    ["Karakter seçimi", "compCharacterSelect.xml", [["controllerHomeFlow", "8"]]],
    ["Karakter oluşturma", "compCharacterCreate.xml", [["controllerHomeFlow", "16"], ["cPage", "1"], ["cSkillTooltip", "1"]]],
    ...[["Savaşçı", "2"], ["Suikastçı", "0"], ["Şaman", "3"]].map(([title, page]) =>
      ["Karakter oluşturma / " + title, "compCharacterCreate.xml", [["controllerHomeFlow", "16"], ["cPage", page], ["cSkillTooltip", "1"]]]),
    ["Fraksiyon seçimi", "popupFaction.xml", [["c1", "0"], ["cFactions", "0"]]],
    ["Karakter silme onayı", "compCharacterDelete.xml", []],
  ]},
  GamePackage: { host: "pageMainHud.xml", cases: [
    ["Ana HUD / Harita", "pageMainHud.xml", [["controllerSegment", "0"]]],
    ["Ana HUD / Filo", "pageMainHud.xml", [["controllerSegment", "1"]]],
    ["Ana HUD / Görev", "pageMainHud.xml", [["controllerSegment", "2"]]],
    ["HUD menüsü", "pageMainHud.xml", [["controllerSegment", "0"]]],
    ["Atanabilirler", "compAssign.xml", [["controllerSegment", "0"]]],
    ["Bildirim penceresi", "popupMessage.xml", [["controllerNoticeView", "1"], ["controllerNoticeSize", "0"]]],
    ["Bildirim / Küçük", "popupMessage.xml", [["controllerNoticeView", "2"], ["controllerNoticeSize", "0"]]],
    ["Bildirim / Orta", "popupMessage.xml", [["controllerNoticeView", "2"], ["controllerNoticeSize", "1"]]],
    ["Bildirim / Büyük", "popupMessage.xml", [["controllerNoticeView", "2"], ["controllerNoticeSize", "2"]]],
    ["Bildirim / Ayrıntılı", "popupMessage.xml", [["controllerNoticeView", "2"], ["controllerNoticeSize", "3"]]],
    ["Gemi battı", "compSunk.xml", [["controllerSegment", "0"]]],
    settingsCase("Grafik", "1"),
    settingsCase("Ses", "5"),
    settingsCase("Kamera", "3"),
    settingsCase("Arayüz", "0"),
    settingsCase("Oyun", "4"),
    ...[["Kullanım Şartları", "0"], ["Gizlilik Politikası", "1"], ["Oyun Kuralları", "8"]].flatMap(([title, page]) => [
      settingsCase(page === "0" ? "Yasal" : "Yasal / " + title, "9", page),
      settingsCase("Yasal / " + title + " / Genişletilmiş", "9", page, "0"),
    ]),
    settingsCase("Hesap silme onayı", "9", "0", "1", "0"),
    ["Yetenek listesi", "compSkill.xml", [["controllerSkillSelectDetail", "0"]]],
    ["Yetenek ayrıntısı", "compSkill.xml", [["controllerSkillSelectDetail", "1"]]],
    ["Filo oluşturma", "compParty.xml", [["c1", "0"], ["cModal", "0"], ["cExperience", "0"], ["cPartyType", "0"]]],
    ["Filo ayarları", "compParty.xml", [["c1", "1"], ["cModal", "0"], ["cExperience", "0"], ["cPartyType", "0"]]],
    ["Filo üyeleri", "compParty.xml", [["c1", "2"], ["cModal", "0"], ["cExperience", "0"], ["cPartyType", "0"]]],
    ["Üye çıkarma onayı", "compParty.xml", [["c1", "2"], ["cModal", "1"], ["cExperience", "0"], ["cPartyType", "0"]]],
    ["Lonca / Lobi", "compGuild.xml", [["controllerGuild", "0"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Müttefikler", "compGuild.xml", [["controllerGuild", "1"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Düşmanlar", "compGuild.xml", [["controllerGuild", "3"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / İttifak istekleri", "compGuild.xml", [["controllerGuild", "4"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Ayarlar", "compGuild.xml", [["controllerGuild", "13"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Günlük giriş", "compGuild.xml", [["controllerGuild", "5"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Bonus", "compGuild.xml", [["controllerGuild", "6"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Bağış", "compGuild.xml", [["controllerGuild", "7"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Üyeler", "compGuild.xml", [["controllerGuild", "8"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Depo", "compGuild.xml", [["controllerGuild", "9"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Lonca dizini", "compGuild.xml", [["controllerGuild", "10"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Lonca ayrıntısı", "compGuild.xml", [["controllerGuild", "15"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Lonca oluşturma", "compGuild.xml", [["controllerGuild", "11"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Oluşturma veya katılım sonrası", "compGuild.xml", [["controllerGuild", "12"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Lonca / Ödüller", "compGuild.xml", [["controllerGuild", "16"], ["controllerMemberAction", "0"], ["cGuildEmblem", "0"], ["cGuildDirectoryLayout", "0"]]],
    ["Üye işlemleri", "compGuild.xml", [["controllerGuild", "8"], ["controllerMemberAction", "1"]]],
    ["Amblem ve bayrak rengi", "compGuild.xml", [["controllerGuild", "0"], ["cGuildEmblem", "1"]]],
    ["Lonca dizini / Izgara", "compGuild.xml", [["controllerGuild", "10"], ["cGuildDirectoryLayout", "1"]]],
    ["Lonca dizini / Sayfalı ızgara", "compGuild.xml", [["controllerGuild", "10"], ["cGuildDirectoryLayout", "2"]]],
    ["Üretim / Tümü", "componentCraft.xml", [["controllerTab", "0"]]],
    ["Üretim / Favoriler", "componentCraft.xml", [["controllerTab", "1"]]],
    ["Üretim / Zırh", "componentCraft.xml", [["controllerTab", "2"]]],
    ["Görev listesi", "compQuest.xml", [["controllerQuest", "0"], ["controllerQuestType", "4"], ["cQuestTracking", "0"]]],
    ["Görev ayrıntısı", "compQuest.xml", [["controllerQuest", "1"], ["controllerQuestType", "4"], ["cQuestTracking", "0"]]],
    ["Görevler / Ana", "compQuest.xml", [["controllerQuest", "1"], ["controllerQuestType", "0"], ["cQuestTracking", "0"]]],
    ["Görevler / Yan", "compQuest.xml", [["controllerQuest", "1"], ["controllerQuestType", "1"], ["cQuestTracking", "0"]]],
    ["Görevler / Zindan", "compQuest.xml", [["controllerQuest", "1"], ["controllerQuestType", "5"], ["cQuestTracking", "0"]]],
    ["Görevler / Etkinlik", "compQuest.xml", [["controllerQuest", "1"], ["controllerQuestType", "3"], ["cQuestTracking", "0"]]],
    ["Görevler / Hazine", "compQuest.xml", [["controllerQuest", "1"], ["controllerQuestType", "6"], ["cQuestTracking", "0"]]],
    ["Tezgâh açma", "componentOfflineVending.xml", [["controllerVending", "0"]]],
    ["Tezgâh satışı", "componentOfflineVending.xml", [["controllerVending", "1"]]],
    ["Seçili posta", "compMail.xml", [["controllerInboxSelection", "1"]]],
    ["Posta listesi", "compMail.xml", [["controllerInboxSelection", "0"]]],
    ["Refinement paneli", "compRefinement.xml", [["controllerSegment", "0"]]],
    ["Eşya ayrıntısı / Vending off", "compToolTip.xml", [["controllerVending", "0"], ["controllerInventoryPresentation", "1"], ["controllerRarity", "0"]]],
    ["Eşya ayrıntısı / Vending on", "compToolTip.xml", [["controllerVending", "1"], ["controllerInventoryPresentation", "1"], ["controllerRarity", "0"]]],
    ["Envanter / Ekipman", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "0"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Mühimmat", "compInventory.xml", [["controllerEquipment", "1"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "0"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Meslek ekipmanı", "compInventory.xml", [["controllerEquipment", "2"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "0"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Daraltılmış", "compInventory.xml", [["controllerEquipment", "3"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "0"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Eşya ayrıntısı", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "1"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "0"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Eşya karşılaştırması", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "2"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "0"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Efsun", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "0"], ["controllerEfsun", "1"], ["controllerInventoryLayout", "0"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Refinement", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "0"], ["cRefinement", "1"], ["controllerNumPad", "0"]]],
    ["Envanter / Sayısal tuş takımı", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "5"], ["cRefinement", "0"], ["controllerNumPad", "1"]]],
    ["Envanter / Geniş liste", "compInventory.xml", [["controllerEquipment", "3"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "1"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Aramalı liste", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "2"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Geniş liste ve eylem", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "4"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Tam görünüm", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "3"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Tezgâh hazırlığı", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "5"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Tezgâh envanteri", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "6"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Envanter / Takas envanteri", "compInventory.xml", [["controllerEquipment", "0"], ["controllerTooltip", "0"], ["controllerEfsun", "0"], ["controllerInventoryLayout", "7"], ["cRefinement", "0"], ["controllerNumPad", "0"]]],
    ["Bilgi kartı / Ekipman", "compInventoryTooltipCard.xml", [["controllerContent", "0"], ["cUpgradeLevel", "1"]]],
    ["Bilgi kartı / Tüketilebilir", "compInventoryTooltipCard.xml", [["controllerContent", "1"], ["cUpgradeLevel", "1"]]],
    ["Oyuncular arası takas", "compTrading.xml", [["controllerPartnerClass", "0"], ["controllerPartnerLock", "0"], ["controllerPlayerClass", "0"], ["controllerPlayerLock", "0"], ["controllerSegment", "0"]]],
    ["Takas hesap makinesi", "compTradeCalculator.xml", [["cTradeNumPad", "1"]]],
    ["Ganimet toplama", "CompPickUp.xml", [["controllerSegment", "0"]]],
    ["Tümü / Sekmeler açık", "compChat.xml", [["controllerChatTabs", "0"], ["controllerTabController", "1"]]],
    ["Tümü / Sekmeler kapalı", "compChat.xml", [["controllerChatTabs", "0"], ["controllerTabController", "0"]]],
    ["Yerel / Sekmeler açık", "compChat.xml", [["controllerChatTabs", "1"], ["controllerTabController", "1"]]],
    ["Yerel / Sekmeler kapalı", "compChat.xml", [["controllerChatTabs", "1"], ["controllerTabController", "0"]]],
    ["Global / Sekmeler açık", "compChat.xml", [["controllerChatTabs", "2"], ["controllerTabController", "1"]]],
    ["Global / Sekmeler kapalı", "compChat.xml", [["controllerChatTabs", "2"], ["controllerTabController", "0"]]],
    ["Özel mesaj / Sekmeler açık", "compChat.xml", [["controllerChatTabs", "6"], ["controllerTabController", "1"]]],
    ["Özel mesaj / Sekmeler kapalı", "compChat.xml", [["controllerChatTabs", "6"], ["controllerTabController", "0"]]],
    ["Lonca / Sekmeler açık", "compChat.xml", [["controllerChatTabs", "5"], ["controllerTabController", "1"]]],
    ["Lonca / Sekmeler kapalı", "compChat.xml", [["controllerChatTabs", "5"], ["controllerTabController", "0"]]],
    ["Filo / Sekmeler açık", "compChat.xml", [["controllerChatTabs", "4"], ["controllerTabController", "1"]]],
    ["Filo / Sekmeler kapalı", "compChat.xml", [["controllerChatTabs", "4"], ["controllerTabController", "0"]]],
    ["Fraksiyon / Sekmeler açık", "compChat.xml", [["controllerChatTabs", "3"], ["controllerTabController", "1"]]],
    ["Fraksiyon / Sekmeler kapalı", "compChat.xml", [["controllerChatTabs", "3"], ["controllerTabController", "0"]]],
    ["Karakter / Özellikler", "compCharacter.xml", [["controllerTab", "0"]]],
    ["Karakter / İstatistikler", "compCharacter.xml", [["controllerTab", "1"]]],
    ["Karakter / Dirençler", "compCharacter.xml", [["controllerTab", "2"]]],
    ["Market / Alış", "compAuctionHouse.xml", [["cTaxPopup", "4"], ["cConfirmList", "0"], ["cCanelSale", "0"], ["cBuy", "0"], ["controllerFilterSorting", "0"], ["controllerMain", "0"]]],
    ["Market / Satış", "compAuctionHouse.xml", [["cTaxPopup", "4"], ["cConfirmList", "0"], ["cCanelSale", "0"], ["cBuy", "0"], ["controllerFilterSorting", "0"], ["controllerMain", "1"]]],
    ["Market / Filtreler", "compAuctionHouse.xml", [["cTaxPopup", "4"], ["cConfirmList", "0"], ["cCanelSale", "0"], ["cBuy", "0"], ["controllerFilterSorting", "1"], ["controllerMain", "0"]]],
    ["Market / Satışı iptal etme", "compAuctionHouse.xml", [["cTaxPopup", "4"], ["cConfirmList", "0"], ["cCanelSale", "1"], ["cBuy", "0"], ["controllerFilterSorting", "0"], ["controllerMain", "1"]]],
    ["Market / İlan onayı", "compAuctionHouse.xml", [["cTaxPopup", "4"], ["cConfirmList", "1"], ["cCanelSale", "0"], ["cBuy", "0"], ["controllerFilterSorting", "0"], ["controllerMain", "1"]]],
    ["Market / Vergi bilgisi", "compAuctionHouse.xml", [["cTaxPopup", "2"], ["cConfirmList", "0"], ["cCanelSale", "0"], ["cBuy", "0"], ["controllerFilterSorting", "0"], ["controllerMain", "0"]]],
    ["Market / Satın alma penceresi", "compAuctionHouse.xml", [["cTaxPopup", "4"], ["cConfirmList", "0"], ["cCanelSale", "0"], ["cBuy", "1"], ["controllerFilterSorting", "0"], ["controllerMain", "0"]]],
    ["NPC / Diyalog", "compNpc.xml", [["c1", "0"], ["controllerNpcBuyOrSell", "0"], ["controllerNpcSellPopup", "0"], ["controllerNpcInventoryTab", "0"]]],
    ["NPC / Mağaza alış", "compNpc.xml", [["c1", "1"], ["controllerNpcBuyOrSell", "0"], ["controllerNpcSellPopup", "0"], ["controllerNpcInventoryTab", "0"]]],
    ["NPC / Mağaza satış", "compNpc.xml", [["c1", "1"], ["controllerNpcBuyOrSell", "1"], ["controllerNpcSellPopup", "0"], ["controllerNpcInventoryTab", "0"]]],
    ["NPC / Görev", "compNpc.xml", [["c1", "2"], ["controllerNpcBuyOrSell", "0"], ["controllerNpcSellPopup", "0"], ["controllerNpcInventoryTab", "0"]]],
    ["NPC / Üretim", "compNpc.xml", [["c1", "3"], ["controllerNpcBuyOrSell", "0"], ["controllerNpcSellPopup", "0"], ["controllerNpcInventoryTab", "0"]]],
    ["NPC / Refinement", "compNpc.xml", [["c1", "4"], ["controllerNpcBuyOrSell", "0"], ["controllerNpcSellPopup", "0"], ["controllerNpcInventoryTab", "0"]]],
    ["NPC / Satış onayı", "compNpc.xml", [["c1", "1"], ["controllerNpcBuyOrSell", "1"], ["controllerNpcSellPopup", "1"], ["controllerNpcInventoryTab", "0"]]],
    ["Oyuncu işlemleri", "CompPlayerAndPlayerInteractions.xml", [["controllerSegment", "0"]]],
    ["Takas daveti", "CompInvitationAcceptOrDecline.xml", [["c1", "0"]]],
    ["Düello daveti", "CompInvitationAcceptOrDecline.xml", [["c1", "1"]]],
    ["Filo daveti", "CompInvitationAcceptOrDecline.xml", [["c1", "2"]]],
    ["Lonca daveti", "CompInvitationAcceptOrDecline.xml", [["c1", "3"]]],
  ]},
  LoadingPackage: { host: "pageLoading.xml", cases: [
    ["Yükleme görseli 1", "pageLoading.xml", [["cArtworks", "0"]]],
    ["Yükleme görseli 2", "pageLoading.xml", [["cArtworks", "1"]]],
    ["Yükleme görseli 3", "pageLoading.xml", [["cArtworks", "2"]]],
    ["Yükleme görseli 4", "pageLoading.xml", [["cArtworks", "3"]]],
    ["Yükleme görseli 5", "pageLoading.xml", [["cArtworks", "4"]]],
    ["Yükleme görseli 6", "pageLoading.xml", [["cArtworks", "5"]]],
    ["Yükleme görseli 7", "pageLoading.xml", [["cArtworks", "6"]]],
  ]},
};

const identity = ({ packageId, id }) => packageId + "/" + id;
const displayList = (snapshot) => snapshot.root.children.find(({ tag }) => tag === "displayList");
const binding = (node, name) => {
  const assignments = node?.attrs.controller?.split(",") ?? [];
  const index = assignments.findIndex((value, offset) => offset % 2 === 0 && value === name);
  return index >= 0 ? assignments[index + 1] : undefined;
};

export function matrixPreviewRoot(root, instance) {
  if (!instance) return root;
  const display = displayList({ root });
  if (!display) return root;
  return { ...root, children: root.children.map((node) => node === display
    ? { ...display, children: [...display.children, instance] } : node) };
}

export function matrixHostPackages(catalog) {
  return new Set((catalog.resources ?? []).filter((resource) =>
    resource.kind === "component" && matrixScenarioPackages[resource.packageName]?.host === resource.name).map(({ packageName }) => packageName));
}

export function createMatrixScenes(catalog, packageName, branch, loadComponent) {
  const recipe = matrixScenarioPackages[packageName];
  if (!recipe) return;
  const all = new Map(catalog.resources.map((resource) => [resource.path, resource]));
  const active = new Map();
  for (const resource of all.values()) {
    if (resource.kind !== "component" || resource.branch && resource.branch !== branch) continue;
    const key = identity(resource);
    if (resource.branch || !active.has(key)) active.set(key, resource);
  }
  const named = new Map([...active.values()].filter((resource) => resource.packageName === packageName)
    .map((resource) => [resource.name, resource]));
  const host = named.get(recipe.host);
  if (!host) return;

  const outgoing = new Map();
  for (const edge of catalog.references ?? []) {
    const owner = all.get(edge.path), base = all.get(edge.target);
    if (!owner || !base || !["src", "url"].includes(edge.attribute) || active.get(identity(owner)) !== owner) continue;
    const target = active.get(identity(base));
    if (!target) continue;
    if (!outgoing.has(owner.path)) outgoing.set(owner.path, []);
    outgoing.get(owner.path).push({ ...edge, target: target.path });
  }
  const routes = new Map([[host.path, []]]), queue = [host.path];
  for (const path of queue) for (const edge of outgoing.get(path) ?? []) {
    if (routes.has(edge.target)) continue;
    routes.set(edge.target, [...routes.get(path), edge]);
    queue.push(edge.target);
  }
  const groups = Map.groupBy(recipe.cases, ([, name]) => name);
  const resources = [...groups.keys()].map((name) => named.get(name)).filter(Boolean);
  const overlayPaths = new Set(resources.map(({ path }) => path));

  function matchingReference(node, edge) {
    if (node.key !== edge.key) return false;
    const target = all.get(edge.target), owner = all.get(edge.path);
    if (edge.attribute === "src") return node.attrs.src === target.id && (node.attrs.pkg || owner.packageId) === target.packageId;
    const address = target.packageName + "/" + target.name;
    return [target.packageId + target.id, address, address.replace(/\.[^.]+$/, "")]
      .some((value) => node.attrs.url === "ui://" + value);
  }

  async function plan(resource, [title, file, choices]) {
    const route = routes.get(resource.path);
    const external = !route && ["popupFaction.xml", "compTradeCalculator.xml"].includes(file);
    if (!route && !external) throw new Error(t("Ana ekran içindeki bileşen yolu bulunamadı.", "The component is no longer placed under the host screen."));
    const base = await loadComponent(host.path);
    const stages = [{ snapshot: base, scope: "root", overrides: new Map() }];
    const visibility = new Map();
    function show(stage, id, visible = true) {
      if (!id) return;
      if (!visibility.has(stage.scope)) visibility.set(stage.scope, new Map());
      visibility.get(stage.scope).set(id, { visible });
    }

    const rootStage = stages[0];
    const activeRootPath = route?.[0]?.target;
    if (packageName === "GamePackage") {
      for (const edge of outgoing.get(host.path) ?? []) {
        if (!overlayPaths.has(edge.target) || edge.target === activeRootPath) continue;
        const entry = displayList(base)?.children.find((node) => matchingReference(node, edge));
        show(rootStage, entry?.attrs.id, false);
      }
    }
    if (title === "HUD menüsü") {
      const entry = displayList(base)?.children.find(({ attrs }) => attrs.name === "groupBurgerMenu");
      show(rootStage, entry?.attrs.id);
    }

    for (const edge of route ?? []) {
      const owner = stages.at(-1);
      const siblings = displayList(owner.snapshot)?.children ?? [];
      const alternatives = (outgoing.get(edge.path) ?? []).filter(({ target }) => target === edge.target);
      const authored = file === "compInventoryTooltipCard.xml" && edge.target === resource.path ? choices.find(([name]) => name === "controllerContent") : undefined;
      const preferred = authored && siblings.find((node) => alternatives.some((match) => matchingReference(node, match)) && binding(node, authored[0]) === authored[1]);
      const entry = preferred || siblings.find((node) => matchingReference(node, edge));
      if (!entry) throw new Error(t("Ana ekrandaki bileşen örneği bulunamadı.", "The host component instance could not be resolved."));
      show(owner, entry.attrs.id);
      owner.child = entry;
      stages.push({ snapshot: await loadComponent(edge.target), scope: owner.scope + "/" + entry.key, instance: entry, overrides: new Map() });
    }

    let previewInstance;
    if (external) {
      const target = await loadComponent(resource.path);
      const list = displayList(base);
      const [width, height] = base.root.attrs.size.split(",").map(Number);
      const [w, h] = target.root.attrs.size.split(",").map(Number);
      const id = "matrix_" + resource.id;
      const key = list.key + ":" + id;
      previewInstance = { key, tag: "component", attrs: { id, src: resource.id, pkg: resource.packageId,
        xy: [(width - w) / 2, (height - h) / 2].join(",") }, children: [
        { key: key + ":0", tag: "relation", attrs: { target: "", sidePair: "center-center,middle-middle" }, children: [] },
      ] };
      stages.push({ snapshot: target, scope: "root/" + key, instance: previewInstance, overrides: new Map() });
      if (file === "popupFaction.xml") rootStage.overrides.set("controllerHomeFlow", "8");
      if (file === "compTradeCalculator.xml") show(rootStage, list.children.find(({ attrs }) => attrs.name === "compTrading")?.attrs.id);
    }

    for (const stage of stages) stage.controllers = new Map(stage.snapshot.root.children.filter(({ tag }) => tag === "controller")
      .map((node) => [node.attrs.name, readController(node)]));
    for (const [name, page] of choices) {
      const owner = stages.findLast((stage) => stage.controllers.get(name)?.pages.some(({ id }) => id === page));
      if (!owner) throw new Error(`${name} [${page}] · ` + t("Controller sayfası bulunamadı.", "Controller page was not found."));
      owner.overrides.set(name, page);
    }
    for (const stage of stages) for (const gate of stage.child?.children ?? []) {
      if (!["gearDisplay", "gearDisplay2"].includes(gate.tag) || !gate.attrs.pages) continue;
      const name = gate.attrs.controller;
      if (stage.overrides.has(name) || !stage.controllers.has(name)) continue;
      const model = stage.controllers.get(name), pages = gate.attrs.pages.split(",");
      const current = binding(stage.instance, name) ?? model.selectedId;
      const fallback = model.pages.find(({ id }) => pages.includes(id));
      if (fallback && !pages.includes(current)) stage.overrides.set(name, fallback.id);
    }
    const labels = stages.flatMap(({ controllers, overrides }) => [...overrides].map(([name, page]) => {
      const label = controllers.get(name)?.pages.find(({ id }) => id === page)?.name;
      return name + " = " + (label ? label + " " : "") + "[" + page + "]";
    }));
    const steps = stages.slice(1).flatMap(({ scope, overrides }) => [...overrides].map(([name, page]) =>
      [name, { type: "page", value: page }, undefined, scope]));
    const component = previewInstance ? { ...base, root: matrixPreviewRoot(base.root, previewInstance) } : base;
    return { name: title, description: labels.join(" · "), editorPath: host.path, editorView: { scenario: title, target: resource.path },
      targetKey: rootStage.child?.key, resource: host, previewInstance,
      options: { component, pages: rootStage.overrides, controllerSteps: steps, objectVisibility: visibility.get("root"), visibilityByScope: visibility } };
  }

  return {
    host, resources,
    scene(path, title) {
      const resource = resources.find((item) => item.path === path);
      const row = groups.get(resource?.name)?.find(([name]) => name === title);
      return row && plan(resource, row);
    },
    async scenes(resource) {
      return Promise.all((groups.get(resource.name) ?? []).map((row) => plan(resource, row)
        .catch((error) => ({ name: row[0], error: error.message }))));
    },
  };
}
