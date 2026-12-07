import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
const branchCode = source.slice(source.indexOf("function workspaceSummary("), source.indexOf("function rememberYouTrackSession("));
const fieldCode = source.slice(source.indexOf("function field("), source.indexOf("function choiceInput("));

function fixture({ active = "root", role = "editor", historicalRevision = null, drafts = false } = {}) {
  class Node {
    constructor(tag, className, textContent) {
      Object.assign(this, { tag, className, textContent, children: [], dataset: {}, handlers: new Map(), isConnected: true });
    }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute(name, value) { this[name] = value; }
    addEventListener(type, listener) { this.handlers.set(type, listener); }
  }
  const workspaces = [
    { id: "root", name: "Original", revision: 9, branchRootId: "root" },
    { id: "branch", name: "Layout", revision: 5, branchRootId: "root", sourceWorkspaceId: "root",
      sourceWorkspaceName: "Original", sourceRevision: 7, canDeleteBranch: true },
    { id: "nested", name: "Layout mobile", revision: 2, branchRootId: "root", sourceWorkspaceId: "branch",
      sourceWorkspaceName: "Layout", sourceRevision: 3, canDeleteBranch: false },
    { id: "unrelated", name: "Other project", revision: 1, branchRootId: "unrelated" },
  ];
  const requests = [], opened = [], messages = [];
  const modal = { close() { this.closed = true; } };
  const state = {
    workspace: workspaces.find(({ id }) => id === active), role, historicalRevision, busy: false, opening: false,
    current: { path: "page.xml" }, hasOpenDrafts: () => drafts, fieldSequence: 0,
    t: (_tr, en) => en, element: (tag, cls, text) => new Node(tag, cls, text),
    button(label, action, icon, kind) { const node = new Node("button", kind, label); node.action = action; return node; },
    options(values, value) { const node = new Node("select"); node.choices = values; node.value = value; return node; },
    dialog(title, contents) { state.modal = { title, contents }; },
    $: () => modal, workspacesUrl: id => "/api/workspaces?workspace=" + id,
    async json(url, body, method) {
      requests.push({ url, body: body && JSON.parse(JSON.stringify(body)), method });
      if (url.startsWith("/api/workspaces?")) return { workspaces };
      if (method === "DELETE") return {};
      return { name: body.name };
    },
    async openWorkspace(project, path) { opened.push([project.id, path]); },
    status: (message, error) => messages.push([message, error]),
  };
  runInNewContext(fieldCode + branchCode, state);
  function* descendants(nodes) {
    for (const node of nodes) { yield node; yield* descendants(node.children); }
  }
  const find = predicate => [...descendants(state.modal.contents)].find(predicate);
  return { state, requests, opened, messages, workspaces, find,
    async show() { await state.showWorkspaceBranches(); },
    submit: () => find(({ tag }) => tag === "form").handlers.get("submit")({ preventDefault() {} }),
    click: predicate => find(predicate).action(),
  };
}

test("workspace branches show lineage and create a copy from the chosen saved revision", async () => {
  const f = fixture({ historicalRevision: 4 });
  await f.show();
  const source = f.find(({ id }) => id === "workspace-branch-source");
  assert.equal(f.find(({ textContent }) => textContent === "Source branch").htmlFor, source.id);
  assert.deepEqual(Array.from(source.choices, ([id]) => id), ["root", "branch", "nested"]);
  const description = f.find(({ textContent }) => textContent?.includes("saved R4"));
  assert.match(description.textContent, /Original/);
  const name = f.find(({ id }) => id === "workspace-branch-name");
  name.value = " Historical branch ";
  await f.submit();
  assert.deepEqual(f.requests.at(-2), { url: "/api/workspaces/root/copy", body: { name: "Historical branch", revision: 4 }, method: undefined });
  const nextSource = f.find(({ id }) => id === "workspace-branch-source");
  nextSource.value = "branch";
  nextSource.handlers.get("change")();
  assert.match(f.find(({ textContent }) => textContent?.includes("saved R5")).textContent, /Layout/);
  assert.ok(f.find(({ textContent }) => textContent?.includes("Created from Original · R7")));
  f.find(({ id }) => id === "workspace-branch-name").value = "Mobile pass";
  await f.submit();
  const copy = f.requests.find(({ url }) => url === "/api/workspaces/branch/copy");
  assert.deepEqual(copy.body, { name: "Mobile pass", revision: 5 });
});

test("workspace branch deletion confirms the selected branch and returns an active branch to its root", async () => {
  const f = fixture({ active: "branch" });
  await f.show();
  assert.equal(f.find(({ dataset }) => dataset.branchDelete === "root"), undefined);
  assert.equal(f.find(({ dataset }) => dataset.branchDelete === "nested"), undefined);
  await f.click(({ dataset }) => dataset.branchDelete === "branch");
  assert.match(f.state.modal.contents[0].textContent, /Layout/);
  assert.equal(f.requests.some(({ method }) => method === "DELETE"), false);
  await f.click(({ dataset }) => dataset.branchConfirmDelete === "branch");
  assert.deepEqual(f.requests.at(-1), { url: "/api/workspaces/branch", body: {}, method: "DELETE" });
  assert.deepEqual(f.opened, [["root", "page.xml"]]);
});

test("deleting the active branch protects unsaved tabs and viewer access", async () => {
  const f = fixture({ active: "branch", drafts: true });
  await f.show();
  await f.click(({ dataset }) => dataset.branchDelete === "branch");
  await f.click(({ dataset }) => dataset.branchConfirmDelete === "branch");
  assert.equal(f.requests.some(({ method }) => method === "DELETE"), false);
  assert.match(f.find(({ role }) => role === "status").textContent, /open drafts/);
  assert.deepEqual(f.opened, []);
  const viewer = fixture({ role: "viewer" });
  await viewer.show();
  assert.equal(viewer.find(({ tag }) => tag === "form"), undefined);
  assert.equal(viewer.find(({ dataset }) => dataset.branchDelete), undefined);
});
