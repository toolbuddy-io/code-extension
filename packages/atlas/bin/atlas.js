#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const pkg = require("../package.json");
const {
  parseLibgdxAtlas,
  writeLibgdxAtlas,
  parseTexturePackerJson,
  writeTexturePackerJson,
  parseSparrowXml,
  parseCocosPlist,
  detectAtlasFormat,
  unpackAtlas,
  detectSprites
} = require("../src/index");

const HELP_TEXT = `atlas v${pkg.version} - Read, convert, and unpack sprite atlases

Usage:
  atlas unpack <image> [--atlas <file>] [--out <dir>] [--grid <cols>x<rows> | --cell <w>x<h>] [--no-restore-trim]
  atlas convert <in> --to libgdx|json-hash|json-array [--style 4.x|3.x] [--out <file>]
  atlas info <file>
  atlas --help
  atlas --version

Exit codes:
  0  Success
  1  Runtime, I/O, or parse error
  2  Invalid CLI usage
`;

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.isUsageError = true;
  }
}

function parseDimensions(raw, flagName) {
  const match = /^(\d+)x(\d+)$/i.exec(raw);
  if (!match) {
    throw new UsageError(`Invalid value "${raw}" for ${flagName}; expected <w>x<h> (positive integers)`);
  }
  const a = Number.parseInt(match[1], 10);
  const b = Number.parseInt(match[2], 10);
  if (a <= 0 || b <= 0) {
    throw new UsageError(`Dimensions for ${flagName} must be positive integers, got "${raw}"`);
  }
  return [a, b];
}

function takeValue(argv, index, flagName) {
  if (index + 1 >= argv.length) {
    throw new UsageError(`Missing value for ${flagName}`);
  }
  return argv[index + 1];
}

function parseAtlasByFormat(text, format) {
  if (format === "libgdx") {
    return parseLibgdxAtlas(text);
  }
  if (format === "texturepacker-hash" || format === "texturepacker-array") {
    return parseTexturePackerJson(text);
  }
  if (format === "sparrow-xml") {
    return parseSparrowXml(text);
  }
  if (format === "cocos-plist") {
    return parseCocosPlist(text);
  }
  throw new Error(
    "Unrecognized atlas format (expected libGDX .atlas, TexturePacker JSON, Sparrow/Starling XML, or Cocos2d PLIST)"
  );
}

function selectPageForImage(atlas, imagePath) {
  if (!atlas.pages.length) {
    throw new Error("Atlas contains no pages");
  }
  if (atlas.pages.length === 1) {
    return atlas.pages[0];
  }
  const base = path.basename(imagePath).toLowerCase();
  const matched = atlas.pages.find((p) => path.basename(p.image || "").toLowerCase() === base);
  return matched || atlas.pages[0];
}

function resolveFramePath(outDir, regionName) {
  const resolvedOut = path.resolve(outDir);
  const cleanRel = String(regionName)
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  if (!cleanRel || cleanRel.split("/").includes("..")) {
    throw new Error(`Unsafe region name "${regionName}"`);
  }
  const withExt = cleanRel.toLowerCase().endsWith(".png") ? cleanRel : `${cleanRel}.png`;
  const target = path.resolve(resolvedOut, withExt);
  if (!target.startsWith(resolvedOut + path.sep)) {
    throw new Error(`Unsafe region output path for "${regionName}"`);
  }
  return target;
}

function runUnpack(args) {
  let imagePath = null;
  let atlasPath = null;
  let outDir = null;
  let grid = null;
  let cell = null;
  let restoreTrim = true;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--atlas") {
      atlasPath = takeValue(args, i++, "--atlas");
    } else if (arg === "--out") {
      outDir = takeValue(args, i++, "--out");
    } else if (arg === "--grid") {
      grid = parseDimensions(takeValue(args, i++, "--grid"), "--grid");
    } else if (arg === "--cell") {
      cell = parseDimensions(takeValue(args, i++, "--cell"), "--cell");
    } else if (arg === "--no-restore-trim") {
      restoreTrim = false;
    } else if (arg.startsWith("-")) {
      throw new UsageError(`Unknown option "${arg}" for unpack`);
    } else if (!imagePath) {
      imagePath = arg;
    } else {
      throw new UsageError(`Unexpected positional argument "${arg}"`);
    }
  }

  if (!imagePath) {
    throw new UsageError("unpack requires an <image> path");
  }
  if (grid && cell) {
    throw new UsageError("Cannot combine --grid and --cell");
  }
  if (atlasPath && (grid || cell)) {
    throw new UsageError("Cannot combine --atlas with --grid or --cell");
  }

  const imageBuffer = fs.readFileSync(imagePath);
  let regions;

  if (atlasPath) {
    const atlasText = fs.readFileSync(atlasPath, "utf8");
    const format = detectAtlasFormat(atlasText);
    const atlas = parseAtlasByFormat(atlasText, format);
    regions = selectPageForImage(atlas, imagePath);
  } else if (grid) {
    regions = detectSprites(imageBuffer, { mode: "grid", columns: grid[0], rows: grid[1] });
  } else if (cell) {
    regions = detectSprites(imageBuffer, { mode: "grid", cellWidth: cell[0], cellHeight: cell[1] });
  } else {
    regions = detectSprites(imageBuffer, { mode: "alpha" });
  }

  const frames = unpackAtlas(imageBuffer, regions, { restoreTrim });

  const baseName = path.basename(imagePath, path.extname(imagePath));
  const targetOutDir = outDir || path.join(path.dirname(imagePath), `${baseName}-frames`);
  fs.mkdirSync(targetOutDir, { recursive: true });

  for (const frame of frames) {
    const outPath = resolveFramePath(targetOutDir, frame.name);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, frame.png);
  }

  process.stdout.write(`Unpacked ${frames.length} frame(s) from ${imagePath} to ${targetOutDir}\n`);
}

function runConvert(args) {
  let inPath = null;
  let toFormat = null;
  let outPath = null;
  let style = "4.x";

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--to") {
      toFormat = takeValue(args, i++, "--to");
    } else if (arg === "--out") {
      outPath = takeValue(args, i++, "--out");
    } else if (arg === "--style") {
      style = takeValue(args, i++, "--style");
    } else if (arg.startsWith("-")) {
      throw new UsageError(`Unknown option "${arg}" for convert`);
    } else if (!inPath) {
      inPath = arg;
    } else {
      throw new UsageError(`Unexpected positional argument "${arg}"`);
    }
  }

  if (!inPath) {
    throw new UsageError("convert requires an <in> atlas file path");
  }
  if (!toFormat) {
    throw new UsageError("convert requires --to libgdx|json-hash|json-array");
  }
  if (toFormat !== "libgdx" && toFormat !== "json-hash" && toFormat !== "json-array") {
    throw new UsageError(`Invalid --to format "${toFormat}"; expected libgdx, json-hash, or json-array`);
  }
  if (style !== "4.x" && style !== "3.x") {
    throw new UsageError(`Invalid --style "${style}"; expected 4.x or 3.x`);
  }

  const rawText = fs.readFileSync(inPath, "utf8");
  const srcFormat = detectAtlasFormat(rawText);
  const atlas = parseAtlasByFormat(rawText, srcFormat);

  let output;
  if (toFormat === "libgdx") {
    output = writeLibgdxAtlas(atlas, { style });
  } else if (toFormat === "json-hash") {
    output = writeTexturePackerJson(atlas, { layout: "hash" });
  } else {
    output = writeTexturePackerJson(atlas, { layout: "array" });
  }

  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, output, "utf8");
    process.stdout.write(`Converted ${inPath} (${srcFormat}) to ${outPath} (${toFormat})\n`);
  } else {
    process.stdout.write(output);
  }
}

function runInfo(args) {
  let filePath = null;
  for (const arg of args) {
    if (arg.startsWith("-")) {
      throw new UsageError(`Unknown option "${arg}" for info`);
    }
    if (!filePath) {
      filePath = arg;
    } else {
      throw new UsageError(`Unexpected positional argument "${arg}"`);
    }
  }

  if (!filePath) {
    throw new UsageError("info requires a <file> path");
  }

  const rawText = fs.readFileSync(filePath, "utf8");
  const format = detectAtlasFormat(rawText);
  const atlas = parseAtlasByFormat(rawText, format);
  const totalRegions = atlas.pages.reduce((sum, p) => sum + p.regions.length, 0);

  process.stdout.write(`Format: ${format}\n`);
  process.stdout.write(`Pages: ${atlas.pages.length}\n`);
  process.stdout.write(`Regions: ${totalRegions}\n`);
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0) {
    process.stderr.write(HELP_TEXT);
    process.exitCode = 2;
    return;
  }

  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(HELP_TEXT);
    process.exitCode = 0;
    return;
  }

  if (argv.includes("--version") || argv.includes("-v")) {
    process.stdout.write(`${pkg.version}\n`);
    process.exitCode = 0;
    return;
  }

  const [command, ...rest] = argv;
  try {
    if (command === "unpack") {
      runUnpack(rest);
    } else if (command === "convert") {
      runConvert(rest);
    } else if (command === "info") {
      runInfo(rest);
    } else {
      throw new UsageError(`Unknown command "${command}"`);
    }
    process.exitCode = 0;
  } catch (err) {
    if (err && err.isUsageError) {
      process.stderr.write(`Error: ${err.message}\n\n${HELP_TEXT}`);
      process.exitCode = 2;
    } else {
      process.stderr.write(`Error: ${err?.message || String(err)}\n`);
      process.exitCode = 1;
    }
  }
}

main();
