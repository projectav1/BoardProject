import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBitmapFont } from "../widgets/studio/fairy-bitmap-font.mjs";
import { fairyTextLayout, fairyTextLines } from "../widgets/studio/fairy-text.mjs";

test("reads FairyGUI image glyph IDs, offsets and explicit advances in source order", () => {
  const font = parseBitmapFont([
    "info creator=UIBuilder",
    "common lineHeight=0",
    "char id=57 img=nra4s xoffset=0 yoffset=0 xadvance=25",
    "char id=49 img=nra410 xoffset=-2 yoffset=0 xadvance=20",
    "char id=48 img=nra411 xoffset=0 yoffset=0 xadvance=0",
  ].join("\r\n"));

  assert.equal(font.kind, "images");
  assert.equal(font.size, 0);
  assert.equal(font.lineHeight, 0);
  assert.equal(font.canTint, false);
  assert.equal(font.resizable, false);
  assert.deepEqual([...font.glyphs.keys()], [57, 49, 48]);
  assert.deepEqual(font.glyphs.get(49), {
    image: "nra410", page: undefined, x: 0, y: 0, width: 0, height: 0,
    xoffset: -2, yoffset: 0, xadvance: 20, channel: 0,
  });
  assert.equal(font.glyphs.get(48).xadvance, 0);
});

test("reads BMFont atlas page, glyph metrics and channel without publishing the zero glyph", () => {
  const font = parseBitmapFont([
    '\uFEFFinfo face="Example font" size=32',
    "common lineHeight=32 base=26 scaleW=256 scaleH=256 pages=1 packed=0",
    'page id=0 file="glyph sheet.png"',
    "chars count=3",
    "char id=0 x=0 y=0 width=22 height=36 xoffset=0 yoffset=0 xadvance=22 page=0 chnl=15",
    "char id=35 x=22 y=37 width=15 height=20 xoffset=0 yoffset=6 xadvance=14 page=0 chnl=15",
    "char id=73 x=59 y=25 width=5 height=17 xoffset=0 yoffset=9 xadvance=0 page=0 chnl=15",
    "kerning first=35 second=73 amount=-1",
  ].join("\n"));

  assert.equal(font.kind, "atlas");
  assert.deepEqual([font.size, font.lineHeight, font.scaleWidth, font.scaleHeight], [32, 32, 256, 256]);
  assert.deepEqual([font.canTint, font.resizable, font.hasChannel], [true, false, false]);
  assert.deepEqual([...font.pages], [[0, "glyph sheet.png"]]);
  assert.equal(font.atlasFile, "glyph sheet.png");
  assert.deepEqual([...font.glyphs.keys()], [35, 73]);
  assert.deepEqual(font.glyphs.get(35), {
    image: undefined, page: 0, x: 22, y: 37, width: 15, height: 20,
    xoffset: 0, yoffset: 6, xadvance: 14, channel: 15,
  });
  assert.equal(font.glyphs.get(73).xadvance, 0);
});

test("rejects malformed glyph metrics and unusable page records", () => {
  assert.equal(parseBitmapFont("BMF\0"), undefined);
  assert.equal(parseBitmapFont("char id=65 x=0 y=0 width=-1 height=20"), undefined);
  assert.equal(parseBitmapFont('page id=0 file="unclosed\nchar id=65 img=abc'), undefined);
});

test("uses FairyGUI authoring flags and derives channel use from glyph records", () => {
  const font = parseBitmapFont(`info face="Example font" size=12 colored=false resizable=true
common lineHeight=18 xadvance=10 packed=0
page id=0 file="first.png"
page id=1 file="last.png"
char id=65 x=0 y=0 width=8 height=12 xadvance=9 chnl=8`);
  assert.equal(font.canTint, false);
  assert.equal(font.resizable, true);
  assert.equal(font.hasChannel, true);
  assert.equal(font.xadvance, 10);
  assert.equal(font.atlasFile, "last.png");
  assert.deepEqual([...font.pages], [[0, "first.png"], [1, "last.png"]]);
  assert.equal(font.glyphs.get(65).channel, 8);
  const images = parseBitmapFont(`info creator=UIBuilder colored=true resizable=True
char id=65 img=a
char id=65536 img=b`);
  assert.equal(images.canTint, true);
  assert.equal(images.resizable, false);
  assert.deepEqual([...images.glyphs.keys()], [65, 0]);
});

test("zero-advance glyphs paint when a bitmap field has multiple lines", () => {
  const font = { size: 16, lineHeight: 25, resizable: true,
    glyphs: new Map([[65, { advance: 0, lineHeight: 25, picture: {} }]]) };
  const attrs = { fontSize: 15, autoSize: "none", leading: 4 };
  const measure = (text) => fairyTextLayout([{ text, style: {} }], attrs, { width: 130, height: 100, bitmapFor: () => font });
  const single = measure("AA");
  const multiple = measure("A\n\nA");
  assert.equal(single.textWidth, 0);
  assert.deepEqual(fairyTextLines(single, attrs, 130, 100).map(({ runs }) => runs.length), [0]);
  assert.equal(multiple.textWidth, 0);
  assert.deepEqual(fairyTextLines(multiple, attrs, 130, 100).map(({ y, runs }) => [y, runs.length]),
    [[25, 1], [28, 0], [77, 1]]);
});

test("fixed bitmap fonts preserve authored size and still participate in Shrink", () => {
  const font = { size: 16, lineHeight: 22, resizable: false,
    glyphs: new Map([[65, { advance: 21, lineHeight: 22, picture: {} }]]) };
  const attrs = { fontSize: 15, autoSize: "shrink", singleLine: true, leading: 4, letterSpacing: 2 };
  const measure = (width) => fairyTextLayout([{ text: "AAAA", style: {} }], attrs, { width, height: 100, bitmapFor: () => font });
  const natural = measure(130);
  const shrunk = measure(25);
  assert.deepEqual([natural.textWidth, natural.textHeight], [94, 26]);
  assert.deepEqual([shrunk.textWidth, shrunk.textHeight], [17, 7]);
  assert.ok(fairyTextLines(shrunk, attrs, 25, 100)[0].runs[0].bitmap.scale < 1);
});
