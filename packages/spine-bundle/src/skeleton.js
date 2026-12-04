"use strict";

const SUPPORTED_SERIES = new Set(["3.6", "3.7", "3.8", "4.0", "4.1", "4.2", "4.3"]);
const VERSION_PATTERN = /^(\d+)\.(\d+)(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?$/;
const utf8Decoder = new TextDecoder("utf-8", { fatal: false });

function toUniqueNames(values) {
  return Array.from(
    new Set(
      values
        .map((value) => String(value || "").trim())
        .filter(Boolean),
    ),
  );
}

function extractNamedKeys(collection) {
  if (Array.isArray(collection)) {
    return toUniqueNames(collection.map((entry) => entry && entry.name));
  }
  if (collection && typeof collection === "object") {
    return toUniqueNames(Object.keys(collection));
  }
  return [];
}

function resolveSeries(versionLabel) {
  const match = String(versionLabel || "").trim().match(/^(\d+)\.(\d+)/);
  if (!match) {
    return null;
  }
  return `${match[1]}.${match[2]}`;
}

function isSupportedSeries(series) {
  return Boolean(series && SUPPORTED_SERIES.has(series));
}

function parseBounds(skeletonSection) {
  if (!skeletonSection || typeof skeletonSection !== "object") {
    return null;
  }
  const { x, y, width, height } = skeletonSection;
  const hasFiniteBounds = [width, height].every(
    (value) => typeof value === "number" && Number.isFinite(value),
  );
  if (!hasFiniteBounds || width <= 0 || height <= 0) {
    return null;
  }
  return {
    x: typeof x === "number" && Number.isFinite(x) ? x : -width / 2,
    y: typeof y === "number" && Number.isFinite(y) ? y : -height / 2,
    width,
    height,
  };
}

/**
 * Parse a Spine skeleton JSON string (supporting both 3.x and 4.x schemas).
 */
function parseSkeletonJson(text) {
  const cleanText = String(text ?? "").replace(/^\uFEFF/, "");
  const parsed = JSON.parse(cleanText);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Spine skeleton JSON root must be an object.");
  }

  const rawSpine = parsed.skeleton && typeof parsed.skeleton.spine === "string"
    ? parsed.skeleton.spine.trim()
    : "";
  const spineVersion = rawSpine || null;
  const series = resolveSeries(spineVersion);

  const rawHash = parsed.skeleton && typeof parsed.skeleton.hash === "string"
    ? parsed.skeleton.hash.trim()
    : "";

  const result = {
    spineVersion,
    series,
  };

  if (rawHash) {
    result.hash = rawHash;
  }

  result.bounds = parseBounds(parsed.skeleton);
  result.bones = Array.isArray(parsed.bones) ? parsed.bones.length : 0;
  result.slots = Array.isArray(parsed.slots) ? parsed.slots.length : 0;
  result.skins = extractNamedKeys(parsed.skins);
  result.animations = extractNamedKeys(parsed.animations);
  result.events = extractNamedKeys(parsed.events);

  return result;
}

function addAttachmentHint(target, value) {
  if (typeof value !== "string") {
    return;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return;
  }
  target.add(trimmed);
  const baseName = trimmed.split("/").pop();
  if (baseName) {
    target.add(baseName);
  }
}

function collectAttachmentRegionHints(skeletonText) {
  try {
    const cleanText = String(skeletonText ?? "").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(cleanText);
    const hints = new Set();

    const collectSlotAttachmentMap = (slotMap) => {
      if (!slotMap || typeof slotMap !== "object") {
        return;
      }
      for (const [attachmentName, attachmentValue] of Object.entries(slotMap)) {
        addAttachmentHint(hints, attachmentName);
        if (attachmentValue && typeof attachmentValue === "object") {
          addAttachmentHint(hints, attachmentValue.name);
          addAttachmentHint(hints, attachmentValue.path);
        }
      }
    };

    const collectSkinObject = (skinObject) => {
      if (!skinObject || typeof skinObject !== "object") {
        return;
      }
      if (skinObject.attachments && typeof skinObject.attachments === "object") {
        for (const slotMap of Object.values(skinObject.attachments)) {
          collectSlotAttachmentMap(slotMap);
        }
        return;
      }
      for (const slotMap of Object.values(skinObject)) {
        collectSlotAttachmentMap(slotMap);
      }
    };

    const skins = parsed && parsed.skins;
    if (Array.isArray(skins)) {
      for (const skin of skins) {
        collectSkinObject(skin);
      }
    } else if (skins && typeof skins === "object") {
      for (const skin of Object.values(skins)) {
        collectSkinObject(skin);
      }
    }

    return Array.from(hints);
  } catch {
    return [];
  }
}

function readVarInt(bytes, startOffset) {
  let offset = startOffset;
  let result = 0;
  for (let shift = 0; shift <= 28; shift += 7) {
    if (offset >= bytes.length) {
      return null;
    }
    const byte = bytes[offset++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, nextOffset: offset };
    }
  }
  return null;
}

function readSpineString(bytes, startOffset) {
  const countInfo = readVarInt(bytes, startOffset);
  if (!countInfo) {
    return null;
  }
  const byteCount = countInfo.value;
  if (byteCount === 0) {
    return { value: null, nextOffset: countInfo.nextOffset };
  }
  if (byteCount === 1) {
    return { value: "", nextOffset: countInfo.nextOffset };
  }
  const len = byteCount - 1;
  if (len > 256 || countInfo.nextOffset + len > bytes.length) {
    return null;
  }
  const slice = bytes.subarray(countInfo.nextOffset, countInfo.nextOffset + len);
  return {
    value: utf8Decoder.decode(slice),
    nextOffset: countInfo.nextOffset + len,
  };
}

function matchVersionString(candidate) {
  if (typeof candidate !== "string") {
    return null;
  }
  const trimmed = candidate.trim();
  const match = trimmed.match(VERSION_PATTERN);
  if (!match) {
    return null;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (major < 1 || major > 9 || minor > 99) {
    return null;
  }
  return {
    spineVersion: trimmed,
    series: `${match[1]}.${match[2]}`,
    major,
  };
}

function toUint8Array(data) {
  if (data instanceof Uint8Array) {
    return data;
  }
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data === "string") {
    return new TextEncoder().encode(data);
  }
  return null;
}

/**
 * Best-effort binary .skel header version inspection. Never throws.
 * Supports 4.x (8-byte hash + varint-prefixed version string) and 3.x
 * (varint-prefixed hash string + varint-prefixed version string) layouts.
 */
function parseBinarySkeletonHeader(data) {
  try {
    const bytes = toUint8Array(data);
    if (!bytes || bytes.length < 3) {
      return { spineVersion: null, series: null };
    }

    let fourXCandidate = null;
    if (bytes.length >= 10) {
      const versionAt8 = readSpineString(bytes, 8);
      if (versionAt8) {
        fourXCandidate = matchVersionString(versionAt8.value);
        if (fourXCandidate && fourXCandidate.major >= 4) {
          return {
            spineVersion: fourXCandidate.spineVersion,
            series: fourXCandidate.series,
          };
        }
      }
    }

    const hashHeader = readSpineString(bytes, 0);
    if (hashHeader && hashHeader.nextOffset < bytes.length) {
      const hasControlChars = typeof hashHeader.value === "string" && /[\x00-\x1f]/.test(hashHeader.value);
      if (!hasControlChars) {
        const versionAfterHash = readSpineString(bytes, hashHeader.nextOffset);
        if (versionAfterHash) {
          const threeXMatch = matchVersionString(versionAfterHash.value);
          if (threeXMatch) {
            return {
              spineVersion: threeXMatch.spineVersion,
              series: threeXMatch.series,
            };
          }
        }
      }
    }

    if (fourXCandidate) {
      return {
        spineVersion: fourXCandidate.spineVersion,
        series: fourXCandidate.series,
      };
    }

    return { spineVersion: null, series: null };
  } catch {
    return { spineVersion: null, series: null };
  }
}

module.exports = {
  SUPPORTED_SERIES,
  resolveSeries,
  isSupportedSeries,
  parseSkeletonJson,
  collectAttachmentRegionHints,
  parseBinarySkeletonHeader,
};
