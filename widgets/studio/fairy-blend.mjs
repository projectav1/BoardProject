export function toLinearColor(value) {
  return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
}

export function toLinearVertexColor(value) {
  // UnityCG's color approximation is applied to vertices, before texture sampling.
  return value * (value * (value * .305306011 + .682171111) + .012522878);
}

export const previewColorSpaceKey = "atolye-preview-color-space";

export function readPreviewColorSpace() {
  if (typeof window === "undefined") return;
  try {
    const value = window.localStorage.getItem(previewColorSpaceKey);
    if (value === "linear" || value === "gamma") return value;
  } catch { /* Storage is optional in embedded views. */ }
}

export const toScreenColor = (value) => value <= .0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - .055;
const colorTable = (convert, steps) => Array.from({ length: steps + 1 }, (_, index) =>
  Number(convert(index / steps).toFixed(8))).join(" ");
const colorTransferTables = {
  linear: colorTable(toLinearColor, 256),
  screen: colorTable((value) => {
    const byte = Math.round(255 * toScreenColor(value));
    // Keep each interior byte stable in filter implementations that truncate the table values.
    return (byte === 0 || byte === 255 ? byte : byte + .25) / 255;
  }, 255),
};

export function createColorTransfer(create, space) {
  // SVG composites stored numeric values. Encode only after all linear-light layers overlap.
  const transfer = create("feComponentTransfer");
  transfer.append(...["R", "G", "B"].map(channel => create("feFunc" + channel, {
    type: "table", tableValues: colorTransferTables[space],
  })));
  return transfer;
}

export function composeBlend(create, nextId, defs, { x, y, width, height }, destination, source, mode) {
  const filterId = nextId();
  const clipId = nextId();
  const panel = { x: 0, y: 0, width, height };
  // A gap keeps rounded raster bounds from sampling the neighboring operand at fractional zoom.
  const shift = width + 3;
  const clip = create("clipPath", { id: clipId });
  clip.append(create("rect", panel));
  const filter = create("filter", {
    ...panel, id: filterId, width: shift + width, filterUnits: "userSpaceOnUse",
    primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB",
  });
  const push = (tag, attributes) => filter.append(create(tag, { ...panel, ...attributes }));
  const add = (first, second, result) => push("feComposite", { in: first, in2: second, operator: "arithmetic", k2: 1, k3: 1, result });
  const crop = (left, result) => push("feComposite", {
    in: "SourceGraphic", in2: "SourceGraphic", operator: "arithmetic", k2: 1, x: left, result,
  });
  const offset = (dx, result) => push("feOffset", { in: "packedSource", dx, result });

  // Crop before shifting because some renderers ignore feOffset's primitive subregion.
  crop(0, "destination");
  crop(shift, "packedSource");
  offset(-shift, "sourceLeft");
  // Only one offset intersects the destination, including in renderers that reverse it under reflection.
  offset(shift, "sourceRight");
  add("sourceLeft", "sourceRight", "source");

  if (mode === "text-alpha") {
    push("feComposite", { in: "source", in2: "source", operator: "in", result: "squaredAlpha" });
    push("feComposite", { in: "destination", in2: "source", operator: "out", result: "remainingAlpha" });
    add("squaredAlpha", "remainingAlpha");
  } else if (mode === "add" || mode === "none") {
    // The None source carries straight RGB over the opaque camera.
    add("destination", "source");
  } else {
    push("feColorMatrix", { in: "source", values: "0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0", result: "alpha" });
    if (mode === "multiply") {
      push("feFlood", { "flood-color": "white", result: "white" });
      push("feComposite", { in: "source", in2: "white", operator: "over", result: "factor" });
      push("feComposite", { in: "destination", in2: "factor", operator: "arithmetic", k1: 1, result: "paint" });
      add("paint", "alpha");
    } else {
      if (mode === "normal") push("feComposite", { in: "source", in2: "destination", operator: "over", result: "paint" });
      else if (mode === "screen") push("feBlend", { in: "source", in2: "destination", mode: "screen", result: "paint" });
      else throw new RangeError(`Unsupported FairyGUI blend mode: ${mode}`);
      // Screen and source-over already include alpha union. FairyGUI/Image adds the overlap back.
      push("feComposite", { in: "alpha", in2: "destination", operator: "in", result: "alphaOverlap" });
      add("paint", "alphaOverlap");
    }
  }

  function packed(node, left) {
    const area = create("g", { transform: `translate(${left} 0)`, "clip-path": `url(#${clipId})` });
    const local = create("g", { transform: `translate(${-x} ${-y})` });
    local.append(node);
    area.append(local);
    return area;
  }

  const packedPaint = create("g", { filter: `url(#${filterId})` });
  packedPaint.append(packed(destination, 0), packed(source, shift));
  const paint = create("g", { transform: `translate(${x} ${y})`, "pointer-events": "none", "aria-hidden": "true" });
  paint.append(packedPaint);
  defs.append(clip, filter);
  return paint;
}
