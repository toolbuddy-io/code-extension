"use strict";

const { decodeImage } = require("./image");
const { createCodedError, normalizeRegion } = require("./model");

function toDetectedRegion(index, box) {
  const name = `sprite_${String(index).padStart(3, "0")}`;
  return normalizeRegion({
    name,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    rotated: false,
    trimmed: false,
    offsetX: 0,
    offsetY: 0,
    originalWidth: box.width,
    originalHeight: box.height
  });
}

function hasVisiblePixel(img, x, y, w, h, alphaThreshold) {
  const { width, data } = img;
  for (let py = y; py < y + h; py++) {
    const rowBase = py * width;
    for (let px = x; px < x + w; px++) {
      if (data[(rowBase + px) * 4 + 3] >= alphaThreshold) {
        return true;
      }
    }
  }
  return false;
}

function boxesWithinDistance(a, b, dist) {
  const ax2 = a.x + a.width;
  const ay2 = a.y + a.height;
  const bx2 = b.x + b.width;
  const by2 = b.y + b.height;

  const gapX = Math.max(0, Math.max(a.x, b.x) - Math.min(ax2, bx2));
  const gapY = Math.max(0, Math.max(a.y, b.y) - Math.min(ay2, by2));
  return gapX <= dist && gapY <= dist;
}

function mergeNearbyBoxes(boxes, mergeDistance) {
  if (mergeDistance <= 0 || boxes.length <= 1) return boxes;

  const merged = boxes.map((b) => ({ ...b }));
  let changed = true;

  while (changed) {
    changed = false;
    for (let i = 0; i < merged.length; i++) {
      if (!merged[i]) continue;
      for (let j = i + 1; j < merged.length; j++) {
        if (!merged[j]) continue;
        if (boxesWithinDistance(merged[i], merged[j], mergeDistance)) {
          const x1 = Math.min(merged[i].x, merged[j].x);
          const y1 = Math.min(merged[i].y, merged[j].y);
          const x2 = Math.max(merged[i].x + merged[i].width, merged[j].x + merged[j].width);
          const y2 = Math.max(merged[i].y + merged[i].height, merged[j].y + merged[j].height);
          merged[i] = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
          merged[j] = null;
          changed = true;
        }
      }
    }
  }

  return merged.filter(Boolean);
}

/**
 * Sort bounding boxes top-to-bottom, grouping boxes with vertical overlap
 * into rows and sorting left-to-right within each row.
 */
function sortBoxesByRows(boxes) {
  if (boxes.length <= 1) return boxes.slice();

  const byY = boxes.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const sorted = [];
  let row = [byY[0]];
  let rowBottom = byY[0].y + byY[0].height;

  for (let i = 1; i < byY.length; i++) {
    const box = byY[i];
    if (box.y < rowBottom) {
      row.push(box);
      rowBottom = Math.max(rowBottom, box.y + box.height);
    } else {
      row.sort((a, b) => a.x - b.x || a.y - b.y);
      sorted.push(...row);
      row = [box];
      rowBottom = box.y + box.height;
    }
  }

  row.sort((a, b) => a.x - b.x || a.y - b.y);
  sorted.push(...row);
  return sorted;
}

function detectAlphaSprites(img, options) {
  const alphaThreshold = options.alphaThreshold ?? 1;
  const minSize = options.minSize ?? 2;
  const padding = options.padding ?? 0;
  const mergeDistance = options.mergeDistance ?? 0;

  const { width, height, data } = img;
  const total = width * height;
  const visited = new Uint8Array(total);
  let stack = new Int32Array(1024);

  const rawBoxes = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const startIdx = y * width + x;
      if (visited[startIdx] || data[startIdx * 4 + 3] < alphaThreshold) {
        continue;
      }

      visited[startIdx] = 1;
      let sp = 0;
      stack[sp++] = startIdx;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (sp > 0) {
        const idx = stack[--sp];
        const cy = Math.floor(idx / width);
        const cx = idx - cy * width;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const nyMin = cy > 0 ? cy - 1 : 0;
        const nyMax = cy < height - 1 ? cy + 1 : height - 1;
        const nxMin = cx > 0 ? cx - 1 : 0;
        const nxMax = cx < width - 1 ? cx + 1 : width - 1;

        for (let ny = nyMin; ny <= nyMax; ny++) {
          const rowBase = ny * width;
          for (let nx = nxMin; nx <= nxMax; nx++) {
            const nIdx = rowBase + nx;
            if (!visited[nIdx] && data[nIdx * 4 + 3] >= alphaThreshold) {
              visited[nIdx] = 1;
              if (sp >= stack.length) {
                const next = new Int32Array(stack.length * 2);
                next.set(stack);
                stack = next;
              }
              stack[sp++] = nIdx;
            }
          }
        }
      }

      rawBoxes.push({
        x: minX,
        y: minY,
        width: maxX - minX + 1,
        height: maxY - minY + 1
      });
    }
  }

  const merged = mergeNearbyBoxes(rawBoxes, mergeDistance);
  const filtered = merged.filter((b) => b.width >= minSize && b.height >= minSize);

  const padded = padding > 0
    ? filtered.map((b) => {
        const x1 = Math.max(0, b.x - padding);
        const y1 = Math.max(0, b.y - padding);
        const x2 = Math.min(width, b.x + b.width + padding);
        const y2 = Math.min(height, b.y + b.height + padding);
        return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
      })
    : filtered;

  const sorted = sortBoxesByRows(padded);
  return sorted.map((box, idx) => toDetectedRegion(idx, box));
}

function detectGridSprites(img, options) {
  const marginX = options.marginX ?? 0;
  const marginY = options.marginY ?? 0;
  const spacingX = options.spacingX ?? 0;
  const spacingY = options.spacingY ?? 0;
  const skipEmpty = options.skipEmpty !== false;
  const alphaThreshold = options.alphaThreshold ?? 1;

  const boxes = [];

  if (options.columns !== undefined || options.rows !== undefined) {
    const columns = options.columns;
    const rows = options.rows;
    if (!Number.isInteger(columns) || columns <= 0 || !Number.isInteger(rows) || rows <= 0) {
      throw createCodedError("Grid mode with columns/rows requires positive integers", "INVALID_OPTIONS");
    }

    const cellWidth = Math.floor((img.width - 2 * marginX - (columns - 1) * spacingX) / columns);
    const cellHeight = Math.floor((img.height - 2 * marginY - (rows - 1) * spacingY) / rows);
    if (cellWidth <= 0 || cellHeight <= 0) {
      throw createCodedError("Computed grid cell dimensions must be positive", "INVALID_OPTIONS");
    }

    for (let r = 0; r < rows; r++) {
      const y = marginY + r * (cellHeight + spacingY);
      for (let c = 0; c < columns; c++) {
        const x = marginX + c * (cellWidth + spacingX);
        if (x + cellWidth > img.width || y + cellHeight > img.height) continue;
        if (!skipEmpty || hasVisiblePixel(img, x, y, cellWidth, cellHeight, alphaThreshold)) {
          boxes.push({ x, y, width: cellWidth, height: cellHeight });
        }
      }
    }
  } else if (options.cellWidth !== undefined || options.cellHeight !== undefined) {
    const cellWidth = options.cellWidth;
    const cellHeight = options.cellHeight;
    if (!Number.isInteger(cellWidth) || cellWidth <= 0 || !Number.isInteger(cellHeight) || cellHeight <= 0) {
      throw createCodedError("Grid mode with cellWidth/cellHeight requires positive integers", "INVALID_OPTIONS");
    }

    for (let y = marginY; y + cellHeight <= img.height; y += cellHeight + spacingY) {
      for (let x = marginX; x + cellWidth <= img.width; x += cellWidth + spacingX) {
        if (!skipEmpty || hasVisiblePixel(img, x, y, cellWidth, cellHeight, alphaThreshold)) {
          boxes.push({ x, y, width: cellWidth, height: cellHeight });
        }
      }
    }
  } else {
    throw createCodedError(
      "Grid mode requires either { columns, rows } or { cellWidth, cellHeight }",
      "INVALID_OPTIONS"
    );
  }

  return boxes.map((box, idx) => toDetectedRegion(idx, box));
}

/**
 * Detect sprite regions from a PNG or JPEG sprite sheet without an atlas file.
 * @param {Buffer | Uint8Array} imageBuffer
 * @param {object} [options]
 * @returns {object[]}
 */
function detectSprites(imageBuffer, options = {}) {
  const mode = options.mode ?? "alpha";
  const img = decodeImage(imageBuffer);

  if (mode === "alpha") {
    return detectAlphaSprites(img, options);
  }
  if (mode === "grid") {
    return detectGridSprites(img, options);
  }

  throw createCodedError(`Unsupported detectSprites mode "${mode}"; expected "alpha" or "grid"`, "INVALID_OPTIONS");
}

module.exports = {
  detectSprites
};
