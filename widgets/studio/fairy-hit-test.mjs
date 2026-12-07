export function editCanvasHit(event) {
  const { target } = event;
  const layer = target?.closest?.("[data-fairy-key]");
  if (!layer?.hasAttribute("data-fairy-untouchable") || event.altKey || event.type === "click" && event.detail === 0) return target;
  const art = layer.ownerSVGElement;
  // Keep the overlay editable in empty space and in the Alt-click stack.
  return layer.ownerDocument.elementsFromPoint(event.clientX, event.clientY).find((hit) => {
    const candidate = hit.closest("[data-fairy-key]");
    return candidate && candidate.ownerSVGElement === art && !candidate.hasAttribute("data-fairy-untouchable");
  }) ?? target;
}

export function pixelHitRuns(rgba, width, height, top = 0) {
  const runs = [];
  const columns = Math.floor(width / 2);
  for (let y = 1; y < height; y += 2) {
    let start = -1;
    for (let column = 0; column <= columns; column++) {
      const alpha = rgba[(y * width + column * 2 + 1) * 4 + 3];
      // Published FairyGUI maps sample the last pixel of each full 2 × 2 block.
      if (column < columns && alpha > 10) {
        if (start < 0) start = column;
      } else if (start >= 0) {
        runs.push([start * 2, top + y - 1, (column - start) * 2]);
        start = -1;
      }
    }
  }
  return runs;
}

export function pixelHitPath(runs, [offsetX, offsetY], [width, height]) {
  const path = [];
  for (const [left, top, runWidth] of runs) {
    const x = Math.max(0, left + offsetX);
    const y = Math.max(0, top + offsetY);
    const right = Math.min(width, left + offsetX + runWidth);
    const bottom = Math.min(height, top + offsetY + 2);
    if (right > x && bottom > y) path.push(`M${x} ${y}H${right}V${bottom}H${x}Z`);
  }
  return path.join("");
}
