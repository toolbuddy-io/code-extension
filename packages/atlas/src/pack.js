"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createCodedError } = require("./model");
const { decodeImage, encodePng } = require("./image");
const { layoutAtlases, MAX_RECTS_HEURISTICS } = require("./maxrects");
const { writeTexturePackerJson } = require("./texturepacker");
const { writeCocosPlist, writeCocosJson } = require("./cocos");
const { writeLibgdxAtlas } = require("./libgdx");

const PACK_INPUT_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const SKIP_DIRECTORY_NAMES = new Set([".git", ".vscode", "node_modules"]);

/**
 * Output formats. `perPage` formats write one data file next to each page image; the rest
 * write one file for all pages. `rotation: false` / `trim: false` follow the ToolBuddy web
 * exporters: those formats have no field to record a rotated or trimmed frame.
 */
const PACK_FORMATS = {
  "cocos-plist": { ext: "plist", perPage: true, write: (atlas) => writeCocosPlist(atlas) },
  "cocos-json": { ext: "json", perPage: true, write: (atlas) => writeCocosJson(atlas) },
  "json-hash": { ext: "json", perPage: true, write: (atlas) => writeTexturePackerJson(atlas, { layout: "hash" }) },
  "json-array": { ext: "json", perPage: true, write: (atlas) => writeTexturePackerJson(atlas, { layout: "array" }) },
  unity: { ext: "tpsheet", perPage: true, rotation: false, write: writeUnityTpsheet },
  // libGDX/Spine runtimes expect counter-clockwise storage; the packer draws clockwise.
  libgdx: { ext: "atlas", rotation: false, write: (atlas) => writeLibgdxAtlas(atlas, { style: "4.x" }) },
  phaser: { ext: "json", write: writePhaserMultiAtlas },
  css: { ext: "css", rotation: false, trim: false, write: writeCssSprites }
};

/** Defaults match the ToolBuddy web Texture Packer. */
const DEFAULT_PACK_OPTIONS = {
  textureName: "spritesheet",
  format: "json-hash",
  width: 2048,
  height: 2048,
  fixedSize: false,
  powerOfTwo: false,
  squareOnly: false,
  multipack: true,
  scale: 1,
  scaleMode: "smooth",
  allowTrim: true,
  trimMargin: 0,
  alphaThreshold: 1,
  extrude: 0,
  borderPadding: 0,
  shapePadding: 2,
  allowRotation: true,
  detectIdentical: false,
  heuristic: "auto",
  clearTransparentPixels: true,
  removeFileExtension: false,
  prependFolderName: true
};

function clampInteger(value, min, max) {
  const n = Number(value);
  return Math.min(max, Math.max(min, Math.round(Number.isFinite(n) ? n : min)));
}

function resolvePackOptions(options) {
  const merged = { ...DEFAULT_PACK_OPTIONS, ...(options || {}) };
  const formatSpec = PACK_FORMATS[merged.format];
  if (!formatSpec) {
    throw createCodedError(
      `Unsupported pack format "${merged.format}"; expected ${Object.keys(PACK_FORMATS).join(", ")}`,
      "INVALID_OPTION"
    );
  }
  if (merged.heuristic !== "auto" && !MAX_RECTS_HEURISTICS.includes(merged.heuristic)) {
    throw createCodedError(
      `Unsupported heuristic "${merged.heuristic}"; expected auto, ${MAX_RECTS_HEURISTICS.join(", ")}`,
      "INVALID_OPTION"
    );
  }
  if (merged.scaleMode !== "smooth" && merged.scaleMode !== "pixelated") {
    throw createCodedError(`Unsupported scaleMode "${merged.scaleMode}"; expected smooth or pixelated`, "INVALID_OPTION");
  }
  const textureName = String(merged.textureName || "").trim() || DEFAULT_PACK_OPTIONS.textureName;
  if (/[\\/]/.test(textureName)) {
    throw createCodedError(`Texture name "${textureName}" must not contain a path separator`, "INVALID_OPTION");
  }
  const width = clampInteger(merged.width, 1, 16384);
  const height = clampInteger(merged.height, 1, 16384);
  const scale = Number(merged.scale);

  return {
    formatSpec,
    textureName,
    scale: Math.min(4, Math.max(0.1, Number.isFinite(scale) && scale > 0 ? scale : 1)),
    pixelated: merged.scaleMode === "pixelated",
    trim: Boolean(merged.allowTrim) && formatSpec.trim !== false,
    trimMargin: clampInteger(merged.trimMargin, 0, 64),
    alphaThreshold: clampInteger(merged.alphaThreshold, 1, 255),
    detectIdentical: Boolean(merged.detectIdentical),
    clearTransparentPixels: Boolean(merged.clearTransparentPixels),
    removeFileExtension: Boolean(merged.removeFileExtension),
    prependFolderName: Boolean(merged.prependFolderName),
    layout: {
      borderPadding: clampInteger(merged.borderPadding, 0, 128),
      shapePadding: clampInteger(merged.shapePadding, 0, 128),
      extrude: clampInteger(merged.extrude, 0, 32),
      maxWidth: width,
      maxHeight: height,
      fixedWidth: merged.fixedSize ? width : null,
      fixedHeight: merged.fixedSize ? height : null,
      powerOfTwo: Boolean(merged.powerOfTwo),
      squareOnly: Boolean(merged.squareOnly),
      multipack: Boolean(merged.multipack),
      allowRotation: Boolean(merged.allowRotation) && formatSpec.rotation !== false,
      heuristic: merged.heuristic
    }
  };
}

// ---------------------------------------------------------------------------
// Pixels

async function decodeSprite(name, contents) {
  if (path.extname(name).toLowerCase() !== ".webp") {
    return decodeImage(contents);
  }
  let sharp;
  try {
    sharp = require("sharp");
  } catch {
    throw createCodedError(`Packing WebP ("${name}") needs the optional "sharp" package: npm install sharp`, "INVALID_IMAGE");
  }
  const { data, info } = await sharp(contents).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

function computeTrimBounds(image, alphaThreshold) {
  const { width, height, data } = image;
  let top = height;
  let left = width;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] >= alphaThreshold) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right === -1) {
    return { x: 0, y: 0, width, height };
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

function expandTrimBounds(trim, width, height, margin) {
  if (margin <= 0) return trim;
  const x = Math.max(0, trim.x - margin);
  const y = Math.max(0, trim.y - margin);
  const right = Math.min(width, trim.x + trim.width + margin);
  const bottom = Math.min(height, trim.y + trim.height + margin);
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}

/**
 * Resample `src` rect of an RGBA image to `dw` x `dh`: an exact copy at the same size,
 * nearest neighbour when pixelated, otherwise bilinear on premultiplied alpha (as a canvas
 * with image smoothing draws it, so transparent edges do not darken).
 */
function resampleRegion(image, src, dw, dh, pixelated) {
  const out = new Uint8Array(dw * dh * 4);
  const { width: iw, data } = image;
  if (dw === src.width && dh === src.height) {
    for (let y = 0; y < dh; y += 1) {
      const from = ((src.y + y) * iw + src.x) * 4;
      out.set(data.subarray(from, from + dw * 4), y * dw * 4);
    }
    return out;
  }
  const sx = src.width / dw;
  const sy = src.height / dh;
  for (let y = 0; y < dh; y += 1) {
    for (let x = 0; x < dw; x += 1) {
      const o = (y * dw + x) * 4;
      if (pixelated) {
        const px = src.x + Math.min(src.width - 1, Math.floor((x + 0.5) * sx));
        const py = src.y + Math.min(src.height - 1, Math.floor((y + 0.5) * sy));
        const i = (py * iw + px) * 4;
        out[o] = data[i];
        out[o + 1] = data[i + 1];
        out[o + 2] = data[i + 2];
        out[o + 3] = data[i + 3];
        continue;
      }
      const fx = Math.min(src.width - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const fy = Math.min(src.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = Math.min(src.width - 1, x0 + 1);
      const y1 = Math.min(src.height - 1, y0 + 1);
      const tx = fx - x0;
      const ty = fy - y0;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (const [px, py, w] of [
        [x0, y0, (1 - tx) * (1 - ty)],
        [x1, y0, tx * (1 - ty)],
        [x0, y1, (1 - tx) * ty],
        [x1, y1, tx * ty]
      ]) {
        const i = ((src.y + py) * iw + src.x + px) * 4;
        const alpha = (data[i + 3] / 255) * w;
        r += data[i] * alpha;
        g += data[i + 1] * alpha;
        b += data[i + 2] * alpha;
        a += alpha;
      }
      if (a > 0) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
        out[o + 3] = Math.round(a * 255);
      }
    }
  }
  return out;
}

function blitFrame(page, pageWidth, pixels, cw, ch, frame) {
  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      // A rotated frame is stored 90° clockwise: content (x, y) lands at (width - 1 - y, x).
      const px = frame.rotated ? frame.x + frame.width - 1 - y : frame.x + x;
      const py = frame.rotated ? frame.y + x : frame.y + y;
      const s = (y * cw + x) * 4;
      const d = (py * pageWidth + px) * 4;
      page[d] = pixels[s];
      page[d + 1] = pixels[s + 1];
      page[d + 2] = pixels[s + 2];
      page[d + 3] = pixels[s + 3];
    }
  }
}

function copyPixel(page, pageWidth, fromX, fromY, toX, toY) {
  page.copyWithin((toY * pageWidth + toX) * 4, (fromY * pageWidth + fromX) * 4, (fromY * pageWidth + fromX) * 4 + 4);
}

/** Repeat each frame's edge pixels outward by `extrude` px (corners included). */
function extrudeFrame(page, pageWidth, frame, extrude) {
  const right = frame.x + frame.width - 1;
  const bottom = frame.y + frame.height - 1;
  for (let e = 1; e <= extrude; e += 1) {
    for (let x = frame.x - e; x <= right + e; x += 1) {
      const cx = Math.min(right, Math.max(frame.x, x));
      copyPixel(page, pageWidth, cx, frame.y, x, frame.y - e);
      copyPixel(page, pageWidth, cx, bottom, x, bottom + e);
    }
    for (let y = frame.y; y <= bottom; y += 1) {
      copyPixel(page, pageWidth, frame.x, y, frame.x - e, y);
      copyPixel(page, pageWidth, right, y, right + e, y);
    }
  }
}

function renderPage(atlas, options) {
  const page = new Uint8Array(atlas.width * atlas.height * 4);
  const drawn = new Set();
  for (const frame of atlas.frames) {
    const c = frame.candidate;
    const key = `${frame.x}:${frame.y}:${frame.width}:${frame.height}`;
    if (drawn.has(key)) continue;
    drawn.add(key);
    const pixels = resampleRegion(c.image, c.trim, c.contentWidth, c.contentHeight, options.pixelated);
    blitFrame(page, atlas.width, pixels, c.contentWidth, c.contentHeight, frame);
    if (options.layout.extrude > 0) {
      extrudeFrame(page, atlas.width, frame, options.layout.extrude);
    }
  }
  if (options.clearTransparentPixels) {
    for (let i = 0; i < page.length; i += 4) {
      if (page[i + 3] === 0) {
        page[i] = 0;
        page[i + 1] = 0;
        page[i + 2] = 0;
      }
    }
  }
  return encodePng(atlas.width, atlas.height, page);
}

// ---------------------------------------------------------------------------
// Names and data files

function resolveFrameNames(sprites, options) {
  const used = new Map();
  return sprites.map((sprite) => {
    let name = sprite.name;
    if (!options.prependFolderName) name = name.split("/").pop();
    if (options.removeFileExtension) name = name.replace(/\.[^./]+$/, "");
    const count = (used.get(name) ?? 0) + 1;
    used.set(name, count);
    if (count === 1) return name;
    const ext = /\.[^./]+$/.exec(name)?.[0] ?? "";
    return `${name.slice(0, name.length - ext.length)}-${count}${ext}`;
  });
}

function toAtlasModel(atlases, imageNames) {
  return {
    pages: atlases.map((atlas, index) => ({
      image: imageNames[index],
      width: atlas.width,
      height: atlas.height,
      regions: atlas.frames.map((frame) => {
        const c = frame.candidate;
        return {
          name: frame.exportKey,
          x: frame.x,
          y: frame.y,
          width: c.contentWidth,
          height: c.contentHeight,
          rotation: frame.rotated ? 270 : 0,
          trimmed: c.trimmed,
          offsetX: c.sourceX,
          offsetY: c.sourceY,
          originalWidth: c.sourceWidth,
          originalHeight: c.sourceHeight
        };
      })
    }))
  };
}

function writeUnityTpsheet(atlas) {
  const page = atlas.pages[0];
  const lines = [":format=40300", `:texture=${page.image}`, `:size=${page.width}x${page.height}`];
  for (const r of page.regions) {
    // Unity's sprite rect measures y up from the bottom of the texture.
    lines.push([r.name, r.x, page.height - r.y - r.height, r.width, r.height, "0.5", "0.5"].join(";"));
  }
  return `${lines.join("\n")}\n`;
}

function writePhaserMultiAtlas(atlas) {
  return (
    JSON.stringify(
      {
        textures: atlas.pages.map((page) => ({
          image: page.image,
          size: { w: page.width, h: page.height },
          scale: 1,
          frames: page.regions.map((r) => ({
            filename: r.name,
            frame: { x: r.x, y: r.y, w: r.width, h: r.height },
            rotated: r.rotation === 270,
            trimmed: Boolean(r.trimmed),
            spriteSourceSize: { x: r.offsetX, y: r.offsetY, w: r.width, h: r.height },
            sourceSize: { w: r.originalWidth, h: r.originalHeight },
            anchor: { x: 0.5, y: 0.5 }
          }))
        }))
      },
      null,
      2
    ) + "\n"
  );
}

function writeCssSprites(atlas) {
  const parts = [
    "/* Generated by ToolBuddy Texture Packer */",
    ".sprite {",
    "  display: inline-block;",
    "  background-repeat: no-repeat;",
    "}",
    ""
  ];
  atlas.pages.forEach((page, index) => {
    parts.push(`.atlas-${index + 1} { background-image: url("${page.image}"); }`, "");
    for (const r of page.regions) {
      parts.push(
        `.sprite--${r.name.replace(/[^\w-]+/g, "-")} {`,
        `  width: ${r.width}px;`,
        `  height: ${r.height}px;`,
        `  background-image: url("${page.image}");`,
        `  background-position: -${r.x}px -${r.y}px;`,
        "}"
      );
    }
    parts.push("");
  });
  return parts.join("\n");
}

// ---------------------------------------------------------------------------
// API

/**
 * Pack sprites into atlas pages with the ToolBuddy web Texture Packer's MaxRects layout:
 * every sprite order x heuristic is tried and the fewest, smallest pages win.
 * @param {{ name: string, contents: Buffer }[]} sprites  PNG, JPEG or WebP (WebP needs `sharp`);
 *   `name` is the frame name source, usually the path relative to the sprite folder.
 * @param {object} [options] see DEFAULT_PACK_OPTIONS; `format` is one of PACK_FORMATS.
 * @returns {Promise<{ files: { name: string, buffer: Buffer, isImage: boolean }[], atlas: object }>}
 *   page PNGs (`<textureName>.png`, or `-1`, `-2`... when multipacked) and data file(s), plus the
 *   normalized atlas model.
 */
async function packSprites(sprites, options) {
  const opts = resolvePackOptions(options);
  const list = Array.isArray(sprites) ? sprites : [];
  if (!list.length) {
    throw createCodedError("No sprites to pack. Use PNG, JPG/JPEG, or WEBP files.", "INVALID_OPTION");
  }

  const unsupported = new Set();
  const prepared = [];
  for (const sprite of list) {
    const name = String(sprite?.name ?? "").replace(/\\/g, "/").replace(/^\/+/, "");
    if (!name || !(sprite.contents instanceof Uint8Array)) {
      throw createCodedError("Each sprite needs a name and a contents Buffer", "INVALID_OPTION");
    }
    const ext = path.extname(name).toLowerCase();
    if (!PACK_INPUT_EXTENSIONS.has(ext)) {
      unsupported.add(ext || "(no extension)");
      continue;
    }
    let image;
    try {
      image = await decodeSprite(name, sprite.contents);
    } catch (error) {
      if (error.code === "INVALID_IMAGE") throw error;
      throw createCodedError(`Unable to decode sprite "${name}": ${error.message}`, "INVALID_IMAGE");
    }
    prepared.push({ name, image, hash: crypto.createHash("sha256").update(sprite.contents).digest("hex") });
  }
  if (unsupported.size) {
    throw createCodedError(
      `Unsupported sprite format: ${Array.from(unsupported).join(", ")}. Use PNG, JPG/JPEG, or WEBP files.`,
      "INVALID_IMAGE"
    );
  }

  const frameNames = resolveFrameNames(prepared, opts);
  const scaleDimension = (value) => Math.max(1, Math.round(value * opts.scale));
  const scaleOffset = (value) => Math.max(0, Math.round(value * opts.scale));
  const pad = (opts.layout.shapePadding + opts.layout.extrude) * 2;

  const candidates = prepared.map((sprite, index) => {
    const { width, height } = sprite.image;
    const trim = opts.trim
      ? expandTrimBounds(computeTrimBounds(sprite.image, opts.alphaThreshold), width, height, opts.trimMargin)
      : { x: 0, y: 0, width, height };
    const contentWidth = scaleDimension(trim.width);
    const contentHeight = scaleDimension(trim.height);
    return {
      id: `${index}:${sprite.name}`,
      exportKey: frameNames[index],
      image: sprite.image,
      trim,
      trimmed: opts.trim,
      contentWidth,
      contentHeight,
      boxWidth: contentWidth + pad,
      boxHeight: contentHeight + pad,
      sourceWidth: scaleDimension(width),
      sourceHeight: scaleDimension(height),
      sourceX: scaleOffset(trim.x),
      sourceY: scaleOffset(trim.y),
      duplicateKey: opts.detectIdentical
        ? `${sprite.hash}:${trim.x}:${trim.y}:${trim.width}:${trim.height}:${opts.scale}`
        : undefined
    };
  });

  const atlases = layoutAtlases(candidates, opts.layout);
  const baseNames = atlases.map((_, index) =>
    atlases.length === 1 ? opts.textureName : `${opts.textureName}-${index + 1}`
  );
  const imageNames = baseNames.map((base) => `${base}.png`);
  const model = toAtlasModel(atlases, imageNames);

  const files = [];
  atlases.forEach((atlas, index) => {
    files.push({ name: imageNames[index], buffer: renderPage(atlas, opts), isImage: true });
    if (opts.formatSpec.perPage) {
      const pageModel = { pages: [model.pages[index]] };
      files.push({
        name: `${baseNames[index]}.${opts.formatSpec.ext}`,
        buffer: Buffer.from(opts.formatSpec.write(pageModel), "utf8"),
        isImage: false
      });
    }
  });
  if (!opts.formatSpec.perPage) {
    files.push({
      name: `${opts.textureName}.${opts.formatSpec.ext}`,
      buffer: Buffer.from(opts.formatSpec.write(model), "utf8"),
      isImage: false
    });
  }

  return { files, atlas: model };
}

/**
 * Collect packable images under a folder, named by their path relative to it and sorted by
 * that path (the order the web packer uses).
 * @param {string} folder
 * @param {{ exclude?: (relativePath: string) => boolean }} [options]
 * @returns {Promise<{ name: string, contents: Buffer }[]>}
 */
async function readSpriteFolder(folder, options = {}) {
  const root = path.resolve(folder);
  const relativePaths = [];

  async function walk(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRECTORY_NAMES.has(entry.name)) await walk(full);
      } else if (entry.isFile() && PACK_INPUT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        const rel = path.relative(root, full).split(path.sep).join("/");
        if (!options.exclude || !options.exclude(rel)) relativePaths.push(rel);
      }
    }
  }

  await walk(root);
  relativePaths.sort((a, b) => a.localeCompare(b));
  return Promise.all(
    relativePaths.map(async (name) => ({ name, contents: await fs.readFile(path.join(root, name)) }))
  );
}

module.exports = {
  DEFAULT_PACK_OPTIONS,
  PACK_FORMATS,
  packSprites,
  readSpriteFolder
};
