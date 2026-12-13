// A package resource keeps its identity when a FairyGUI branch replaces its XML.
const identity = ({ packageId, id }) => packageId + "/" + id;
export const isScreen = resource => !resource.extension || resource.extension === "Component";
const invalidPaths = catalog => new Set((catalog.warnings ?? []).filter(({ code }) =>
  code === "missing-resource" || code === "invalid-component").map(({ path }) => path));

export function projectScreens(catalog, branch = "") {
  const invalid = invalidPaths(catalog);
  const all = new Map(), active = new Map();
  for (const item of catalog.resources) {
    if (item.kind !== "component") continue;
    all.set(item.path, item);
    if (item.branch && item.branch !== branch) continue;
    if (item.branch || !active.has(identity(item))) active.set(identity(item), item);
  }
  for (const [key, item] of active) if (invalid.has(item.path)) active.delete(key);

  const outgoing = new Map(), incoming = new Map();
  for (const edge of catalog.references ?? []) {
    // Only direct display-list instances can be addressed by a preview scope.
    // A list item URL, icon or transition also references a resource, but is not a placement.
    if (!["src", "url"].includes(edge.attribute) || !/^0:\d+:\d+$/.test(edge.key)) continue;
    const owner = all.get(edge.path), base = all.get(edge.target);
    if (!owner || !base || active.get(identity(owner)) !== owner) continue;
    const target = active.get(identity(base));
    if (!target || target.path === owner.path) continue;
    const link = { ...edge, target: target.path, sourceTarget: edge.target };
    if (!outgoing.has(owner.path)) outgoing.set(owner.path, []);
    if (!incoming.has(target.path)) incoming.set(target.path, []);
    outgoing.get(owner.path).push(link);
    incoming.get(target.path).push(link);
  }

  const components = [...active.values()];
  function roots(items) {
    const paths = new Set(items.map(item => item.path));
    return items.filter(item => !incoming.get(item.path)?.some(edge => paths.has(edge.path)))
      .sort((a, b) => Number(!!b.exported) - Number(!!a.exported) ||
        (outgoing.get(b.path)?.length ?? 0) - (outgoing.get(a.path)?.length ?? 0));
  }
  // A multi-source breadth-first walk chooses the closest screen. Keep one
  // predecessor per component, even for circular or heavily shared templates.
  function placements(hosts) {
    const previous = new Map(hosts.map(host => [host.path, null]));
    for (const path of previous.keys()) {
      for (const link of outgoing.get(path) ?? []) if (!previous.has(link.target)) previous.set(link.target, link);
    }
    return {
      has: path => previous.has(path),
      nested: path => !!previous.get(path),
      route(path) {
        if (!previous.has(path)) return;
        const edges = [];
        for (let edge = previous.get(path); edge; edge = previous.get(edge.path)) edges.push(edge);
        return edges.reverse();
      },
    };
  }
  function hostsFor(items) {
    const paths = new Set(items.map(item => item.path));
    for (const path of paths) for (const link of incoming.get(path) ?? []) paths.add(link.path);
    return components.filter(item => paths.has(item.path) && outgoing.has(item.path));
  }
  return { all, components, outgoing, roots, placements, hostsFor };
}

export function defaultProjectComponent(catalog, requestedPath) {
  if (requestedPath) {
    const linked = catalog.resources.find(item => item.kind === "component" && item.path === requestedPath);
    if (linked && !invalidPaths(catalog).has(requestedPath)) return linked;
  }
  let graph = projectScreens(catalog);
  if (!graph.components.length && catalog.branches?.length) {
    const invalid = invalidPaths(catalog);
    const first = catalog.resources.find(item => item.kind === "component" && item.branch && !invalid.has(item.path));
    if (first) graph = projectScreens(catalog, first.branch);
  }
  const screens = graph.components.filter(isScreen);
  const candidates = screens.length ? screens : graph.components;
  return graph.roots(candidates)[0] ?? candidates.find(item => item.exported) ?? candidates[0];
}
