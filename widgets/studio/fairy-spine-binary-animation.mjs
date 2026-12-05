// Spine 4.2 binary animation record IDs. Values map to the existing JSON sampler's keys.
const boneChannels = new Map([
  [0, ["rotate", ["value"]]],
  [1, ["translate", ["x", "y"]]],
  [4, ["scale", ["x", "y"]]],
  [7, ["shear", ["x", "y"]]],
]);
const transformChannels = ["mixRotate", "mixX", "mixY", "mixScaleX", "mixScaleY", "mixShearY"];
const pathChannels = [
  ["position", ["value"]],
  ["spacing", ["value"]],
  ["mix", ["mixRotate", "mixX", "mixY"]],
];

function fail(reader, detail) {
  throw new Error(`Spine 4.2 binary animation at byte ${reader.offset}: ${detail}`);
}

function group(target, name) {
  return target[name] ??= Object.create(null);
}

function setTimeline(reader, target, name, frames) {
  if (Object.hasOwn(target, name)) fail(reader, `duplicate ${name} timeline.`);
  target[name] = frames;
}

function frameTime(reader, previous = 0) {
  const time = reader.f32();
  if (!Number.isFinite(time) || time < previous) fail(reader, "invalid keyframe time.");
  return time;
}

function bezierCount(reader, count, channels) {
  if (!count) fail(reader, "a timeline must have at least one keyframe.");
  const total = channels ? reader.varuint() : 0;
  if (total > (count - 1) * channels) fail(reader, "invalid Bézier control count.");
  return total;
}

function readCurve(reader, frame, kind, channels) {
  if (kind === 1) frame.curve = "stepped";
  else if (kind === 2) {
    frame.curve = Array.from({ length: 4 * channels }, () => reader.f32());
    return channels;
  } else if (kind !== 0) fail(reader, `unsupported curve type ${kind}.`);
  return 0;
}

function readKeys(reader, count, readValue, channels = 0, curveBeforeValue = false) {
  const controlCount = bezierCount(reader, count, channels);
  const frames = [];
  let used = 0;
  for (let index = 0; index < count; index++) {
    const previous = frames.at(-1);
    const time = frameTime(reader, previous?.time);
    const value = curveBeforeValue ? undefined : readValue();
    if (channels && previous) {
      // The curve belongs to the preceding key. Deform puts it before the next key's offsets.
      used += readCurve(reader, previous, reader.u8(), channels);
    }
    frames.push({ time, ...(value ?? readValue()) });
  }
  if (used !== controlCount) fail(reader, "Bézier control count does not match the timeline.");
  return frames;
}

function readSlotTimelines(reader, slots, animation) {
  let total = 0;
  for (let groups = reader.count(2); groups > 0; groups--) {
    const { name } = slots[reader.index(slots, "animation slot")];
    const target = group(animation.slots, name);
    for (let tracks = reader.count(2); tracks > 0; tracks--, total++) {
      const kind = reader.u8();
      if (kind !== 0 && kind !== 1 && kind !== 3) fail(reader, `unsupported slot timeline type ${kind} for ${name}.`);
      const count = reader.count(kind === 0 ? 5 : kind === 1 ? 8 : 11);
      if (kind === 0) {
        setTimeline(reader, target, "attachment", readKeys(reader, count, () => ({ name: reader.ref() })));
      } else if (kind === 1) {
        const readColor = () => ({ color: reader.u32().toString(16).padStart(8, "0") });
        setTimeline(reader, target, "rgba", readKeys(reader, count, readColor, 4));
      } else {
        const readColors = () => ({
          light: reader.u32().toString(16).padStart(8, "0"),
          dark: Array.from({ length: 3 }, () => reader.u8().toString(16).padStart(2, "0")).join(""),
        });
        setTimeline(reader, target, "rgba2", readKeys(reader, count, readColors, 7));
      }
    }
  }
  return total;
}

function readIKTimelines(reader, constraints, animation) {
  const total = reader.count(2);
  if (!total) return total;
  animation.ik = Object.create(null);
  for (let track = 0; track < total; track++) {
    const { name } = constraints[reader.index(constraints, "animation IK constraint")];
    const count = reader.count(5);
    const controlCount = bezierCount(reader, count, 2);
    const frames = [];
    let used = 0;
    for (let i = 0; i < count; i++) {
      const previous = frames.at(-1);
      const flags = reader.u8();
      const time = frameTime(reader, previous?.time);
      const mix = !(flags & 1) ? 0 : (flags & 2) ? reader.f32() : 1;
      const softness = flags & 4 ? reader.f32() : 0;
      const frame = { time, mix, softness, bendPositive: Boolean(flags & 8), compress: Boolean(flags & 16),
        stretch: Boolean(flags & 32) };
      // This key packs the outgoing curve of the preceding key into its flags.
      if (previous) used += readCurve(reader, previous, flags & 64 ? 1 : flags & 128 ? 2 : 0, 2);
      frames.push(frame);
    }
    if (used !== controlCount) fail(reader, "Bézier control count does not match the timeline.");
    setTimeline(reader, animation.ik, name, frames);
  }
  return total;
}

function readTransformTimelines(reader, transforms, animation) {
  const total = reader.count(2);
  if (!total) return total;
  animation.transform = Object.create(null);
  for (let i = 0; i < total; i++) {
    const { name } = transforms[reader.index(transforms, "animation transform constraint")];
    const count = reader.count(4 * (transformChannels.length + 1));
    const frames = readKeys(reader, count,
      () => Object.fromEntries(transformChannels.map(field => [field, reader.f32()])), transformChannels.length);
    setTimeline(reader, animation.transform, name, frames);
  }
  return total;
}

function readPathTimelines(reader, paths, animation) {
  let total = 0;
  for (let groups = reader.count(2); groups > 0; groups--) {
    const { name } = paths[reader.index(paths, "animation path constraint")];
    const target = group(animation.path ??= Object.create(null), name);
    for (let tracks = reader.count(3); tracks > 0; tracks--, total++) {
      const kind = reader.u8();
      const timeline = pathChannels[kind];
      if (!timeline) fail(reader, `unsupported path timeline type ${kind} for ${name}.`);
      const [key, fields] = timeline;
      const count = reader.count(4 * (fields.length + 1));
      const frames = readKeys(reader, count, () => Object.fromEntries(fields.map(field => [field, reader.f32()])), fields.length);
      setTimeline(reader, target, key, frames);
    }
  }
  return total;
}

function readBoneTimelines(reader, bones, animation) {
  let total = 0;
  for (let groups = reader.count(2); groups > 0; groups--) {
    const { name } = bones[reader.index(bones, "animation bone")];
    const target = group(animation.bones, name);
    for (let tracks = reader.count(2); tracks > 0; tracks--, total++) {
      const kind = reader.u8();
      const track = boneChannels.get(kind);
      if (!track) fail(reader, `unsupported bone timeline type ${kind} for ${name}.`);
      const [key, fields] = track;
      const count = reader.count(4 * (fields.length + 1));
      const frames = readKeys(reader, count, () => Object.fromEntries(fields.map(field => [field, reader.f32()])), fields.length);
      setTimeline(reader, target, key, frames);
    }
  }
  return total;
}

function readAttachmentTimelines(reader, { skins, slots }, animation) {
  let total = 0;
  for (let groups = reader.count(2); groups > 0; groups--) {
    const skin = skins[reader.index(skins, "animation skin")];
    for (let slotGroups = reader.count(2); slotGroups > 0; slotGroups--) {
      const { name: slot } = slots[reader.index(slots, "animation attachment slot")];
      for (let tracks = reader.count(3); tracks > 0; tracks--, total++) {
        const name = reader.ref();
        if (!name || !Object.hasOwn(skin.attachments?.[slot] ?? {}, name)) fail(reader, `unknown attachment ${name} of ${slot}.`);
        const kind = reader.u8();
        if (kind !== 0) fail(reader, `unsupported attachment timeline type ${kind} for ${slot}/${name}.`);
        const count = reader.count(5);
        const readOffsets = () => {
          const count = reader.count(4);
          if (!count) return {};
          const offset = reader.varuint();
          return { offset, vertices: Array.from({ length: count }, () => reader.f32()) };
        };
        const target = group(group(group(animation.attachments, skin.name), slot), name);
        setTimeline(reader, target, "deform", readKeys(reader, count, readOffsets, 1, true));
      }
    }
  }
  return total;
}

function readDrawOrder(reader, slots) {
  const frames = [];
  for (let left = reader.count(5); left > 0; left--) {
    const time = frameTime(reader, frames.at(-1)?.time);
    const offsets = [];
    const targets = new Set();
    let previous = -1;
    const count = reader.count(2);
    if (count > slots.length) fail(reader, "too many draw order offsets.");
    for (let index = 0; index < count; index++) {
      const slot = reader.index(slots, "draw order slot");
      // Draw-order deltas use a positive-optimized varint containing a signed int32.
      const offset = reader.varuint() | 0;
      const target = slot + offset;
      if (slot <= previous || target < 0 || target >= slots.length || targets.has(target)) {
        fail(reader, "invalid draw order offsets.");
      }
      targets.add(target);
      previous = slot;
      offsets.push({ slot: slots[slot].name, offset });
    }
    frames.push({ time, offsets });
  }
  return frames;
}

function readEvents(reader, { events, eventNames = Object.keys(events) }) {
  const frames = [];
  for (let left = reader.count(11); left > 0; left--) {
    const time = frameTime(reader, frames.at(-1)?.time);
    const name = eventNames[reader.index(eventNames, "animation event")];
    const event = { time, name, int: reader.varint(), float: reader.f32(), string: reader.string() ?? events[name].string ?? "" };
    if (events[name].audio) {
      event.volume = reader.f32();
      event.balance = reader.f32();
    }
    frames.push(event);
  }
  return frames;
}

function readAnimation(reader, context) {
  const expected = reader.varuint();
  const animation = { slots: Object.create(null), bones: Object.create(null), attachments: Object.create(null) };
  let total = readSlotTimelines(reader, context.slots, animation);
  total += readBoneTimelines(reader, context.bones, animation);
  total += readIKTimelines(reader, context.ik ?? [], animation);
  total += readTransformTimelines(reader, context.transform ?? [], animation);
  total += readPathTimelines(reader, context.path ?? [], animation);
  if (reader.varuint()) fail(reader, "unsupported physics constraint timeline.");
  total += readAttachmentTimelines(reader, context, animation);
  const drawOrder = readDrawOrder(reader, context.slots);
  const events = readEvents(reader, context);
  if (drawOrder.length) animation.drawOrder = drawOrder;
  if (events.length) animation.events = events;
  total += Number(drawOrder.length > 0) + Number(events.length > 0);
  if (expected !== total) fail(reader, `timeline count ${expected} does not match ${total} decoded timelines.`);
  return animation;
}

export function readSpineBinaryAnimations(reader, context) {
  const animations = Object.create(null);
  for (let left = reader.count(2); left > 0; left--) {
    const name = reader.string();
    if (!name || Object.hasOwn(animations, name)) fail(reader, `invalid animation name ${name}.`);
    try {
      animations[name] = readAnimation(reader, context);
    } catch (error) {
      throw new Error(`Spine animation ${name}: ${error.message}`, { cause: error });
    }
  }
  return animations;
}
