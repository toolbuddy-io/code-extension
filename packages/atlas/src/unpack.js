"use strict";

const { decodeImage, encodePng } = require("./image");
const { createCodedError, normalizeRotation } = require("./model");

/**
 * Extract sprite frames from an atlas sheet image buffer.
 * Restores regions stored rotated by `rotation` degrees counter-clockwise
 * (0, 90, 180, or 270) by rotating page pixels clockwise by `rotation`,
 * and restores trimmed transparent margins when `restoreTrim` is true.
 *
 * @param {Buffer | Uint8Array} imageBuffer
 * @param {object[] | { regions: object[] }} regionsOrPage
 * @param {{ restoreTrim?: boolean }} [options]
 * @returns {Array<{ name: string, png: Buffer, width: number, height: number }>}
 */
function unpackAtlas(imageBuffer, regionsOrPage, options = {}) {
  const restoreTrim = options.restoreTrim !== false;

  let regions;
  if (Array.isArray(regionsOrPage)) {
    regions = regionsOrPage;
  } else if (regionsOrPage && typeof regionsOrPage === "object" && Array.isArray(regionsOrPage.regions)) {
    regions = regionsOrPage.regions;
  } else {
    throw createCodedError("Expected a regions array or an atlas page object", "INVALID_ARGUMENT");
  }

  const sheet = decodeImage(imageBuffer);
  const sheetData = sheet.data;
  const sheetW = sheet.width;
  const sheetH = sheet.height;

  const results = [];

  for (const r of regions) {
    const name = String(r.name ?? "");
    const x = Math.trunc(r.x ?? 0);
    const y = Math.trunc(r.y ?? 0);
    const width = Math.trunc(r.width ?? 0);
    const height = Math.trunc(r.height ?? 0);
    const rotation = normalizeRotation(r);
    const offsetX = Math.trunc(r.offsetX ?? 0);
    const offsetY = Math.trunc(r.offsetY ?? 0);
    const originalWidth = Math.trunc(r.originalWidth ?? width);
    const originalHeight = Math.trunc(r.originalHeight ?? height);
    const trimmed = Boolean(
      r.trimmed ||
        offsetX !== 0 ||
        offsetY !== 0 ||
        originalWidth !== width ||
        originalHeight !== height
    );

    const swapped = rotation === 90 || rotation === 270;
    const packedW = swapped ? height : width;
    const packedH = swapped ? width : height;

    if (
      width <= 0 ||
      height <= 0 ||
      x < 0 ||
      y < 0 ||
      x + packedW > sheetW ||
      y + packedH > sheetH
    ) {
      throw createCodedError(
        `Region "${name}" (${x},${y} ${packedW}x${packedH}) is out of bounds for sheet (${sheetW}x${sheetH})`,
        "REGION_OUT_OF_BOUNDS"
      );
    }

    const unrotated = new Uint8Array(width * height * 4);

    if (rotation === 0) {
      for (let dy = 0; dy < height; dy++) {
        const srcStart = ((y + dy) * sheetW + x) * 4;
        const dstStart = dy * width * 4;
        unrotated.set(sheetData.subarray(srcStart, srcStart + width * 4), dstStart);
      }
    } else {
      // Region on the page is rotated `rotation` degrees CCW; restore by rotating CW by `rotation`.
      for (let dy = 0; dy < height; dy++) {
        for (let dx = 0; dx < width; dx++) {
          let sx;
          let sy;
          if (rotation === 90) {
            sx = x + dy;
            sy = y + (width - 1 - dx);
          } else if (rotation === 180) {
            sx = x + (width - 1 - dx);
            sy = y + (height - 1 - dy);
          } else {
            // rotation === 270 (90 degrees CW on page)
            sx = x + (height - 1 - dy);
            sy = y + dx;
          }
          const srcIdx = (sy * sheetW + sx) * 4;
          const dstIdx = (dy * width + dx) * 4;
          unrotated[dstIdx] = sheetData[srcIdx];
          unrotated[dstIdx + 1] = sheetData[srcIdx + 1];
          unrotated[dstIdx + 2] = sheetData[srcIdx + 2];
          unrotated[dstIdx + 3] = sheetData[srcIdx + 3];
        }
      }
    }

    if (restoreTrim && trimmed) {
      if (originalWidth <= 0 || originalHeight <= 0) {
        throw createCodedError(
          `Region "${name}" has invalid original dimensions (${originalWidth}x${originalHeight})`,
          "INVALID_REGION"
        );
      }
      const padded = new Uint8Array(originalWidth * originalHeight * 4);
      for (let dy = 0; dy < height; dy++) {
        const targetY = offsetY + dy;
        if (targetY < 0 || targetY >= originalHeight) continue;
        for (let dx = 0; dx < width; dx++) {
          const targetX = offsetX + dx;
          if (targetX < 0 || targetX >= originalWidth) continue;
          const srcIdx = (dy * width + dx) * 4;
          const dstIdx = (targetY * originalWidth + targetX) * 4;
          padded[dstIdx] = unrotated[srcIdx];
          padded[dstIdx + 1] = unrotated[srcIdx + 1];
          padded[dstIdx + 2] = unrotated[srcIdx + 2];
          padded[dstIdx + 3] = unrotated[srcIdx + 3];
        }
      }
      results.push({
        name,
        png: encodePng(originalWidth, originalHeight, padded),
        width: originalWidth,
        height: originalHeight
      });
    } else {
      results.push({
        name,
        png: encodePng(width, height, unrotated),
        width,
        height
      });
    }
  }

  return results;
}

module.exports = {
  unpackAtlas
};
