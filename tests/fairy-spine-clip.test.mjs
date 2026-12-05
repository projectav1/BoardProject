import assert from "node:assert/strict";
import test from "node:test";
import { readSpineBinaryAnimations } from "../widgets/studio/fairy-spine-binary-animation.mjs";
import { decodeSpineBinary } from "../widgets/studio/fairy-spine-binary.mjs";
import { readSpine } from "../widgets/studio/fairy-spine.mjs";
import { clipArea, clipFixtureDir, clipFixtures, officialClipPose } from "./fairy-spine-clip-fixture.mjs";

const selectedFrames = {
  tank: { drive: [0, 15, 31, 55, 80, 100], shoot: [0, 8, 15, 24, 31, 55, 100] },
  spineboy: { portal: [0, 15, 31, 34, 37, 41, 43, 55, 80, 100], run: [0, 50, 100] },
};

test("Atölye Tank and Spineboy drawable order, clipping and atlas geometry match Spine 4.2", { skip: !clipFixtureDir }, async t => {
  const { spine, cases } = await clipFixtures();
  for (const { name, atlas, variants } of cases) for (const { kind, source, data } of variants) {
    const model = readSpine(kind === "JSON" ? source : decodeSpineBinary(source, readSpineBinaryAnimations), atlas);
    const stats = { name, kind, frames: 0, slots: 0, vertices: 0, masked: 0, partlyClipped: 0, fullyClipped: 0,
      multiply: 0, maxXY: 0, maxUV: 0, maxClipXY: 0, maxColor: 0, maxAreaDelta: 0 };
    for (const [animationName, frames] of Object.entries(selectedFrames[name])) for (const frame of frames) {
      const time = data.findAnimation(animationName).duration * frame / 100;
      const actual = model.sample({ animationName, time });
      const { draws: expected, spans } = officialClipPose(spine, data, animationName, time);
      const label = `${name} ${kind} ${animationName} ${frame}%`;
      assert.equal(actual.length, expected.length, label);
      stats.frames++;
      for (const span of spans) {
        assert.equal(span.endSlot, name === "tank" ? "tank-glow" : "head-bb", label);
        assert.equal(span.contour.length, name === "tank" ? 32 : 9, label);
        if (name === "spineboy") assert.ok(!span.endAttachment || span.endAttachment === "BoundingBoxAttachment", label);
      }
      let previousMask, previousClip;
      for (const [index, draw] of actual.entries()) {
        const target = expected[index];
        const slot = `${label} ${target.slot}/${target.attachment}`;
        assert.equal(draw.page, target.page, slot);
        assert.equal(draw.blend, target.blend, slot);
        assert.equal(draw.vertices.length, target.vertices.length, `${slot} draw order or vertices`);
        if (target.mesh) assert.deepEqual(Array.from(draw.triangles), target.triangles, `${slot} triangles`);
        const light = draw.color ?? [1, 1, 1], dark = draw.dark ?? [0, 0, 0];
        const color = Math.max(Math.abs(draw.alpha - target.alpha), ...light.map((value, i) =>
          Math.max(Math.abs(value - target.color[i]), Math.abs(dark[i] - target.dark[i]))));
        assert.ok(color < .00005, `${slot} color or alpha drift ${color}`);
        stats.maxColor = Math.max(stats.maxColor, color);
        stats.slots++;
        if (draw.blend === "multiply") stats.multiply++;
        for (const [vertex, [x, y, u, v]] of draw.vertices.entries()) {
          const ref = target.mesh ? target.vertices[vertex] : target.vertices.find(([, , ru, rv]) => Math.hypot(u - ru, v - rv) < .002);
          assert.ok(ref, `${slot} atlas corner ${u}, ${v}`);
          const uv = Math.hypot(u - ref[2], v - ref[3]);
          const xy = Math.hypot(x - ref[0], y - ref[1]);
          assert.ok(uv < .002 && xy < .04, `${slot} vertex ${vertex} XY ${xy}, UV ${uv}`);
          stats.vertices++;
          stats.maxUV = Math.max(stats.maxUV, uv);
          stats.maxXY = Math.max(stats.maxXY, xy);
        }
        assert.equal(Boolean(draw.clip), Boolean(target.clip), `${slot} clipping span`);
        if (!target.clip) continue;
        assert.equal(draw.clip.length, target.clip.length, `${slot} clipping outline`);
        if (target.clip === previousMask) assert.equal(draw.clip, previousClip, `${slot} shared SVG polygon`);
        else {
          for (const [i, [x, y]] of draw.clip.entries()) {
            const xy = Math.hypot(x - target.clip[i][0], y - target.clip[i][1]);
            assert.ok(xy < .04, `${slot} clip vertex ${i}: ${xy}`);
            stats.maxClipXY = Math.max(stats.maxClipXY, xy);
          }
          previousMask = target.clip;
          previousClip = draw.clip;
        }
        const area = clipArea(spine, draw);
        const delta = Math.abs(area - target.area);
        assert.ok(delta < Math.max(.1, .0001 * target.area), `${slot} clipped area ${area} expected ${target.area}`);
        stats.maxAreaDelta = Math.max(stats.maxAreaDelta, delta);
        stats.masked++;
        if (target.area === 0) stats.fullyClipped++;
        else if (target.area < target.uncutArea - .01) stats.partlyClipped++;
      }
    }
    assert.ok(stats.partlyClipped > 0, name);
    if (name === "tank") assert.ok(stats.multiply > 0);
    else assert.ok(stats.fullyClipped > 0);
    t.diagnostic(JSON.stringify(stats));
  }
});
