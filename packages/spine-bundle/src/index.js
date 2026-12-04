"use strict";

const { parseAtlas } = require("./atlas");
const { SUPPORTED_SERIES, parseSkeletonJson } = require("./skeleton");
const { inspectSpineFiles } = require("./inspect");
const { inspectSpineBundle } = require("./bundle");

module.exports = {
  inspectSpineBundle,
  inspectSpineFiles,
  parseAtlas,
  parseSkeletonJson,
  SUPPORTED_SERIES,
};
