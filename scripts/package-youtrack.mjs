import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import { sourceZip } from "../lib/fairy-zip.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const archivePath = resolve(process.argv[2] ?? join(project, "outputs", "atolye-youtrack.zip"));
const paths = [
  "manifest.json", "entity-extensions.json", "settings.json", "backend.js",
  "widgets/studio/index.html", "widgets/studio/fairy-i18n.mjs", "widgets/studio/fairy-uuid.mjs", "widgets/studio/byte_logo_white.png"
];
const manifest = JSON.parse(await readFile(join(project, "manifest.json"), "utf8"));
for (const widget of manifest.widgets ?? []) {
  if (!paths.includes("widgets/" + widget.indexPath)) throw new Error("Missing widget entry: " + widget.indexPath);
}
const entries = await Promise.all(paths.map(async (path) => {
  const filename = join(project, path);
  const data = await readFile(filename);
  return { path, hash: filename, size: data.length, crc: crc32(data) };
}));

await mkdir(dirname(archivePath), { recursive: true });
const staging = archivePath + "." + randomUUID() + ".tmp";
try {
  const archive = sourceZip(entries, (filename) => filename);
  await pipeline(archive.stream, createWriteStream(staging, { flags: "wx" }));
  for (const entry of entries) {
    const data = await readFile(entry.hash);
    if (data.length !== entry.size || crc32(data) !== entry.crc) {
      throw new Error("App file changed while packaging: " + entry.path);
    }
  }
  await rename(staging, archivePath);
} finally {
  await rm(staging, { force: true });
}
console.log(archivePath);
