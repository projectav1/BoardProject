const bindingAttributes = new Set(["src", "url", "defaultItem"]);
const actionSelectors = new Set(["~1", "~2"]);
const listTags = new Set(["list", "tree"]);

function inboundEdges(catalog, templatePath) {
  return (catalog?.references ?? []).filter(({ path, target, attribute }) =>
    path !== templatePath && target === templatePath && bindingAttributes.has(attribute));
}

export function controllerDependentPaths(catalog, templatePath) {
  return [...new Set(inboundEdges(catalog, templatePath).map(({ path }) => path))].sort();
}

function exactResource(resources, path) {
  const matches = resources.filter((resource) => resource.path === path);
  return matches.length === 1 && matches[0].kind === "component" ? matches[0] : null;
}

function selectedVariant(resources, owner, node, attribute) {
  const value = node.attrs[attribute];
  const pkg = node.attrs.pkg || owner.packageId;
  let matches;
  if (attribute === "src") {
    matches = resources.filter((resource) => resource.packageId === pkg && resource.id === value);
  } else {
    if (!value?.startsWith("ui://")) return null;
    const address = value.slice(5);
    matches = resources.filter((resource) => resource.packageId + resource.id === address ||
      typeof resource.name === "string" && (resource.packageName + "/" + resource.name === address ||
        resource.packageName + "/" + resource.name.replace(/\.[^.]+$/, "") === address));
  }
  const sameBranch = matches.filter((resource) => (resource.branch || "") === (owner.branch || ""));
  const resolved = sameBranch.length ? sameBranch : matches.filter((resource) => !resource.branch);
  return resolved.length === 1 ? resolved[0] : null;
}

function editBinding(node, changes, operations) {
  for (const attribute of ["controller", "controllers"]) {
    const value = node.attrs[attribute];
    if (!value) continue;
    const parts = value.split(",");
    const revised = [];
    // Preserve unknown and incomplete tokens. Resolve each complete pair from its original name.
    for (let index = 0; index < parts.length; index += 2) {
      const name = parts[index];
      const page = parts[index + 1];
      const changed = changes.get(name);
      if (!changed || page === undefined) revised.push(...parts.slice(index, index + 2));
      else if (changed.name !== null && !changed.removedPages.has(page)) revised.push(changed.name, page);
    }
    const next = revised.join(",");
    if (next !== value) operations.push({ type: "set", key: node.key, attribute, value: next || null });
  }
}

function sourceOperations(document, matches, catalog, owner, template, changes, report) {
  const { path, root } = document;
  const operations = [];
  const keys = new Set();
  const queue = [root];
  while (queue.length) {
    const node = queue.pop();
    keys.add(node.key);
    for (const child of node.children) queue.push(child);
  }
  const display = root.children.find(({ tag }) => tag === "displayList")?.children ?? [];
  const objects = new Map(display.map((node) => [node.key, node]));
  const byId = Map.groupBy(display, (node) => node.attrs.id);
  const rows = new Map();
  for (const list of display.filter(({ tag }) => listTags.has(tag))) {
    for (const row of list.children.filter(({ tag }) => tag === "item")) rows.set(row.key, row);
  }
  const sources = Map.groupBy(catalog.references.filter((edge) => edge.path === path), ({ key, attribute }) => key + "|" + attribute);
  const instances = new Set();
  const edited = new Set();
  function bind(node) {
    if (edited.has(node.key)) return;
    edited.add(node.key);
    editBinding(node, changes, operations);
  }
  for (const { key, attribute } of matches) {
    const node = attribute === "url" ? rows.get(key) : objects.get(key);
    if (!keys.has(key)) {
      report("dependent-reference-stale", { path, key, attribute });
      continue;
    }
    // The catalog also records Loader URLs and other references without controller overrides.
    if (!node || attribute === "src" && node.tag !== "component" || attribute === "defaultItem" && !listTags.has(node.tag)) continue;
    const targets = new Set((sources.get(key + "|" + attribute) ?? []).map(({ target }) => target));
    if (targets.size !== 1 || selectedVariant(catalog.resources, owner, node, attribute) !== template) {
      report("dependent-reference-stale", { path, key, attribute });
      continue;
    }
    if (attribute === "defaultItem") {
      for (const item of node.children.filter(({ tag, attrs }) => tag === "item" && !attrs.url)) bind(item);
    } else bind(node);
    if (attribute === "src" && node.attrs.id) instances.add(node.attrs.id);
  }
  for (const controller of root.children.filter(({ tag }) => tag === "controller")) {
    for (const action of controller.children.filter(({ tag, attrs }) =>
      tag === "action" && attrs.type === "change_page" && instances.has(attrs.objectId))) {
      const { controller: name, targetPage, objectId } = action.attrs;
      const changed = changes.get(name);
      if (!changed) continue;
      if (byId.get(objectId)?.length !== 1) {
        report("dependent-reference-ambiguous", { path, key: action.key, objectId });
      } else if (changed.name === null || !actionSelectors.has(targetPage) && changed.removedPages.has(targetPage)) {
        operations.push({ type: "remove", key: action.key });
      } else if (name !== changed.name) {
        operations.push({ type: "set", key: action.key, attribute: "controller", value: changed.name });
      }
    }
  }
  return operations;
}

export function dependentControllerPatch({ catalog, templatePath, referenceChanges, documents }) {
  if (!referenceChanges?.length) return { files: [], issues: [] };
  const issues = [];
  const report = (code, details) => issues.push({ severity: "error", code, ...details });
  if (!Number.isSafeInteger(catalog?.revision) || !Array.isArray(catalog.resources) || !Array.isArray(catalog.references)) {
    report("dependent-catalog-missing", { path: templatePath });
    return { files: [], issues };
  }
  const template = exactResource(catalog.resources, templatePath);
  if (!template) {
    report("dependent-template-missing", { path: templatePath });
    return { files: [], issues };
  }
  const changes = new Map();
  for (const change of referenceChanges) {
    if (!change?.controller || changes.has(change.controller) || !Array.isArray(change.removedPages) ||
        (change.name !== null && (typeof change.name !== "string" || !change.name))) {
      report("invalid-controller-reference-change", { path: templatePath, key: change?.key });
      continue;
    }
    changes.set(change.controller, { ...change, removedPages: new Set(change.removedPages) });
  }
  if (issues.length) return { files: [], issues };
  const byPath = Map.groupBy((documents ?? []).filter(Boolean), (doc) => doc.path);
  const edges = Map.groupBy(inboundEdges(catalog, templatePath), ({ path }) => path);
  const files = [];
  for (const path of [...edges.keys()].sort()) {
    const group = byPath.get(path);
    const document = group?.[0];
    const owner = exactResource(catalog.resources, path);
    if (group?.length !== 1 || document.revision !== catalog.revision || !/^[a-f0-9]{64}$/.test(document.hash ?? "") ||
        document.root?.tag !== "component" || !owner) {
      report("dependent-document-stale", { path, expectedRevision: catalog.revision, revision: document?.revision });
      continue;
    }
    const operations = sourceOperations(document, edges.get(path), catalog, owner, template, changes, report);
    if (operations.length) files.push({ path, hash: document.hash, operations });
  }
  return { files: issues.length ? [] : files, issues };
}
