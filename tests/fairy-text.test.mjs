import assert from "node:assert/strict";
import test from "node:test";
import { applyXmlOperations, parseXml } from "../lib/fairy-project.mjs";
import { fieldChoices, propertyFields } from "../widgets/studio/fairy-fields.mjs";
import { expandTextTemplate, externalGlyphQuad, externalGlyphRasterBounds, externalTextDecoration, fairyTextLayout, fairyTextLines, projectFairyText, trueTypeGlyphInk, trueTypeGlyphQuad } from "../widgets/studio/fairy-text.mjs";

test("text templates resolve native defaults and preserve escaped and unmatched braces", () => {
  assert.equal(expandTextTemplate(String.raw`HP {value=250}/{unknown} {unit=HP=1} \{literal} {} {open \{`),
    String.raw`HP 250/ HP=1 {literal} {} {open \{`);
  assert.equal(expandTextTemplate("{tag=[color=#ffaa00]250[/color]}"), "[color=#ffaa00]250[/color]");
});

test("dynamic text keeps atlas padding, fixed-point italic shear and blank glyphs across scales", () => {
  const font = {
    unitsPerEm: 1000,
    glyphBounds: (char) => char === "A" ? { xMin: -5, yMin: -50, xMax: 579, yMax: 680 } : char === " " ? null : undefined,
    glyphPoints: () => [-5, 0, 579, 0, 520, 680, 210, -50],
  };
  assert.deepEqual(trueTypeGlyphQuad(font, "A", 19), [-2, -14, 12, 2]);
  assert.deepEqual(trueTypeGlyphQuad(font, "A", 19, { bold: true }), [-2, -15, 13, 2]);
  assert.deepEqual(trueTypeGlyphQuad(font, "A", 19, { italic: true }), [-2, -14, 15, 2]);
  assert.deepEqual(trueTypeGlyphQuad(font, "A", 19, { contentScale: 1.25, bold: true, italic: true }),
    [-2, -15, 16, 2].map((pixel) => Math.fround(pixel / 1.25)));
  assert.deepEqual(trueTypeGlyphQuad(font, " ", 32, { bold: true }), [-1, -2, 1, 0]);
  assert.equal(trueTypeGlyphQuad(font, "?", 19), undefined);
  assert.deepEqual(trueTypeGlyphQuad(font, "A", 55, { bold: true }), [-2, -40, 34, 4]);
  assert.deepEqual(trueTypeGlyphQuad(font, "A", 56, { bold: true }), [-2, -41, 35, 3]);
  assert.deepEqual(trueTypeGlyphQuad(font, "A", 83, { bold: true }), [-2, -59, 52, 6]);
  assert.deepEqual(trueTypeGlyphQuad(font, "A", 110, { bold: true }), [-2, -78, 67, 7]);
  assert.deepEqual(trueTypeGlyphQuad(font, "A", 111, { bold: true }), [-2, -79, 68, 6]);
  assert.deepEqual(trueTypeGlyphQuad(font, " ", 256, { bold: true }), [-1, -5, 1, -3]);
});

test("a scaled outline determines the atlas edges when its composite header differs", () => {
  const font = {
    unitsPerEm: 1000,
    glyphBounds: () => ({ xMin: 39, yMin: -180, xMax: 170, yMax: 400 }),
    glyphSubpixels: () => [320, -1408, 1392, 3312, 768, 3072],
  };
  assert.deepEqual(trueTypeGlyphQuad(font, ";", 128), [4, -53, 23, 23]);
  assert.deepEqual(trueTypeGlyphQuad(font, ";", 128, { bold: true }), [4, -55, 25, 22]);
});

test("TrueType ink closes off-curve contours through their implied midpoint", () => {
  const font = { glyphContours: () => ({ points: [0, 0, 64, 128, 128, 0, 16, 32, 64, 96, 96, 32],
    onCurve: [0, 1, 0, 1, 0, 1], ends: [2, 5] }) };
  assert.equal(trueTypeGlyphInk(font, "A", 19), "M1 0Q0 0 1 -2Q2 0 1 0ZM0.25 -0.5Q1 -1.5 1.5 -0.5Z");
  assert.equal(trueTypeGlyphInk({ glyphContours: () => null }, " ", 19), "");
  assert.equal(trueTypeGlyphInk({}, "A", 19), undefined);
});

test("Editor external TrueType preserves fractional metrics, a scaled raster size and software-bold advance", () => {
  const font = {
    advance(code, size, rounded) {
      assert.deepEqual([code, size, rounded], [65, 23, false]);
      return 13.25;
    },
    glyphSubpixels: () => [64, -64, 640, 768],
  };
  const attrs = { fontSize: 19, bold: true, autoSize: "none" };
  const layout = fairyTextLayout([{ text: "A", style: {} }], attrs, { width: 100, height: 30, externalFontFor: () => font });
  assert.equal(layout.lines[0].chars[0].advance, Math.fround(Math.fround(13.25 * .8) + .8));
  const projected = fairyTextLines(layout, attrs, 100, 30)[0];
  assert.equal(projected.y, 2 + Math.fround(23 * .8));
  assert.equal(projected.runs[0].editorRaster, 23);
  assert.deepEqual(externalGlyphQuad(font, "A", 23), [.8, -9.6, 8, .8].map(Math.fround));
});

test("large authored font sizes reach glyph measurement and Auto Size without a 512 px ceiling", () => {
  for (const [fontSize, expected] of [[512, [260, 644]], [513, [260, 645]], [600, [304, 754]]]) {
    const measured = [];
    const attrs = { fontSize, autoSize: "both" };
    const layout = fairyTextLayout([{ text: "A", style: {} }], attrs, {
      width: 100, height: 20, measure: (_, size) => { measured.push(size); return size / 2; },
    });
    assert.deepEqual(measured, [fontSize]);
    assert.deepEqual(layout.suggestedSize, expected);
    const [line] = fairyTextLines(layout, attrs, ...expected);
    assert.equal(line.y, fontSize + 2);
    assert.equal(line.runs[0].size, fontSize);
  }
});

test("Editor external glyph atlas bounds round outwards without changing the fractional mesh", () => {
  const measured = [.2625, -17.9125, 24.925, .2375].map(Math.fround);
  assert.deepEqual(externalGlyphRasterBounds(measured), [0, -23, 32, 24]);
  assert.deepEqual(externalGlyphRasterBounds([-.8, -1.6, 3.2, .8].map(Math.fround)), [-1, -2, 5, 3]);
});

test("decoration spans keep the active format, extreme sizes and native pen width in filtered and unfiltered text", () => {
  const small = { underline: true, strike: true, size: 12 };
  const large = { underline: true, strike: true, size: 20, color: "#aa0000" };
  const filter = { filter: "color", filterData: "0,.25,0,0" };
  for (const paint of [{ blend: "none" }, filter, { ...filter, blend: "normal" }]) {
    const attrs = { autoSize: "none", fontSize: 16, letterSpacing: 2, ...paint };
    const layout = fairyTextLayout([{ text: "A", style: small }, { text: "B", style: large }, { text: "C", style: {} }], attrs,
      { width: 100, height: 40, measure: () => 10 });
    const [{ decorations }] = fairyTextLines(layout, attrs, 100, 40);
    assert.deepEqual(decorations, [
      { x: 2, width: 24, size: 20, underline: true, style: large },
      { x: 2, width: 24, size: 12, underline: false, style: large },
    ]);
  }
});

test("Editor text derives underline and strike offsets from the face sample and rounds ties to even", () => {
  const font = { unitsPerEm: 2000, samplePointSize: 16, underlineMetrics: { position: -100, thickness: 50 },
    glyphSubpixels: () => [0, 0, 256, 514] };
  assert.deepEqual(externalTextDecoration(font, 24, true), { offset: -2, height: 1 });
  assert.deepEqual(externalTextDecoration(font, 24, false), { offset: 5, height: 1 });
});

test("native text controls can author formatting and publish flags without rewriting text", () => {
  const source = `<component size="200,80"><displayList><text id="stats" xy="2,4" text="HP {bonus=[color=#ffaa00]+250[/color]}"/></displayList></component>`;
  const text = parseXml(source).children[0].children[0];
  const fields = ["ubb", "vars", "strike", "autoClearText"];
  for (const type of ["Text", "RichText"]) {
    for (const field of fields) {
      assert.ok(propertyFields[type].includes(field));
      assert.deepEqual(fieldChoices(text, field).map(([value]) => value), ["true", "false"]);
    }
  }
  assert.ok(propertyFields.InputText.includes("autoClearText"));
  assert.ok(propertyFields.InputText.includes("vars"));
  const actions = fields.map((attribute) => ({ type: "set", key: text.key, attribute, value: "true" }));
  const xml = applyXmlOperations(source, actions);
  const changed = parseXml(xml).children[0].children[0];
  assert.deepEqual(changed.attrs, { ...text.attrs, ubb: "true", vars: "true", strike: "true", autoClearText: "true" });
  assert.equal(applyXmlOperations(xml, actions.map((action) => ({ ...action, value: null }))), source);
});

test("paragraph alignment follows wrapped lines and inline images", () => {
  const normal = {};
  const center = { align: "center" };
  const right = { align: "right" };
  const icon = { width: 12, height: 20 };
  const attrs = { autoSize: "none", fontSize: 20 };
  const runs = [
    { text: "start\n", style: normal },
    { text: "AA BBB CCC\n", style: center },
    { image: icon, style: right },
    { text: "XX", style: right }
  ];
  const layout = fairyTextLayout(runs, attrs, { width: 70, height: 200, measure: () => 10 });
  const lines = fairyTextLines(layout, attrs, 70, 200);

  assert.deepEqual(lines.map(({ x }) => x), [2, 5, 20, 34]);
  assert.deepEqual(lines.slice(0, 3).map(({ runs }) => runs[0].text), ["start", "AA BBB", "CCC"]);
  assert.equal(lines[3].runs[0].image, icon);
  assert.equal(lines[3].runs[0].x, 35);
  assert.deepEqual(lines[3].runs[1].positions, [48, 58]);
});

test("inline image clipping uses the text pen and ellipsis retains the image slot", () => {
  const image = { width: 18, height: 13 };
  const style = {};
  const advances = { A: 16, Z: 16, " ": 6, Q: 18, "…": 12 };
  function project(prefix, width, autoSize, letterSpacing) {
    const attrs = { fontSize: 24, autoSize, letterSpacing, singleLine: autoSize !== "height" };
    const layout = fairyTextLayout([{ text: prefix, style }, { image, style }, { text: "Z Q", style }], attrs, {
      width, height: 80, measure: (char) => advances[char],
    });
    return fairyTextLines(layout, attrs, width, 80)[0].runs;
  }

  const fixed = project("A", 48, "none", -18);
  assert.equal(fixed.some((run) => run.image), false);
  assert.equal(fixed[0].text, "AZ Q", "the hidden image still advances the pen");
  assert.equal(fixed[0].positions[1], 2);
  assert.equal(project("A", 48, "height", -18).find((run) => run.image).x, 1);
  assert.equal(project("", 10, "none", 0)[0].x, 3, "an image starting at the left gutter may extend past the right edge");

  const ellipsis = project("", 20, "ellipsis", 3);
  assert.equal(ellipsis.length, 1);
  assert.equal(ellipsis[0].text, "…");
  assert.deepEqual(ellipsis[0].positions, [25]);
});

test("inline icons use native float baselines at fractional bottom alignment", () => {
  const style = {};
  const width = 173.8, height = 47.8;
  const attrs = { fontSize: 17, leading: -8, letterSpacing: 1, autoSize: "none", vAlign: "bottom" };
  const layout = fairyTextLayout([
    { image: { width: 17, height: 13 }, style }, { text: "\n", style }, { image: { width: 11, height: 23 }, style },
  ], attrs, { width, height, measure: () => 0 });
  assert.deepEqual([layout.textWidth, layout.textHeight], [23, 31]);
  assert.deepEqual(layout.lines.map(({ y, height, baseline }) => [y, height, baseline]), [
    [2, 13, 10.40000057220459], [6, 23, 18.399999618530273],
  ]);
  const projected = fairyTextLines(layout, attrs, width, height);
  assert.deepEqual(projected.map(({ y, runs: [icon] }) => [icon.x, Math.fround(y - icon.ascent)]), [
    [3, 18.799999237060547], [3, 22.799997329711914],
  ]);
});

test("vertical alignment clips a taller middle line at its settled position", () => {
  const width = 173.8, height = 95.6000061;
  const runs = [
    { text: "A\n", style: { size: 10 } }, { text: "B\n", style: { size: 44 } }, { text: "C", style: { size: 10 } },
  ];
  const attrs = { autoSize: "none", fontSize: 17, leading: -65, letterSpacing: 1, vAlign: "bottom" };
  const advances = { A: 8.125, B: 30.65625, C: 8.515625 };
  const layout = fairyTextLayout(runs, attrs, { width, height, externalFontFor: () => ({
    advance: code => advances[String.fromCodePoint(code)],
  }) });
  assert.deepEqual([layout.textWidth, layout.textHeight], [29, 16]);
  assert.deepEqual(layout.lines.map(({ height }) => height), [12, 55.20000076293945, 12]);
  assert.deepEqual(fairyTextLines(layout, attrs, width, height).map(({ runs: [run] }) => run.text), ["A", "C"]);
  assert.deepEqual(fairyTextLines(layout, { ...attrs, vAlign: "top" }, width, height).map(({ runs: [run] }) => run.text), ["A", "B", "C"]);
});

test("subscript and superscript reserve native line metrics and shift the glyph pen at device scale", () => {
  const sub = { script: "sub" }, sup = { script: "sup" };
  const attrs = { fontSize: 24 };
  const measure = () => 8;
  for (const [options, style, raster, height, baseline, offsetY] of [
    [{ contentScale: 1 }, sub, 13, 28, 22, 4],
    [{ contentScale: 1 }, sup, 13, 32, 27, -14],
    [{ contentScale: 2 }, sub, 27, 29, 23.5, 9],
    [{ contentScale: 2 }, sup, 27, 33.5, 27.5, -28],
    [{ editorSystemFont: true }, sub, 17, 29.6, 23.2, 6],
    [{ editorSystemFont: true }, sup, 17, 33.6, 28, -18],
  ]) {
    const measured = [];
    const layout = fairyTextLayout([{ text: "2", style }], attrs, { width: 100, height: 100, ...options,
      measure: (character, pixels) => { measured.push([character, pixels]); return measure(); } });
    const [line] = fairyTextLines(layout, attrs, 100, 100);
    assert.deepEqual(measured, [["2", raster]]);
    assert.ok(Math.abs(layout.lines[0].height - height) < .00001);
    assert.ok(Math.abs(line.y - 2 - baseline) < .00001);
    assert.equal(line.runs[0].offsetY, offsetY);
  }
  const text = [{ text: "A B.", style: {} }, { text: "-12", style: sup }];
  const advances = { A: 14, " ": 4, B: 12, ".": 4, "-": 5, 1: 5, 2: 6 };
  const wrapped = fairyTextLayout(text, { ...attrs, autoSize: "height" }, { width: 43, height: 100, measure: (char) => advances[char] });
  assert.deepEqual(wrapped.lines.map(({ chars, trailing }) => chars.length + Number(Boolean(trailing))), [2, 5]);
});

test("superscript wrap preserves character counts and tracking with combining marks and inline entities", () => {
  // Recorded advances and line sizes from FairyGUI Editor 6.1.4 with Urbanist Regular.
  const advances = { A: 20.296875, " ": 7.203125, B: 9.484375, "\u0301": 0, C: 12.046875, D: 11.421875 };
  const font = { advance: (code) => advances[String.fromCodePoint(code)] };
  const layout = (width, autoSize, scriptText) => fairyTextLayout([
    { text: "A ", style: {} }, { text: scriptText, style: { script: "sup" } },
  ], { fontSize: 24, autoSize, letterSpacing: 5 }, { width, height: 73, externalFontFor: () => font });
  const metrics = ({ textWidth, textHeight, lines }) => [textWidth, textHeight,
    lines.map(({ chars, trailing }) => chars.length + Number(Boolean(trailing)))];

  const marked = "B\u0301CD";
  assert.deepEqual(metrics(layout(20, "height", marked)), [28, 170, [1, 1, 0, 2, 2]]);
  assert.deepEqual(metrics(layout(44, "height", marked)), [28, 106, [2, 2, 2]]);
  assert.deepEqual(metrics(layout(46, "height", marked)), [40, 70, [2, 4]]);
  assert.deepEqual(layout(44, "ellipsis", marked).marker, [1, 0]);
  assert.deepEqual(metrics(layout(31, "height", "B\0CD")), [28, 102, [2, 1, 3]]);
});

test("FairyGUI uses its XML defaults for fractional or invalid spacing", () => {
  const runs = [{ text: "AB\nAB", style: {} }];
  const width = 100;
  const height = 100;
  const positions = (letterSpacing, leading, published = false) => {
    const attrs = { fontSize: 20, letterSpacing, leading };
    const layout = fairyTextLayout(runs, attrs, { width, height, measure: () => 10, published });
    return fairyTextLines(layout, attrs, width, height)
      .map(({ y, runs: [run] }) => [y, run.positions]);
  };
  const defaults = [[22, [2, 12]], [49, [2, 12]]];
  assert.deepEqual(positions("-0.5", "4.0"), defaults);
  assert.deepEqual(positions("0x1", "2147483648"), defaults);
  assert.deepEqual(positions(" -1 ", "+5"), [[22, [2, 11]], [51, [2, 11]]]);
  assert.deepEqual(positions("65535", "65541", true), positions("-1", "5"));
});

test("native Unicode whitespace keeps word wrapping, Shrink and Ellipsis consistent", () => {
  const whitespace = "\v\f\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000";
  const options = { width: 45, height: 40, measure: (_char, pixels) => pixels * .4 };
  const layout = (space, mode) => fairyTextLayout([{ text: `A${space}BB${space}CCC`, style: {} }],
    { autoSize: mode, fontSize: 24 }, options);
  const metrics = (text) => [text.textWidth, text.textHeight, text.fontSize, text.marker,
    text.lines.map(line => [line.width, line.height, line.chars.length, Boolean(line.trailing)])];
  for (const mode of ["height", "shrink", "ellipsis"]) {
    const expected = metrics(layout(" ", mode));
    for (const space of whitespace) assert.deepEqual(metrics(layout(space, mode)), expected);
  }
  for (const space of ["\ufeff", "\u200b"]) {
    assert.notDeepEqual(metrics(layout(space, "height")), metrics(layout(" ", "height")));
  }
  assert.equal(layout("\u00a0", "shrink").fontSize, 13);
  const newline = layout("\n", "height");
  assert.equal(newline.lines.length, 3);
});

test("Ellipsis checks fractional font advances before rounding the reported text size", () => {
  const attrs = { autoSize: "ellipsis", fontSize: 20, singleLine: true };
  const width = 36.25, height = 40;
  const layout = fairyTextLayout([{ text: "ABCD", style: {} }], attrs, {
    width, height, externalFontFor: () => ({ advance: () => 10.125 }),
  });
  assert.equal(layout.textWidth, 36);
  assert.deepEqual(layout.marker, [0, 1]);
  assert.equal(fairyTextLines(layout, attrs, width, height)[0].runs[0].text, "A…");
});

test("R35 Grenze text accumulates glyph advances with FairyGUI Editor float precision", () => {
  // Metrics from the authored Grenze-Medium face in compSkillFeedback and compProfessionResult.
  const layout = (text, attrs, width, height, advances) => fairyTextLayout([{ text, style: {} }], attrs, {
    width, height, externalFontFor: () => ({ advance: (code) => advances[String.fromCodePoint(code)] ?? 20 }),
  });
  const toast = layout("NO TARGET", { fontSize: 40, autoSize: "none", singleLine: true }, 600, 80,
    { N: 30.546875, O: 28, " ": 8.046875, T: 25.046875, A: 29.65625, R: 27.34375, G: 27.34375, E: 24.59375 });
  assert.equal(toast.textWidth, 185);
  const sardine = { fontSize: 34, autoSize: "ellipsis", singleLine: true };
  const advances = { S: 18.6875, A: 24.90625, R: 22.96875, D: 24.4375, I: 13.3125, N: 25.65625, E: 20.65625 };
  const cropped = layout("SARDINE", sardine, 124.5, 50, advances);
  assert.equal(cropped.textWidth, 125);
  assert.deepEqual(cropped.marker, [0, 4]);
  assert.equal(fairyTextLines(cropped, sardine, 124.5, 50)[0].runs[0].text, "SARD…");
  assert.equal(layout("SARDINE", sardine, 125, 50, advances).marker, undefined);
});

test("R35 Mail currency positions and glyph clipping match the native float pen", () => {
  const attrs = { fontSize: 36, letterSpacing: -1, autoSize: "none", singleLine: true, vAlign: "middle" };
  const height = 52;
  const render = (width) => {
    const layout = fairyTextLayout([{ text: "999.999.999", style: {} }], attrs, {
      width, height, externalFontFor: () => ({ advance: (code) => code === 57 ? 20.921875 : 9.71875 }),
    });
    return fairyTextLines(layout, attrs, width, height)[0].runs[0];
  };
  const positions = [2, 17.737499237060547, 33.474998474121094, 49.21249771118164, 55.98749923706055,
    71.7249984741211, 87.46249389648438, 103.19999694824219, 109.9749984741211, 125.71249389648438, 141.4499969482422];
  assert.deepEqual(render(183).positions, positions);
  assert.equal(render(89.96248626708984).text, "999.9");
  const edge = render(89.96249389648438);
  assert.equal(edge.text, "999.99");
  assert.deepEqual(edge.positions, positions.slice(0, 6));
});

test("repeated glyphs reuse metrics within each styled run and retain their own placement", () => {
  const attrs = { fontSize: 20, letterSpacing: 1 };
  const calls = [];
  const width = 200, height = 40;
  const runs = [{ text: "AA", style: {} }, { text: "AAA", style: { size: 30 } }];
  const layout = fairyTextLayout(runs, attrs, { width, height, measure(char, size) {
    calls.push([char, size]);
    return size / 2;
  } });
  assert.deepEqual(calls, [["A", 20], ["A", 30]]);
  assert.deepEqual(fairyTextLines(layout, attrs, width, height)[0].runs.map(({ positions }) => positions), [[2, 13], [24, 40, 56]]);
});

test("Shrink uses the native size search for height and retry for width", () => {
  const runs = [{ text: "Are you sure you want to delete\nyour account?", style: {} }];
  const attrs = { autoSize: "shrink", fontSize: 49, align: "center", vAlign: "middle", leading: 0 };
  const width = 643;
  const measure = (_, pixels) => pixels * .4;
  const resized = fairyTextLayout(runs, attrs, { width, height: 72, measure });

  assert.equal(fairyTextLayout(runs, attrs, { width, height: 125, measure }).fontSize, 49);
  assert.equal(resized.fontSize, 26);
  assert.equal(resized.textHeight, 67);
  assert.deepEqual(fairyTextLines(resized, attrs, width, 72).map(({ x, y }) => [x, Math.round(y * 100) / 100]),
    [[166, 30], [256, 61.45]]);

  const rate = fairyTextLayout([{ text: "%6", style: {} }], { autoSize: "shrink", fontSize: 44, singleLine: true }, {
    width: 40, height: 59,
    measure: (character, pixels) => pixels * (character === "%" ? .8 : .58),
  });
  assert.equal(rate.fontSize, 25);
  assert.equal(rate.textWidth, 38);
});

test("chat input measures an unmapped supplementary character as one space", () => {
  const attrs = { autoSize: "none", fontSize: 33 };
  const width = 669;
  const height = 49;
  const style = {};
  const measures = new Map([["A", 18], ["B", 18], [" ", 8], ["📣", 36]]);
  const measure = (character) => measures.get(character);
  const layout = fairyTextLayout([{ text: "A📣B", style }], attrs, { width, height, input: true, measure });
  assert.equal(layout.textWidth, 48);
  assert.deepEqual(fairyTextLines(layout, attrs, width, height, true)[0].runs,
    [{ style, size: 33, text: "A B", positions: [2, 20, 28] }]);

  const image = { width: 36, height: 30 };
  const inline = fairyTextLayout([{ text: "A", style }, { image, style }, { text: "B", style }], attrs,
    { width, height, input: true, measure });
  assert.equal(inline.textWidth, 78);
  assert.equal(fairyTextLines(inline, attrs, width, height, true)[0].runs[1].image, image);
});

test("an empty fixed-height password field centers its caret line at the native font height", () => {
  const attrs = { autoSize: "none", fontSize: 33, vAlign: "middle", singleLine: true };
  const width = 455;
  const height = 60;
  const options = { width, height, input: true, measure: () => 17 };
  const read = (text, mode = attrs.autoSize) => fairyTextLayout([{ text, style: {} }], { ...attrs, autoSize: mode }, options);
  const empty = read("");
  assert.deepEqual([empty.textWidth, empty.textHeight, empty.lines[0].height], [0, 0, 41]);
  assert.deepEqual(empty.suggestedSize, [455, 60]);
  assert.deepEqual(fairyTextLines(empty, attrs, width, height, true), [{ x: 2, y: 11, runs: [] }]);
  assert.equal(fairyTextLines(empty, { ...attrs, vAlign: "bottom" }, width, height, true)[0].y, 21);

  const typed = read("****");
  assert.deepEqual([typed.textWidth, typed.textHeight], [72, 45]);
  assert.deepEqual(typed.suggestedSize, [455, 60]);
  assert.deepEqual(read("", "both").suggestedSize, [33, 45]);
  assert.deepEqual(read("", "height").suggestedSize, [455, 45]);
});

test("a plain UBB image placeholder occupies a line but emits no glyph or advance", () => {
  const attrs = { autoSize: "height", fontSize: 24, letterSpacing: 2 };
  const width = 180;
  const height = 100;
  const style = {};
  const layout = (text, runStyle = style) => fairyTextLayout([{ text, style: runStyle }], attrs,
    { width, height, measure: () => 10 });
  const entity = layout("\0", { size: 42 });
  assert.deepEqual([entity.textWidth, entity.textHeight, entity.lines[0].height], [0, 28, 24]);
  assert.deepEqual(entity.suggestedSize, [180, 28]);
  assert.deepEqual(fairyTextLines(entity, attrs, width, height), [{ x: 2, y: 2, runs: [] }]);

  const mixed = layout("A\0B");
  assert.equal(mixed.textWidth, 26);
  assert.deepEqual(fairyTextLines(mixed, attrs, width, height)[0].runs,
    [{ style, size: 24, text: "AB", positions: [2, 14] }]);

  const clipped = { ...attrs, autoSize: "none", singleLine: true };
  const leadingEntity = fairyTextLayout([{ text: "\0A", style }], clipped, { width: 11, height, measure: () => 10 });
  assert.deepEqual(fairyTextLines(leadingEntity, clipped, 11, height)[0].runs,
    [{ style, size: 24, text: "A", positions: [2] }]);
});

test("text mesh tracking includes a retained line break and a bitmap inline image", () => {
  const style = {};
  const width = 100;
  const height = 100;
  const underlined = { fontSize: 24, underline: true, letterSpacing: -2 };
  const lines = fairyTextLayout([{ text: "A\nA", style }], underlined, { width, height, measure: () => 3 });
  assert.equal(projectFairyText(lines, underlined, width, height).vertices, 12);
  assert.equal(projectFairyText(lines, { ...underlined, strike: true }, width, height).vertices, 16);

  const singleLine = { ...underlined, letterSpacing: 2, singleLine: true };
  const single = fairyTextLayout([{ text: "A\r\nA", style }], singleLine, { width, height, measure: () => 3 });
  assert.equal(single.textWidth, 12);
  assert.deepEqual(fairyTextLines(single, singleLine, width, height)[0].runs[0].positions, [2, 9]);

  const bitmapAttrs = { fontSize: 24, letterSpacing: 3 };
  const glyph = { advance: 9, lineHeight: 24, picture: {} };
  const face = { size: 24, lineHeight: 24, glyphs: new Map([[65, glyph], [66, glyph]]) };
  const inline = fairyTextLayout([
    { text: "A", style }, { image: { width: 10, height: 10 }, style }, { text: "B", style },
  ], bitmapAttrs, { width, height, bitmapFor: () => face });
  const { runs } = projectFairyText(inline, bitmapAttrs, width, height).lines[0];
  assert.equal(runs.find(({ text }) => text === "B").x, 29);
});
