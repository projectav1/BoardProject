import { instanceControllerBindings, readController } from "./fairy-controller-data.mjs";
import { t } from "./fairy-i18n.mjs";
import { controllerState, gearAppearance } from "./fairy-preview.mjs";

const settingsCase = (title, section, document = "0", view = "1", deleteAccount = "1") =>
  ["Ayarlar / " + title, "compSettings.xml", [["controllerSettings", section], ["controllerAccountDelete", deleteAccount],
    ["controllerLegalOptions", document], ["controllerLegalView", view]]];

// Workbook recipes and distinct screens authored in the host components.
export const matrixScenarioPackages = {
  LobbyPackage: { host: "pageHome.xml", cases: [
    ["Ana menü", "pageHome.xml", [["controllerHomeFlow", "10"]]],
    ["Sunucu seçimi", "compServer.xml", [["controllerHomeFlow", "10"], ["c1", "1"]]],
    ["Seçili sunucu", "compServer.xml", [["controllerHomeFlow", "10"], ["c1", "0"]]],
    ["Giriş", "compLogin.xml", [["controllerHomeFlow", "0"]]],
    ["Kayıt", "compRegister.xml", [["controllerHomeFlow", "15"]]],
    ["Kanal seçimi", "compChannel.xml", [["controllerHomeFlow", "7"]]],
    ["Karakter seçimi", "compCharacterSelect.xml", [["controllerHomeFlow", "8"]]],
    ["Karakter oluşturma", "compCharacterCreate.xml", [["controllerHomeFlow", "16"], ["cPage", "1"], ["cSkillTooltip", "1"]]],
    ...[["Savaşçı", "2"], ["Suikastçı", "0"], ["Şaman", "3"]].map(([title, page]) =>
      ["Karakter oluşturma / " + title, "compCharacterCreate.xml", [["controllerHomeFlow", "16"], ["cPage", page], ["cSkillTooltip", "1"]]]),
    ["Karakter oluşturma / Yetenek ipucu kapalı", "compCharacterCreate.xml", [["controllerHomeFlow", "16"], ["cPage", "1"], ["cSkillTooltip", "0"]]],
    ["Fraksiyon seçimi", "popupFaction.xml", [["c1", "0"], ["cFactions", "0"]]],
    ["Fraksiyon seçimi / İkinci fraksiyon", "popupFaction.xml", [["c1", "1"], ["cFactions", "0"]]],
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
    ["Görev ayrıntısı / Takip açık", "compQuest.xml", [["controllerQuest", "1"], ["controllerQuestType", "4"], ["cQuestTracking", "1"]]],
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
    ...[["Oyuncular arası takas", "0", "0"], ["Takas / Karşı taraf kilitli", "1", "0"],
      ["Takas / Oyuncu kilitli", "0", "1"], ["Takas / İki taraf da kilitli", "1", "1"]].map(([title, partnerLock, playerLock]) =>
      [title, "compTrading.xml", [["controllerPartnerClass", "0"], ["controllerPartnerLock", partnerLock], ["controllerPlayerClass", "0"], ["controllerPlayerLock", playerLock], ["controllerSegment", "0"]]]),
    ["Takas hesap makinesi", "compTradeCalculator.xml", [["cTradeNumPad", "1"]]],
    ["Meslek bilgileri", "compJobInfo.xml", [["controllerSegment", "0"]]],
    ...[["Balıkçılık / Bekleme", "1", "1", "0", "0", "0"], ["Balıkçılık / Isırma", "1", "2", "0", "0", "0"],
      ["Balıkçılık / Mücadele", "1", "3", "0", "0", "0"], ["Toplama", "2", "0", "1", "0", "0"],
      ["Madencilik", "3", "0", "0", "2", "0"], ["Meslek sonucu", "0", "0", "0", "0", "1"]]
      .map(([title, job, fishing, glitter, mine, result]) => [title, "compJobs.xml", [["controllerSegment", "0"],
        ["controllerJob", job], ["controllerFishing", fishing], ["controllerGlitter", glitter], ["controllerMine", mine], ["controllerResult", result]]]),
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
const controllersOf = ({ root }) => new Map(root.children.filter(({ tag }) => tag === "controller")
  .map((node) => [node.attrs.name, readController(node)]));
const authoredPagePrefix = "controller-page:";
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
  const snapshots = new Map(), additionalRows = new Map(), scenePlans = new WeakMap();

  function snapshot(path) {
    if (!snapshots.has(path)) snapshots.set(path, Promise.resolve().then(() => loadComponent(path)).catch((error) => {
      snapshots.delete(path);
      throw error;
    }));
    return snapshots.get(path);
  }

  function matchingReference(node, edge) {
    if (node.key !== edge.key) return false;
    const target = all.get(edge.target), owner = all.get(edge.path);
    if (edge.attribute === "src") return node.attrs.src === target.id && (node.attrs.pkg || owner.packageId) === target.packageId;
    const address = target.packageName + "/" + target.name;
    return [target.packageId + target.id, address, address.replace(/\.[^.]+$/, "")]
      .some((value) => node.attrs.url === "ui://" + value);
  }

  async function plan(resource, [title, file, choices, scenario = title]) {
    const route = routes.get(resource.path);
    const external = !route && ["popupFaction.xml", "compTradeCalculator.xml"].includes(file);
    if (!route && !external) throw new Error(t("Ana ekran içindeki bileşen yolu bulunamadı.", "The component is no longer placed under the host screen."));
    const base = await snapshot(host.path);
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
      stages.push({ snapshot: await snapshot(edge.target), scope: owner.scope + "/" + entry.key, instance: entry, overrides: new Map() });
    }

    let previewInstance;
    if (external) {
      const target = await snapshot(resource.path);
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

    for (const stage of stages) stage.controllers = controllersOf(stage.snapshot);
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
    return { name: title, description: labels.join(" · "), editorPath: host.path, editorView: { scenario, target: resource.path },
      targetKey: rootStage.child?.key, resource: host, previewInstance,
      options: { component, pages: rootStage.overrides, controllerSteps: steps, objectVisibility: visibility.get("root"), visibilityByScope: visibility } };
  }

  async function discoverAuthoredRows(resource, curated) {
    const route = routes.get(resource.path);
    if (!route && !["popupFaction.xml", "compTradeCalculator.xml"].includes(resource.name)) return [];
    const model = await snapshot(resource.path);
    const elements = displayList(model)?.children ?? [];
    const edge = route?.at(-1);
    const placed = edge && displayList(await snapshot(edge.path))?.children.find((node) => matchingReference(node, edge));
    const bindings = instanceControllerBindings(placed, model.root);
    const variables = catalog.settings?.CustomProperties;
    const rows = [];
    for (const [name, controller] of controllersOf(model)) {
      const covers = (choices, id) => choices.some(([axis, page]) => axis === name && page === id);
      const baseRows = curated.filter(([, , choices]) => controller.pages.some(({ id }) => covers(choices, id)));
      if (!baseRows.length) continue;
      for (const [index, page] of controller.pages.entries()) {
        if (!page.id || baseRows.some(([, , choices]) => covers(choices, page.id))) continue;
        if (resource.path === host.path) {
          const alternateRoutes = recipe.cases.filter(([, file, choices]) => file !== host.name && named.has(file) && covers(choices, page.id));
          const covered = await Promise.all(alternateRoutes.map((row) => scenePlan(named.get(row[1]), row)
            .then((scene) => scene.options.pages.get(name) === page.id, () => false)));
          if (covered.some(Boolean)) continue;
        }
        const affected = elements.filter(({ attrs, children }) => children.some(({ tag, attrs }) =>
          (tag.startsWith("gear") && attrs.controller === name && attrs.pages?.split(",").includes(page.id)) ||
          (tag === "Button" && attrs.controller === name && attrs.page === page.id)) ||
          (attrs.selectionController === name || attrs.pageController === name) && children.filter(({ tag }) => tag === "item").length > index);
        const action = controller.actions.some(({ type, toPage }) => ["change_page", "play_transition"].includes(type) &&
          toPage?.split(",").includes(page.id));
        if (!affected.length && !action) continue;
        let best = 0, selections;
        for (const [, , choices] of baseRows) {
          const candidate = choices.map(([axis, value]) => [axis, axis === name ? page.id : value]);
          const { state } = controllerState(model.root, new Map(candidate), branch, undefined, undefined, undefined,
            variables, [], undefined, [], false, bindings);
          if (state.get(name) !== page.id) continue;
          const matches = affected.reduce((count, element) => {
            const { shown, effective } = gearAppearance(element, state, element.attrs);
            return count + Number(shown && ![false, 0, "false", "0"].includes(effective.visible) && Number(effective.alpha ?? 1) > 0);
          }, Number(action));
          if (matches > best) {
            best = matches;
            selections = candidate;
          }
        }
        if (selections) {
          const label = controller.attrs.alias || name;
          const title = label + " / " + (page.name || page.id);
          rows.push([title, resource.name, selections, authoredPagePrefix + JSON.stringify([name, page.id])]);
        }
      }
    }
    return rows;
  }

  function authoredRows(resource, curated) {
    if (!additionalRows.has(resource.path)) {
      additionalRows.set(resource.path, discoverAuthoredRows(resource, curated).catch((error) => {
        additionalRows.delete(resource.path);
        throw error;
      }));
    }
    return additionalRows.get(resource.path);
  }

  function scenePlan(resource, row) {
    if (!scenePlans.has(row)) {
      scenePlans.set(row, plan(resource, row).catch((error) => {
        scenePlans.delete(row);
        throw error;
      }));
    }
    return scenePlans.get(row);
  }

  return {
    host, resources,
    scene(path, title) {
      const resource = resources.find((item) => item.path === path);
      const curated = groups.get(resource?.name);
      const row = curated?.find(([name]) => name === title);
      if (row) return scenePlan(resource, row);
      if (curated && typeof title === "string" && title.startsWith(authoredPagePrefix)) return authoredRows(resource, curated).then((rows) => {
        const extra = rows.find(([, , , scenario]) => scenario === title);
        return extra && scenePlan(resource, extra);
      });
    },
    async scenes(resource) {
      const curated = groups.get(resource.name);
      if (!curated) return [];
      const extra = await authoredRows(resource, curated).catch(() => []);
      return Promise.all([...curated, ...extra].map((row) => scenePlan(resource, row)
        .catch((error) => ({ name: row[0], error: error.message }))));
    },
  };
}
