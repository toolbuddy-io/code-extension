"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const {
  detectAtlasFormat,
  detectSprites,
  parseCocosJson,
  parseCocosPlist,
  parseLibgdxAtlas,
  parseSparrowXml,
  parseTexturePackerJson,
  unpackAtlas,
} = require("@toolbuddyio/atlas");

const UNPACK_IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg"]);
const UNPACK_ATLAS_EXTENSIONS = [".atlas", ".json", ".xml", ".plist"];
const UNPACK_ATLAS_EXTENSION_SET = new Set(UNPACK_ATLAS_EXTENSIONS);

/**
 * Classify a file path by extension as "image", "atlas", or null.
 * @param {string} filePath
 * @returns {"image" | "atlas" | null}
 */
function classifyUnpackInput(filePath) {
  if (!filePath || typeof filePath !== "string") {
    return null;
  }
  const ext = path.extname(filePath).toLowerCase();
  if (UNPACK_IMAGE_EXTENSIONS.has(ext)) {
    return "image";
  }
  if (UNPACK_ATLAS_EXTENSION_SET.has(ext)) {
    return "atlas";
  }
  return null;
}

/**
 * Parse a "columns x rows" grid string into positive integers.
 * @param {string} raw
 * @returns {{ columns: number, rows: number }}
 */
function parseGridInput(raw) {
  const input = String(raw ?? "").trim();
  const match = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(input);
  if (!match) {
    throw new Error(
      `Invalid grid "${input}". Enter positive integers as "columns x rows" (e.g. "4x3").`,
    );
  }
  const columns = Number.parseInt(match[1], 10);
  const rows = Number.parseInt(match[2], 10);
  if (!Number.isInteger(columns) || columns <= 0 || !Number.isInteger(rows) || rows <= 0) {
    throw new Error(
      `Grid columns and rows must be positive integers (got "${input}").`,
    );
  }
  return { columns, rows };
}

/**
 * Validate grid input for VS Code InputBox; returns null when valid or an error message.
 * @param {string} raw
 * @returns {string | null}
 */
function validateGridInput(raw) {
  try {
    parseGridInput(raw);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function isFileEntry(dirPath, entry) {
  if (entry.isFile()) {
    return true;
  }
  if (entry.isSymbolicLink()) {
    try {
      const stat = await fs.stat(path.join(dirPath, entry.name));
      return stat.isFile();
    } catch {
      return false;
    }
  }
  return false;
}

async function findSiblingWithExtensions(filePath, extensions) {
  const dir = path.dirname(filePath);
  const baseName = path.basename(filePath, path.extname(filePath));
  if (!baseName) {
    return null;
  }

  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  const fileEntries = [];
  for (const entry of entries) {
    if (await isFileEntry(dir, entry)) {
      fileEntries.push(entry.name);
    }
  }

  for (const ext of extensions) {
    const exact = `${baseName}${ext}`;
    if (fileEntries.includes(exact)) {
      return path.join(dir, exact);
    }
    const lowerTarget = exact.toLowerCase();
    const caseMatch = fileEntries.find((name) => name.toLowerCase() === lowerTarget);
    if (caseMatch) {
      return path.join(dir, caseMatch);
    }
  }

  return null;
}

/**
 * Look for a sibling atlas file (.atlas, .json, .xml, .plist) with the same base name.
 * @param {string} imagePath
 * @returns {Promise<string | null>}
 */
async function findSiblingAtlas(imagePath) {
  return findSiblingWithExtensions(imagePath, UNPACK_ATLAS_EXTENSIONS);
}

/**
 * Compute the default `<image-name>-frames` output folder path next to the source file.
 * @param {string} sourcePath
 * @param {string} [firstPageImageName]
 * @returns {string}
 */
function getDefaultOutputDir(sourcePath, firstPageImageName) {
  const dir = path.dirname(sourcePath);
  const kind = classifyUnpackInput(sourcePath);
  let stem = "";
  if (kind === "atlas" && firstPageImageName && typeof firstPageImageName === "string") {
    const cleanName = path.basename(firstPageImageName.trim());
    stem = path.basename(cleanName, path.extname(cleanName));
  }
  if (!stem) {
    stem = path.basename(sourcePath, path.extname(sourcePath));
  }
  return path.join(dir, `${stem || "spritesheet"}-frames`);
}

/**
 * Auto-detect and parse an atlas text string into the normalized atlas model.
 * @param {string} atlasText
 * @param {string} [filePathHint]
 * @returns {{ format: string, atlas: { pages: object[] } }}
 */
function parseAtlasText(atlasText, filePathHint) {
  const label = filePathHint ? ` "${path.basename(filePathHint)}"` : "";
  const format = detectAtlasFormat(atlasText);
  if (!format) {
    throw new Error(
      `Unreadable or unrecognized atlas file${label}. Supported formats: libGDX (.atlas), TexturePacker (.json), Sparrow/Starling (.xml), Cocos2d (.plist), Cocos2d-JS (.json).`,
    );
  }

  let atlas;
  try {
    if (format === "libgdx") {
      atlas = parseLibgdxAtlas(atlasText);
    } else if (format === "texturepacker-hash" || format === "texturepacker-array") {
      atlas = parseTexturePackerJson(atlasText);
    } else if (format === "sparrow-xml") {
      atlas = parseSparrowXml(atlasText);
    } else if (format === "cocos-plist") {
      atlas = parseCocosPlist(atlasText);
    } else if (format === "cocos-json") {
      atlas = parseCocosJson(atlasText);
    } else {
      throw new Error(`Unsupported atlas format "${format}".`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse atlas${label}: ${message}`);
  }

  if (!atlas || !Array.isArray(atlas.pages) || atlas.pages.length === 0) {
    throw new Error(`Atlas${label} contains no pages.`);
  }

  return { format, atlas };
}

/**
 * Pick the page matching `imagePath` from a parsed atlas model.
 * @param {{ pages: object[] }} atlas
 * @param {string} imagePath
 * @returns {object}
 */
function selectPageForImage(atlas, imagePath) {
  if (!atlas || !Array.isArray(atlas.pages) || atlas.pages.length === 0) {
    throw new Error("Atlas contains no pages.");
  }
  if (atlas.pages.length === 1) {
    return atlas.pages[0];
  }
  const baseLower = path.basename(imagePath).toLowerCase();
  const byFileName = atlas.pages.find(
    (page) => path.basename(page.image || "").toLowerCase() === baseLower,
  );
  if (byFileName) {
    return byFileName;
  }
  const stemLower = path.basename(imagePath, path.extname(imagePath)).toLowerCase();
  const byStem = atlas.pages.find((page) => {
    const pageBase = path.basename(page.image || "");
    return path.basename(pageBase, path.extname(pageBase)).toLowerCase() === stemLower;
  });
  return byStem || atlas.pages[0];
}

async function fileExists(targetPath) {
  try {
    const stat = await fs.stat(targetPath);
    return stat.isFile();
  } catch {
    return false;
  }
}

/**
 * Locate the page image file on disk next to `atlasPath`.
 * @param {string} atlasPath
 * @param {string} pageImageName
 * @param {number} pageCount
 * @returns {Promise<string>}
 */
async function resolvePageImagePath(atlasPath, pageImageName, pageCount) {
  const atlasDir = path.dirname(atlasPath);
  const trimmed = String(pageImageName || "").trim();

  if (trimmed) {
    const direct = path.resolve(atlasDir, trimmed);
    if (await fileExists(direct)) {
      return direct;
    }

    const baseName = path.basename(trimmed);
    const sibling = path.join(atlasDir, baseName);
    if (await fileExists(sibling)) {
      return sibling;
    }

    try {
      const entries = await fs.readdir(atlasDir, { withFileTypes: true });
      const lowerTarget = baseName.toLowerCase();
      for (const entry of entries) {
        if (entry.name.toLowerCase() === lowerTarget && (await isFileEntry(atlasDir, entry))) {
          return path.join(atlasDir, entry.name);
        }
      }
    } catch {
      // Ignore directory read error; fall through to clear missing-image error.
    }
  } else if (pageCount === 1) {
    const siblingImage = await findSiblingWithExtensions(atlasPath, [".png", ".jpg", ".jpeg"]);
    if (siblingImage) {
      return siblingImage;
    }
  }

  throw new Error(
    `Could not find page image "${trimmed || "(unnamed)"}" next to "${path.basename(atlasPath)}".`,
  );
}

/**
 * Resolve a safe PNG output path inside `outDir` for a frame name.
 * @param {string} outDir
 * @param {string} regionName
 * @returns {string}
 */
function resolveFrameOutputPath(outDir, regionName) {
  const resolvedOut = path.resolve(outDir);
  const cleanRel = String(regionName ?? "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  if (!cleanRel || cleanRel.split("/").includes("..")) {
    throw new Error(`Unsafe region name "${regionName}".`);
  }
  const withExt = cleanRel.toLowerCase().endsWith(".png") ? cleanRel : `${cleanRel}.png`;
  const target = path.resolve(resolvedOut, withExt);
  if (!target.startsWith(resolvedOut + path.sep)) {
    throw new Error(`Unsafe output path for region "${regionName}".`);
  }
  return target;
}

function addSuffixBeforeExt(filePath, suffix) {
  const ext = path.extname(filePath);
  const base = filePath.slice(0, filePath.length - ext.length);
  return `${base}${suffix}${ext}`;
}

async function writeFrameEntries(entries, outputDir, onProgress) {
  if (!entries.length) {
    throw new Error("No sprite frames found to unpack.");
  }

  await fs.mkdir(outputDir, { recursive: true });
  const usedPaths = new Set();
  const writtenFiles = [];
  const total = entries.length;

  for (let i = 0; i < total; i++) {
    const { frame, region } = entries[i];
    let targetPath = resolveFrameOutputPath(outputDir, frame.name);
    if (usedPaths.has(targetPath)) {
      if (region && region.index !== undefined && region.index !== -1) {
        const indexedPath = addSuffixBeforeExt(targetPath, `_${region.index}`);
        if (!usedPaths.has(indexedPath)) {
          targetPath = indexedPath;
        }
      }
      if (usedPaths.has(targetPath)) {
        let counter = 2;
        while (usedPaths.has(addSuffixBeforeExt(targetPath, `_${counter}`))) {
          counter += 1;
        }
        targetPath = addSuffixBeforeExt(targetPath, `_${counter}`);
      }
    }
    usedPaths.add(targetPath);

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, frame.png);
    writtenFiles.push(targetPath);

    if (onProgress) {
      onProgress({
        written: i + 1,
        total,
        fileName: path.basename(targetPath),
      });
    }
  }

  return writtenFiles;
}

function unpackPageSafely(imageBuffer, regionsOrPage, imagePath) {
  try {
    return unpackAtlas(imageBuffer, regionsOrPage, { restoreTrim: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to unpack "${path.basename(imagePath)}": ${message}`);
  }
}

function detectSpritesSafely(imageBuffer, detectOptions, imagePath) {
  try {
    return detectSprites(imageBuffer, detectOptions);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to inspect "${path.basename(imagePath)}": ${message}`);
  }
}

/**
 * Read and validate an atlas file and locate all its page image paths.
 * @param {string} atlasPath
 * @returns {Promise<{ format: string, atlas: object, pageEntries: Array<{ page: object, imagePath: string }>, totalRegions: number, defaultOutputDir: string }>}
 */
async function prepareAtlasUnpack(atlasPath) {
  let atlasText;
  try {
    atlasText = await fs.readFile(atlasPath, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Unable to read atlas "${path.basename(atlasPath)}": ${message}`);
  }

  const { format, atlas } = parseAtlasText(atlasText, atlasPath);
  const pageEntries = [];
  let totalRegions = 0;

  for (const page of atlas.pages) {
    const imagePath = await resolvePageImagePath(atlasPath, page.image, atlas.pages.length);
    pageEntries.push({ page, imagePath });
    totalRegions += Array.isArray(page.regions) ? page.regions.length : 0;
  }

  if (totalRegions === 0) {
    throw new Error(`Atlas "${path.basename(atlasPath)}" contains no sprite regions.`);
  }

  const firstPageImage = atlas.pages[0]?.image || path.basename(pageEntries[0].imagePath);
  const defaultOutputDir = getDefaultOutputDir(atlasPath, firstPageImage);

  return {
    format,
    atlas,
    pageEntries,
    totalRegions,
    defaultOutputDir,
  };
}

/**
 * Execute an already-prepared atlas unpack into `outputDir`.
 * @param {Awaited<ReturnType<typeof prepareAtlasUnpack>>} prepared
 * @param {string} [outputDir]
 * @param {(info: { written: number, total: number, fileName: string }) => void} [onProgress]
 * @returns {Promise<{ outputDir: string, frameCount: number, writtenFiles: string[] }>}
 */
async function executeAtlasUnpack(prepared, outputDir, onProgress) {
  const targetDir = outputDir || prepared.defaultOutputDir;
  const allEntries = [];

  for (const { page, imagePath } of prepared.pageEntries) {
    let imageBuffer;
    try {
      imageBuffer = await fs.readFile(imagePath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Unable to read page image "${path.basename(imagePath)}": ${message}`);
    }

    const frames = unpackPageSafely(imageBuffer, page, imagePath);
    for (let i = 0; i < frames.length; i++) {
      allEntries.push({ frame: frames[i], region: page.regions[i] });
    }
  }

  const writtenFiles = await writeFrameEntries(allEntries, targetDir, onProgress);
  return {
    outputDir: targetDir,
    frameCount: writtenFiles.length,
    writtenFiles,
  };
}

/**
 * Unpack an atlas file directly to `outputDir` (defaults to `<image-name>-frames` next to the atlas).
 * @param {string} atlasPath
 * @param {{ outputDir?: string, onProgress?: (info: { written: number, total: number, fileName: string }) => void }} [options]
 */
async function unpackFromAtlasFile(atlasPath, options = {}) {
  const prepared = await prepareAtlasUnpack(atlasPath);
  return executeAtlasUnpack(prepared, options.outputDir, options.onProgress);
}

/**
 * Unpack an image sprite sheet using a sibling/explicit atlas, alpha detection, or grid slicing.
 * @param {{ imagePath: string, mode?: "atlas" | "alpha" | "grid", atlasPath?: string, columns?: number, rows?: number, outputDir?: string, onProgress?: (info: { written: number, total: number, fileName: string }) => void }} options
 */
async function unpackFromImage(options) {
  const { imagePath, mode, atlasPath, columns, rows, outputDir, onProgress } = options;

  let imageBuffer;
  try {
    imageBuffer = await fs.readFile(imagePath);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Unable to read image "${path.basename(imagePath)}": ${message}`);
  }

  let regions;
  if (atlasPath || mode === "atlas") {
    if (!atlasPath) {
      throw new Error("No atlas file specified.");
    }
    let atlasText;
    try {
      atlasText = await fs.readFile(atlasPath, "utf8");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Unable to read atlas "${path.basename(atlasPath)}": ${message}`);
    }
    const { atlas } = parseAtlasText(atlasText, atlasPath);
    const page = selectPageForImage(atlas, imagePath);
    regions = page.regions;
  } else if (mode === "grid") {
    regions = detectSpritesSafely(imageBuffer, { mode: "grid", columns, rows }, imagePath);
  } else {
    regions = detectSpritesSafely(imageBuffer, { mode: "alpha" }, imagePath);
  }

  if (!regions || regions.length === 0) {
    throw new Error(`No sprites detected in "${path.basename(imagePath)}".`);
  }

  const frames = unpackPageSafely(imageBuffer, regions, imagePath);
  const entries = frames.map((frame, i) => ({ frame, region: regions[i] }));
  const targetDir = outputDir || getDefaultOutputDir(imagePath);
  const writtenFiles = await writeFrameEntries(entries, targetDir, onProgress);

  return {
    outputDir: targetDir,
    frameCount: writtenFiles.length,
    writtenFiles,
  };
}

module.exports = {
  UNPACK_ATLAS_EXTENSIONS,
  UNPACK_IMAGE_EXTENSIONS,
  classifyUnpackInput,
  executeAtlasUnpack,
  findSiblingAtlas,
  getDefaultOutputDir,
  parseAtlasText,
  parseGridInput,
  prepareAtlasUnpack,
  resolveFrameOutputPath,
  resolvePageImagePath,
  selectPageForImage,
  unpackFromAtlasFile,
  unpackFromImage,
  validateGridInput,
};
