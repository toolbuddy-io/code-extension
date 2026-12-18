"use strict";

// MaxRects atlas layout, ported line for line from the ToolBuddy web Texture Packer
// (toolbuddy.io/texturepacker, lib/texturepacker.ts `packTextureAtlases`) so the web tool,
// this package and the VS Code extension place sprites identically for the same input.

const { createCodedError } = require("./model");

const MAX_RECTS_HEURISTICS = ["bssf", "baf", "blsf", "bl", "cp"];

function nextPowerOfTwo(value) {
  let current = 1;
  while (current < value) {
    current *= 2;
  }
  return current;
}

function resolvePackedDimension(value, max, powerOfTwo) {
  const normalized = Math.max(1, Math.min(value, max));
  return powerOfTwo ? Math.min(nextPowerOfTwo(normalized), max) : normalized;
}

function intersectsRect(left, right) {
  return !(
    right.x >= left.x + left.width ||
    right.x + right.width <= left.x ||
    right.y >= left.y + left.height ||
    right.y + right.height <= left.y
  );
}

function rectContains(outer, inner) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function pruneFreeRects(rectangles) {
  const pruned = [...rectangles];
  for (let index = 0; index < pruned.length; index += 1) {
    const current = pruned[index];
    let removeCurrent = false;
    for (let compareIndex = index + 1; compareIndex < pruned.length; compareIndex += 1) {
      const other = pruned[compareIndex];
      if (rectContains(other, current)) {
        removeCurrent = true;
        break;
      }
      if (rectContains(current, other)) {
        pruned.splice(compareIndex, 1);
        compareIndex -= 1;
      }
    }
    if (removeCurrent) {
      pruned.splice(index, 1);
      index -= 1;
    }
  }
  return pruned;
}

function splitFreeRects(freeRects, placedRect) {
  const nextFreeRects = [];
  for (const freeRect of freeRects) {
    if (!intersectsRect(freeRect, placedRect)) {
      nextFreeRects.push(freeRect);
      continue;
    }
    const freeRight = freeRect.x + freeRect.width;
    const freeBottom = freeRect.y + freeRect.height;
    const placedRight = placedRect.x + placedRect.width;
    const placedBottom = placedRect.y + placedRect.height;

    if (placedRect.x > freeRect.x) {
      nextFreeRects.push({ x: freeRect.x, y: freeRect.y, width: placedRect.x - freeRect.x, height: freeRect.height });
    }
    if (placedRight < freeRight) {
      nextFreeRects.push({ x: placedRight, y: freeRect.y, width: freeRight - placedRight, height: freeRect.height });
    }
    if (placedRect.y > freeRect.y) {
      nextFreeRects.push({ x: freeRect.x, y: freeRect.y, width: freeRect.width, height: placedRect.y - freeRect.y });
    }
    if (placedBottom < freeBottom) {
      nextFreeRects.push({ x: freeRect.x, y: placedBottom, width: freeRect.width, height: freeBottom - placedBottom });
    }
  }
  return pruneFreeRects(nextFreeRects.filter((rect) => rect.width > 0 && rect.height > 0));
}

function overlapLength(startA, endA, startB, endB) {
  return Math.max(0, Math.min(endA, endB) - Math.max(startA, startB));
}

function computeContactScore(candidate, usedRects, bounds) {
  let score = 0;
  const candidateRight = candidate.x + candidate.width;
  const candidateBottom = candidate.y + candidate.height;
  const boundsRight = bounds.x + bounds.width;
  const boundsBottom = bounds.y + bounds.height;

  if (candidate.x === bounds.x) score += candidate.height;
  if (candidateRight === boundsRight) score += candidate.height;
  if (candidate.y === bounds.y) score += candidate.width;
  if (candidateBottom === boundsBottom) score += candidate.width;

  for (const usedRect of usedRects) {
    const usedRight = usedRect.x + usedRect.width;
    const usedBottom = usedRect.y + usedRect.height;
    if (usedRight === candidate.x || usedRect.x === candidateRight) {
      score += overlapLength(usedRect.y, usedBottom, candidate.y, candidateBottom);
    }
    if (usedBottom === candidate.y || usedRect.y === candidateBottom) {
      score += overlapLength(usedRect.x, usedRight, candidate.x, candidateRight);
    }
  }
  return score;
}

function comparePlacementForHeuristic(heuristic, candidate, best) {
  if (heuristic === "cp") {
    if (candidate.scoreContact !== best.scoreContact) return candidate.scoreContact > best.scoreContact;
    if (candidate.scoreArea !== best.scoreArea) return candidate.scoreArea < best.scoreArea;
    if (candidate.scoreShortSide !== best.scoreShortSide) return candidate.scoreShortSide < best.scoreShortSide;
    if (candidate.scoreLongSide !== best.scoreLongSide) return candidate.scoreLongSide < best.scoreLongSide;
  } else if (heuristic === "bssf") {
    if (candidate.scoreShortSide !== best.scoreShortSide) return candidate.scoreShortSide < best.scoreShortSide;
    if (candidate.scoreLongSide !== best.scoreLongSide) return candidate.scoreLongSide < best.scoreLongSide;
    if (candidate.scoreArea !== best.scoreArea) return candidate.scoreArea < best.scoreArea;
  } else if (heuristic === "blsf") {
    if (candidate.scoreLongSide !== best.scoreLongSide) return candidate.scoreLongSide < best.scoreLongSide;
    if (candidate.scoreShortSide !== best.scoreShortSide) return candidate.scoreShortSide < best.scoreShortSide;
    if (candidate.scoreArea !== best.scoreArea) return candidate.scoreArea < best.scoreArea;
  } else if (heuristic === "bl") {
    if (candidate.y !== best.y) return candidate.y < best.y;
    if (candidate.x !== best.x) return candidate.x < best.x;
    if (candidate.scoreShortSide !== best.scoreShortSide) return candidate.scoreShortSide < best.scoreShortSide;
    if (candidate.scoreLongSide !== best.scoreLongSide) return candidate.scoreLongSide < best.scoreLongSide;
    if (candidate.scoreArea !== best.scoreArea) return candidate.scoreArea < best.scoreArea;
  } else {
    if (candidate.scoreArea !== best.scoreArea) return candidate.scoreArea < best.scoreArea;
    if (candidate.scoreShortSide !== best.scoreShortSide) return candidate.scoreShortSide < best.scoreShortSide;
    if (candidate.scoreLongSide !== best.scoreLongSide) return candidate.scoreLongSide < best.scoreLongSide;
  }
  if (candidate.y !== best.y) return candidate.y < best.y;
  if (candidate.x !== best.x) return candidate.x < best.x;
  return !candidate.rotated && best.rotated;
}

function findBestAtlasPlacement(freeRects, width, height, allowRotation, heuristic, usedRects, bounds) {
  let bestPlacement = null;
  for (const freeRect of freeRects) {
    const orientations =
      allowRotation && width !== height
        ? [
            { width, height, rotated: false },
            { width: height, height: width, rotated: true }
          ]
        : [{ width, height, rotated: false }];

    for (const orientation of orientations) {
      if (orientation.width > freeRect.width || orientation.height > freeRect.height) {
        continue;
      }
      const leftoverWidth = freeRect.width - orientation.width;
      const leftoverHeight = freeRect.height - orientation.height;
      const placedRect = { x: freeRect.x, y: freeRect.y, width: orientation.width, height: orientation.height };
      const candidatePlacement = {
        ...placedRect,
        rotated: orientation.rotated,
        scoreArea: freeRect.width * freeRect.height - orientation.width * orientation.height,
        scoreShortSide: Math.min(leftoverWidth, leftoverHeight),
        scoreLongSide: Math.max(leftoverWidth, leftoverHeight),
        scoreContact: computeContactScore(placedRect, usedRects, bounds)
      };
      if (!bestPlacement || comparePlacementForHeuristic(heuristic, candidatePlacement, bestPlacement)) {
        bestPlacement = candidatePlacement;
      }
    }
  }
  return bestPlacement;
}

const ORDER_VARIANTS = [
  { name: "input", compare: (_l, _r, li, ri) => li - ri },
  {
    name: "area-desc",
    compare: (l, r, li, ri) =>
      r.boxWidth * r.boxHeight - l.boxWidth * l.boxHeight ||
      Math.max(r.boxWidth, r.boxHeight) - Math.max(l.boxWidth, l.boxHeight) ||
      r.boxWidth + r.boxHeight - (l.boxWidth + l.boxHeight) ||
      li - ri
  },
  {
    name: "max-side-desc",
    compare: (l, r, li, ri) =>
      Math.max(r.boxWidth, r.boxHeight) - Math.max(l.boxWidth, l.boxHeight) ||
      r.boxWidth * r.boxHeight - l.boxWidth * l.boxHeight ||
      r.boxWidth + r.boxHeight - (l.boxWidth + l.boxHeight) ||
      li - ri
  },
  {
    name: "perimeter-desc",
    compare: (l, r, li, ri) =>
      r.boxWidth + r.boxHeight - (l.boxWidth + l.boxHeight) ||
      r.boxWidth * r.boxHeight - l.boxWidth * l.boxHeight ||
      Math.max(r.boxWidth, r.boxHeight) - Math.max(l.boxWidth, l.boxHeight) ||
      li - ri
  },
  {
    name: "height-desc",
    compare: (l, r, li, ri) =>
      r.boxHeight - l.boxHeight ||
      r.boxWidth - l.boxWidth ||
      r.boxWidth * r.boxHeight - l.boxWidth * l.boxHeight ||
      li - ri
  },
  {
    name: "width-desc",
    compare: (l, r, li, ri) =>
      r.boxWidth - l.boxWidth ||
      r.boxHeight - l.boxHeight ||
      r.boxWidth * r.boxHeight - l.boxWidth * l.boxHeight ||
      li - ri
  }
];

function buildOrderVariants(items) {
  const indexed = items.map((item, index) => ({ item, index }));
  const built = [];
  const seen = new Set();
  for (const variant of ORDER_VARIANTS) {
    const ordered = [...indexed]
      .sort((l, r) => variant.compare(l.item, r.item, l.index, r.index))
      .map((entry) => entry.item);
    const signature = ordered.map((entry) => entry.id).join("|");
    if (!seen.has(signature)) {
      seen.add(signature);
      built.push({ name: variant.name, ordered });
    }
  }
  return built;
}

function computeUniqueFrameArea(frames) {
  const seen = new Set();
  let area = 0;
  for (const frame of frames) {
    const key = `${frame.atlasIndex}:${frame.x}:${frame.y}:${frame.width}:${frame.height}`;
    if (!seen.has(key)) {
      seen.add(key);
      area += frame.width * frame.height;
    }
  }
  return area;
}

function isBetterAttempt(candidate, best) {
  if (candidate.atlasCount !== best.atlasCount) return candidate.atlasCount < best.atlasCount;
  if (candidate.totalAtlasArea !== best.totalAtlasArea) return candidate.totalAtlasArea < best.totalAtlasArea;
  if (candidate.totalWaste !== best.totalWaste) return candidate.totalWaste < best.totalWaste;
  if (candidate.usedPixelArea !== best.usedPixelArea) return candidate.usedPixelArea > best.usedPixelArea;
  if (candidate.averageOccupancy !== best.averageOccupancy) return candidate.averageOccupancy > best.averageOccupancy;
  return candidate.key < best.key;
}

/**
 * Lay out candidate boxes on as few, as small atlas pages as possible.
 *
 * @param {object[]} candidates  each `{ id, exportKey, boxWidth, boxHeight, contentWidth, contentHeight,
 *   duplicateKey? }` plus any fields to carry onto the frame (copied as `candidate`).
 * @param {object} layout  `{ borderPadding, shapePadding, extrude, maxWidth, maxHeight, fixedWidth, fixedHeight,
 *   powerOfTwo, squareOnly, multipack, allowRotation, heuristic }`
 * @returns {{ index: number, width: number, height: number, frames: object[] }[]}
 */
function layoutAtlases(candidates, layout) {
  const { borderPadding, shapePadding, extrude } = layout;
  const atlasMaxWidth = layout.fixedWidth || layout.maxWidth;
  const atlasMaxHeight = layout.fixedHeight || layout.maxHeight;
  const rootWidth = atlasMaxWidth - borderPadding * 2;
  const rootHeight = atlasMaxHeight - borderPadding * 2;

  if (!candidates.length) {
    return [];
  }
  if (rootWidth < 1 || rootHeight < 1) {
    throw createCodedError(
      "Atlas padding leaves no drawable area. Reduce border padding or increase atlas size.",
      "PACK_FAILED"
    );
  }

  const oversize = candidates.filter((c) => {
    const fitsUpright = c.boxWidth <= rootWidth && c.boxHeight <= rootHeight;
    const fitsRotated = layout.allowRotation && c.boxHeight <= rootWidth && c.boxWidth <= rootHeight;
    return !fitsUpright && !fitsRotated;
  });
  if (oversize.length) {
    const more = oversize.length > 1 ? ` ${oversize.length - 1} more sprite(s) are also too large.` : "";
    throw createCodedError(
      `${oversize[0].exportKey} is larger than the configured atlas size. Increase the atlas max size or trim settings.${more}`,
      "SPRITE_TOO_LARGE"
    );
  }

  const candidateIndexById = new Map(candidates.map((c, index) => [c.id, index]));
  const atlasBounds = { x: borderPadding, y: borderPadding, width: rootWidth, height: rootHeight };
  const heuristics = layout.heuristic && layout.heuristic !== "auto" ? [layout.heuristic] : MAX_RECTS_HEURISTICS;

  function runSearchAttempt(ordered, heuristic) {
    const workingAtlases = [];
    const duplicateFrames = new Map();

    function place(candidate, atlas) {
      const placement = findBestAtlasPlacement(
        atlas.freeRects,
        candidate.boxWidth,
        candidate.boxHeight,
        layout.allowRotation,
        heuristic,
        atlas.usedRects,
        atlasBounds
      );
      if (!placement) {
        return null;
      }
      const placedRect = { x: placement.x, y: placement.y, width: placement.width, height: placement.height };
      atlas.freeRects = splitFreeRects(atlas.freeRects, placedRect);
      atlas.usedRects.push(placedRect);
      const frame = {
        id: candidate.id,
        exportKey: candidate.exportKey,
        candidate,
        atlasIndex: atlas.index,
        x: placement.x + shapePadding + extrude,
        y: placement.y + shapePadding + extrude,
        width: placement.rotated ? candidate.contentHeight : candidate.contentWidth,
        height: placement.rotated ? candidate.contentWidth : candidate.contentHeight,
        rotated: placement.rotated
      };
      atlas.frames.push(frame);
      if (candidate.duplicateKey) {
        duplicateFrames.set(candidate.duplicateKey, frame);
      }
      return frame;
    }

    for (const candidate of ordered) {
      if (candidate.duplicateKey) {
        const existing = duplicateFrames.get(candidate.duplicateKey);
        if (existing) {
          workingAtlases[existing.atlasIndex].frames.push({
            ...existing,
            id: candidate.id,
            exportKey: candidate.exportKey,
            candidate
          });
          continue;
        }
      }

      let placed = null;
      for (const atlas of workingAtlases) {
        placed = place(candidate, atlas);
        if (placed) break;
      }
      if (placed) continue;

      if (workingAtlases.length > 0 && !layout.multipack) {
        return { status: "needs-multipack" };
      }
      const next = { index: workingAtlases.length, freeRects: [{ ...atlasBounds }], usedRects: [], frames: [] };
      workingAtlases.push(next);
      if (!place(candidate, next)) {
        return { status: "failed" };
      }
    }
    return { status: "ok", workingAtlases };
  }

  function sizePage(frames) {
    const usedWidth = Math.max(
      ...frames.map((f) => f.x + f.width + shapePadding + extrude + borderPadding),
      borderPadding * 2 || 1
    );
    const usedHeight = Math.max(
      ...frames.map((f) => f.y + f.height + shapePadding + extrude + borderPadding),
      borderPadding * 2 || 1
    );
    const fittedWidth = layout.fixedWidth || resolvePackedDimension(usedWidth, atlasMaxWidth, layout.powerOfTwo);
    const fittedHeight = layout.fixedHeight || resolvePackedDimension(usedHeight, atlasMaxHeight, layout.powerOfTwo);
    const squareSize = Math.max(fittedWidth, fittedHeight);
    const width = layout.fixedWidth || (layout.squareOnly ? squareSize : fittedWidth);
    const height = layout.fixedHeight || (layout.squareOnly ? squareSize : fittedHeight);
    const area = width * height;
    return { width, height, occupancy: area ? computeUniqueFrameArea(frames) / area : 0 };
  }

  let best = null;
  let blockedByMultipack = false;
  for (const variant of buildOrderVariants(candidates)) {
    for (const heuristic of heuristics) {
      const attempt = runSearchAttempt(variant.ordered, heuristic);
      if (attempt.status === "needs-multipack") {
        blockedByMultipack = true;
        continue;
      }
      if (attempt.status !== "ok") {
        continue;
      }
      const atlases = attempt.workingAtlases.map((atlas) => ({
        index: atlas.index,
        frames: atlas.frames,
        ...sizePage(atlas.frames)
      }));
      const totalAtlasArea = atlases.reduce((sum, a) => sum + a.width * a.height, 0);
      const usedPixelArea = atlases.reduce((sum, a) => sum + computeUniqueFrameArea(a.frames), 0);
      const ranked = {
        atlases,
        key: `${variant.name}:${heuristic}`,
        atlasCount: atlases.length,
        totalAtlasArea,
        usedPixelArea,
        totalWaste: totalAtlasArea - usedPixelArea,
        averageOccupancy: atlases.reduce((sum, a) => sum + a.occupancy, 0) / atlases.length
      };
      if (!best || isBetterAttempt(ranked, best)) {
        best = ranked;
      }
    }
  }

  if (!best) {
    if (blockedByMultipack) {
      throw createCodedError(
        "The sprites exceed one atlas. Increase atlas size or enable multipack.",
        "PACK_FAILED"
      );
    }
    throw createCodedError(`Could not pack the sprites into a ${atlasMaxWidth}x${atlasMaxHeight} atlas.`, "PACK_FAILED");
  }

  return best.atlases.map((atlas) => {
    const frames = [...atlas.frames].sort((l, r) => {
      const li = candidateIndexById.get(l.id) ?? Number.MAX_SAFE_INTEGER;
      const ri = candidateIndexById.get(r.id) ?? Number.MAX_SAFE_INTEGER;
      if (li !== ri) return li - ri;
      if (l.y !== r.y) return l.y - r.y;
      if (l.x !== r.x) return l.x - r.x;
      return l.exportKey.localeCompare(r.exportKey);
    });
    const { width, height } = sizePage(frames);
    return { index: atlas.index, width, height, frames };
  });
}

module.exports = {
  MAX_RECTS_HEURISTICS,
  layoutAtlases
};
