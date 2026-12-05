const atlases = new WeakMap();
const fontAtlasUrl = new URL("./fairy-font-atlas.wasm", import.meta.url);

export async function createFontAtlas(bytes) {
  let engine;
  const { instance } = await WebAssembly.instantiate(bytes, {
    env: { emscripten_notify_memory_growth() {} },
    wasi_snapshot_preview1: {
      environ_sizes_get(count, size) {
        const heap = new DataView(engine.memory.buffer);
        heap.setUint32(count, 0, true);
        heap.setUint32(size, 0, true);
        return 0;
      },
      environ_get() { return 0; },
    },
  });
  engine = instance.exports;
  engine._initialize();
  const faces = new Map();

  function faceFor(source) {
    if (faces.has(source)) {
      const resident = faces.get(source);
      faces.delete(source);
      faces.set(source, resident);
      return resident.face;
    }
    if (faces.size >= 8) {
      const [oldSource, { face, offset }] = faces.entries().next().value;
      faces.delete(oldSource);
      engine.atlas_close(face);
      engine.free(offset);
    }
    const offset = engine.malloc(source.byteLength);
    if (!offset) return 0;
    new Uint8Array(engine.memory.buffer, offset, source.byteLength).set(new Uint8Array(source));
    const face = engine.atlas_open(offset, source.byteLength);
    if (!face) engine.free(offset);
    faces.set(source, { face, offset: face ? offset : 0 });
    return face;
  }

  return {
    glyph(source, character, rasterSize) {
      const record = engine.atlas_glyph(faceFor(source), rasterSize, character.codePointAt(0));
      if (!record) return;
      const heap = new Uint32Array(engine.memory.buffer, record, 4);
      const [width, height, pitch, pixels] = heap;
      if (!(width && height) || width * height > 65536 || pitch < width) return;
      // This view is borrowed until the next glyph request mutates FreeType's slot.
      return { width, height, pitch, alpha: new Uint8Array(engine.memory.buffer, pixels, pitch * height) };
    },
  };
}

export function loadFontAtlas(view) {
  if (!view?.fetch || typeof WebAssembly === "undefined") return;
  if (!atlases.has(view)) {
    const pending = Promise.resolve().then(() => view.fetch(fontAtlasUrl.href, { credentials: "same-origin", redirect: "error" }))
      .then(async (response) => response.ok ? createFontAtlas(await response.arrayBuffer()) : undefined)
      .catch(() => undefined)
      .then((atlas) => {
        if (!atlas) atlases.delete(view);
        return atlas;
      });
    atlases.set(view, pending);
  }
  return atlases.get(view);
}
