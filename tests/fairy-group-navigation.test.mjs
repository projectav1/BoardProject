import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { applyXmlOperations, parseXml } from "../lib/fairy-project.mjs";
import { openFairyStore } from "../lib/fairy-store.mjs";
import { buildCanvasGroups, canvasGroupOrderEdits, childOrderMoves, remapDisplayKeys } from "../widgets/studio/fairy-hierarchy.mjs";
import { createServer } from "../server.mjs";

const xml = `<component><displayList>
  <graph id="x"/>
  <graph id="a" group="g"/>
  <graph id="s1" group="s"><relation sidePair="left-left"/></graph>
  <graph id="y"/>
  <graph id="t1" group="t"/>
  <group id="t" group="s"/>
  <group id="s" group="g"/>
  <graph id="b" group="g"/>
  <group id="g"/>
</displayList></component>`;
const layers = (root) => root.children.find(({ tag }) => tag === "displayList").children;
const key = (root, id) => layers(root).find(({ attrs }) => attrs.id === id).key;

test("a moved display object keeps nested ComboBox order, field edits and authored XML", () => {
  const xml = `<component><displayList>
    <component id="combo"><ComboBox>
      <item title="First"><!-- Keep this comment. --><property value='Original'/></item>
      <item title="Second"/>
      <item title="Third"/>
    </ComboBox></component>
    <graph id="overlay"/>
  </displayList></component>`;
  const root = parseXml(xml);
  const [combo, overlay] = layers(root);
  const [metadata] = combo.children;
  const [first, second, third] = metadata.children;
  const result = applyXmlOperations(xml, [
    ...childOrderMoves([combo, overlay], [overlay, combo]),
    ...childOrderMoves(metadata.children, [second, third, first]),
    { type: "set", key: first.children[0].key, attribute: "value", value: "Updated" },
    { type: "insert", key: first.key, xml: '<property target="icon"/>' },
  ]);
  const saved = layers(parseXml(result));
  assert.deepEqual(saved.map(({ attrs }) => attrs.id), ["overlay", "combo"]);
  const rows = saved[1].children[0].children;
  assert.deepEqual(rows.map(({ attrs }) => attrs.title), ["Second", "Third", "First"]);
  assert.deepEqual(rows[2].children.map(({ attrs }) => attrs), [{ value: "Updated" }, { target: "icon" }]);
  assert.match(result, /<!-- Keep this comment\. --><property value='Updated'\/>/);
});

test("a physical hit selects the direct member of the current FairyGUI group scope", () => {
  const root = parseXml(xml);
  const leaf = key(root, "t1");
  const direct = key(root, "s1");
  const outside = key(root, "x");
  const edit = buildCanvasGroups(root);
  assert.equal(edit.pick(leaf).attrs.id, "g");
  assert.equal(edit.ownerOf(direct + ":0").attrs.id, "s");
  const outer = buildCanvasGroups(root, "g");
  assert.equal(outer.pick(leaf).attrs.id, "s");
  assert.equal(outer.pick(outside), undefined);
  assert.equal(outer.pick(outer.group.key), undefined);
  const nested = buildCanvasGroups(root, "s");
  assert.equal(nested.pick(leaf).attrs.id, "t");
  assert.equal(nested.pick(direct).attrs.id, "s1");
  assert.equal(nested.depthOf(direct), 2);
  assert.equal(nested.depthOf(leaf), 2);
  assert.equal(nested.depthOf(nested.group.key), 1);
  assert.equal(nested.depthOf(outside), 0);
  assert.equal(buildCanvasGroups(root, "missing").pick(leaf).attrs.id, "g");
});

test("scope resolution terminates on cyclic groups and ignores ambiguous IDs", () => {
  const root = parseXml(`<component><displayList>
    <group id="a" group="b"/><group id="b" group="a"/><graph id="member" group="a"/>
    <group id="duplicate"/><graph id="duplicate"/><graph id="another" group="duplicate"/>
  </displayList></component>`);
  const scope = buildCanvasGroups(root, "a");
  assert.equal(scope.ownerOf(scope.group.key), undefined);
  assert.equal(scope.pick(key(root, "member")).attrs.id, "member");
  const ambiguous = buildCanvasGroups(root, "duplicate");
  assert.equal(ambiguous.group, undefined);
  assert.equal(ambiguous.pick(key(root, "another")).attrs.id, "another");
});

test("subgroup depth edits follow FairyGUI's initial indexes and preserve source identities", () => {
  const root = parseXml(xml);
  for (const [direction, expected] of [
    [1, ["x", "a", "y", "b", "s1", "t1", "t", "s", "g"]],
    [-1, ["x", "s1", "a", "s", "t", "t1", "y", "b", "g"]],
  ]) {
    const edits = canvasGroupOrderEdits(root, key(root, "s"), "g", direction);
    const next = parseXml(applyXmlOperations(xml, edits));
    assert.deepEqual(layers(next).map(({ attrs }) => attrs.id), expected);
    assert.deepEqual(layers(next).map(({ attrs }) => [attrs.id, attrs.group]).sort(),
      layers(root).map(({ attrs }) => [attrs.id, attrs.group]).sort());
    const remap = remapDisplayKeys(root, next);
    assert.equal(remap(key(root, "s")), key(next, "s"));
    assert.equal(remap(key(root, "s1") + ":0"), key(next, "s1") + ":0");
  }
  assert.deepEqual(canvasGroupOrderEdits(root, key(root, "a"), "g", -1), []);
  assert.deepEqual(canvasGroupOrderEdits(root, key(root, "b"), "g", 1), []);
  assert.deepEqual(canvasGroupOrderEdits(root, key(root, "x"), "g", 1), []);
  const removed = parseXml(applyXmlOperations(xml, [{ type: "remove", key: key(root, "s1") }]));
  assert.equal(remapDisplayKeys(root, removed)(key(root, "s1")), undefined);
});

test("an editor can publish a group scope and receive a follower's selection over HTTP", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "fairy-group-presence-"));
  const store = openFairyStore(directory, { inMemory: true });
  const path = "assets/Test/Group.xml";
  const file = store.put(Buffer.from(xml));
  const workspace = store.create({ entry: "Test.fairy", name: "Group test", author: "Editor", files: [{ path, ...file }] });
  const server = createServer({ store }).listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await unlink(join(directory, "blobs", file.hash));
    await rmdir(join(directory, "blobs"));
    await rmdir(directory);
  });
  await once(server, "listening");
  const address = `http://127.0.0.1:${server.address().port}/api/workspaces/${workspace.id}/presence?` + new URLSearchParams({ path, rev: "1" });
  const editor = randomUUID();
  const viewer = randomUUID();
  function presence(role, sequence, update = {}) {
    return fetch(address, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Atolye-Role": role, "X-Atolye-User": role },
      body: JSON.stringify({ session: role === "editor" ? editor : viewer, sequence, point: null, ...update }),
    });
  }
  const root = parseXml(xml);
  const scene = { root, editing: true, selection: [], options: { groupScope: "g", objectVisibility: [["y", { locked: true }]] } };
  const publish = (sequence, value) => presence("editor", sequence, { live: { version: sequence, dirty: true, scene: value, gesture: null } });
  const published = await publish(1, scene);
  assert.equal(published.status, 200, await published.text());
  const roster = await (await presence("viewer", 1)).json();
  assert.equal(roster.participants.length, 2);
  const watch = { id: roster.livePeers[0].id, version: 0 };
  const incoming = await (await presence("viewer", 2, { watch,
    interaction: { kind: "select-node", path, revision: 1, key: key(root, "a") },
  })).json();
  assert.equal(incoming.participants.find(({ self }) => self).canvasId, watch.id);
  assert.deepEqual(incoming.liveView.scene.options, scene.options);
  const presenter = await (await presence("editor", 2)).json();
  assert.deepEqual(presenter.interactions, [{ kind: "select-node", path, revision: 1, key: key(root, "a"), role: "viewer" }]);
  assert.equal((await publish(3, { ...scene, options: { groupScope: ["g"] } })).status, 400);
  assert.equal((await publish(4, { ...scene, options: {} })).status, 200);
  const cleared = await (await presence("viewer", 3, { watch: { ...watch, version: 1 } })).json();
  assert.deepEqual(cleared.liveView.scene.options, {});
});
