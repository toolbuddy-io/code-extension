"use strict";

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
  const rotated = Boolean(raw.rotated);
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
    return Math.trunc(value);
  }
  return fallback;
}

module.exports = {
  createCodedError,
  normalizeRegion,
  normalizePage,
  normalizeAtlas
};
