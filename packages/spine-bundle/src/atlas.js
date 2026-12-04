"use strict";

function normalizePathPart(input) {
  return String(input || "").replace(/\\/g, "/");
}

function normalizeAtlasText(atlasText) {
  const withoutBom = String(atlasText || "").replace(/^\uFEFF/, "");
  const normalizedNewlines = withoutBom.replace(/\r\n?/g, "\n");
  const lines = normalizedNewlines.split("\n");
  while (lines.length > 0 && lines[0].trim() === "") {
    lines.shift();
  }
  return lines.join("\n");
}

function parseNumberList(rawValue) {
  const parts = String(rawValue || "")
    .split(",")
    .map((part) => Number(part.trim()));
  if (parts.some((value) => !Number.isFinite(value))) {
    return null;
  }
  return parts;
}

function parseRotateValue(rawValue) {
  const trimmed = String(rawValue || "").trim().toLowerCase();
  if (trimmed === "true") {
    return true;
  }
  if (trimmed === "false") {
    return false;
  }
  const numeric = Number(trimmed);
  return Number.isFinite(numeric) ? numeric : trimmed;
}

function finalizePendingBounds(region, pendingXy, pendingSize) {
  if (!region || region.bounds || !pendingXy || !pendingSize) {
    return;
  }
  region.bounds = {
    x: pendingXy[0],
    y: pendingXy[1],
    width: pendingSize[0],
    height: pendingSize[1],
  };
}

/**
 * Parse a Spine .atlas file (both 3.x and 4.x formats) into pages and regions.
 */
function parseAtlas(text) {
  const normalized = normalizeAtlasText(text);
  if (!normalized.trim()) {
    return { pages: [] };
  }

  const lines = normalized.split("\n");
  const pages = [];
  let currentPage = null;
  let currentRegion = null;
  let pendingXy = null;
  let pendingSize = null;

  const flushRegion = () => {
    if (currentRegion) {
      finalizePendingBounds(currentRegion, pendingXy, pendingSize);
    }
    currentRegion = null;
    pendingXy = null;
    pendingSize = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushRegion();
      currentPage = null;
      continue;
    }

    const colonIndex = line.indexOf(":");
    const isIndented = /^\s/.test(rawLine);

    if (!currentPage) {
      if (colonIndex === -1 && !isIndented) {
        currentPage = {
          name: normalizePathPart(line),
          regions: [],
        };
        pages.push(currentPage);
      }
      continue;
    }

    if (colonIndex !== -1) {
      const key = line.slice(0, colonIndex).trim().toLowerCase();
      const value = line.slice(colonIndex + 1).trim();

      if (!currentRegion) {
        if (key === "size") {
          const dims = parseNumberList(value);
          if (dims && dims.length >= 2) {
            currentPage.size = { width: dims[0], height: dims[1] };
          }
        } else if (key === "format") {
          currentPage.format = value;
        } else if (key === "filter") {
          currentPage.filter = value;
        } else if (key === "repeat") {
          currentPage.repeat = value;
        }
        continue;
      }

      if (key === "bounds") {
        const nums = parseNumberList(value);
        if (nums && nums.length >= 4) {
          currentRegion.bounds = {
            x: nums[0],
            y: nums[1],
            width: nums[2],
            height: nums[3],
          };
        }
      } else if (key === "xy") {
        const nums = parseNumberList(value);
        if (nums && nums.length >= 2) {
          pendingXy = [nums[0], nums[1]];
          finalizePendingBounds(currentRegion, pendingXy, pendingSize);
        }
      } else if (key === "size") {
        const nums = parseNumberList(value);
        if (nums && nums.length >= 2) {
          pendingSize = [nums[0], nums[1]];
          finalizePendingBounds(currentRegion, pendingXy, pendingSize);
        }
      } else if (key === "rotate") {
        currentRegion.rotate = parseRotateValue(value);
      } else if (key === "index") {
        const idx = Number.parseInt(value, 10);
        if (Number.isFinite(idx)) {
          currentRegion.index = idx;
        }
      }
      continue;
    }

    if (!isIndented) {
      flushRegion();
      currentRegion = { name: line };
      currentPage.regions.push(currentRegion);
    }
  }

  flushRegion();
  return { pages };
}

function detectPremultipliedAlpha(atlasFileName, atlasText, imageRefs) {
  if (/(^|[_-])pma([_.-]|$)/i.test(atlasFileName)) {
    return true;
  }
  if (/(^|\n)\s*pma\s*:\s*true\s*($|\n)/i.test(String(atlasText || ""))) {
    return true;
  }
  return (imageRefs || []).some((name) => /(^|[_-])pma([_.-]|$)/i.test(name));
}

module.exports = {
  normalizePathPart,
  normalizeAtlasText,
  parseAtlas,
  detectPremultipliedAlpha,
};
