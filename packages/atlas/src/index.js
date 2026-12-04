"use strict";

const { parseLibgdxAtlas, writeLibgdxAtlas } = require("./libgdx");
const { parseTexturePackerJson, writeTexturePackerJson } = require("./texturepacker");
const { parseSparrowXml } = require("./sparrow");
const { parseCocosPlist } = require("./cocos");
const { detectAtlasFormat } = require("./detect-format");
const { unpackAtlas } = require("./unpack");
const { detectSprites } = require("./detect-sprites");

module.exports = {
  parseLibgdxAtlas,
  writeLibgdxAtlas,
  parseTexturePackerJson,
  writeTexturePackerJson,
  parseSparrowXml,
  parseCocosPlist,
  detectAtlasFormat,
  unpackAtlas,
  detectSprites
};
