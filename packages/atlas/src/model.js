"use strict";

const VALID_ROTATIONS = new Set([0, 90, 180, 270]);

/**
 * Resolve region rotation in degrees counter-clockwise (0, 90, 180, or 270).
 * Falls back to `raw.rotated` (270° CCW = 90° CW) when `raw.rotation` is omitted.
 * @param {object} raw
 * @returns {0 | 90 | 180 | 270}
 */
function normalizeRotation(raw) {
  if (raw && raw.rotation !== undefined && raw.rotation !== null) {
    if (typeof raw.rotation !== "number" || !Number.isFinite(raw.rotation)) {
      throw createCodedError(
        `Invalid region rotation "${raw.rotation}"; expected 0, 90, 180, or 270`,
        "INVALID_REGION"
      );
    }
    const deg = Math.trunc(raw.rotation);
    if (!VALID_ROTATIONS.has(deg)) {
      throw createCodedError(
        `Invalid region rotation ${raw.rotation}; expected 0, 90, 180, or 270`,
        "INVALID_REGION"
      );
    }
    return deg;
  }
  return raw && raw.rotated ? 270 : 0;
}

/**
 * Create an Error with an attached machine-readable `code` property.
 * @param {string} message
 * @param {string} code
 * @returns {Error & { code: string }}
 */
function createCodedError(message, code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * Normalize a single region into the canonical atlas region shape.
 * @param {object} raw
 * @returns {object}
 */
function normalizeRegion(raw) {
  if (!raw || typeof raw !== "object") {
    throw createCodedError("Region must be an object", "INVALID_REGION");
  }
  const name = String(raw.name ?? "");
  if (!name) {
    throw createCodedError("Region is missing a name", "INVALID_REGION");
  }

  const x = toInt(raw.x, 0);
  const y = toInt(raw.y, 0);
  const width = toInt(raw.width, 0);
  const height = toInt(raw.height, 0);
  const rotation = normalizeRotation(raw);
  const rotated = rotation !== 0;
  const offsetX = toInt(raw.offsetX, 0);
  const offsetY = toInt(raw.offsetY, 0);
  const originalWidth = toInt(raw.originalWidth, width);
  const originalHeight = toInt(raw.originalHeight, height);
  const trimmed = Boolean(
    raw.trimmed ||
      offsetX !== 0 ||
      offsetY !== 0 ||
      originalWidth !== width ||
      originalHeight !== height
  );

  const region = {
    name,
    x,
    y,
    width,
    height,
    rotation,
    rotated,
    trimmed,
    offsetX,
    offsetY,
    originalWidth,
    originalHeight
  };

  if (typeof raw.index === "number" && Number.isFinite(raw.index) && raw.index !== -1) {
    region.index = Math.trunc(raw.index);
  }

  return region;
}

/**
 * Normalize a page object into the canonical atlas page shape.
 * @param {object} raw
 * @returns {object}
 */
function normalizePage(raw) {
  if (!raw || typeof raw !== "object") {
    throw createCodedError("Page must be an object", "INVALID_ATLAS");
  }
  const regions = Array.isArray(raw.regions) ? raw.regions.map(normalizeRegion) : [];
  return {
    image: String(raw.image ?? ""),
    width: toInt(raw.width, 0),
    height: toInt(raw.height, 0),
    regions
  };
}

/**
 * Normalize a full atlas model `{ pages: [...] }`.
 * @param {object} raw
 * @returns {{ pages: object[] }}
 */
function normalizeAtlas(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.pages)) {
    throw createCodedError("Atlas must be an object with a pages array", "INVALID_ATLAS");
  }
  return {
    pages: raw.pages.map(normalizePage)
  };
}

function toInt(value, fallback) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const truncated = Math.trunc(value);
    return truncated === 0 ? 0 : truncated;
  }
  return fallback;
}

module.exports = {
  createCodedError,
  normalizeRotation,
  normalizeRegion,
  normalizePage,
  normalizeAtlas
};
