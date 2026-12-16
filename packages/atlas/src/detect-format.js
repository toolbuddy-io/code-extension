"use strict";

const { parseXml } = require("./xml");

const LIBGDX_KEY_REGEX = /^\s*(bounds|offsets|xy|size|orig|offset|rotate|index|format|filter|repeat|pma|scale)\s*:/;

/**
 * Cocos2d-JS JSON carries the plist dictionary: a `metadata` key (TexturePacker JSON uses
 * `meta`) or frames whose rects are strings ("{{x,y},{w,h}}") or format 0 numeric fields.
 * @param {object} parsed
 * @returns {boolean}
 */
function isCocosJson(parsed) {
  if (parsed.metadata && typeof parsed.metadata === "object") {
    return true;
  }
  const first = Object.values(parsed.frames)[0];
  if (!first || typeof first !== "object") {
    return false;
  }
  return (
    typeof first.frame === "string" ||
    typeof first.textureRect === "string" ||
    (first.frame === undefined && typeof first.x === "number" && typeof first.width === "number")
  );
}

/**
 * Detect the format of an atlas text string.
 * @param {string} text
 * @returns {"libgdx" | "texturepacker-hash" | "texturepacker-array" | "sparrow-xml" | "cocos-plist" | "cocos-json" | null}
 */
function detectAtlasFormat(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  if (trimmed[0] === "<") {
    try {
      const root = parseXml(trimmed);
      if (root.tag === "TextureAtlas") {
        return "sparrow-xml";
      }
      if (root.tag === "plist" && root.children.length === 1 && root.children[0].tag === "dict") {
        const dictChildren = root.children[0].children;
        for (let i = 0; i < dictChildren.length; i += 2) {
          const keyNode = dictChildren[i];
          const valNode = dictChildren[i + 1];
          if (
            keyNode &&
            keyNode.tag === "key" &&
            keyNode.text === "frames" &&
            valNode &&
            valNode.tag === "dict"
          ) {
            return "cocos-plist";
          }
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  if (trimmed[0] === "{" || trimmed[0] === "[") {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        if (parsed.length > 0 && parsed[0] && typeof parsed[0] === "object" && parsed[0].frame) {
          return "texturepacker-array";
        }
        return null;
      }
      if (parsed && typeof parsed === "object" && "frames" in parsed) {
        if (Array.isArray(parsed.frames)) {
          return "texturepacker-array";
        }
        if (parsed.frames && typeof parsed.frames === "object") {
          return isCocosJson(parsed) ? "cocos-json" : "texturepacker-hash";
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  const lines = trimmed.split(/\r?\n/);
  if (lines.length < 2) return null;

  let hasNonKeyHeaderLine = false;
  let hasLibgdxProperty = false;

  for (const line of lines) {
    if (!line.trim()) continue;
    if (LIBGDX_KEY_REGEX.test(line)) {
      if (hasNonKeyHeaderLine) {
        hasLibgdxProperty = true;
      }
    } else if (!line.includes(":")) {
      hasNonKeyHeaderLine = true;
    }
  }

  return hasNonKeyHeaderLine && hasLibgdxProperty ? "libgdx" : null;
}

module.exports = {
  detectAtlasFormat
};
