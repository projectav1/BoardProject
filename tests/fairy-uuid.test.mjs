import assert from "node:assert/strict";
import test from "node:test";
import { browserUUID } from "../widgets/studio/fairy-uuid.mjs";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

test("UUID uses the native method with its Crypto receiver when available", () => {
  const source = { randomUUID() { assert.equal(this, source); return "native-uuid"; } };
  assert.equal(browserUUID(source), "native-uuid");
});

test("LAN HTTP fallback preserves random bits and sets UUID v4 version and variant", () => {
  for (const [fill, expected] of [[0, "00000000-0000-4000-8000-000000000000"],
    [255, "ffffffff-ffff-4fff-bfff-ffffffffffff"]]) {
    let calls = 0;
    const source = { getRandomValues(bytes) {
      assert.equal(this, source);
      assert.ok(bytes instanceof Uint8Array);
      assert.equal(bytes.length, 16);
      calls++;
      return bytes.fill(fill);
    } };
    assert.equal(browserUUID(source), expected);
    assert.equal(calls, 1);
  }
});

test("fallback produces independent valid UUIDs from cryptographic random values", () => {
  const source = { getRandomValues: bytes => globalThis.crypto.getRandomValues(bytes) };
  const values = Array.from({ length: 100 }, () => browserUUID(source));
  assert.equal(new Set(values).size, values.length);
  for (const value of values) assert.match(value, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("Studio UUID consumers and the inline document model use the LAN-safe helper", async () => {
  for (const name of ["fairy-editor.mjs", "fairy-live-panels.mjs", "fairy-notes.mjs",
    "fairy-image-resource.mjs", "fairy-presence.mjs", "index.html"]) {
    const source = await readFile(new URL("../widgets/studio/" + name, import.meta.url), "utf8");
    assert.match(source, /import \{ browserUUID \} from "\.\/fairy-uuid\.mjs"/);
    assert.doesNotMatch(source, /crypto\.randomUUID\s*\(/);
    if (name === "index.html") {
      const makeId = source.slice(source.indexOf("function makeId()"), source.indexOf("var validId"));
      const id = runInNewContext(makeId + ";makeId()", {
        browserUUID: () => browserUUID({ getRandomValues: bytes => bytes.fill(0) }),
      });
      assert.equal(id, "00000000-0000-4000-8000-000000000000");
    }
  }
  const packaging = await readFile(new URL("../scripts/package-youtrack.mjs", import.meta.url), "utf8");
  assert.ok(packaging.includes('"widgets/studio/fairy-uuid.mjs"'), "the packaged widget must contain its UUID import");
});
