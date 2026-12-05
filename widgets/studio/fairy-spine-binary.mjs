const utf8 = new TextDecoder("utf-8", { fatal: true });
const supportedVersion = "4.2.22";
const inheritance = ["normal", "onlyTranslation", "noRotationOrReflection", "noScale", "noScaleOrReflection"];
const blends = ["normal", "additive", "multiply", "screen"];
const attachmentTypes = ["region", "bounding box", "mesh", "linked mesh", "path", "point", "clipping"];
const pathPositions = ["fixed", "percent"];
const pathSpacings = ["length", "fixed", "percent", "proportional"];
const pathRotations = ["tangent", "chain", "chainScale"];

export class SpineBinaryReader {
  constructor(source) {
    if (source instanceof ArrayBuffer) source = new Uint8Array(source);
    if (!ArrayBuffer.isView(source)) throw new Error("Spine binary bytes are required.");
    this.bytes = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    this.view = new DataView(source.buffer, source.byteOffset, source.byteLength);
    this.offset = 0;
    this.strings = [];
  }

  get remaining() { return this.bytes.length - this.offset; }

  fail(message) {
    throw new Error(`${message} (Spine byte ${this.offset}).`);
  }

  skip(length) {
    if (!Number.isSafeInteger(length) || length < 0 || length > this.remaining) this.fail("Truncated Spine binary");
    const start = this.offset;
    this.offset += length;
    return start;
  }

  u8() { return this.view.getUint8(this.skip(1)); }
  u32() { return this.view.getUint32(this.skip(4)); }
  f32() {
    const value = this.view.getFloat32(this.skip(4));
    if (!Number.isFinite(value)) this.fail("Invalid Spine number");
    return value;
  }

  bool() {
    const value = this.u8();
    if (value > 1) this.fail("Invalid Spine boolean");
    return value === 1;
  }

  varuint() {
    let value = 0;
    for (let place = 0; place <= 28; place += 7) {
      const byte = this.u8();
      if (place === 28 && byte > 15) this.fail("Invalid Spine variable integer");
      value += (byte & 127) * 2 ** place;
      if (!(byte & 128)) return value;
    }
    this.fail("Invalid Spine variable integer");
  }

  varint() {
    const value = this.varuint();
    return value % 2 ? -Math.floor(value / 2) - 1 : value / 2;
  }

  count(minimumBytes = 1) {
    const count = this.varuint();
    if (!Number.isSafeInteger(minimumBytes) || minimumBytes < 1 || count > Math.floor(this.remaining / minimumBytes)) {
      this.fail("Invalid Spine record count");
    }
    return count;
  }

  string() {
    const length = this.varuint();
    if (length < 2) return length === 0 ? null : "";
    const start = this.skip(length - 1);
    try { return utf8.decode(this.bytes.subarray(start, this.offset)); }
    catch { this.fail("Invalid Spine UTF-8 string"); }
  }

  ref() {
    const index = this.varuint();
    if (index > this.strings.length) this.fail("Unknown Spine string reference");
    return index === 0 ? null : this.strings[index - 1];
  }

  name(value, description) {
    if (!value) this.fail(`Missing Spine ${description} name`);
    return value;
  }

  index(items, description) {
    const index = this.varuint();
    if (index >= items.length) this.fail(`Unknown Spine ${description} index`);
    return index;
  }
}

const rgba = value => value.toString(16).padStart(8, "0");
const rgb = value => (value & 0xffffff).toString(16).padStart(6, "0");

function named(items, reader, description) {
  const names = new Set();
  for (const { name } of items) {
    if (names.has(name)) reader.fail(`Duplicate Spine ${description}: ${name}`);
    names.add(name);
  }
  return items;
}

function readBones(reader, nonessential) {
  const bones = [];
  const count = reader.count(35);
  for (let index = 0; index < count; index++) {
    const name = reader.name(reader.string(), "bone");
    const parent = index === 0 ? undefined : bones[reader.index(bones, "parent bone")].name;
    const rotation = reader.f32(), x = reader.f32(), y = reader.f32();
    const scaleX = reader.f32(), scaleY = reader.f32(), shearX = reader.f32(), shearY = reader.f32();
    const length = reader.f32();
    const inherit = inheritance[reader.index(inheritance, "bone inheritance")];
    const skin = reader.bool();
    if (nonessential) {
      reader.u32(); // Bone color and icon are editor metadata.
      reader.string();
      reader.bool(); // Editor-only visibility flag.
    }
    bones.push({ name, ...(parent !== undefined && { parent }), rotation, x, y, scaleX, scaleY, shearX, shearY, length, inherit,
      ...(skin && { skin }) });
  }
  return named(bones, reader, "bone");
}

function readSlots(reader, bones, nonessential) {
  const slots = Array.from({ length: reader.count(12) }, () => {
    const name = reader.name(reader.string(), "slot");
    const bone = bones[reader.index(bones, "slot bone")].name;
    const color = rgba(reader.u32());
    const dark = reader.u32();
    const attachment = reader.ref();
    const blend = blends[reader.index(blends, "slot blend mode")];
    if (nonessential) reader.bool(); // Editor-only visibility flag.
    return { name, bone, color, ...(dark !== 0xffffffff && { dark: rgb(dark) }), ...(attachment !== null && { attachment }), blend };
  });
  return named(slots, reader, "slot");
}

function readConstraintBones(reader, bones) {
  const constrained = Array.from({ length: reader.count() }, () => bones[reader.index(bones, "constrained bone")].name);
  if (!constrained.length || new Set(constrained).size !== constrained.length) reader.fail("Invalid Spine constraint bones");
  return constrained;
}

function readIK(reader, bones) {
  const constraints = Array.from({ length: reader.count(6) }, () => {
    const name = reader.name(reader.string(), "IK constraint");
    const order = reader.varuint();
    const constrained = readConstraintBones(reader, bones);
    if (constrained.length > 2) reader.fail("Too many Spine IK constraint bones");
    const target = bones[reader.index(bones, "IK target")].name;
    const flags = reader.u8();
    // Authored zero mixes can set the explicit-value bit without an enabled mix.
    const mix = flags & 32 ? flags & 64 ? reader.f32() : 1 : 0;
    return {
      name, order, bones: constrained, target, ...(flags & 1 && { skin: true }),
      bendPositive: Boolean(flags & 2), compress: Boolean(flags & 4), stretch: Boolean(flags & 8),
      uniform: Boolean(flags & 16), mix,
      softness: flags & 128 ? reader.f32() : 0,
    };
  });
  return named(constraints, reader, "IK constraint");
}

function readTransforms(reader, bones) {
  const transforms = Array.from({ length: reader.count(8) }, () => {
    const name = reader.name(reader.string(), "transform constraint");
    const order = reader.varuint();
    const constrained = readConstraintBones(reader, bones);
    const target = bones[reader.index(bones, "transform target")].name;
    const offsets = reader.u8();
    const fields = ["rotation", "x", "y", "scaleX", "scaleY"];
    const data = { name, order, bones: constrained, target, local: Boolean(offsets & 2), relative: Boolean(offsets & 4),
      ...(offsets & 1 && { skin: true }) };
    if (data.local) reader.fail(`Unsupported Spine local transform constraint: ${name}`);
    for (const [index, field] of fields.entries()) data[field] = offsets & (8 << index) ? reader.f32() : 0;
    const mixes = reader.u8();
    if (mixes & 128) reader.fail("Unsupported Spine transform constraint flags");
    data.shearY = mixes & 1 ? reader.f32() : 0;
    for (const [index, field] of ["mixRotate", "mixX", "mixY", "mixScaleX", "mixScaleY", "mixShearY"].entries()) {
      data[field] = mixes & (2 << index) ? reader.f32() : 0;
    }
    return data;
  });
  return named(transforms, reader, "transform constraint");
}

function readPaths(reader, bones, slots) {
  const paths = Array.from({ length: reader.count(27) }, () => {
    const name = reader.name(reader.string(), "path constraint");
    const order = reader.varuint();
    const skin = reader.bool();
    const constrained = readConstraintBones(reader, bones);
    const target = slots[reader.index(slots, "path target")].name;
    const flags = reader.u8();
    const positionMode = pathPositions[flags & 1], spacingMode = pathSpacings[(flags >> 1) & 3];
    const rotateMode = pathRotations[(flags >> 3) & 3];
    if (!rotateMode || flags & 96) reader.fail("Unsupported Spine path constraint flags");
    return {
      name, order, ...(skin && { skin }), bones: constrained, target, positionMode, spacingMode, rotateMode,
      rotation: flags & 128 ? reader.f32() : 0, position: reader.f32(), spacing: reader.f32(),
      mixRotate: reader.f32(), mixX: reader.f32(), mixY: reader.f32(),
    };
  });
  return named(paths, reader, "path constraint");
}

function readVertices(reader, weighted, bones) {
  const vertexCount = reader.count(weighted ? 14 : 8);
  const vertices = [];
  for (let i = 0; i < vertexCount; i++) {
    if (!weighted) {
      vertices.push(reader.f32(), reader.f32());
      continue;
    }
    const influences = reader.count(13);
    if (!influences) reader.fail("Missing Spine mesh bone influences");
    vertices.push(influences);
    for (let j = 0; j < influences; j++) {
      vertices.push(reader.index(bones, "mesh bone"), reader.f32(), reader.f32(), reader.f32());
    }
  }
  return { vertexCount, vertices };
}

function readMesh(reader, weighted, bones, nonessential) {
  const hull = reader.varuint();
  const { vertexCount, vertices } = readVertices(reader, weighted, bones);
  if (vertexCount < 3 || hull > vertexCount) reader.fail("Invalid Spine mesh vertex count");
  const uvs = Array.from({ length: vertexCount * 2 }, () => reader.f32());
  // A triangulated mesh has 2V − H − 2 faces for V vertices and H hull vertices.
  const triangleCount = (2 * vertexCount - hull - 2) * 3;
  if (triangleCount > reader.remaining) reader.fail("Truncated Spine mesh triangles");
  const triangles = Array.from({ length: triangleCount }, () => {
    const index = reader.varuint();
    if (index >= vertexCount) reader.fail("Unknown Spine mesh vertex index");
    return index;
  });
  if (!nonessential) return { hull, vertices, uvs, triangles };
  const edgeCount = reader.count();
  for (let i = 0; i < edgeCount; i++) reader.varuint();
  return { hull, vertices, uvs, triangles, width: reader.f32(), height: reader.f32() };
}

function readAttachment(reader, placeholder, slots, bones, nonessential, linked) {
  const flags = reader.u8();
  const type = flags & 7;
  const name = flags & 8 ? reader.name(reader.ref(), "attachment") : placeholder;
  if (type === 1) {
    if (flags & 240) reader.fail("Unsupported Spine weighted bounding box");
    const vertexCount = reader.count(8);
    const vertices = Array.from({ length: vertexCount * 2 }, () => reader.f32());
    if (nonessential) reader.u32();
    return { type: "boundingbox", name, vertexCount, vertices };
  }
  if (type === 4) {
    if (flags & 128) reader.fail("Unsupported Spine path attachment flags");
    const { vertexCount, vertices } = readVertices(reader, Boolean(flags & 64), bones);
    if (!vertexCount || vertexCount % 3) reader.fail("Invalid Spine path vertex count");
    const lengths = Array.from({ length: vertexCount / 3 }, () => reader.f32());
    if (nonessential) reader.u32(); // Editor path color.
    return { type: "path", name, vertexCount, vertices, lengths, closed: Boolean(flags & 16), constantSpeed: Boolean(flags & 32) };
  }
  if (type === 6) {
    if (flags & 224) reader.fail("Unsupported Spine clipping attachment flags");
    const end = slots[reader.index(slots, "clipping end slot")].name;
    const { vertexCount, vertices } = readVertices(reader, Boolean(flags & 16), bones);
    if (vertexCount < 3) reader.fail("Invalid Spine clipping vertex count");
    const color = nonessential ? rgba(reader.u32()) : undefined;
    return { type: "clipping", name, end, vertexCount, vertices, ...(color !== undefined && { color }) };
  }
  if (type !== 0 && type !== 2 && type !== 3) reader.fail(`Unsupported Spine attachment: ${attachmentTypes[type] ?? type}`);
  const path = flags & 16 ? reader.ref() : null;
  const color = flags & 32 ? rgba(reader.u32()) : "ffffffff";
  if (flags & 64) reader.fail("Unsupported Spine attachment sequence");
  const common = { name, ...(path !== null && { path }), color };
  if (type === 2) return { type: "mesh", ...common, ...readMesh(reader, (flags & 128) !== 0, bones, nonessential) };
  if (type === 3) {
    const skinIndex = reader.varuint();
    const parent = reader.name(reader.ref(), "linked mesh parent");
    const mesh = { type: "linkedmesh", ...common, parent, deform: (flags & 128) !== 0 };
    if (nonessential) Object.assign(mesh, { width: reader.f32(), height: reader.f32() });
    linked.push({ mesh, skinIndex });
    return mesh;
  }
  const rotation = flags & 128 ? reader.f32() : 0;
  const x = reader.f32(), y = reader.f32(), scaleX = reader.f32(), scaleY = reader.f32();
  return { type: "region", ...common, rotation, x, y, scaleX, scaleY, width: reader.f32(), height: reader.f32() };
}

function readSkinSlots(reader, slots, bones, nonessential, slotCount, linked) {
  const attachments = Object.create(null);
  for (let i = 0; i < slotCount; i++) {
    const slot = slots[reader.index(slots, "skin slot")].name;
    if (Object.hasOwn(attachments, slot)) reader.fail(`Duplicate Spine skin slot: ${slot}`);
    const contents = Object.create(null);
    const size = reader.count(2);
    for (let j = 0; j < size; j++) {
      const name = reader.name(reader.ref(), "skin attachment");
      if (Object.hasOwn(contents, name)) reader.fail(`Duplicate Spine skin attachment: ${name}`);
      contents[name] = readAttachment(reader, name, slots, bones, nonessential, linked);
    }
    attachments[slot] = contents;
  }
  return attachments;
}

function readHeader(reader) {
  const hashLow = reader.u32(), hashHigh = reader.u32();
  const version = reader.string();
  if (version !== supportedVersion) reader.fail(`Unsupported Spine binary version: ${version ?? "missing"}`);
  return {
    spine: version,
    hash: hashHigh.toString(16).padStart(8, "0") + hashLow.toString(16).padStart(8, "0"),
    x: reader.f32(), y: reader.f32(), width: reader.f32(), height: reader.f32(),
  };
}

export function readSpineBinaryBounds(bytes) {
  const { spine, x, y, width, height } = readHeader(new SpineBinaryReader(bytes));
  return { spine, x, y, width, height };
}

export function readSpineBinarySetup(bytes) {
  const reader = new SpineBinaryReader(bytes);
  const skeleton = readHeader(reader);
  const version = skeleton.spine;
  skeleton.referenceScale = reader.f32();
  const nonessential = reader.bool();
  if (nonessential) Object.assign(skeleton, { fps: reader.f32(), images: reader.string(), audio: reader.string() });
  reader.strings = Array.from({ length: reader.count() }, () => reader.name(reader.string(), "table string"));
  const bones = readBones(reader, nonessential);
  const slots = readSlots(reader, bones, nonessential);
  const ik = readIK(reader, bones);
  const transform = readTransforms(reader, bones);
  const path = readPaths(reader, bones, slots);
  if (reader.varuint()) reader.fail("Unsupported Spine physics constraints");
  const skins = [], linked = [];
  const defaultSlots = reader.count(2);
  if (defaultSlots) skins.push({ name: "default", attachments: readSkinSlots(reader, slots, bones, nonessential, defaultSlots, linked) });
  const additional = reader.count();
  for (let i = 0; i < additional; i++) {
    const name = reader.name(reader.string(), "skin");
    if (nonessential) reader.u32(); // Editor skin color.
    const skin = { name };
    for (const [key, items] of [["bones", bones], ["ik", ik], ["transform", transform], ["path", path]]) {
      const references = Array.from({ length: reader.count() }, () => ({ name: items[reader.index(items, `skin ${key}`)].name }));
      if (references.length) skin[key] = named(references, reader, `skin ${key}`).map(item => item.name);
    }
    if (reader.varuint()) reader.fail("Unsupported Spine skin physics activation");
    skins.push({ ...skin, attachments: readSkinSlots(reader, slots, bones, nonessential, reader.count(2), linked) });
  }
  named(skins, reader, "skin");
  for (const { mesh, skinIndex } of linked) {
    if (!skins[skinIndex]) reader.fail("Unknown Spine linked mesh skin");
    mesh.skin = skins[skinIndex].name;
  }
  const events = Object.create(null);
  const eventNames = [];
  const eventCount = reader.count(8);
  for (let i = 0; i < eventCount; i++) {
    const name = reader.name(reader.string(), "event");
    if (Object.hasOwn(events, name)) reader.fail(`Duplicate Spine event: ${name}`);
    const values = { int: reader.varint(), float: reader.f32(), string: reader.string(), audio: reader.string() };
    if (values.audio !== null) Object.assign(values, { volume: reader.f32(), balance: reader.f32() });
    events[name] = values;
    eventNames.push(name);
  }
  const source = { skeleton, bones, slots, skins, events, ...(ik.length && { ik }), ...(transform.length && { transform }),
    ...(path.length && { path }) };
  const context = { version, nonessential, bones, slots, skins, events, eventNames, ik, transform, path, physics: [] };
  return { reader, context, source };
}

export function decodeSpineBinary(bytes, readAnimations) {
  const { reader, context, source } = readSpineBinarySetup(bytes);
  if (typeof readAnimations !== "function") reader.fail("Spine binary animation reader is unavailable");
  const animations = readAnimations(reader, context);
  if (reader.remaining) reader.fail("Unexpected bytes after Spine animations");
  return { ...source, animations };
}
