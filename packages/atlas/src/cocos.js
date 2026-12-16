"use strict";

const { createCodedError, normalizeAtlas, normalizeRegion } = require("./model");
const { parseXml } = require("./xml");

const NUM_RE = "([+-]?(?:\\d+\\.?\\d*|\\.\\d+))";
const COCOS_PAIR_RE = new RegExp(`^\\s*\\{\\s*${NUM_RE}\\s*,\\s*${NUM_RE}\\s*\\}\\s*$`);
const COCOS_RECT_RE = new RegExp(
  `^\\s*\\{\\s*\\{\\s*${NUM_RE}\\s*,\\s*${NUM_RE}\\s*\\}\\s*,\\s*\\{\\s*${NUM_RE}\\s*,\\s*${NUM_RE}\\s*\\}\\s*\\}\\s*$`
);

function cleanInt(n) {
  const rounded = Math.round(n);
  return rounded === 0 ? 0 : rounded;
}

function parseCocosPair(raw, fieldName, context) {
  if (typeof raw !== "string") {
    throw createCodedError(
      `Expected string for Cocos plist "${fieldName}" in ${context}`,
      "INVALID_ATLAS"
    );
  }
  const match = COCOS_PAIR_RE.exec(raw);
  if (!match) {
    throw createCodedError(
      `Invalid Cocos plist pair "${raw}" for "${fieldName}" in ${context}`,
      "INVALID_ATLAS"
    );
  }
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    throw createCodedError(
      `Non-numeric value in Cocos plist "${fieldName}" in ${context}`,
      "INVALID_ATLAS"
    );
  }
  return [a === 0 ? 0 : a, b === 0 ? 0 : b];
}

function parseCocosRect(raw, fieldName, context) {
  if (typeof raw !== "string") {
    throw createCodedError(
      `Expected string for Cocos plist "${fieldName}" in ${context}`,
      "INVALID_ATLAS"
    );
  }
  const match = COCOS_RECT_RE.exec(raw);
  if (!match) {
    throw createCodedError(
      `Invalid Cocos plist rect "${raw}" for "${fieldName}" in ${context}`,
      "INVALID_ATLAS"
    );
  }
  return {
    x: cleanInt(Number(match[1])),
    y: cleanInt(Number(match[2])),
    w: cleanInt(Number(match[3])),
    h: cleanInt(Number(match[4]))
  };
}

/**
 * Convert an XML `<plist>` element node tree into plain JS values.
 * Supports `dict`, `key`, `string`, `integer`, `real`, `true`, `false`, and `array`.
 * @param {object} node
 * @returns {any}
 */
function parsePlistValue(node) {
  switch (node.tag) {
    case "dict": {
      const obj = {};
      const children = node.children;
      for (let i = 0; i < children.length; i += 2) {
        const keyNode = children[i];
        const valNode = children[i + 1];
        if (!keyNode || keyNode.tag !== "key") {
          throw createCodedError(
            `Expected <key> in plist <dict>, got <${keyNode ? keyNode.tag : "EOF"}>`,
            "INVALID_ATLAS"
          );
        }
        if (!valNode) {
          throw createCodedError(
            `Missing value for plist <key>${keyNode.text}</key>`,
            "INVALID_ATLAS"
          );
        }
        obj[keyNode.text] = parsePlistValue(valNode);
      }
      return obj;
    }
    case "array":
      return node.children.map(parsePlistValue);
    case "string":
      return node.text;
    case "integer": {
      const trimmed = node.text.trim();
      if (!/^[+-]?\d+$/.test(trimmed)) {
        throw createCodedError(`Invalid plist <integer> value "${node.text}"`, "INVALID_ATLAS");
      }
      const n = Number.parseInt(trimmed, 10);
      return n === 0 ? 0 : n;
    }
    case "real": {
      const trimmed = node.text.trim();
      const n = Number(trimmed);
      if (!trimmed || !Number.isFinite(n)) {
        throw createCodedError(`Invalid plist <real> value "${node.text}"`, "INVALID_ATLAS");
      }
      return n === 0 ? 0 : n;
    }
    case "true":
      return true;
    case "false":
      return false;
    case "data":
    case "date":
      return node.text.trim();
    default:
      throw createCodedError(`Unsupported plist element <${node.tag}>`, "INVALID_ATLAS");
  }
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function parseCocosFrame(name, entry) {
  if (!isPlainObject(entry)) {
    throw createCodedError(`Cocos plist frame "${name}" must be a <dict>`, "INVALID_ATLAS");
  }
  const ctx = `frame "${name}"`;

  let x;
  let y;
  let width;
  let height;
  let rotation = 0;
  let originalWidth;
  let originalHeight;
  let offsetX = 0;
  let offsetY = 0;

  if ("textureRect" in entry) {
    // Format 3
    const rect = parseCocosRect(entry.textureRect, "textureRect", ctx);
    x = rect.x;
    y = rect.y;
    rotation = entry.textureRotated ? 270 : 0;

    // Exporters differ on whether textureRect carries packed page size or unrotated size;
    // prefer spriteSize for the unrotated trimmed dimensions and swap rect size on fallback when rotated.
    if (entry.spriteSize !== undefined) {
      const [sw, sh] = parseCocosPair(entry.spriteSize, "spriteSize", ctx);
      width = cleanInt(sw);
      height = cleanInt(sh);
    } else if (rotation === 270) {
      width = rect.h;
      height = rect.w;
    } else {
      width = rect.w;
      height = rect.h;
    }

    if (entry.spriteSourceSize !== undefined) {
      const [sw, sh] = parseCocosPair(entry.spriteSourceSize, "spriteSourceSize", ctx);
      originalWidth = cleanInt(sw);
      originalHeight = cleanInt(sh);
    } else {
      originalWidth = width;
      originalHeight = height;
    }

    if (entry.spriteOffset !== undefined) {
      const [ox, oy] = parseCocosPair(entry.spriteOffset, "spriteOffset", ctx);
      offsetX = cleanInt((originalWidth - width) / 2 + ox);
      offsetY = cleanInt((originalHeight - height) / 2 - oy);
    }
  } else if ("frame" in entry) {
    // Format 2 or Format 1
    const rect = parseCocosRect(entry.frame, "frame", ctx);
    x = rect.x;
    y = rect.y;
    rotation = entry.rotated ? 270 : 0;

    if (entry.sourceColorRect !== undefined) {
      const scr = parseCocosRect(entry.sourceColorRect, "sourceColorRect", ctx);
      width = scr.w;
      height = scr.h;
      offsetX = scr.x;
      offsetY = scr.y;
    } else {
      width = rotation === 270 ? rect.h : rect.w;
      height = rotation === 270 ? rect.w : rect.h;
    }

    if (entry.sourceSize !== undefined) {
      const [sw, sh] = parseCocosPair(entry.sourceSize, "sourceSize", ctx);
      originalWidth = cleanInt(sw);
      originalHeight = cleanInt(sh);
    } else {
      originalWidth = width;
      originalHeight = height;
    }

    if (entry.sourceColorRect === undefined && entry.offset !== undefined) {
      const [ox, oy] = parseCocosPair(entry.offset, "offset", ctx);
      offsetX = cleanInt((originalWidth - width) / 2 + ox);
      offsetY = cleanInt((originalHeight - height) / 2 - oy);
    }
  } else if ("x" in entry && "y" in entry && "width" in entry && "height" in entry) {
    // Format 0
    x = cleanInt(Number(entry.x));
    y = cleanInt(Number(entry.y));
    width = cleanInt(Number(entry.width));
    height = cleanInt(Number(entry.height));
    rotation = entry.rotated ? 270 : 0;

    originalWidth =
      entry.originalWidth !== undefined ? cleanInt(Number(entry.originalWidth)) : width;
    originalHeight =
      entry.originalHeight !== undefined ? cleanInt(Number(entry.originalHeight)) : height;

    const rawOffX = typeof entry.offsetX === "number" ? entry.offsetX : 0;
    const rawOffY = typeof entry.offsetY === "number" ? entry.offsetY : 0;
    offsetX = cleanInt((originalWidth - width) / 2 + rawOffX);
    offsetY = cleanInt((originalHeight - height) / 2 - rawOffY);
  } else {
    throw createCodedError(
      `Cocos plist frame "${name}" is missing rect/frame coordinates`,
      "INVALID_ATLAS"
    );
  }

  return normalizeRegion({
    name,
    x,
    y,
    width,
    height,
    rotation,
    offsetX,
    offsetY,
    originalWidth,
    originalHeight
  });
}

/**
 * Convert a parsed Cocos frames/metadata document (from a .plist or a .json file)
 * into the normalized atlas model.
 * @param {any} doc
 * @returns {{ pages: object[] }}
 */
function parseCocosDocument(doc) {
  if (!isPlainObject(doc) || !isPlainObject(doc.frames)) {
    throw createCodedError("Cocos atlas is missing a valid 'frames' dict", "INVALID_ATLAS");
  }

  const metadata = isPlainObject(doc.metadata) ? doc.metadata : {};
  // Cocos2d-JS accepts the format as a number or a numeric string.
  const format =
    typeof metadata.format === "string" && /^\d+$/.test(metadata.format.trim())
      ? Number(metadata.format.trim())
      : metadata.format;
  if (format !== undefined && format !== 0 && format !== 1 && format !== 2 && format !== 3) {
    throw createCodedError(
      `Unsupported Cocos atlas format "${metadata.format}"; expected 0, 1, 2, or 3`,
      "INVALID_ATLAS"
    );
  }

  const image =
    typeof metadata.realTextureFileName === "string" && metadata.realTextureFileName
      ? metadata.realTextureFileName
      : typeof metadata.textureFileName === "string"
        ? metadata.textureFileName
        : "";

  let pageWidth = 0;
  let pageHeight = 0;
  if (typeof metadata.size === "string") {
    const [w, h] = parseCocosPair(metadata.size, "size", "metadata");
    pageWidth = cleanInt(w);
    pageHeight = cleanInt(h);
  }

  const regions = Object.entries(doc.frames).map(([name, entry]) => parseCocosFrame(name, entry));

  return {
    pages: [
      {
        image,
        width: pageWidth,
        height: pageHeight,
        regions
      }
    ]
  };
}

/**
 * Parse a Cocos2d / TexturePacker Apple XML `.plist` atlas (formats 0-3)
 * into the normalized atlas model.
 * @param {string} text
 * @returns {{ pages: object[] }}
 */
function parseCocosPlist(text) {
  const root = parseXml(text);
  if (root.tag !== "plist") {
    throw createCodedError(`Expected root <plist> element, got <${root.tag}>`, "INVALID_ATLAS");
  }
  if (root.children.length !== 1) {
    throw createCodedError("Expected a single root value inside <plist>", "INVALID_ATLAS");
  }
  return parseCocosDocument(parsePlistValue(root.children[0]));
}

/**
 * Parse a Cocos2d-JS `.json` sprite-frame file: the same `frames`/`metadata`
 * dictionary as a `.plist` (formats 0-3), stored as JSON.
 * @param {string | object} textOrObject
 * @returns {{ pages: object[] }}
 */
function parseCocosJson(textOrObject) {
  let doc = textOrObject;
  if (typeof textOrObject === "string") {
    try {
      doc = JSON.parse(textOrObject);
    } catch (err) {
      throw createCodedError(`Invalid JSON in Cocos atlas: ${err.message}`, "INVALID_ATLAS");
    }
  }
  return parseCocosDocument(doc);
}

/**
 * Build the format 3 Cocos sprite-frame dictionary for one atlas page.
 * textureRect carries the size the frame occupies on the page (swapped when rotated);
 * engines read the unrotated size from spriteSize. spriteOffset is measured from the
 * centre with y up, so it may be fractional (.5).
 */
function buildCocosDocument(atlas, options, writerName) {
  const normalized = normalizeAtlas(atlas);
  if (normalized.pages.length > 1 && options.pageIndex === undefined) {
    throw createCodedError(
      `${writerName} supports one page per file (atlas has ${normalized.pages.length} pages); pass { pageIndex } to select a page`,
      "MULTI_PAGE_UNSUPPORTED"
    );
  }
  const page = normalized.pages[options.pageIndex ?? 0] ?? { image: "", width: 0, height: 0, regions: [] };

  const frames = {};
  for (const r of page.regions) {
    if (r.rotation === 90 || r.rotation === 180) {
      throw createCodedError(
        `Region "${r.name}" has rotation ${r.rotation}° CCW, which cannot be represented in a Cocos atlas (Cocos only supports 0° or 90° CW; re-pack the sheet to convert)`,
        "ROTATION_NOT_REPRESENTABLE"
      );
    }
    const rotated = r.rotation === 270;
    const pageW = rotated ? r.height : r.width;
    const pageH = rotated ? r.width : r.height;
    const offsetX = r.offsetX + r.width / 2 - r.originalWidth / 2;
    const offsetY = r.originalHeight / 2 - (r.offsetY + r.height / 2);
    frames[r.name] = {
      aliases: [],
      spriteOffset: `{${offsetX === 0 ? 0 : offsetX},${offsetY === 0 ? 0 : offsetY}}`,
      spriteSize: `{${r.width},${r.height}}`,
      spriteSourceSize: `{${r.originalWidth},${r.originalHeight}}`,
      textureRect: `{{${r.x},${r.y}},{${pageW},${pageH}}}`,
      textureRotated: rotated
    };
  }

  return {
    frames,
    metadata: {
      format: 3,
      pixelFormat: "RGBA8888",
      premultiplyAlpha: false,
      realTextureFileName: page.image,
      size: `{${page.width},${page.height}}`,
      textureFileName: page.image
    }
  };
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function plistValueLines(value, indent) {
  const pad = "  ".repeat(indent);
  if (typeof value === "boolean") {
    return [`${pad}<${value}/>`];
  }
  if (typeof value === "number") {
    return [`${pad}<integer>${value}</integer>`];
  }
  if (typeof value === "string") {
    return [`${pad}<string>${escapeXml(value)}</string>`];
  }
  if (Array.isArray(value)) {
    if (!value.length) {
      return [`${pad}<array/>`];
    }
    return [`${pad}<array>`, ...value.flatMap((item) => plistValueLines(item, indent + 1)), `${pad}</array>`];
  }
  const lines = [`${pad}<dict>`];
  for (const [key, child] of Object.entries(value)) {
    lines.push(`${pad}  <key>${escapeXml(key)}</key>`, ...plistValueLines(child, indent + 1));
  }
  lines.push(`${pad}</dict>`);
  return lines;
}

/**
 * Serialize a normalized atlas page to a Cocos2d / Cocos2d-JS format 3 `.plist`.
 * @param {object} atlas
 * @param {{ pageIndex?: number }} [options]
 * @returns {string}
 */
function writeCocosPlist(atlas, options = {}) {
  const doc = buildCocosDocument(atlas, options, "Cocos plist");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    ...plistValueLines(doc, 0),
    "</plist>",
    ""
  ].join("\n");
}

/**
 * Serialize a normalized atlas page to a Cocos2d-JS format 3 `.json` sprite-frame file,
 * loadable with `cc.spriteFrameCache.addSpriteFrames("sheet.json")`.
 * @param {object} atlas
 * @param {{ pageIndex?: number }} [options]
 * @returns {string}
 */
function writeCocosJson(atlas, options = {}) {
  return JSON.stringify(buildCocosDocument(atlas, options, "Cocos JSON"), null, 2) + "\n";
}

module.exports = {
  parseCocosPlist,
  parseCocosJson,
  writeCocosPlist,
  writeCocosJson
};
