const csv = (value) => value ? value.split(",") : [];
const round = (value, digits) => Number(value.toFixed(digits));

export function createAlignmentGuides(bounds, targets) {
  const edges = (box, axis) => [box[axis], (box[axis] + box[axis + 2]) / 2, box[axis + 2]];
  // Keep the original target and edge order for ties.
  const pairs = [[0, 0], [0, 2], [1, 1], [2, 0], [2, 2]];
  const choices = [0, 1].map((axis) => {
    const own = edges(bounds, axis);
    const offsets = new Float64Array(targets.length * pairs.length);
    let index = 0;
    for (const target of targets) {
      const coordinates = edges(target, axis);
      for (const [source, destination] of pairs) offsets[index++] = coordinates[destination] - own[source];
    }
    return offsets;
  });
  return (offset, tolerance) => {
    const adjusted = offset.slice();
    const best = choices.map((candidates, axis) => {
      const movement = offset[axis];
      let match = -1, distance = tolerance;
      for (let index = 0; index < candidates.length; index++) {
        const gap = Math.abs(candidates[index] - movement);
        if (gap > tolerance || match >= 0 && gap >= distance) continue;
        match = index;
        distance = gap;
      }
      if (match < 0) return null;
      adjusted[axis] += candidates[match] - movement;
      return match;
    });
    const lines = [];
    for (const [axis, match] of best.entries()) {
      if (match === null) continue;
      const target = targets[Math.floor(match / pairs.length)];
      const position = edges(target, axis)[pairs[match % pairs.length][1]];
      const cross = 1 - axis;
      const start = Math.min(bounds[cross] + adjusted[cross], target[cross]);
      const end = Math.max(bounds[cross + 2] + adjusted[cross], target[cross + 2]);
      lines.push(axis === 0 ? [position, start, position, end] : [start, position, end, position]);
    }
    return { offset: adjusted, lines };
  };
}

export function movePositions(root, node, offset, controllers, viewSize, locked = () => false, includeMembers = true, integer = false) {
  const entries = root.children.find((entry) => entry.tag === "displayList")?.children ?? [];
  const pages = new Map(controllers.map(({ name, selected }) => [name, selected]));
  const authoredSize = csv(root.attrs?.size);
  const sourceSize = [800, 600].map((fallback, axis) => {
    const extent = Number(authoredSize[axis]);
    return authoredSize[axis] !== "" && Number.isFinite(extent) ? Math.min(1e6, Math.max(1, extent)) : fallback;
  });
  const hasPosition = (value) => typeof value === "string" && value !== "" && value !== "-";
  const edits = [];
  const visited = new Set();
  function move(entry) {
    if (visited.has(entry.key) || locked(entry)) return;
    visited.add(entry.key);
    const gear = entry.children.findLast(({ tag, attrs }) => tag === "gearXY" && pages.has(attrs.controller));
    const gearPages = csv(gear?.attrs.pages);
    const values = gear?.attrs.values?.split("|") ?? [];
    const page = gear && pages.get(gear.attrs.controller);
    const index = gearPages.indexOf(page);
    const stored = [values[index], gear?.attrs.default].find(hasPosition);
    const coordinates = csv(stored ?? (entry.attrs.xy || "0,0"));
    if (coordinates.length >= 2 && coordinates.slice(0, 2).every((value) => value !== "" && Number.isFinite(+value))) {
      const next = offset.map((delta, axis) => {
        const coordinate = coordinates[axis];
        if (integer && !gear) return Math.trunc(+coordinate + delta);
        return delta === 0 ? coordinate : round(+coordinate + delta, 2);
      });
      if (gear && page) {
        const tail = coordinates.slice(2);
        if (["true", "1"].includes(gear.attrs.positionsInPercent) && viewSize.every((size) => size > 0)) {
          const completePair = stored !== undefined && tail.length >= 2 &&
            tail.slice(0, 2).every((value) => value !== "" && Number.isFinite(Number(value)));
          for (let axis = 0; axis < 2; axis++) {
            // The recorded position comes from the source canvas; the drag delta comes from the preview.
            const ratio = completePair ? Number(tail[axis]) : +coordinates[axis] / sourceSize[axis];
            const change = offset[axis] / viewSize[axis];
            next[axis] = change === 0 ? coordinates[axis] : round(+coordinates[axis] + change * sourceSize[axis], 2);
            if (!completePair || change !== 0) tail[axis] = round(ratio + change, 8);
          }
        }
        while (values.length < gearPages.length) values.push(gear.attrs.default ?? "-");
        if (index < 0) {
          gearPages.push(page);
          values.push([...next, ...tail].join(","));
          edits.push({ key: gear.key, attribute: "pages", value: gearPages.join(",") });
        } else values[index] = [...next, ...tail].join(",");
        edits.push({ key: gear.key, attribute: "values", value: values.join("|") });
      } else edits.push({ key: entry.key, attribute: "xy", value: next.join(",") });
    }
    if (includeMembers && entry.tag === "group" && entry.attrs.id) {
      for (const member of entries) if (member.attrs.group === entry.attrs.id) move(member);
    }
  }
  move(node);
  return edits;
}

const alignment = new Map([
  ["left", [0, 0]], ["center", [0, .5]], ["right", [0, 1]],
  ["top", [1, 0]], ["middle", [1, .5]], ["bottom", [1, 1]],
]);
const boxValues = ({ x, y, width, height }) => [x, y, width, height];
const layoutBox = (item) => boxValues(item.layoutBounds ?? item.bounds);

function gridTracks(boxes, axis) {
  const span = axis + 2;
  const tracks = [];
  const ordered = boxes.slice().sort((a, b) => a.box[axis] - b.box[axis] || a.box[1 - axis] - b.box[1 - axis]);
  for (const item of ordered) {
    const track = tracks.at(-1);
    const reference = track?.[0].box;
    if (reference) {
      const offset = item.box[axis] - reference[axis];
      const sizeDifference = item.box[span] - reference[span];
      const tolerance = Math.max(.5, Math.min(12, Math.min(item.box[span], reference[span]) / 5));
      const closestEdge = Math.min(Math.abs(offset), Math.abs(offset + sizeDifference / 2), Math.abs(offset + sizeDifference));
      if (closestEdge <= tolerance) {
        track.push(item);
        continue;
      }
    }
    tracks.push([item]);
  }
  return tracks;
}

function gridRows(boxes) {
  return gridTracks(boxes, 1).map((row) => row.sort((a, b) => a.box[0] - b.box[0]));
}

function trackGaps(tracks, axis) {
  const bounds = tracks.map((track) => ({
    start: Math.min(...track.map(({ box }) => box[axis])),
    end: Math.max(...track.map(({ box }) => box[axis] + box[axis + 2])),
  }));
  return bounds.slice(1).map(({ start }, index) => start - bounds[index].end);
}

export function measureGrid(items) {
  const boxes = items.map((item) => ({ key: item.key, box: layoutBox(item) }));
  const rows = gridRows(boxes);
  const columns = Math.max(1, ...rows.map((row) => row.length));
  const columnTracks = gridTracks(boxes, 0);
  const measuredColumns = columns === columnTracks.length ? trackGaps(columnTracks, 0) :
    rows.flatMap((row) => trackGaps(row.map((item) => [item]), 0));
  const mean = (gaps) => gaps.length ? round(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length, 2) : 0;
  return { columns, columnGap: mean(measuredColumns), rowGap: mean(trackGaps(rows, 1)) };
}

export function resizeFromHandle(size, direction, offset, keepAspect, pivot) {
  const fixed = direction.map((side, axis) => pivot?.[axis] ?? (1 - side) / 2);
  let extent = size.map((value, axis) => {
    const side = direction[axis];
    if (!side) return value;
    const distance = (1 + side) / 2 - fixed[axis];
    const change = offset[axis] / (Math.abs(distance) < .000001 ? side : distance);
    return round(Math.max(.01, value + change), 2);
  });
  if (keepAspect) {
    const ratios = extent.map((value, axis) => value / size[axis]);
    const dominant = Math.abs(ratios[0] - 1) >= Math.abs(ratios[1] - 1) ? ratios[0] : ratios[1];
    const factor = Math.max(dominant, .01 / Math.min(...size));
    extent = size.map((value) => round(value * factor, 2));
  }
  return { extent, fixed, origin: size.map((value, axis) => (value - extent[axis]) * fixed[axis]) };
}

export function groupResizeFromHandle(size, direction, offset, keepAspect, pivot) {
  let delta = offset.map(Math.trunc);
  if (keepAspect && direction.every(Boolean)) {
    const slope = direction[0] * direction[1] * size[1] / size[0];
    const x = (delta[0] + slope * delta[1]) / (1 + slope * slope);
    delta = [x, slope * x];
  }
  return resizeFromHandle(size, direction, delta, false, pivot);
}

export function resizeAnchorDelta(before, after, fixed) {
  const point = ({ bounds, editTransform }) => {
    const [a, b, c, d, x, y] = editTransform.matrix;
    const u = bounds.width * fixed[0], v = bounds.height * fixed[1];
    return [a * u + c * v + x, b * u + d * v + y];
  };
  const start = point(before);
  const end = point(after);
  const [x, y] = start.map((axis, index) => axis - end[index]);
  const [a, b, c, d] = after.editTransform.owner;
  const determinant = a * d - b * c;
  if (Math.abs(determinant) < 1e-9) return [0, 0];
  return [(d * x - c * y) / determinant, (a * y - b * x) / determinant]
    .map((offset, axis) => offset / (after.editTransform.placement[axis] || 1));
}

const maxOffset = (values) => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);
const dot = (left, right) => left.reduce((sum, value, index) => sum + value * right[index], 0);
const addOffset = (base, offset, scale) => base.map((value, index) => value + scale * offset[index]);

export async function solveCanvasMove(initial, expected, measure) {
  if (!initial.length || initial.length !== expected.length ||
      initial.some((value) => !Number.isFinite(value)) || expected.some((value) => !Number.isFinite(value))) return null;

  const tolerance = .02;
  let best;
  async function sample(deltas) {
    const result = await measure(deltas);
    if (result?.points?.length !== expected.length || result.points.some((value) => !Number.isFinite(value))) return null;
    const residual = expected.map((point, index) => point - result.points[index]);
    const candidate = { points: result.points, changes: result.changes, error: maxOffset(residual) };
    const score = dot(residual, residual);
    const state = { candidate, residual, score, deltas };
    if (!best || candidate.error < best.candidate.error ||
        candidate.error === best.candidate.error && score < best.score) best = state;
    return state;
  }

  const start = await sample(initial.slice());
  if (!start) return null;
  const step = Math.min(32, Math.max(8, maxOffset(initial) * .02));
  const limit = Math.max(32, 8 * (maxOffset(initial) + start.candidate.error));
  for (let pass = 0; pass < 2 && best.candidate.error > tolerance; pass++) {
    const origin = best;
    const basis = [];
    let residual = origin.residual;
    let correction = initial.map(() => 0);
    const axes = initial.length <= 8 ? Array.from(initial.keys()).sort((a, b) => Math.abs(residual[b]) - Math.abs(residual[a])) : null;
    const probes = axes?.length ?? (pass === 0 ? 6 : 3);

    for (let index = 0; index < probes; index++) {
      const residualScale = maxOffset(residual);
      if (residualScale <= tolerance / 2) break;
      // Large selections probe the remaining error directions to bound the number of layout passes.
      let input = axes ? initial.map((_, axis) => Number(axis === axes[index])) : residual.map((value) => value / residualScale);
      const result = await sample(addOffset(origin.deltas, input, step));
      if (!result) return null;
      if (best.candidate.error <= tolerance) return best.candidate;
      let output = result.candidate.points.map((point, axis) => (point - origin.candidate.points[axis]) / step);
      const response = dot(output, output);

      // Orthogonalize the measured displacement and its matching source delta together.
      for (const previous of basis) {
        const overlap = dot(output, previous.output) / previous.length;
        output = addOffset(output, previous.output, -overlap);
        input = addOffset(input, previous.input, -overlap);
      }
      const length = dot(output, output);
      if (length <= Math.max(1e-14, response * 1e-8)) {
        if (!axes) break;
        continue;
      }
      basis.push({ input, output, length });
      const amount = dot(residual, output) / length;
      correction = addOffset(correction, input, amount);
      residual = addOffset(residual, output, -amount);
    }

    const magnitude = maxOffset(correction);
    if (magnitude > .0001 && Number.isFinite(magnitude)) {
      const scale = Math.min(1, limit / magnitude);
      const result = await sample(addOffset(origin.deltas, correction, scale));
      if (!result) return null;
      if (result.candidate.error > origin.candidate.error && !await sample(addOffset(origin.deltas, correction, scale / 2))) return null;
    }
    if (best === origin) break;
  }
  return best.candidate;
}

export function arrangementTargets(command, items, containerSize, activeKey, grid) {
  if (!items.length) return [];
  const boxes = items.map((item) => ({ key: item.key, box: layoutBox(item) }));
  const origin = [0, 1].map((axis) => Math.min(...boxes.map(({ box }) => box[axis])));
  const end = [0, 1].map((axis) => Math.max(...boxes.map(({ box }) => box[axis] + box[axis + 2])));
  const aligned = alignment.get(command);
  if (aligned) {
    const [axis, side] = aligned;
    const edge = boxes.length === 1 ? containerSize[axis] * side : origin[axis] + (end[axis] - origin[axis]) * side;
    return boxes.map(({ key, box }) => ({ key, axis, delta: edge - box[axis] - box[axis + 2] * side }));
  }
  if (command === "width" || command === "height") {
    const axis = command === "width" ? 0 : 1;
    const reference = boxes.find(({ key }) => key === activeKey) ?? boxes.at(-1);
    const size = boxes.length === 1 ? containerSize[axis] : reference.box[axis + 2];
    return boxes.map(({ key }) => ({ key, axis, size }));
  }
  if (command === "rows" || command === "columns") {
    if (boxes.length < 3) return [];
    const axis = command === "rows" ? 1 : 0;
    const ordered = boxes.slice().sort((a, b) => a.box[axis] - b.box[axis]);
    const last = ordered.at(-1).box;
    const totalSize = ordered.reduce((sum, { box }) => sum + box[axis + 2], 0);
    let start = ordered[0].box[axis];
    const gap = (last[axis] + last[axis + 2] - start - totalSize) / (ordered.length - 1);
    return ordered.map(({ key, box }) => {
      const delta = start - box[axis];
      start += box[axis + 2] + gap;
      return { key, axis, delta };
    });
  }
  if (command !== "grid" || !grid || boxes.length < 2) return [];
  const columns = Math.min(boxes.length, Math.max(1, Math.trunc(grid.columns)));
  const ordered = gridRows(boxes).flat();
  const cellWidths = Array(columns).fill(0);
  const cellHeights = Array(Math.ceil(ordered.length / columns)).fill(0);
  for (const [index, { box }] of ordered.entries()) {
    const column = index % columns, row = Math.floor(index / columns);
    cellWidths[column] = Math.max(cellWidths[column], box[2]);
    cellHeights[row] = Math.max(cellHeights[row], box[3]);
  }
  const offsets = (extents, gap, start) => extents.map((extent) => {
    const position = start;
    start += extent + gap;
    return position;
  });
  const xs = offsets(cellWidths, grid.columnGap, origin[0]);
  const ys = offsets(cellHeights, grid.rowGap, origin[1]);
  return ordered.flatMap(({ key, box }, index) => [
    { key, axis: 0, delta: xs[index % columns] - box[0] },
    { key, axis: 1, delta: ys[Math.floor(index / columns)] - box[1] },
  ]);
}

function pageGear(node, tag, pages) {
  const gear = node.children.findLast((child) => child.tag === tag && pages.has(child.attrs.controller));
  const page = gear && pages.get(gear.attrs.controller);
  return page != null && page !== "" ? { gear, page } : null;
}

function limitedExtent(node, axis, extent) {
  const limits = csv(node.attrs.restrictSize).map(Number);
  const minimum = Math.max(0, limits[axis * 2] || 0);
  const maximum = limits[axis * 2 + 1] > 0 ? limits[axis * 2 + 1] : Infinity;
  return round(Math.max(minimum, Math.min(maximum, extent)), 2);
}

function readResizeSource(node, fallback, state) {
  const authored = csv(node.attrs.size);
  const { gear, page } = state ?? {};
  const pages = csv(gear?.attrs.pages);
  const values = gear?.attrs.values?.split("|") ?? [];
  const index = pages.indexOf(page);
  const value = [values[index], gear?.attrs.default].find((candidate) => candidate && candidate !== "-");
  const parts = csv(value);
  const tuple = [0, 1].map((axis) => parts[axis] ?? authored[axis] ?? fallback[axis]);
  return { gear, page, pages, values, index, parts, tuple };
}

function resizeSource(node, next, fallback, state) {
  const { gear, page, pages, values, index, parts, tuple } = readResizeSource(node, fallback, state);
  let changed = false;
  for (const [axis, extent] of next.entries()) {
    if (extent === undefined || Math.abs(Number(tuple[axis]) - extent) < .005) continue;
    tuple[axis] = extent;
    changed = true;
  }
  if (!changed) return [];
  if (!gear) return [{ key: node.key, attribute: "size", value: tuple.join(",") }];
  const scale = csv(node.attrs.scale);
  tuple.push(parts[2] ?? scale[0] ?? 1, parts[3] ?? scale[1] ?? 1, ...parts.slice(4));
  while (values.length < pages.length) values.push(gear.attrs.default ?? "-");
  const edits = [];
  if (index < 0) {
    values.splice(pages.length, 0, tuple.join(","));
    pages.push(page);
    edits.push({ key: gear.key, attribute: "pages", value: pages.join(",") });
  } else values[index] = tuple.join(",");
  edits.push({ key: gear.key, attribute: "values", value: values.join("|") });
  return edits;
}

const edges = [new Set(["left", "center", "right"]), new Set(["top", "middle", "bottom"])];

export function arrangementEdits(root, targets, elements, controllers, sourceSize, viewSize, isLocked = () => false) {
  const nodes = root.children.find((node) => node.tag === "displayList")?.children ?? [];
  const metadata = new Map(elements.map((item) => [item.key, item]));
  const nodesById = new Map(nodes.filter(({ attrs }) => attrs.id).map((node) => [node.attrs.id, node]));
  const pages = new Map(controllers.map(({ name, selected }) => [name, selected]));
  const available = new Map(nodes.filter((node) => !isLocked(node) && metadata.has(node.key)).map((node) => [node.key, node]));
  function responsiveGain(node, item, channel, edit) {
    const before = layoutBox(item)[channel];
    for (const probe of [1, -1]) {
      const attrs = new Map();
      for (const { key, attribute, value } of edit(probe)) {
        if (!attrs.has(key)) attrs.set(key, {});
        attrs.get(key)[attribute] = value;
      }
      if (!attrs.size) continue;
      const changed = (entry) => attrs.has(entry.key) ? { ...entry, attrs: { ...entry.attrs, ...attrs.get(entry.key) } } : entry;
      const draft = { ...changed(node), children: node.children.map(changed) };
      const after = item.measureResponsive(draft)?.[channel];
      if (Number.isFinite(after) && Math.abs(after - before) > .0001) return (after - before) / probe;
    }
    return 0;
  }
  const positions = new Map();
  const sizes = [new Map(), new Map()];
  const groupEdits = new Map();
  const groupPositions = new Set();
  const groupDimensions = new Set();
  function move(key, axis, delta, visited = new Set()) {
    const node = available.get(key);
    if (!node || visited.has(key)) return;
    visited.add(key);
    if (!positions.has(key)) positions.set(key, [undefined, undefined]);
    positions.get(key)[axis] = delta;
    if (node.tag === "group" && node.attrs.id) for (const child of nodes) {
      if (child.attrs.group === node.attrs.id) move(child.key, axis, delta, visited);
    }
  }
  for (const target of targets) {
    const { key, axis, delta, size } = target;
    const node = available.get(key);
    if (!node) continue;
    const laidOut = node.tag === "group" && String(node.attrs.advanced ?? "").trim().toLowerCase() === "true" &&
      ["hz", "vt"].includes(node.attrs.layout);
    // An authored GearSize page already resizes a laid-out group's members when the page is applied.
    if (metadata.get(key).measureGroupEdits && (delta != null || !(laidOut && pageGear(node, "gearSize", pages)))) {
      if (!groupEdits.has(key)) groupEdits.set(key, { key, extent: [], offset: [0, 0] });
      const group = groupEdits.get(key);
      if (delta != null) group.offset[axis] = delta;
      else group.extent[axis] = size;
    } else if (delta != null) move(key, axis, delta);
    else sizes[axis].set(key, size);
  }
  if (groupEdits.size) {
    const requests = [...groupEdits.values()];
    const locked = new Set(nodes.filter(isLocked).map(({ key }) => key));
    const resize = metadata.get(requests[0].key).measureGroupEdits(requests, locked);
    if (resize) {
      const before = new Map(resize.before);
      for (const [member, next] of resize.after) {
        const prior = before.get(member);
        if (!available.has(member) || !prior) continue;
        for (const [axis, size] of next.actualSize.entries()) {
          if (Math.abs(size - prior.actualSize[axis]) < .005 || sizes[axis].has(member)) continue;
          sizes[axis].set(member, size);
          groupDimensions.add(member);
        }
        const moved = next.position.map((value, axis) => value - prior.position[axis]);
        if (!moved.some((amount) => Math.abs(amount) >= .005) || positions.has(member)) continue;
        positions.set(member, moved);
        groupPositions.add(member);
      }
    } else {
      for (const { key, offset } of requests) {
        for (const [axis, delta] of offset.entries()) if (delta) move(key, axis, delta);
      }
    }
  }
  const ownerSource = [0, 0, ...sourceSize], owner = [0, 0, ...viewSize];
  function relationTarget(relation) {
    if (!relation.attrs.target) return { layout: owner, source: ownerSource };
    const node = nodesById.get(relation.attrs.target);
    const item = metadata.get(node?.key);
    if (item) return { node, layout: layoutBox(item), source: boxValues(item.sourceBounds ?? item.bounds) };
    return null;
  }
  const solved = [new Map(), new Map()];
  function solveMove(node, axis, visiting = new Set()) {
    if (solved[axis].has(node.key)) return solved[axis].get(node.key);
    if (visiting.has(node.key)) return { source: 0, layout: 0 };
    visiting.add(node.key);
    const gear = pageGear(node, "gearXY", pages);
    let gain = 1, incoming = 0;
    if (!["true", "1"].includes(gear?.gear.attrs.positionsInPercent)) for (const relation of node.children.filter((entry) => entry.tag === "relation")) {
      const target = relationTarget(relation);
      if (!target) continue;
      const pairs = csv(relation.attrs.sidePair).filter((rule) => {
        const [side, linked = side] = rule.toLowerCase().replace(/%$/, "").split("-");
        return edges[axis].has(side) && edges[axis].has(linked);
      });
      if (!pairs.length) continue;
      const shift = target.node ? solveMove(target.node, axis, visiting) : { source: 0, layout: 0 };
      for (const pair of pairs) {
        const factor = pair.endsWith("%") && target.source[axis + 2] > 0 ? target.layout[axis + 2] / target.source[axis + 2] : 1;
        incoming = incoming * factor + shift.layout - shift.source * factor;
        gain *= factor;
      }
    }
    const requested = positions.get(node.key)?.[axis];
    const item = metadata.get(node.key);
    if (requested !== undefined && item?.measureResponsive && !groupPositions.has(node.key)) {
      gain = responsiveGain(node, item, axis, (probe) =>
        movePositions(root, node, axis === 0 ? [probe, 0] : [0, probe], controllers, viewSize, isLocked, false));
    }
    const saved = requested !== undefined && Math.abs(gain) > 1e-9 ? (requested - incoming) / gain : 0;
    const result = { saved, source: gear ? 0 : saved, layout: incoming + saved * gain };
    visiting.delete(node.key);
    solved[axis].set(node.key, result);
    return result;
  }
  const edits = [];
  for (const key of positions.keys()) {
    const node = available.get(key);
    const offset = [0, 1].map((axis) => solveMove(node, axis).saved);
    if (offset.some((value) => Math.abs(value) >= .005)) {
      edits.push(...movePositions(root, node, offset, controllers, viewSize, isLocked, false, groupPositions.has(key)));
    }
  }
  const solvedSizes = [new Map(), new Map()];
  function solveSize(node, axis, visiting = new Set()) {
    const { key } = node;
    if (solvedSizes[axis].has(key)) return solvedSizes[axis].get(key);
    const item = metadata.get(key);
    const initial = { source: boxValues(item.sourceBounds ?? item.bounds)[axis + 2], layout: layoutBox(item)[axis + 2] };
    if (visiting.has(key)) return initial;
    visiting.add(key);
    const size = sizes[axis].get(key);
    const state = pageGear(node, "gearSize", pages);
    if (item.measureResponsive && !groupDimensions.has(key)) {
      const fallback = boxValues(item.sourceBounds ?? item.bounds).slice(2);
      const authored = Number(readResizeSource(node, fallback, state).tuple[axis]);
      const gain = size === undefined ? 0 : responsiveGain(node, item, axis + 2, (probe) =>
        resizeSource(node, axis === 0 ? [limitedExtent(node, axis, authored + probe)] : [undefined, limitedExtent(node, axis, authored + probe)], fallback, state));
      const saved = gain ? limitedExtent(node, axis, authored + (size - initial.layout) / gain) : authored;
      const result = { saved, state, source: state ? initial.source : saved, layout: initial.layout + gain * (saved - authored) };
      visiting.delete(key);
      solvedSizes[axis].set(key, result);
      return result;
    }
    const original = { gain: 1, bias: 0 };
    const next = { gain: 1, bias: 0 };
    const dimension = axis === 0 ? "width" : "height";
    for (const relation of node.children.filter((entry) => entry.tag === "relation")) {
      const target = relationTarget(relation);
      if (!target) continue;
      const pairs = csv(relation.attrs.sidePair).filter((pair) => pair.replace(/%$/, "") === dimension || pair.replace(/%$/, "") === dimension + "-" + dimension);
      if (!pairs.length) continue;
      const initialTarget = { source: target.source[axis + 2], layout: target.layout[axis + 2] };
      const nextTarget = target.node ? solveSize(target.node, axis, visiting) : initialTarget;
      for (const pair of pairs) for (const [geometry, result] of [[initialTarget, original], [nextTarget, next]]) {
        if (pair.endsWith("%") && geometry.source > 0) {
          const factor = geometry.layout / geometry.source;
          result.gain *= factor;
          result.bias *= factor;
        } else result.bias += geometry.layout - geometry.source;
      }
    }
    const raw = (initial.layout - original.bias) / (original.gain || 1);
    const requested = size !== undefined && Math.abs(next.gain) > 1e-9;
    let saved = raw;
    if (requested) {
      const extent = (size - next.bias) / next.gain;
      saved = groupDimensions.has(key) ? Math.max(0, Math.trunc(extent)) : limitedExtent(node, axis, extent);
    }
    const result = { saved, state, source: requested && !state ? saved : initial.source, layout: next.gain * saved + next.bias };
    visiting.delete(key);
    solvedSizes[axis].set(key, result);
    return result;
  }
  const resizedKeys = new Set([...sizes[0].keys(), ...sizes[1].keys()]);
  for (const key of resizedKeys) {
    const node = available.get(key);
    const item = metadata.get(key);
    const fallback = boxValues(item.sourceBounds ?? item.bounds).slice(2);
    const axes = sizes.map((targets, axis) => targets.has(key) ? solveSize(node, axis) : undefined);
    const state = axes.find(Boolean)?.state;
    edits.push(...resizeSource(node, axes.map((axis) => axis?.saved), fallback, state));
  }
  return edits;
}
