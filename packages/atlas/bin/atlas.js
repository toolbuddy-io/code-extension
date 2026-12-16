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
  parseCocosJson,
  writeCocosPlist,
  writeCocosJson,
  detectAtlasFormat,
  unpackAtlas,
  detectSprites,
  PACK_FORMATS,
  packSprites,
  readSpriteFolder
} = require("../src/index");

const HELP_TEXT = `atlas v${pkg.version} - Pack, read, convert, and unpack sprite atlases

Usage:
  atlas unpack <image> [--atlas <file>] [--out <dir>] [--grid <cols>x<rows> | --cell <w>x<h>] [--no-restore-trim]
  atlas convert <in> --to libgdx|json-hash|json-array|cocos-plist|cocos-json [--style 4.x|3.x] [--out <file>]
  atlas pack <folder> [--format <format>] [--name <texture>] [--out <dir>] [--force]
             [--size <w>x<h>] [--fixed-size] [--pot] [--square] [--no-multipack]
             [--scale <n>] [--pixelated] [--shape-padding <px>] [--border-padding <px>] [--extrude <px>]
             [--no-trim] [--trim-margin <px>] [--alpha-threshold <1-255>] [--no-rotation]
             [--detect-identical] [--heuristic auto|bssf|baf|blsf|bl|cp] [--keep-transparent-color]
             [--remove-extension] [--no-folder-names]
  atlas info <file>
  atlas --help
  atlas --version

Pack formats: cocos-plist, cocos-json (Cocos2d-JS), json-hash, json-array, libgdx, unity, phaser, css
Pack defaults (same as toolbuddy.io/texturepacker): json-hash, name = folder name without "-frames",
out = the folder's parent, max 2048x2048, multipack, scale 1 smooth, shape padding 2, border padding 0,
extrude 0, trim at alpha >= 1, rotation on, heuristic auto, transparent pixel colour cleared,
folder names kept in frame names.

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
  if (format === "cocos-json") {
    return parseCocosJson(text);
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

const CONVERT_FORMATS = new Set(["libgdx", "json-hash", "json-array", "cocos-plist", "cocos-json"]);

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
    throw new UsageError("convert requires --to libgdx|json-hash|json-array|cocos-plist|cocos-json");
  }
  if (!CONVERT_FORMATS.has(toFormat)) {
    throw new UsageError(
      `Invalid --to format "${toFormat}"; expected libgdx, json-hash, json-array, cocos-plist, or cocos-json`
    );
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
  } else if (toFormat === "json-array") {
    output = writeTexturePackerJson(atlas, { layout: "array" });
  } else if (toFormat === "cocos-plist") {
    output = writeCocosPlist(atlas);
  } else {
    output = writeCocosJson(atlas);
  }

  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, output, "utf8");
    process.stdout.write(`Converted ${inPath} (${srcFormat}) to ${outPath} (${toFormat})\n`);
  } else {
    process.stdout.write(output);
  }
}

function parseNumberFlag(raw, flagName, { min = 0, integer = false } = {}) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || (integer && !Number.isInteger(value))) {
    throw new UsageError(`Invalid value "${raw}" for ${flagName}`);
  }
  return value;
}

async function runPack(args) {
  let folder = null;
  let outDir = null;
  let force = false;
  const options = { format: "json-hash" };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--format") {
      options.format = takeValue(args, i++, "--format");
    } else if (arg === "--name") {
      options.textureName = takeValue(args, i++, "--name");
    } else if (arg === "--out") {
      outDir = takeValue(args, i++, "--out");
    } else if (arg === "--force") {
      force = true;
    } else if (arg === "--size") {
      [options.width, options.height] = parseDimensions(takeValue(args, i++, "--size"), "--size");
    } else if (arg === "--fixed-size") {
      options.fixedSize = true;
    } else if (arg === "--pot") {
      options.powerOfTwo = true;
    } else if (arg === "--scale") {
      options.scale = parseNumberFlag(takeValue(args, i++, "--scale"), "--scale", { min: 0.01 });
    } else if (arg === "--square") {
      options.squareOnly = true;
    } else if (arg === "--no-multipack") {
      options.multipack = false;
    } else if (arg === "--pixelated") {
      options.scaleMode = "pixelated";
    } else if (arg === "--heuristic") {
      options.heuristic = takeValue(args, i++, "--heuristic");
    } else if (arg === "--keep-transparent-color") {
      options.clearTransparentPixels = false;
    } else if (arg === "--shape-padding") {
      options.shapePadding = parseNumberFlag(takeValue(args, i++, "--shape-padding"), "--shape-padding", {
        integer: true
      });
    } else if (arg === "--border-padding") {
      options.borderPadding = parseNumberFlag(takeValue(args, i++, "--border-padding"), "--border-padding", {
        integer: true
      });
    } else if (arg === "--trim-margin") {
      options.trimMargin = parseNumberFlag(takeValue(args, i++, "--trim-margin"), "--trim-margin", { integer: true });
    } else if (arg === "--extrude") {
      options.extrude = parseNumberFlag(takeValue(args, i++, "--extrude"), "--extrude", { integer: true });
    } else if (arg === "--alpha-threshold") {
      options.alphaThreshold = parseNumberFlag(takeValue(args, i++, "--alpha-threshold"), "--alpha-threshold", {
        integer: true
      });
    } else if (arg === "--no-rotation") {
      options.allowRotation = false;
    } else if (arg === "--no-trim") {
      options.allowTrim = false;
    } else if (arg === "--detect-identical") {
      options.detectIdentical = true;
    } else if (arg === "--remove-extension") {
      options.removeFileExtension = true;
    } else if (arg === "--no-folder-names") {
      options.prependFolderName = false;
    } else if (arg.startsWith("-")) {
      throw new UsageError(`Unknown option "${arg}" for pack`);
    } else if (!folder) {
      folder = arg;
    } else {
      throw new UsageError(`Unexpected positional argument "${arg}"`);
    }
  }

  if (!folder) {
    throw new UsageError("pack requires a <folder> of sprite images");
  }
  if (options.heuristic && !["auto", "bssf", "baf", "blsf", "bl", "cp"].includes(options.heuristic)) {
    throw new UsageError(`Invalid --heuristic "${options.heuristic}"; expected auto, bssf, baf, blsf, bl, or cp`);
  }
  if (!PACK_FORMATS[options.format]) {
    throw new UsageError(
      `Invalid --format "${options.format}"; expected ${Object.keys(PACK_FORMATS).join(", ")}`
    );
  }
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`Sprite folder not found: ${folder}`);
  }

  const resolvedFolder = path.resolve(folder);
  const textureName =
    options.textureName || path.basename(resolvedFolder).replace(/-frames$/i, "") || "spritesheet";
  options.textureName = textureName;
  const targetOutDir = path.resolve(outDir || path.dirname(resolvedFolder));

  // When writing into the sprite folder itself, earlier pack output must not be packed again.
  const outRel = path.relative(resolvedFolder, targetOutDir).split(path.sep).join("/");
  const outInside = !outRel.startsWith("..") && !path.isAbsolute(outRel);
  const outputImage = new RegExp(`^${textureName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(-\\d+)?\\.png$`, "i");
  const sprites = await readSpriteFolder(resolvedFolder, {
    exclude: (rel) =>
      outInside && path.posix.dirname(rel) === (outRel || ".") && outputImage.test(path.posix.basename(rel))
  });

  const { files } = await packSprites(sprites, options);

  const targets = files.map((file) => path.join(targetOutDir, file.name));
  const existing = targets.filter((target) => fs.existsSync(target));
  if (existing.length && !force) {
    throw new Error(
      `Refusing to overwrite ${existing.map((t) => path.relative(process.cwd(), t)).join(", ")}; pass --force to replace`
    );
  }
  fs.mkdirSync(targetOutDir, { recursive: true });
  files.forEach((file, index) => fs.writeFileSync(targets[index], file.buffer));

  const pages = files.filter((file) => file.isImage).length;
  process.stdout.write(
    `Packed ${sprites.length} sprite(s) into ${pages} page(s) (${options.format}): ${files.map((f) => f.name).join(", ")} in ${targetOutDir}\n`
  );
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

async function main() {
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
    } else if (command === "pack") {
      await runPack(rest);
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
