import { t } from "./fairy-i18n.mjs";

const maxBytes = 16 * 1024 * 1024;
const maxEntries = 2048;
const maxTexturePixels = 8 * 1024 * 1024;
const fileMark = [0, 5, 121, 121, 116, 111, 117];
const pngMagic = [137, 80, 78, 71, 13, 10, 26, 10];
const jpegFrames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function pngDimensions(bytes, view) {
  if (bytes.length < 45 || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return null;
  let imageData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const kind = view.getUint32(offset + 4);
    const end = offset + 12 + length;
    if (end > bytes.length) return null;
    if (kind === 0x49444154) imageData ||= length > 0;
    if (kind === 0x49454e44) {
      return length === 0 && end === bytes.length && imageData
        ? [view.getUint32(16), view.getUint32(20)] : null;
    }
    offset = end;
  }
  return null;
}

function jpegDimensions(bytes, view) {
  if (bytes.length < 12 || view.getUint16(bytes.length - 2) !== 0xffd9) return null;
  let size = null;
  for (let offset = 2; offset + 4 <= bytes.length;) {
    if (bytes[offset++] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset++;
    const kind = bytes[offset++];
    if (offset + 2 > bytes.length) return null;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length - 2) return null;
    if (jpegFrames.has(kind)) {
      if (length < 8) return null;
      size = [view.getUint16(offset + 5), view.getUint16(offset + 3)];
    }
    if (kind === 0xda) return size;
    offset += length;
  }
  return null;
}

function texture(bytes) {
  if (bytes.length === 0) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const png = pngMagic.every((value, index) => bytes[index] === value);
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const size = png ? pngDimensions(bytes, view) : jpeg ? jpegDimensions(bytes, view) : null;
  if (!size || !size.every((value) => value > 0 && value <= 8192) || size[0] * size[1] > maxTexturePixels) {
    throw new Error(t("Geçersiz veya desteklenmeyen JTA dokusu.", "Invalid or unsupported JTA texture."));
  }
  return { bytes, mediaType: png ? "image/png" : "image/jpeg" };
}

// JTA puts explicit bounds after the textures in v101 and in the header in v102.
// Format reference: https://github.com/OpenFairyGUI/OpenFairyGUI/blob/main/packages/core/src/utils/jta-parser.ts
export function decodeJta(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > maxBytes || !fileMark.every((value, index) => bytes[index] === value)) {
    throw new Error(t("Geçersiz JTA tanımı veya dosya boyutu.", "Invalid JTA header or file size."));
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = fileMark.length;
  function reserve(length) {
    const start = offset;
    if (length < 0 || length > bytes.length - offset) throw new Error(t("Eksik veya geçersiz JTA verisi.", "Incomplete or invalid JTA data."));
    offset += length;
    return start;
  }
  const nextShort = () => view.getInt16(reserve(2));
  const nextInt = () => view.getInt32(reserve(4));
  const nextByte = () => bytes[reserve(1)];
  const readBounds = () => {
    const left = nextShort();
    const top = nextShort();
    const width = view.getUint16(reserve(2));
    const height = view.getUint16(reserve(2));
    return { left, top, width, height };
  };
  const version = nextInt();
  if (version < 100 || version > 102) throw new Error(t("Desteklenmeyen JTA sürümü.", "Unsupported JTA version."));
  const fps = view.getInt8(reserve(1)) || 24;
  if (fps < 0) throw new Error(t("Geçersiz JTA kare hızı.", "Invalid JTA frame rate."));
  reserve(3);
  let bounds = version === 102 ? readBounds() : null;
  const step = 1000 / fps;
  const interval = Math.trunc(step * (nextByte() || 1));
  const repeatDelay = Math.trunc(step * nextByte());
  const swing = nextByte() === 1;
  const frameCount = nextShort();
  if (frameCount < 0 || frameCount > maxEntries || frameCount * 12 + 2 > bytes.length - offset) {
    throw new Error(t("Geçersiz JTA kare tablosu.", "Invalid JTA frame table."));
  }
  const frames = [];
  for (let index = 0; index < frameCount; index++) {
    const delay = nextShort();
    const x = nextShort();
    const y = nextShort();
    const width = nextShort();
    const height = nextShort();
    const textureIndex = nextShort();
    if (delay < 0 || width < 0 || height < 0 || textureIndex < -1) throw new Error(t("Geçersiz JTA karesi.", "Invalid JTA frame."));
    frames.push({ x, y, width, height, textureIndex, addDelay: Math.trunc(step * delay) });
  }
  const textureCount = nextShort();
  if (textureCount < 0 || textureCount > maxEntries || textureCount * 4 > bytes.length - offset) {
    throw new Error(t("Geçersiz JTA doku tablosu.", "Invalid JTA texture table."));
  }
  const textures = [];
  for (let index = 0; index < textureCount; index++) {
    const length = nextInt();
    const start = reserve(length);
    textures.push(texture(bytes.subarray(start, offset)));
  }
  if (version === 101) bounds = readBounds();
  if (offset !== bytes.length) throw new Error(t("JTA tablosundan sonra beklenmeyen veri var.", "Unexpected data after the JTA table."));
  if (frames.some((frame) => frame.textureIndex !== -1 && !textures[frame.textureIndex])) {
    throw new Error(t("JTA karesi geçerli bir dokuya bağlı değil.", "JTA frame does not reference a valid texture."));
  }
  if (!bounds) {
    let left = 0, top = 0, right = 0, bottom = 0;
    for (const frame of frames) {
      if (!frame.width || !frame.height) continue;
      left = Math.min(left, frame.x);
      top = Math.min(top, frame.y);
      right = Math.max(right, frame.x + frame.width);
      bottom = Math.max(bottom, frame.y + frame.height);
    }
    bounds = { left, top, width: right - left, height: bottom - top };
  }
  return { version, fps, bounds, interval, repeatDelay, swing, frames, textures };
}

export async function readJtaResponse(response) {
  if (!response.ok || !response.body) throw new Error(t("JTA kaynağı okunamadı.", "Could not read the JTA resource."));
  if (Number(response.headers.get("Content-Length")) > maxBytes) {
    await response.body.cancel();
    throw new Error(t("JTA dosyası önizleme sınırını aşıyor.", "The JTA file exceeds the preview limit."));
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(t("JTA dosyası önizleme sınırını aşıyor.", "The JTA file exceeds the preview limit."));
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return decodeJta(bytes);
}

function jtaClock(clip, frame, elapsed = 0, reversed = false, repeated = false) {
  const duration = () => clip.interval + clip.frames[frame].addDelay + (frame === 0 && repeated ? clip.repeatDelay : 0);

  function nextFrame() {
    frame += reversed ? -1 : 1;
    if (reversed && frame <= 0 || frame >= clip.frames.length) {
      frame = reversed || !clip.swing ? 0 : clip.frames.length - 2;
      reversed = clip.swing && !reversed;
      repeated = true;
    }
  }

  function seek(milliseconds) {
    if (clip.frames.length < 2 || !(milliseconds > 0) || !Number.isFinite(milliseconds)) return;
    elapsed = 0;
    let cycleElapsed;
    let folded = false;
    while (true) {
      if (frame === 0 && repeated && !reversed && !folded) {
        // The cycle is stable once frame zero has the repeat delay and is moving forward.
        if (cycleElapsed === undefined) cycleElapsed = 0;
        else {
          milliseconds %= cycleElapsed;
          folded = true;
        }
      }
      const step = duration();
      if (milliseconds < step) break;
      milliseconds -= step;
      if (cycleElapsed !== undefined && !folded) cycleElapsed += step;
      nextFrame();
    }
    elapsed = milliseconds;
  }

  function setFrame(next) {
    if (next === frame) return;
    frame = Math.min(clip.frames.length - 1, Math.max(0, next));
    elapsed = 0;
  }

  function advance(milliseconds) {
    if (clip.frames.length < 2 || !(milliseconds > 0)) return frame;
    elapsed += milliseconds;
    const step = duration();
    if (elapsed < step) return frame;

    // FairyGUI advances one frame per timer callback and caps the time carried forward.
    elapsed = Math.min(elapsed - step, clip.interval);
    nextFrame();
    return frame;
  }

  return { get frame() { return frame; }, advance, seek, setFrame,
    snapshot: () => ({ frame, elapsed, reversed, repeated }),
    copy: () => jtaClock(clip, frame, elapsed, reversed, repeated) };
}

export function createJtaPlayback(clip, startingFrame, seekMilliseconds = 0) {
  const clock = jtaClock(clip, startingFrame);
  clock.seek(seekMilliseconds);
  return clock;
}

export function restoreJtaPlayback(clip, { frame, elapsed, reversed, repeated }, age) {
  const clock = jtaClock(clip, frame, elapsed, reversed, repeated);
  if (age > 0) clock.seek(elapsed + age);
  return clock;
}

export function createJtaTimelinePlayback(clip, startingFrame, steps) {
  const clock = createJtaPlayback(clip, Math.min(clip.frames.length - 1, Math.max(0, startingFrame)));
  let authored = startingFrame;
  for (const { frame, milliseconds, atStart } of steps) {
    const requested = frame ?? (atStart ? undefined : authored);
    // The authoring value is written only when the request differs from AniSprite's displayed frame.
    if (requested !== undefined && requested !== clock.frame) {
      authored = requested;
      clock.setFrame(requested);
    }
    clock.seek(Math.fround(milliseconds));
  }
  return clock;
}

export function applyJtaPlayCommands(clip, previous, source, commands, loader) {
  let clock = previous?.clock ?? createJtaPlayback(clip, Math.min(clip.frames.length - 1, Math.max(0, source.frame)));
  let authoredFrame = previous?.authoredFrame ?? source.frame;
  let playing = previous?.playing ?? source.playing;
  function setVisual(frame) {
    if (clock.frame === frame) return;
    if (clock === previous?.clock) clock = clock.copy();
    clock.setFrame(frame);
  }
  function apply(frame, nextPlaying) {
    if (frame !== undefined && frame !== (loader ? authoredFrame : clock.frame)) {
      authoredFrame = frame;
      setVisual(frame);
    }
    if (nextPlaying !== undefined && nextPlaying !== playing) {
      playing = nextPlaying;
      // An editor MovieClip rewinds to its authored frame on a pause; a Loader pauses in place.
      if (!playing && !loader) setVisual(authoredFrame);
    }
  }
  if (previous) apply(previous.source.frame === source.frame ? undefined : source.frame,
    previous.source.playing === source.playing ? undefined : source.playing);
  for (const command of commands) apply(command.frame, command.playing);
  return { clock, authoredFrame, playing, source };
}
