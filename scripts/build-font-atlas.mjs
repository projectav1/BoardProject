import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [freeType, emcc, python = "python"] = process.argv.slice(2);
if (!freeType || !emcc) {
  throw new Error("Usage: node scripts/build-font-atlas.mjs <FreeType 2.15.0 source> <emcc.py> [Python executable]");
}

const path = (file) => fileURLToPath(new URL(file, import.meta.url));
const sources = ["base/ftbase.c", "base/ftinit.c", "base/ftsystem.c", "base/ftdebug.c", "base/ftbitmap.c",
  "truetype/truetype.c", "sfnt/sfnt.c", "psnames/psnames.c", "smooth/smooth.c"];
const result = spawnSync(python, [resolve(emcc), "-Oz", "-flto", "--no-entry", "-DFT2_BUILD_LIBRARY",
  "-DFT_CONFIG_MODULES_H=<fairy-ftmodule.h>", "-DFT_CONFIG_OPTIONS_H=<fairy-ftoption.h>",
  "-I" + resolve(freeType, "include"), "-I" + path("./font-atlas/"), path("./font-atlas/atlas.c"),
  ...sources.map((source) => resolve(freeType, "src", source)), "-sSTANDALONE_WASM=1", "-sSUPPORT_LONGJMP=wasm",
  "-sFILESYSTEM=0", "-sALLOW_MEMORY_GROWTH=1", "-sINITIAL_MEMORY=2097152", "-sMAXIMUM_MEMORY=134217728",
  "-sEXPORTED_FUNCTIONS=_malloc,_free", "-o", path("../widgets/studio/fairy-font-atlas.wasm")], { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
