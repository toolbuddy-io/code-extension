"use strict";

const { parseLibgdxAtlas, writeLibgdxAtlas } = require("./libgdx");
const { parseTexturePackerJson, writeTexturePackerJson } = require("./texturepacker");
const { parseSparrowXml } = require("./sparrow");
const { parseCocosPlist, parseCocosJson, writeCocosPlist, writeCocosJson } = require("./cocos");
const { detectAtlasFormat } = require("./detect-format");
const { unpackAtlas } = require("./unpack");
const { detectSprites } = require("./detect-sprites");
const { DEFAULT_PACK_OPTIONS, PACK_FORMATS, packSprites, readSpriteFolder } = require("./pack");

module.exports = {
  parseLibgdxAtlas,
  writeLibgdxAtlas,
  parseTexturePackerJson,
  writeTexturePackerJson,
  parseSparrowXml,
  parseCocosPlist,
  parseCocosJson,
  writeCocosPlist,
  writeCocosJson,
  detectAtlasFormat,
  unpackAtlas,
  detectSprites,
  DEFAULT_PACK_OPTIONS,
  PACK_FORMATS,
  packSprites,
  readSpriteFolder
};
