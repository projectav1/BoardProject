const views = new WeakMap();
const targetSelector = "[data-fairy-tooltip-target]";

export function commitPreviewTooltips(mount, frame) {
  if (!views.has(mount) && !frame?.targets.size) return;
  if (!views.has(mount)) views.set(mount, observeTooltips(mount));
  views.get(mount).commit(frame);
}

export function dismissPreviewTooltip(mount) {
  views.get(mount)?.hide();
}

export function previewTooltipSnapshot(mount) {
  return views.get(mount)?.snapshot() ?? null;
}

export function showPresentedTooltip(mount, sample, previousMount) {
  return views.get(mount)?.showPresented(sample, views.get(previousMount)?.presented());
}

function observeTooltips(mount) {
  const doc = mount.ownerDocument;
  const view = doc.defaultView;
  let frame, hover, overlay, timeout, snapshot, presented;

  function showPresenterBehindLocal() {
    presented?.node?.setAttribute("visibility", overlay ? "hidden" : "visible");
  }

  function hide() {
    view.clearTimeout(timeout);
    timeout = undefined;
    if (!overlay) return;
    overlay.remove();
    overlay = undefined;
    snapshot = undefined;
    showPresenterBehindLocal();
    frame?.changed?.();
  }

  function leave() {
    hide();
    hover = undefined;
  }

  async function buildTooltip(text) {
    const holder = doc.createElementNS("http://www.w3.org/2000/svg", "g");
    holder.setAttribute("pointer-events", "none");
    const svg = await frame.build(text, holder).catch(() => null);
    if (!svg) return;
    holder.setAttribute("data-fairy-tooltip", "");
    holder.setAttribute("role", "tooltip");
    holder.setAttribute("aria-label", text);
    svg.setAttribute("aria-hidden", "true");
    return { holder, svg };
  }

  function clearPresented() {
    presented?.node?.remove();
    presented = undefined;
  }

  function samePresented(record, key, text, position) {
    return record && record.owner === frame.owner && record.session === frame.session && record.key === key &&
      record.text === text && record.position[0] === position[0] && record.position[1] === position[1];
  }

  async function showPresented(sample, previous) {
    const [key, position] = sample ?? [];
    const text = frame?.targets.get(key);
    if (!text || !position) { clearPresented(); return; }
    if (samePresented(presented, key, text, position)) return;
    clearPresented();
    const pending = presented = { owner: frame.owner, session: frame.session, key, text, position };
    const reused = samePresented(previous, key, text, position) && previous.node;
    const node = reused || (await buildTooltip(text))?.holder;
    if (presented !== pending || !node || !frame.art.isConnected) return;
    if (reused) previous.node = undefined;
    pending.node = node;
    node.setAttribute("data-fairy-tooltip-source", "presenter");
    node.setAttribute("transform", `translate(${position.join(" ")})`);
    showPresenterBehindLocal();
    frame.art.append(node);
  }

  function move(event) {
    if (!frame || event.pointerType === "touch" || event.isPrimary === false) return;
    const target = event.target.closest?.(targetSelector);
    const key = target?.getAttribute("data-fairy-tooltip-target");
    const text = frame.art.contains(target) && frame.targets.get(key);
    if (!text) { leave(); return; }
    const point = [event.clientX, event.clientY];
    if (hover?.key === key && hover.text === text) {
      hover.point = point;
      return;
    }
    leave();
    const pending = hover = { key, text, point };
    timeout = view.setTimeout(async () => {
      const popup = await buildTooltip(text);
      if (hover !== pending || timeout === undefined || !popup || !frame?.art.isConnected) return;
      const { holder, svg } = popup;
      const matrix = frame.art.getScreenCTM()?.inverse();
      if (!Number.isFinite(matrix?.a)) return;
      const { width, height } = svg.viewBox.baseVal;
      const bounds = frame.art.viewBox.baseVal;
      const [px, py] = pending.point;
      const { x, y } = new view.DOMPoint(px + 10, py + 20).matrixTransform(matrix);
      const left = x + width > bounds.width ? x - width : x;
      const top = y + height > bounds.height ? Math.max(0, y - height - 1) : y;
      const position = [Math.round(left), Math.round(top)];
      if (!position.every(Number.isFinite)) return;
      holder.setAttribute("transform", `translate(${position.join(" ")})`);
      overlay = holder;
      snapshot = [key, position];
      showPresenterBehindLocal();
      frame.art.append(holder);
      frame.changed?.();
    }, 100);
  }

  mount.addEventListener("pointerover", move);
  mount.addEventListener("pointermove", move);
  mount.addEventListener("pointerleave", leave);
  mount.addEventListener("pointerdown", hide, true);
  return {
    hide, showPresented, snapshot: () => snapshot, presented: () => presented,
    commit(next) {
      const same = next && next.owner === frame?.owner && next.session === frame?.session;
      if (!same || hover && next.targets.get(hover.key) !== hover.text) leave();
      if (!same || presented && next.targets.get(presented.key) !== presented.text) clearPresented();
      frame = next;
      if (presented?.node) frame.art.append(presented.node);
      if (overlay) frame.art.append(overlay);
    },
  };
}
