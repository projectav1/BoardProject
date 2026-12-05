export function sizeCanvasArtwork(svg, width, height) {
  // CSS rounds zoomed dimensions independently. Keep rounding on one axis from moving the other.
  svg.setAttribute("preserveAspectRatio", "none");
  svg.style.width = width + "px";
  svg.style.height = height + "px";
}

export function installMiddlePan(viewport, content, onPan = () => {}, { leftDrag = () => false } = {}) {
  let offset = [0, 0];
  let pointer;
  function apply() {
    const target = content();
    if (target) target.style.translate = offset.map((axis) => axis + "px").join(" ");
  }
  function finish(id) {
    if (pointer?.id !== id) return;
    pointer = undefined;
    viewport.classList.remove("is-panning");
  }
  function cancel({ handOnly = false } = {}) {
    if (!pointer || handOnly && !pointer.hand) return;
    const { id } = pointer;
    finish(id);
    if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
  }
  function restoreOffset(next) {
    cancel();
    offset = next.slice();
    apply();
  }
  viewport.addEventListener("pointerdown", (event) => {
    const hand = event.button === 0 && leftDrag(event);
    if (pointer || !hand && event.button !== 1 || !content()) return;
    event.preventDefault();
    if (hand) event.stopPropagation();
    pointer = { id: event.pointerId, origin: [event.clientX, event.clientY], offset, hand };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("is-panning");
  }, true);
  viewport.addEventListener("pointermove", (event) => {
    if (pointer?.id !== event.pointerId) return;
    offset = [event.clientX, event.clientY].map((value, axis) => pointer.offset[axis] + value - pointer.origin[axis]);
    apply();
    onPan();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) viewport.addEventListener(type, ({ pointerId }) => finish(pointerId));
  viewport.addEventListener("auxclick", (event) => { if (event.button === 1) event.preventDefault(); });
  viewport.addEventListener("click", (event) => {
    if (event.detail > 0 && leftDrag(event)) { event.preventDefault(); event.stopPropagation(); }
  }, true);
  return {
    apply, cancel,
    offset: () => offset.slice(),
    restoreOffset,
    reset() { restoreOffset([0, 0]); },
  };
}
