"use strict";

const { parseLibgdxAtlas, writeLibgdxAtlas } = require("./libgdx");
const { parseTexturePackerJson, writeTexturePackerJson } = require("./texturepacker");
const { detectAtlasFormat } = require("./detect-format");
const { unpackAtlas } = require("./unpack");
const { detectSprites } = require("./detect-sprites");

module.exports = {
  parseLibgdxAtlas,
  writeLibgdxAtlas,
  parseTexturePackerJson,
  writeTexturePackerJson,
  detectAtlasFormat,
  unpackAtlas,
  detectSprites
};
