import assert from "node:assert/strict";
import test from "node:test";
import { parseXml } from "../lib/fairy-project.mjs";
import { createMatrixScenes, matrixHostPackages, matrixScenarioPackages } from "../widgets/studio/fairy-matrix-scenarios.mjs";

function fixture(packageName, definitions) {
  const snapshots = new Map(), resources = [], references = [], loads = [];
  for (const [name, xml, { id = name, branch = "", path = "assets/" + packageName + "/" + name } = {}] of definitions) {
    const resource = { kind: "component", packageName, packageId: packageName, name, id, branch, path };
    resources.push(resource);
    snapshots.set(path, { path, revision: 1, root: parseXml(xml) });
  }
  for (const resource of resources) {
    const root = snapshots.get(resource.path).root;
    for (const node of root.children.find(({ tag }) => tag === "displayList")?.children ?? []) {
      const target = resources.find(({ id, branch }) => !branch && id === node.attrs.src);
      if (node.tag === "component" && target) references.push({ path: resource.path, key: node.key, target: target.path, attribute: "src" });
    }
  }
  const catalog = { resources, references };
  const loadComponent = async path => { loads.push(path); return snapshots.get(path); };
  return { catalog, snapshots, resources, loads, source: name => snapshots.get(resources.find(resource => resource.name === name && !resource.branch).path),
    create: (branch = "") => createMatrixScenes(catalog, packageName, branch, loadComponent) };
}

const gameHost = `<component size="1920,1080" customData='{&quot;applyToChildren&quot;:false}'>
  <controller name="controllerSegment" pages="0,Map,1,Party,2,Quest"/>
  <displayList>
    <component id="assign" name="compAssign" src="assign" xy="0,0" visible="false" customData='{&quot;safeArea&quot;:1,&quot;applyToChildren&quot;:false}'>
      <relation target="" sidePair="left-left,top-top"/>
    </component>
    <component id="inventory" name="compInventory" src="inventory" xy="532,0" size="1388,1080" visible="false" controller="controllerEquipment,0,controllerTooltip,2,controllerInventoryLayout,0,controllerNumPad,0"/>
  </displayList>
</component>`;

test("scenario recipes retain the curated package counts and owner pages", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(matrixScenarioPackages).map(([name, recipe]) => [name, [recipe.host, recipe.cases.length]])), {
    LobbyPackage: ["pageHome.xml", 15], GamePackage: ["pageMainHud.xml", 133], LoadingPackage: ["pageLoading.xml", 7],
  });
  assert.equal(matrixScenarioPackages.GamePackage.cases.filter(([, name]) => name === "compInventory.xml").length, 16);
  assert.equal(matrixScenarioPackages.GamePackage.cases.filter(([, name]) => name === "compGuild.xml").length, 19);
  assert.equal(createMatrixScenes({ resources: [] }, "SharedPackage", "", async () => {}), undefined);
});

test("Legal shows each document in its two authored layouts and keeps account deletion enclosed", async () => {
  const f = fixture("GamePackage", [
    ["pageMainHud.xml", '<component><displayList><component id="settings" src="settings" visible="false"/></displayList></component>'],
    ["compSettings.xml", `<component>
      <controller name="controllerSettings" pages="0,UI,1,Graphics,3,Camera,4,Game,5,Audio,9,Legal"/>
      <controller name="controllerLegalOptions" pages="0,TermsOfService,1,PrivacyPolicy,8,GameRules"/>
      <controller name="controllerLegalView" pages="1,Enclosed,0,Expanded"/>
      <controller name="controllerAccountDelete" pages="1,off,0,on"/>
      <displayList/></component>`, { id: "settings" }],
  ]);
  const planner = f.create(), settings = planner.resources.find(({ id }) => id === "settings");
  const [scenes, concurrent] = await Promise.all([planner.scenes(settings), planner.scenes(settings)]);
  assert.ok(scenes.every(scene => !scene.error));
  const repeated = await planner.scenes(settings);
  for (const [index, scene] of scenes.entries()) {
    assert.equal(concurrent[index], scene);
    assert.equal(repeated[index], scene);
  }
  assert.equal(await planner.scene(settings.path, scenes[0].name), scenes[0]);
  const legal = scenes.filter(scene => scene.name.startsWith("Ayarlar / Yasal") || scene.name === "Ayarlar / Hesap silme onayı");
  const values = legal.map(scene => {
    assert.equal(scene.options.objectVisibility.get("settings").visible, true);
    const pages = new Map(scene.options.controllerSteps.map(([name, selection]) => [name, selection.value]));
    assert.equal(pages.get("controllerSettings"), "9");
    return ["controllerLegalOptions", "controllerLegalView", "controllerAccountDelete"].map(name => pages.get(name));
  });
  assert.deepEqual(values, [["0", "1", "1"], ["0", "0", "1"], ["1", "1", "1"], ["1", "0", "1"],
    ["8", "1", "1"], ["8", "0", "1"], ["0", "1", "0"]]);
});

test("an authored Legal page uses the visible Settings context and stable page identity", async () => {
  const settings = `<component>
    <controller name="controllerSettings" pages="0,UI,1,Graphics,3,Camera,4,Game,5,Audio,9,Legal"/>
    <controller name="controllerLegalOptions" pages="0,TermsOfService,1,PrivacyPolicy,8,GameRules,10,Extended,11,Extended,12,Unused"/>
    <controller name="controllerLegalView" pages="1,Enclosed,0,Expanded"/>
    <controller name="controllerAccountDelete" pages="1,off,0,on"/>
    <displayList><text id="legal" text="Terms">
      <gearDisplay controller="controllerSettings" pages="9"/>
      <gearText controller="controllerLegalOptions" pages="10,11" values="First extended|Second extended"/>
    </text></displayList>
  </component>`;
  const f = fixture("GamePackage", [
    ["pageMainHud.xml", '<component><displayList><component id="settings" src="settings" xy="80,40" visible="false"/></displayList></component>'],
    ["compSettings.xml", settings, { id: "settings" }],
    ["compSettings.xml", settings.replace(",10,Extended", ",20,Extended").replace('pages="10,11"', 'pages="20,11"'),
      { id: "settings", branch: "variant", path: "assets_variant/GamePackage/compSettings.xml" }],
  ]);
  const planner = f.create(), resource = planner.resources.find(({ id }) => id === "settings");
  const original = structuredClone([...f.snapshots]);
  const scenes = await planner.scenes(resource);
  const curated = matrixScenarioPackages.GamePackage.cases.filter(([, name]) => name === resource.name);
  assert.deepEqual(scenes.slice(0, curated.length).map(({ name }) => name), curated.map(([name]) => name));
  const added = scenes.slice(curated.length);
  const pages = (scene) => new Map(scene.options.controllerSteps.map(([name, { value }]) => [name, value]));
  assert.deepEqual(added.map(scene => [...pages(scene)]), ["10", "11"].map(page => [["controllerSettings", "9"],
    ["controllerAccountDelete", "1"], ["controllerLegalOptions", page], ["controllerLegalView", "1"]]));
  assert.equal(added[0].name, added[1].name, "equal authored labels do not replace page identity");
  assert.notEqual(added[0].editorView.scenario, added[1].editorView.scenario);
  for (const scene of added) {
    assert.equal(scene.editorPath, planner.host.path);
    assert.equal(scene.options.objectVisibility.get("settings").visible, true);
    assert.deepEqual(await f.create().scene(scene.editorView.target, scene.editorView.scenario), scene);
  }
  const variant = f.create("variant");
  const branchResource = variant.resources.find(({ id }) => id === "settings");
  const branchAdded = (await variant.scenes(branchResource)).slice(curated.length);
  assert.deepEqual(branchAdded.map(scene => pages(scene).get("controllerLegalOptions")), ["20", "11"]);
  assert.equal(branchAdded[0].editorView.target, branchResource.path);
  assert.equal(await variant.scene(branchResource.path, added[0].editorView.scenario), undefined);
  assert.deepEqual([...f.snapshots], original);
});

test("host page discovery leaves existing child screens in their own groups", async () => {
  const f = fixture("LobbyPackage", [["pageHome.xml", `<component>
    <controller name="controllerHomeFlow" pages="10,Server,0,Login,17,Welcome"/>
    <displayList><component id="login" src="login"><gearDisplay controller="controllerHomeFlow" pages="0"/></component>
      <text id="welcome" text="Welcome"><gearDisplay controller="controllerHomeFlow" pages="17"/></text>
    </displayList></component>`], ["compLogin.xml", '<component><displayList/></component>', { id: "login" }]]);
  const planner = f.create(), scenes = await planner.scenes(planner.host);
  assert.deepEqual(scenes.map(scene => scene.options.pages.get("controllerHomeFlow")), ["10", "17"]);
  const login = planner.resources.find(({ id }) => id === "login");
  const [scene] = await planner.scenes(login);
  assert.equal(scene.options.pages.get("controllerHomeFlow"), "0");
  assert.equal(scene.options.objectVisibility.get("login").visible, true);
});

test("Assign previews use the unchanged HUD instance and its Safe Area, placement and Relations", async () => {
  const f = fixture("GamePackage", [["pageMainHud.xml", gameHost],
    ["compAssign.xml", '<component size="630,1080"><displayList/></component>', { id: "assign" }],
    ["compInventory.xml", '<component size="1388,1080"><displayList/></component>', { id: "inventory" }]]);
  const original = structuredClone(f.source("pageMainHud.xml"));
  assert.deepEqual([...matrixHostPackages(f.catalog)], ["GamePackage"]);
  const planner = f.create(), assign = planner.resources.find(({ name }) => name === "compAssign.xml");
  const [scene] = await planner.scenes(assign);
  assert.equal(scene.error, undefined);
  assert.equal(scene.resource, planner.host);
  assert.equal(scene.options.component, f.source("pageMainHud.xml"));
  assert.equal(scene.options.component.root.attrs.size, "1920,1080");
  assert.deepEqual([...scene.options.pages], [["controllerSegment", "0"]]);
  assert.deepEqual([...scene.options.objectVisibility], [["inventory", { visible: false }], ["assign", { visible: true }]]);
  const instance = scene.options.component.root.children.find(({ tag }) => tag === "displayList").children[0];
  assert.equal(scene.editorPath, planner.host.path);
  assert.equal(scene.targetKey, instance.key);
  assert.deepEqual(scene.editorView, { scenario: scene.name, target: assign.path });
  assert.deepEqual(await planner.scene(assign.path, scene.name), scene);
  assert.equal(planner.scene(assign.path, "missing"), undefined);
  assert.equal(instance.attrs.xy, "0,0");
  assert.equal(JSON.parse(instance.attrs.customData).safeArea, 1);
  assert.equal(instance.children[0].attrs.sidePair, "left-left,top-top");
  assert.deepEqual(scene.options.controllerSteps, []);
  assert.deepEqual(f.source("pageMainHud.xml"), original);
});

test("Inventory recipes override its authored instance Controllers at the nested scope", async () => {
  const inventory = `<component size="1388,1080">
    <controller name="controllerEquipment" pages="0,equipment,1,ammunition,2,jobEquipment,3,collapsed"/>
    <controller name="controllerTooltip" pages="0,off,1,on,2,comparison"/>
    <controller name="controllerEfsun" pages="0,off,1,on"/>
    <controller name="controllerInventoryLayout" pages="0,default,1,extended,2,extendedSearch,4,extendedWButton,3,full,5,vendingStart,6,vending,7,trade"/>
    <controller name="cRefinement" pages="0,off,1,on"/>
    <controller name="controllerNumPad" pages="0,off,1,on"/>
    <displayList/>
  </component>`;
  const f = fixture("GamePackage", [["pageMainHud.xml", gameHost],
    ["compAssign.xml", '<component size="630,1080"><displayList/></component>', { id: "assign" }],
    ["compInventory.xml", inventory, { id: "inventory" }]]);
  const before = structuredClone([...f.snapshots]);
  const planner = f.create();
  const scenes = await planner.scenes(planner.resources.find(({ name }) => name === "compInventory.xml"));
  assert.equal(scenes.length, 16);
  assert.ok(scenes.every(scene => !scene.error));
  const equipment = scenes.find(({ name }) => name === "Envanter / Ekipman");
  const instance = f.source("pageMainHud.xml").root.children.find(({ tag }) => tag === "displayList").children[1];
  const scope = "root/" + instance.key;
  assert.equal(equipment.options.component, f.source("pageMainHud.xml"));
  assert.equal(equipment.options.pages.size, 0);
  assert.deepEqual(equipment.options.controllerSteps.map(([name, selection, , target]) => [name, selection.value, target]), [
    ["controllerEquipment", "0", scope], ["controllerTooltip", "0", scope], ["controllerEfsun", "0", scope],
    ["controllerInventoryLayout", "0", scope], ["cRefinement", "0", scope], ["controllerNumPad", "0", scope],
  ]);
  assert.equal(equipment.options.objectVisibility.get("inventory").visible, true);
  assert.equal(instance.attrs.xy, "532,0");
  assert.equal(instance.attrs.size, "1388,1080");
  assert.deepEqual([...f.snapshots], before);
});

test("Lobby cases route root flow and nested delete Controller through their real instances", async () => {
  const host = `<component size="1920,1080"><controller name="controllerHomeFlow" pages="10,Server,0,Login,15,Register,7,Channel,8,CharacterSelect,16,CharacterCreate"/>
    <displayList>
      <component id="server" src="server" xy="650,27"><gearDisplay controller="controllerHomeFlow" pages="10"/></component>
      <component id="selection" src="selection"><gearDisplay controller="controllerHomeFlow" pages="8"/></component>
    </displayList></component>`;
  const f = fixture("LobbyPackage", [["pageHome.xml", host],
    ["compServer.xml", '<component size="619,1051"><controller name="c1" pages="0,,1,"/><displayList/></component>', { id: "server" }],
    ["compCharacterSelect.xml", '<component size="1920,1080"><controller name="controllerDelete" pages="0,off,1,on"/><displayList><component id="delete" src="delete" xy="655,351"><gearDisplay controller="controllerDelete" pages="1"/></component></displayList></component>', { id: "selection" }],
    ["compCharacterDelete.xml", '<component size="610,372"><displayList/></component>', { id: "delete" }]]);
  const planner = f.create();
  const servers = await planner.scenes(planner.resources.find(({ name }) => name === "compServer.xml"));
  const serverInstance = f.source("pageHome.xml").root.children[1].children[0];
  assert.deepEqual(servers.map(scene => scene.options.pages.get("controllerHomeFlow")), ["10", "10"]);
  assert.deepEqual(servers.map(scene => scene.options.controllerSteps), ["1", "0"].map(value =>
    [["c1", { type: "page", value }, undefined, "root/" + serverInstance.key]]));
  const deletion = (await planner.scenes(planner.resources.find(({ name }) => name === "compCharacterDelete.xml")))[0];
  assert.equal(deletion.error, undefined);
  assert.deepEqual([...deletion.options.pages], [["controllerHomeFlow", "8"]]);
  const selection = f.source("pageHome.xml").root.children[1].children[1];
  const child = f.source("compCharacterSelect.xml").root.children[1].children[0];
  assert.deepEqual(deletion.options.controllerSteps, [["controllerDelete", { type: "page", value: "1" }, undefined, "root/" + selection.key]]);
  assert.equal(deletion.options.visibilityByScope.get("root").get("selection").visible, true);
  assert.equal(deletion.options.visibilityByScope.get("root/" + selection.key).get(child.attrs.id).visible, true);
});

test("an external Faction popup opens the same centered owner scene shown on its card", async () => {
  const f = fixture("LobbyPackage", [["pageHome.xml", '<component size="1920,1080"><controller name="controllerHomeFlow" pages="10,Server,8,CharacterSelect"/><displayList/></component>'],
    ["popupFaction.xml", '<component size="640,480"><controller name="c1" pages="0,,1,"/><controller name="cFactions" pages="0,1,1,2"/><displayList/></component>', { id: "faction" }]]);
  const original = structuredClone(f.source("pageHome.xml"));
  const planner = f.create(), [scene, second] = await planner.scenes(planner.resources.find(({ name }) => name === "popupFaction.xml"));
  assert.equal(scene.error, undefined);
  assert.deepEqual([...scene.options.pages], [["controllerHomeFlow", "8"]]);
  const inserted = scene.options.component.root.children.find(({ tag }) => tag === "displayList").children[0];
  assert.equal(scene.editorPath, planner.host.path);
  assert.deepEqual(scene.editorView, { scenario: scene.name, target: planner.resources.find(({ name }) => name === "popupFaction.xml").path });
  assert.equal(scene.previewInstance, inserted);
  assert.equal(inserted.attrs.xy, "640,300");
  assert.equal(inserted.attrs.src, "faction");
  assert.equal(inserted.children[0].attrs.sidePair, "center-center,middle-middle");
  assert.deepEqual(scene.options.controllerSteps.map(([name, { value }, , scope]) => [name, value, scope]),
    [["c1", "0", "root/" + inserted.key], ["cFactions", "0", "root/" + inserted.key]]);
  assert.deepEqual([...second.options.pages], [["controllerHomeFlow", "8"]]);
  assert.deepEqual(second.options.controllerSteps.map(([name, { value }, , scope]) => [name, value, scope]),
    [["c1", "1", "root/" + inserted.key], ["cFactions", "0", "root/" + inserted.key]]);
  assert.deepEqual(f.source("pageHome.xml"), original);
});

test("the authored HUD instances expose trade locks, active tracking and the controller-free jobs panel", async () => {
  const f = fixture("GamePackage", [["pageMainHud.xml", `<component size="1920,1080">
    <controller name="controllerSegment" pages="0,Map,1,Party,2,Quest"/><displayList>
      <component id="trade" src="trade" visible="false"/><component id="quest" src="quest" visible="false"/>
      <component id="jobs" src="jobs" visible="false"/><component id="jobInfo" src="jobInfo" visible="false"/>
    </displayList></component>`],
    ["compTrading.xml", `<component><controller name="controllerPartnerClass" pages="0,First"/>
      <controller name="controllerPlayerClass" pages="0,First"/><controller name="controllerPartnerLock" pages="0,Unlocked,1,Locked"/>
      <controller name="controllerPlayerLock" pages="0,Unlocked,1,Locked"/><displayList/></component>`, { id: "trade" }],
    ["compQuest.xml", `<component><controller name="controllerQuest" pages="0,List,1,Detail"/>
      <controller name="controllerQuestType" pages="4,All"/><controller name="cQuestTracking" pages="0,Available,1,Active"/><displayList/></component>`, { id: "quest" }],
    ["compJobs.xml", `<component><controller name="controllerJob" pages="0,None,1,Fishing,2,Glitter,3,Mine"/>
      <controller name="controllerFishing" pages="0,Hidden,1,Waiting,2,Bite,3,Fight"/><controller name="controllerGlitter" pages="0,Hidden,1,Channel"/>
      <controller name="controllerMine" pages="0,Hidden,1,Starting,2,Mining" selected="2"/><controller name="controllerResult" pages="0,Hidden,1,Shown"/>
      <displayList/></component>`, { id: "jobs" }],
    ["compJobInfo.xml", '<component size="1920,1080"><displayList/></component>', { id: "jobInfo" }]]);
  const planner = f.create(), host = f.source("pageMainHud.xml");
  const resource = id => planner.resources.find(item => item.id === id);
  const scopedPages = (scene, id) => {
    assert.equal(scene.editorPath, host.path);
    assert.equal(scene.editorView.target, resource(id).path);
    assert.equal(scene.options.component, host);
    assert.equal(scene.options.objectVisibility.get(id).visible, true);
    assert.equal(scene.options.controllerSteps.every(([, , , scope]) => scope === "root/" + scene.targetKey), true);
    return new Map(scene.options.controllerSteps.map(([name, { value }]) => [name, value]));
  };
  const trading = await planner.scenes(resource("trade"));
  assert.deepEqual(trading.map(scene => {
    const pages = scopedPages(scene, "trade");
    return [pages.get("controllerPartnerLock"), pages.get("controllerPlayerLock")];
  }), [["0", "0"], ["1", "0"], ["0", "1"], ["1", "1"]]);
  const quest = await planner.scene(resource("quest").path, "Görev ayrıntısı / Takip açık");
  assert.equal(scopedPages(quest, "quest").get("cQuestTracking"), "1");
  assert.equal(scopedPages(quest, "quest").get("controllerQuest"), "1");
  const jobs = await planner.scenes(resource("jobs"));
  assert.deepEqual(jobs.map(scene => {
    const pages = scopedPages(scene, "jobs");
    return ["controllerJob", "controllerFishing", "controllerGlitter", "controllerMine", "controllerResult"].map(name => pages.get(name));
  }), [["1", "1", "0", "0", "0"], ["1", "2", "0", "0", "0"], ["1", "3", "0", "0", "0"],
    ["2", "0", "1", "0", "0"], ["3", "0", "0", "2", "0"], ["0", "0", "0", "0", "1"]]);
  const [info] = await planner.scenes(resource("jobInfo"));
  assert.equal(scopedPages(info, "jobInfo").size, 0);
  assert.equal(info.options.objectVisibility.get("jobs").visible, false);
  assert.equal(host.root.children[1].children.find(({ attrs }) => attrs.id === "jobInfo").attrs.visible, "false");
});

test("Loading recipes keep the actual page as owner for all seven artwork states", async () => {
  const f = fixture("LoadingPackage", [["pageLoading.xml", '<component size="1920,1080"><controller name="cArtworks" pages="0,seaFirst,1,seaSecond,2,seaThird,3,seaFourth,4,seaFifth,5,seaSixth,6,seaSeventh"/><displayList/></component>']]);
  const planner = f.create(), scenes = await planner.scenes(planner.host);
  assert.deepEqual(scenes.map(scene => [...scene.options.pages]), Array.from({ length: 7 }, (_, i) => [["cArtworks", String(i)]]));
  assert.ok(scenes.every(scene => scene.options.component === f.source("pageLoading.xml") && scene.resource === planner.host));
});

test("comparison plans retry failed loads and include recovered authored states", async () => {
  const f = fixture("LoadingPackage", [["pageLoading.xml", `<component size="1920,1080">
    <controller name="cArtworks" pages="0,seaFirst,1,seaSecond,2,seaThird,3,seaFourth,4,seaFifth,5,seaSixth,6,seaSeventh,7,Extra"/>
    <displayList><graph id="extra"><gearDisplay controller="cArtworks" pages="7"/></graph></displayList>
  </component>`]]);
  let available = false;
  const planner = createMatrixScenes(f.catalog, "LoadingPackage", "", async (path) => {
    if (!available) throw new Error("Temporary failure");
    return f.snapshots.get(path);
  });
  const failed = await planner.scenes(planner.host);
  assert.equal(failed.length, 7);
  assert.ok(failed.every(({ error }) => error === "Temporary failure"));
  available = true;
  const recovered = await planner.scenes(planner.host);
  assert.deepEqual(recovered.map((scene) => scene.options.pages.get("cArtworks")), ["0", "1", "2", "3", "4", "5", "6", "7"]);
});

test("branch resources resolve owner references by resource identity and missing placements remain explicit", async () => {
  const f = fixture("GamePackage", [["pageMainHud.xml", gameHost],
    ["compAssign.xml", '<component size="630,1080"><displayList/></component>', { id: "assign" }],
    ["compAssign.xml", '<component size="700,1080"><displayList/></component>', { id: "assign", branch: "variant", path: "assets_variant/GamePackage/compAssign.xml" }],
    ["compSkill.xml", '<component size="1170,1080"><controller name="controllerSkillSelectDetail" pages="0,Disable,1,Enable"/><displayList/></component>', { id: "skill" }]]);
  const planner = f.create("variant");
  const assign = planner.resources.find(({ name }) => name === "compAssign.xml");
  assert.equal(assign.branch, "variant");
  const [scene] = await planner.scenes(assign);
  assert.equal(scene.error, undefined);
  assert.ok(f.loads.includes(assign.path));
  assert.ok(!f.loads.includes("assets/GamePackage/compAssign.xml"));
  const missing = await planner.scenes(planner.resources.find(({ name }) => name === "compSkill.xml"));
  assert.ok(missing.every(({ error }) => error));
});
