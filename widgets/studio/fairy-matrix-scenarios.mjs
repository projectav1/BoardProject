import { instanceControllerBindings, readController } from "./fairy-controller-data.mjs";
import { t } from "./fairy-i18n.mjs";
import { controllerState, gearAppearance } from "./fairy-preview.mjs";
import { isScreen, projectScreens } from "./fairy-project-screens.mjs";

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

const hostedPagePrefix = "hosted-page:";
const setting = (data, key) => data && Object.hasOwn(data, key) ? data[key] : undefined;

export function createMatrixScenes(catalog, packageName, branch, loadComponent, { mode, linkedPath, replay } = {}) {
  const { all, components, outgoing, roots, placements, hostsFor } = projectScreens(catalog, branch);
  const items = components.filter(item => item.packageName === packageName);
  if (!items.length) return;
  const names = Map.groupBy(items, item => item.name);
  // Profiles use filenames. Never guess between same-named templates in different folders.
  const named = new Map([...names].filter(([, matches]) => matches.length === 1).map(([name, [item]]) => [name, item]));
  const profile = catalog.matrixProfile;
  const candidate = profile && profile.projectId === catalog.id &&
    profile.packages.find(item => item.packageId === items[0].packageId);
  const availableProfile = candidate && named.has(candidate.host) && candidate.cases.some(([, file]) => named.has(file));
  const hosts = hostsFor(items);
  if (replay) mode = replay.scenario.startsWith(hostedPagePrefix) ? replay.host : "profile";
  const requestedHost = all.get(mode);
  const explicit = requestedHost && hosts.find(item => item.id === requestedHost.id && item.packageId === requestedHost.packageId);
  if (explicit) mode = explicit.path;
  if (!explicit && mode !== "auto" && mode !== "standalone") mode = availableProfile ? "profile" : "auto";
  const recipe = mode === "profile" ? candidate : undefined;
  const selectedHost = recipe ? named.get(recipe.host) : explicit;
  if (replay && selectedHost?.path !== replay.host) return;
  const screens = items.filter(isScreen);
  const routes = placements(selectedHost ? [selectedHost] : mode === "auto" ? roots(screens) : []);
  const groups = recipe && Map.groupBy(recipe.cases, ([, name]) => name);
  const linked = all.get(replay?.target ?? linkedPath);
  const eligible = explicit ? items.filter(item => routes.has(item.path)) : items;
  let resources = eligible;
  if (groups) resources = [...groups.keys()].map(name => named.get(name)).filter(Boolean);
  else if (mode !== "standalone" && eligible.some(isScreen)) resources = eligible.filter(item =>
    isScreen(item) || linked && item.id === linked.id && item.packageId === linked.packageId);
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
    const source = all.get(edge.sourceTarget);
    const address = source.packageName + "/" + source.name;
    return [target.packageId + target.id, address, address.replace(/\.[^.]+$/, "")]
      .some((value) => node.attrs.url === "ui://" + value);
  }

  async function plan(resource, [title, file, choices, scenario = title]) {
    const route = routes.route(resource.path);
    const host = selectedHost ?? all.get(route?.[0]?.path ?? resource.path);
    const external = !route && setting(recipe?.external, file);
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
    if (recipe?.isolateOverlays) {
      for (const edge of outgoing.get(host.path) ?? []) {
        if (!overlayPaths.has(edge.target) || edge.target === activeRootPath) continue;
        const entry = displayList(base)?.children.find((node) => matchingReference(node, edge));
        show(rootStage, entry?.attrs.id, false);
      }
    }
    for (const name of setting(recipe?.showByScenario, title) ?? []) {
      const entry = displayList(base)?.children.find(({ attrs }) => attrs.name === name);
      show(rootStage, entry?.attrs.id);
    }

    for (const edge of route ?? []) {
      const owner = stages.at(-1);
      const siblings = displayList(owner.snapshot)?.children ?? [];
      const controller = setting(recipe?.instanceControllers, file);
      const authored = controller && edge.target === resource.path && choices.find(([name]) => name === controller);
      const preferred = authored && siblings.find((node) => binding(node, authored[0]) === authored[1] &&
        outgoing.get(edge.path).some(match => match.target === edge.target && matchingReference(node, match)));
      const entry = preferred || siblings.find((node) => matchingReference(node, edge));
      if (!entry) throw new Error(t("Ana ekrandaki bileşen örneği bulunamadı.", "The host component instance could not be resolved."));
      show(owner, entry.attrs.id);
      owner.child = entry;
      owner.gates = [...entry.children];
      const visited = new Set();
      let groupId = entry.attrs.group;
      while (groupId && !visited.has(groupId)) {
        visited.add(groupId);
        const group = siblings.find(node => node.tag === "group" && node.attrs.id === groupId);
        if (!group) break;
        show(owner, groupId);
        owner.gates.push(...group.children);
        groupId = group.attrs.group;
      }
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
      for (const [name, page] of external.pages ?? []) rootStage.overrides.set(name, page);
      for (const name of external.show ?? []) show(rootStage, list.children.find(({ attrs }) => attrs.name === name)?.attrs.id);
    }

    for (const stage of stages) stage.controllers = controllersOf(stage.snapshot);
    for (const [name, page] of choices) {
      const owner = stages.findLast((stage) => stage.controllers.get(name)?.pages.some(({ id }) => id === page));
      if (!owner) throw new Error(`${name} [${page}] · ` + t("Controller sayfası bulunamadı.", "Controller page was not found."));
      owner.overrides.set(name, page);
    }
    for (const stage of stages) for (const gate of stage.gates ?? []) {
      if (!["gearDisplay", "gearDisplay2"].includes(gate.tag) || !gate.attrs.pages) continue;
      const name = gate.attrs.controller;
      if (stage.overrides.has(name) || !stage.controllers.has(name)) continue;
      const model = stage.controllers.get(name), pages = gate.attrs.pages.split(",");
      const { root } = stage.snapshot;
      stage.state ??= controllerState(root, stage.overrides, branch, undefined, undefined, undefined,
        catalog.settings?.CustomProperties, [], undefined, [], false, instanceControllerBindings(stage.instance, root)).state;
      const current = stage.state.get(name);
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
      targetKey: rootStage.child?.key, targetScope: stages.at(-1).scope, resource: host, previewInstance,
      options: { component, pages: rootStage.overrides, controllerSteps: steps, objectVisibility: visibility.get("root"), visibilityByScope: visibility } };
  }

  async function discoverAuthoredRows(resource, curated) {
    const route = routes.route(resource.path);
    const host = selectedHost;
    if (!route && !setting(recipe.external, resource.name)) return [];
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

  // Resolve the enclosing screen once per visible component. Only the pages
  // in the current grid need controller steps, regardless of the device count.
  async function placement(resource) {
    if (!routes.nested(resource.path)) return;
    const base = await plan(resource, [resource.name, resource.name, []]);
    const { root } = await snapshot(resource.path);
    const controllers = controllersOf({ root });
    return {
      host: base.resource, root,
      page(name, id) {
        const model = controllers.get(name);
        const page = model?.pages.find(item => item.id === id);
        if (name === null && id === null) {
          if ([...controllers.values()].some(item => item.attrs.name && item.pages.length > 1)) return;
        } else if (!page || !name || model.pages.length < 2) return;
        const scenario = hostedPagePrefix + JSON.stringify([name, id]);
        const options = { ...base.options };
        if (page) options.controllerSteps = [...options.controllerSteps, [name, { type: "page", value: id }, undefined, base.targetScope]];
        return { ...base, options, editorView: { scenario, target: resource.path },
          name: page ? (model.attrs.alias || name) + " / " + (page.name || id) : resource.name };
      },
    };
  }

  const context = { host: selectedHost, resources, mode, hosts, hasProfile: !!availableProfile };
  if (!recipe) return {
    ...context, placement,
    async scene(path, scenario) {
      const item = resources.find(resource => resource.path === path);
      if (!item || typeof scenario !== "string" || !scenario.startsWith(hostedPagePrefix)) return;
      let values;
      try { values = JSON.parse(scenario.slice(hostedPagePrefix.length)); } catch { return; }
      if (!Array.isArray(values) || values.length !== 2) return;
      return (await placement(item))?.page(...values);
    },
  };

  return {
    ...context,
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
