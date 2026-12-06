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
    entryWithId: (id) => byId.get(id),
    childrenOf: (node) => children.get(node) ?? node.children,
    parentKeyOf: (key) => parents.get(key) ?? (key.includes(":") ? key.slice(0, key.lastIndexOf(":")) : null),
  };
}

export function buildCanvasGroups(root, scopeId) {
  const hierarchy = buildObjectHierarchy(root);
  const { display, parentKeyOf } = hierarchy;
  const entries = display?.children ?? [];
  const objects = new Map(entries.map((node) => [node.key, node]));
  const match = hierarchy.entryWithId(scopeId);
  const group = match?.tag === "group" ? match : undefined;
  const scope = group?.key ?? display?.key;
  const levels = new Map();
  for (let key = group?.key; objects.has(key); key = parentKeyOf(key)) levels.set(key, levels.size);
  function drawableKey(key) {
    while (key && !objects.has(key)) key = parentKeyOf(key);
    return key;
  }

  return {
    ...hierarchy,
    group,
    depth: levels.size,
    drawableOf: (key) => objects.get(drawableKey(key)),
    ownerOf(key) {
      key = drawableKey(key);
      return key ? objects.get(parentKeyOf(key)) : undefined;
    },
    pick(key) {
      key = drawableKey(key);
      while (objects.has(key) && key !== scope) {
        const parent = parentKeyOf(key);
        if (parent === scope) return objects.get(key);
        key = parent;
      }
    },
    depthOf(key) {
      for (let parent = parentKeyOf(key); objects.has(parent); parent = parentKeyOf(parent)) {
        if (levels.has(parent)) return levels.size - levels.get(parent);
      }
      return 0;
    },
  };
}

export function canvasGroupOrderEdits(root, key, scopeId, direction) {
  const groups = buildCanvasGroups(root, scopeId);
  const entries = groups.display?.children ?? [];
  const selected = entries.filter((node) => groups.pick(node.key)?.key === key);
  if (!selected.length) return [];
  const indexes = new Map(entries.map((node, index) => [node, index]));
  const owners = new Map(entries.map((node) => [node, groups.ownerOf(node.key)]));
  const order = entries.slice();
  const scope = groups.group;
  const up = direction === 1;
  let first = scope ?? entries[0];
  if (!up && scope) while (first?.tag === "group") first = groups.childrenOf(first).find((node) => owners.get(node) === first);
  const edge = up ? (scope ? indexes.get(scope) : order.length) - 1 : indexes.get(first);
  if (indexes.get(selected.at(up ? -1 : 0)) === edge) return [];

  // Each move searches the current list from the object's index captured before the command.
  for (const node of up ? selected.slice().reverse() : selected) {
    const start = indexes.get(node) + direction;
    let target = start;
    if (up) {
      while (target < order.length - 1 && owners.get(order[target]) !== scope) target++;
    } else {
      while (target > 0 && (owners.get(order[target]) !== scope || order[target].tag === "group")) target--;
      if (target > 0 && target !== start) target++;
    }
    if (target < 0 || target >= order.length) return [];
    order.splice(order.indexOf(node), 1);
    order.splice(target, 0, node);
  }
  if (order.every((node, index) => node === entries[index])) return [];

  const moving = new Set(selected);
  const edits = [];
  let before = null;
  for (const node of order.reverse()) {
    if (moving.has(node) && (entries[indexes.get(node) + 1] ?? null) !== before) {
      edits.push({ type: "move", key: node.key, before: before?.key ?? null });
    } else before = node;
  }
  return edits.reverse();
}

export function childOrderMoves(source, desired, insert) {
  const indices = new Map(source.map(({ key }, index) => [key, index]));
  const tails = [];
  const previous = new Map();
  // A longest increasing subsequence leaves the most siblings in their original spans.
  for (const { key } of desired) {
    const index = indices.get(key);
    if (index === undefined) continue;
    let low = 0, high = tails.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (indices.get(tails[middle]) < index) low = middle + 1;
      else high = middle;
    }
    previous.set(key, tails[low - 1]);
    tails[low] = key;
  }
  const anchors = new Set();
  for (let key = tails.at(-1); key !== undefined; key = previous.get(key)) anchors.add(key);
  const moves = [];
  let before = null;
  for (const node of desired.toReversed()) {
    const { key } = node;
    if (anchors.has(key)) before = key;
    else if (indices.has(key)) moves.push({ type: "move", key, before });
    else {
      const operation = insert?.(node, before);
      if (operation) moves.push(operation);
    }
  }
  return moves.reverse();
}

export function remapDisplayKeys(previous, current) {
  const display = previous.children.find(({ tag }) => tag === "displayList");
  const entries = current.children.find(({ tag }) => tag === "displayList")?.children ?? [];
  const before = new Map(display?.children.map((node) => [node.key, node.attrs.id]));
  const after = new Map();
  for (const node of entries) {
    const { id } = node.attrs;
    if (id) after.set(id, after.has(id) ? null : node.key);
  }
  return (key) => {
    if (!display || !key.startsWith(display.key + ":")) return key;
    const end = key.indexOf(":", display.key.length + 1);
    const layer = end < 0 ? key : key.slice(0, end);
    const id = before.get(layer);
    if (!id) return key;
    const moved = after.get(id);
    return moved ? moved + key.slice(layer.length) : undefined;
  };
}
