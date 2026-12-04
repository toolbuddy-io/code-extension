"use strict";

const { createCodedError, normalizeAtlas, normalizeRegion } = require("./model");

const PAGE_HEADER_KEYS = new Set(["size", "format", "filter", "repeat", "pma", "scale"]);

/**
 * Parse comma-separated integers from a property value.
 * @param {string} raw
 * @param {number} expectedCount
 * @param {string} keyName
 * @returns {number[]}
 */
function parseIntList(raw, expectedCount, keyName) {
  const parts = raw.split(",").map((s) => s.trim());
  if (parts.length < expectedCount) {
    throw createCodedError(`Invalid libGDX '${keyName}' value: "${raw}"`, "INVALID_ATLAS");
  }
  const nums = [];
  for (let i = 0; i < expectedCount; i++) {
    const n = Number.parseInt(parts[i], 10);
    if (!Number.isFinite(n)) {
      throw createCodedError(`Non-integer in libGDX '${keyName}' value: "${raw}"`, "INVALID_ATLAS");
    }
    nums.push(n);
  }
  return nums;
}

/**
 * Split a `key: value` line on the first colon. Returns null if no colon exists.
 * @param {string} line
 * @returns {{ key: string, value: string } | null}
 */
function parseKeyValue(line) {
  const idx = line.indexOf(":");
  if (idx === -1) return null;
  const key = line.slice(0, idx).trim();
  const value = line.slice(idx + 1).trim();
  if (!key) return null;
  return { key, value };
}

/**
 * Parse a libGDX / Spine `.atlas` text (3.x and 4.x styles, single or multi-page)
 * into the normalized atlas model.
 * @param {string} text
 * @returns {{ pages: object[] }}
 */
function parseLibgdxAtlas(text) {
  if (typeof text !== "string") {
    throw createCodedError("libGDX atlas input must be a string", "INVALID_ATLAS");
  }

  const lines = text.split(/\r?\n/);
  const blocks = [];
  let current = [];

  for (const line of lines) {
    if (line.trim() === "") {
      if (current.length > 0) {
        blocks.push(current);
        current = [];
      }
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) {
    blocks.push(current);
  }

  if (blocks.length === 0) {
    throw createCodedError("libGDX atlas text is empty", "INVALID_ATLAS");
  }

  const pages = blocks.map(parsePageBlock);
  return { pages };
}

function parsePageBlock(blockLines) {
  const image = blockLines[0].trim();
  if (!image) {
    throw createCodedError("Atlas page is missing image filename", "INVALID_ATLAS");
  }

  let width = 0;
  let height = 0;
  let inHeader = true;
  let currentRegion = null;
  const rawRegions = [];

  for (let i = 1; i < blockLines.length; i++) {
    const line = blockLines[i];
    const isIndented = line.length > 0 && (line[0] === " " || line[0] === "\t");
    const kv = parseKeyValue(line);

    if (inHeader && !isIndented && kv && PAGE_HEADER_KEYS.has(kv.key)) {
      if (kv.key === "size") {
        const [w, h] = parseIntList(kv.value, 2, "size");
        width = w;
        height = h;
      }
      // format, filter, repeat, pma, scale are valid page headers and skipped in the minimal model
      continue;
    }

    inHeader = false;

    if (!isIndented && !kv) {
      // New region name
      if (currentRegion) {
        rawRegions.push(finalizeRegion(currentRegion));
      }
      currentRegion = {
        name: line.trim(),
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        rotation: 0,
        offsetX: 0,
        rawOffsetY: 0,
        hasOffset: false,
        originalWidth: undefined,
        originalHeight: undefined,
        index: undefined
      };
      continue;
    }

    if (!currentRegion) {
      // Unindented key:value before any region that wasn't a recognized page header,
      // or an unexpected property line
      if (kv && PAGE_HEADER_KEYS.has(kv.key)) {
        if (kv.key === "size") {
          const [w, h] = parseIntList(kv.value, 2, "size");
          width = w;
          height = h;
        }
        continue;
      }
      throw createCodedError(`Unexpected property before region name: "${line}"`, "INVALID_ATLAS");
    }

    if (!kv) {
      // Edge case: unindented region immediately after previous region properties
      rawRegions.push(finalizeRegion(currentRegion));
      currentRegion = {
        name: line.trim(),
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        rotation: 0,
        offsetX: 0,
        rawOffsetY: 0,
        hasOffset: false,
        originalWidth: undefined,
        originalHeight: undefined,
        index: undefined
      };
      continue;
    }

    applyRegionProperty(currentRegion, kv.key, kv.value);
  }

  if (currentRegion) {
    rawRegions.push(finalizeRegion(currentRegion));
  }

  return {
    image,
    width,
    height,
    regions: rawRegions
  };
}

function applyRegionProperty(region, key, value) {
  switch (key) {
    case "bounds": {
      const [x, y, w, h] = parseIntList(value, 4, "bounds");
      region.x = x;
      region.y = y;
      region.width = w;
      region.height = h;
      break;
    }
    case "offsets": {
      const [ox, oy, ow, oh] = parseIntList(value, 4, "offsets");
      region.offsetX = ox;
      region.rawOffsetY = oy;
      region.originalWidth = ow;
      region.originalHeight = oh;
      region.hasOffset = true;
      break;
    }
    case "xy": {
      const [x, y] = parseIntList(value, 2, "xy");
      region.x = x;
      region.y = y;
      break;
    }
    case "size": {
      const [w, h] = parseIntList(value, 2, "size");
      region.width = w;
      region.height = h;
      break;
    }
    case "orig": {
      const [ow, oh] = parseIntList(value, 2, "orig");
      region.originalWidth = ow;
      region.originalHeight = oh;
      break;
    }
    case "offset": {
      const [ox, oy] = parseIntList(value, 2, "offset");
      region.offsetX = ox;
      region.rawOffsetY = oy;
      region.hasOffset = true;
      break;
    }
    case "rotate": {
      const lower = value.toLowerCase();
      if (lower === "true") {
        region.rotation = 90;
      } else if (lower === "false") {
        region.rotation = 0;
      } else if (/^-?\d+$/.test(value)) {
        const deg = Number.parseInt(value, 10);
        if (deg === 0 || deg === 90 || deg === 180 || deg === 270) {
          region.rotation = deg;
        } else {
          throw createCodedError(
            `Invalid libGDX 'rotate' angle: "${value}" (expected 0, 90, 180, or 270)`,
            "INVALID_ATLAS"
          );
        }
      } else {
        throw createCodedError(`Invalid libGDX 'rotate' value: "${value}"`, "INVALID_ATLAS");
      }
      break;
    }
    case "index": {
      const idx = Number.parseInt(value, 10);
      if (!Number.isFinite(idx)) {
        throw createCodedError(`Invalid libGDX 'index' value: "${value}"`, "INVALID_ATLAS");
      }
      region.index = idx;
      break;
    }
    default:
      // Ignore optional properties such as split/pad
      break;
  }
}

function finalizeRegion(raw) {
  const originalWidth = raw.originalWidth !== undefined ? raw.originalWidth : raw.width;
  const originalHeight = raw.originalHeight !== undefined ? raw.originalHeight : raw.height;
  // libGDX offsetY is distance from the bottom of the original image;
  // convert to top-down offsetY in the normalized model.
  const offsetY = raw.hasOffset ? originalHeight - raw.height - raw.rawOffsetY : 0;

  return normalizeRegion({
    name: raw.name,
    x: raw.x,
    y: raw.y,
    width: raw.width,
    height: raw.height,
    rotation: raw.rotation,
    offsetX: raw.offsetX,
    offsetY,
    originalWidth,
    originalHeight,
    index: raw.index
  });
}

/**
 * Serialize a normalized atlas model into libGDX / Spine `.atlas` format.
 * @param {object} atlas
 * @param {{ style?: "4.x" | "3.x" }} [options]
 * @returns {string}
 */
function writeLibgdxAtlas(atlas, options = {}) {
  const style = options.style ?? "4.x";
  if (style !== "4.x" && style !== "3.x") {
    throw createCodedError(`Unsupported libGDX style "${style}"; expected "4.x" or "3.x"`, "INVALID_OPTION");
  }

  const normalized = normalizeAtlas(atlas);
  const pageChunks = [];

  for (let pIdx = 0; pIdx < normalized.pages.length; pIdx++) {
    const page = normalized.pages[pIdx];
    const rawPage = atlas.pages[pIdx] || {};
    const out = [];

    out.push(page.image);
    if (page.width > 0 && page.height > 0) {
      out.push(`size: ${page.width}, ${page.height}`);
    }

    if (style === "3.x") {
      out.push("format: RGBA8888");
      out.push("filter: Linear, Linear");
      out.push("repeat: none");
    } else {
      out.push("filter: Linear, Linear");
      if (rawPage.pma === true) {
        out.push("pma: true");
      }
    }

    for (const r of page.regions) {
      out.push(r.name);
      // Convert top-down offsetY back to libGDX bottom-up offsetY
      const bottomOffsetY = r.originalHeight - r.height - r.offsetY;

      if (style === "4.x") {
        if (r.rotation !== 0) {
          out.push(`  rotate: ${r.rotation}`);
        }
        out.push(`  bounds: ${r.x}, ${r.y}, ${r.width}, ${r.height}`);
        if (
          r.trimmed ||
          r.offsetX !== 0 ||
          r.offsetY !== 0 ||
          r.originalWidth !== r.width ||
          r.originalHeight !== r.height
        ) {
          out.push(`  offsets: ${r.offsetX}, ${bottomOffsetY}, ${r.originalWidth}, ${r.originalHeight}`);
        }
        if (r.index !== undefined && r.index !== -1) {
          out.push(`  index: ${r.index}`);
        }
      } else {
        if (r.rotation === 180 || r.rotation === 270) {
          throw createCodedError(
            `Region "${r.name}" has rotation ${r.rotation}° CCW, which cannot be represented in libGDX 3.x format (only 0° and 90° CCW are supported; use style "4.x" or re-pack)`,
            "ROTATION_NOT_REPRESENTABLE"
          );
        }
        out.push(`  rotate: ${r.rotation === 90 ? "true" : "false"}`);
        out.push(`  xy: ${r.x}, ${r.y}`);
        out.push(`  size: ${r.width}, ${r.height}`);
        out.push(`  orig: ${r.originalWidth}, ${r.originalHeight}`);
        out.push(`  offset: ${r.offsetX}, ${bottomOffsetY}`);
        out.push(`  index: ${r.index !== undefined ? r.index : -1}`);
      }
    }

    pageChunks.push(out.join("\n"));
  }

  return pageChunks.join("\n\n") + "\n";
}

module.exports = {
  parseLibgdxAtlas,
  writeLibgdxAtlas
};
