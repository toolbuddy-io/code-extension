"use strict";

const { createCodedError, normalizeAtlas, normalizeRegion } = require("./model");

/**
 * Parse a TexturePacker JSON Hash or JSON Array document (string or object)
 * into the normalized atlas model.
 * @param {string | object} textOrObject
 * @returns {{ pages: object[] }}
 */
function parseTexturePackerJson(textOrObject) {
  let doc = textOrObject;
  if (typeof textOrObject === "string") {
    try {
      doc = JSON.parse(textOrObject);
    } catch (err) {
      throw createCodedError(`Invalid JSON in TexturePacker atlas: ${err.message}`, "INVALID_ATLAS");
    }
  }

  if (!doc || typeof doc !== "object") {
    throw createCodedError("TexturePacker atlas must be a JSON object or array", "INVALID_ATLAS");
  }

  let entries;
  let meta = {};

  if (Array.isArray(doc)) {
    entries = doc.map((item) => [item?.filename ?? item?.name, item]);
  } else if (Array.isArray(doc.frames)) {
    meta = doc.meta || {};
    entries = doc.frames.map((item) => [item?.filename ?? item?.name, item]);
  } else if (doc.frames && typeof doc.frames === "object") {
    meta = doc.meta || {};
    entries = Object.entries(doc.frames);
  } else {
    throw createCodedError("TexturePacker JSON is missing a valid 'frames' field", "INVALID_ATLAS");
  }

  const regions = entries.map(([name, item]) => {
    if (!item || typeof item !== "object" || !item.frame || typeof item.frame !== "object") {
      throw createCodedError(`TexturePacker frame "${name}" is missing a 'frame' object`, "INVALID_ATLAS");
    }

    const frame = item.frame;
    const sss = item.spriteSourceSize;
    const ss = item.sourceSize;
    // TexturePacker rotated:true means stored 90° clockwise on the sheet = 270° counter-clockwise.
    const rotation = item.rotated ? 270 : 0;

    // Unrotated trimmed size matches spriteSourceSize when present, or frame otherwise.
    const width = sss?.w ?? frame.w;
    const height = sss?.h ?? frame.h;
    const offsetX = sss?.x ?? 0;
    const offsetY = sss?.y ?? 0;
    const originalWidth = ss?.w ?? width;
    const originalHeight = ss?.h ?? height;

    return normalizeRegion({
      name,
      x: frame.x,
      y: frame.y,
      width,
      height,
      rotation,
      trimmed: item.trimmed,
      offsetX,
      offsetY,
      originalWidth,
      originalHeight,
      index: item.index
    });
  });

  return {
    pages: [
      {
        image: typeof meta.image === "string" ? meta.image : "",
        width: Number.isFinite(meta.size?.w) ? Math.trunc(meta.size.w) : 0,
        height: Number.isFinite(meta.size?.h) ? Math.trunc(meta.size.h) : 0,
        regions
      }
    ]
  };
}

/**
 * Serialize a normalized atlas model to TexturePacker JSON Hash or JSON Array text.
 * @param {object} atlas
 * @param {{ layout?: "hash" | "array", pageIndex?: number }} [options]
 * @returns {string}
 */
function writeTexturePackerJson(atlas, options = {}) {
  const layout = options.layout ?? "hash";
  if (layout !== "hash" && layout !== "array") {
    throw createCodedError(`Unsupported TexturePacker layout "${layout}"; expected "hash" or "array"`, "INVALID_OPTION");
  }

  const normalized = normalizeAtlas(atlas);
  if (normalized.pages.length > 1 && options.pageIndex === undefined) {
    throw createCodedError(
      `TexturePacker JSON supports one page per file (atlas has ${normalized.pages.length} pages); pass { pageIndex } to select a page`,
      "MULTI_PAGE_UNSUPPORTED"
    );
  }

  const pageIdx = options.pageIndex ?? 0;
  const page = normalized.pages[pageIdx] ?? { image: "", width: 0, height: 0, regions: [] };

  const toFrameBody = (r) => {
    if (r.rotation === 90 || r.rotation === 180) {
      throw createCodedError(
        `Region "${r.name}" has rotation ${r.rotation}° CCW, which cannot be represented in TexturePacker JSON (TexturePacker only supports 0° or 270° CCW / 90° CW; re-pack the sheet to convert)`,
        "ROTATION_NOT_REPRESENTABLE"
      );
    }
    return {
      frame: { x: r.x, y: r.y, w: r.width, h: r.height },
      rotated: r.rotation === 270,
      trimmed: Boolean(r.trimmed),
      spriteSourceSize: { x: r.offsetX, y: r.offsetY, w: r.width, h: r.height },
      sourceSize: { w: r.originalWidth, h: r.originalHeight }
    };
  };

  let frames;
  if (layout === "hash") {
    frames = {};
    for (const r of page.regions) {
      frames[r.name] = toFrameBody(r);
    }
  } else {
    frames = page.regions.map((r) => ({
      filename: r.name,
      ...toFrameBody(r)
    }));
  }

  const output = {
    frames,
    meta: {
      app: "https://www.toolbuddy.io/texturepacker",
      version: "1.0",
      image: page.image,
      format: "RGBA8888",
      size: { w: page.width, h: page.height },
      scale: "1"
    }
  };

  return JSON.stringify(output, null, 2) + "\n";
}

module.exports = {
  parseTexturePackerJson,
  writeTexturePackerJson
};
