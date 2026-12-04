"use strict";

const { createCodedError, normalizeRegion } = require("./model");
const { parseXml } = require("./xml");

function parseXmlInt(raw, attrName, context) {
  if (raw === undefined) {
    throw createCodedError(`Sparrow XML ${context} is missing required attribute "${attrName}"`, "INVALID_ATLAS");
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw createCodedError(`Sparrow XML ${context} has empty attribute "${attrName}"`, "INVALID_ATLAS");
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    throw createCodedError(
      `Invalid integer "${raw}" for "${attrName}" in Sparrow XML ${context}`,
      "INVALID_ATLAS"
    );
  }
  const intVal = Math.trunc(num);
  return intVal === 0 ? 0 : intVal;
}

/**
 * Parse a Sparrow / Starling XML atlas (`<TextureAtlas>`) into the normalized atlas model.
 * @param {string} text
 * @returns {{ pages: object[] }}
 */
function parseSparrowXml(text) {
  const root = parseXml(text);
  if (root.tag !== "TextureAtlas") {
    throw createCodedError(
      `Expected root <TextureAtlas> element in Sparrow XML, got <${root.tag}>`,
      "INVALID_ATLAS"
    );
  }

  const image = typeof root.attrs.imagePath === "string" ? root.attrs.imagePath : "";
  const pageWidth =
    root.attrs.width !== undefined ? parseXmlInt(root.attrs.width, "width", "<TextureAtlas>") : 0;
  const pageHeight =
    root.attrs.height !== undefined ? parseXmlInt(root.attrs.height, "height", "<TextureAtlas>") : 0;

  const regions = [];
  for (const child of root.children) {
    if (child.tag !== "SubTexture") continue;

    const attrs = child.attrs;
    const name = typeof attrs.name === "string" ? attrs.name : "";
    if (!name) {
      throw createCodedError("Sparrow XML <SubTexture> is missing a 'name' attribute", "INVALID_ATLAS");
    }

    const ctx = `<SubTexture name="${name}">`;
    const x = parseXmlInt(attrs.x, "x", ctx);
    const y = parseXmlInt(attrs.y, "y", ctx);
    const attrWidth = parseXmlInt(attrs.width, "width", ctx);
    const attrHeight = parseXmlInt(attrs.height, "height", ctx);

    let rotation = 0;
    if (attrs.rotated !== undefined) {
      const rotStr = attrs.rotated.trim().toLowerCase();
      if (rotStr === "true") {
        // Sparrow / Starling rotated="true" stores the sprite 90° CW (= 270° CCW);
        // SubTexture width/height are the packed page rect, so unrotated size is (height, width).
        rotation = 270;
      } else if (rotStr === "false") {
        rotation = 0;
      } else {
        throw createCodedError(
          `Invalid rotated value "${attrs.rotated}" in Sparrow XML ${ctx}`,
          "INVALID_ATLAS"
        );
      }
    }

    const width = rotation === 270 ? attrHeight : attrWidth;
    const height = rotation === 270 ? attrWidth : attrHeight;

    const hasFrameX = attrs.frameX !== undefined;
    const hasFrameY = attrs.frameY !== undefined;
    const hasFrameWidth = attrs.frameWidth !== undefined;
    const hasFrameHeight = attrs.frameHeight !== undefined;

    const frameX = hasFrameX ? parseXmlInt(attrs.frameX, "frameX", ctx) : 0;
    const frameY = hasFrameY ? parseXmlInt(attrs.frameY, "frameY", ctx) : 0;
    const originalWidth = hasFrameWidth ? parseXmlInt(attrs.frameWidth, "frameWidth", ctx) : width;
    const originalHeight = hasFrameHeight ? parseXmlInt(attrs.frameHeight, "frameHeight", ctx) : height;

    // Sparrow frameX/frameY are negative top-down offsets of the trimmed rect inside the original frame.
    const offsetX = frameX === 0 ? 0 : -frameX;
    const offsetY = frameY === 0 ? 0 : -frameY;
    const hasFrameAttrs = hasFrameX || hasFrameY || hasFrameWidth || hasFrameHeight;
    const trimmed = Boolean(
      hasFrameAttrs &&
        (offsetX !== 0 || offsetY !== 0 || originalWidth !== width || originalHeight !== height)
    );

    regions.push(
      normalizeRegion({
        name,
        x,
        y,
        width,
        height,
        rotation,
        trimmed,
        offsetX,
        offsetY,
        originalWidth,
        originalHeight
      })
    );
  }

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

module.exports = {
  parseSparrowXml
};
