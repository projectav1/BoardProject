const enabled = (value) => [true, "true", 1, "1"].includes(value);
const disabled = (value) => [false, "false", 0, "0"].includes(value);

export function isTreeList(node) {
  return node?.tag === "tree" || node?.tag === "list" && enabled(node.attrs?.treeView);
}

export function treeRows(items) {
  const levels = items.map((item) => Math.max(0, Math.min(255, Math.trunc(Number(item.attrs.level) || 0))));
  const ancestors = [];
  return items.map((item, order) => {
    const declared = item.attrs.isFolder;
    const folder = enabled(declared) || !disabled(declared) && levels[order + 1] > levels[order];
    let level = Math.min(levels[order], ancestors.length);
    while (level > 0 && !ancestors[level - 1].folder) level--;
    ancestors.length = level;
    const row = { item, order, level, sourceLevel: levels[order], folder, parent: ancestors.at(-1), children: [] };
    row.parent?.children.push(row);
    ancestors.push(row);
    return row;
  });
}

export function treeBranch(rows, row) {
  const after = rows.findIndex((next) => next.order > row.order && next.level <= row.level);
  return rows.slice(row.order, after < 0 ? rows.length : after);
}
