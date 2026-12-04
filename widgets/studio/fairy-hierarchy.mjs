import { isTreeList, treeRows } from "./fairy-tree.mjs";

export function buildObjectHierarchy(root) {
  const display = root.children.find(({ tag }) => tag === "displayList");
  const entries = display?.children ?? [];
  const byId = new Map();
  for (const entry of entries) {
    const { id } = entry.attrs;
    if (id) byId.set(id, byId.has(id) ? null : entry);
  }

  // FairyGUI stores each drawable in display order and assigns group membership by ID.
  const groups = new Map();
  for (const entry of entries) {
    const group = byId.get(entry.attrs.group);
    if (group?.tag === "group" && group !== entry) groups.set(entry, group);
  }
  const resolved = new Set();
  for (const entry of groups.keys()) {
    const chain = new Set();
    let next = entry;
    while (next && !resolved.has(next) && !chain.has(next)) {
      chain.add(next);
      next = groups.get(next);
    }
    if (chain.has(next)) {
      let member = next;
      do {
        const owner = groups.get(member);
        groups.delete(member);
        member = owner;
      } while (member !== next);
    }
    for (const node of chain) resolved.add(node);
  }

  const children = new Map([[display, []]]);
  const parents = new Map();
  for (const entry of entries) {
    const parent = groups.get(entry) ?? display;
    if (!children.has(parent)) children.set(parent, parent.children.slice());
    children.get(parent).push(entry);
    parents.set(entry.key, parent.key);
    if (!isTreeList(entry)) continue;
    const rows = treeRows(entry.children.filter((node) => node.tag === "item"));
    const nested = new Set(rows.filter((row) => row.parent).map((row) => row.item));
    children.set(entry, entry.children.filter((node) => !nested.has(node)));
    for (const row of rows) {
      if (row.children.length) children.set(row.item, [...row.item.children, ...row.children.map((child) => child.item)]);
      if (row.parent) parents.set(row.item.key, row.parent.item.key);
    }
  }
  return {
    display,
    childrenOf: (node) => children.get(node) ?? node.children,
    parentKeyOf: (key) => parents.get(key) ?? (key.includes(":") ? key.slice(0, key.lastIndexOf(":")) : null),
  };
}
