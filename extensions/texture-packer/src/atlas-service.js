"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { packSprites } = require("@toolbuddyio/atlas");
const {
  DEFAULT_SETTINGS,
  OUTPUT_FORMATS,
  SOURCE_FOLDER_NAME,
} = require("./constants");
const {
  normalizeRelativePath,
  readManifest,
  writeManifest,
} = require("./image-scanner");

function ensureArray(input) {
  return Array.isArray(input) ? input : [];
}

function getTextureName(folderFsPath, providedName) {
  const fallback = path.basename(folderFsPath) || "spritesheet";
  const normalized = String(providedName || "").trim();
  return normalized || fallback;
}

function buildPackOptions(settings, textureName) {
  const merged = {
    ...DEFAULT_SETTINGS,
    ...(settings || {}),
  };
  const outputFormat = merged.outputFormat || DEFAULT_SETTINGS.outputFormat;

  // Panel settings -> @toolbuddyio/atlas options (the ToolBuddy web packer's settings).
  return {
    textureName,
    format: OUTPUT_FORMATS[outputFormat] || OUTPUT_FORMATS.json,
    width: Number(merged.width) || DEFAULT_SETTINGS.width,
    height: Number(merged.height) || DEFAULT_SETTINGS.height,
    fixedSize: Boolean(merged.fixedSize),
    powerOfTwo: Boolean(merged.powerOfTwo),
    shapePadding: Number(merged.padding) || 0,
    extrude: Number(merged.extrude) || 0,
    alphaThreshold: Math.max(1, Number(merged.alphaThreshold) || 0),
    allowRotation: Boolean(merged.allowRotation),
    detectIdentical: Boolean(merged.detectIdentical),
    allowTrim: Boolean(merged.allowTrim),
    removeFileExtension: Boolean(merged.removeFileExtension),
    prependFolderName: Boolean(merged.prependFolderName),
    scale: Number(merged.scale) || DEFAULT_SETTINGS.scale,
  };
}

async function readSprites(folderFsPath, images) {
  const sprites = [];
  for (const image of ensureArray(images)) {
    const relativePath = normalizeRelativePath(image.relativePath);
    sprites.push({
      name: relativePath,
      contents: await fs.readFile(path.join(folderFsPath, relativePath)),
    });
  }
  return sprites;
}

function fileToDataUrl(fileName, buffer) {
  const extension = path.extname(fileName).toLowerCase();
  const mimeType = extension === ".jpg" || extension === ".jpeg" ? "image/jpeg" : "image/png";
  return `data:${mimeType};base64,${buffer.toString("base64")}`;
}

function summarizeGeneratedFiles(files) {
  return ensureArray(files).map((file) => ({
    name: file.name,
    bytes: file.buffer?.length || 0,
    isImage: /\.(png|jpg|jpeg)$/i.test(file.name),
  }));
}

function buildPreviewPayload(files) {
  const pages = [];
  for (const file of ensureArray(files)) {
    if (!/\.(png|jpg|jpeg)$/i.test(file.name)) {
      continue;
    }
    pages.push({
      name: file.name,
      bytes: file.buffer?.length || 0,
      dataUrl: fileToDataUrl(file.name, file.buffer),
    });
  }
  return {
    pages,
    outputFiles: summarizeGeneratedFiles(files),
  };
}

async function generateAtlasFiles(folderFsPath, images, settings, textureName) {
  if (!ensureArray(images).length) {
    return [];
  }
  const sprites = await readSprites(folderFsPath, images);
  const { files } = await packSprites(sprites, buildPackOptions(settings, textureName));
  return files;
}

async function generateAtlasPreview(folderFsPath, images, settings, textureName) {
  const files = await generateAtlasFiles(folderFsPath, images, settings, textureName);
  return buildPreviewPayload(files);
}

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function resolveUniqueDestination(destinationPath) {
  if (!(await pathExists(destinationPath))) {
    return destinationPath;
  }

  const directory = path.dirname(destinationPath);
  const extension = path.extname(destinationPath);
  const baseName = path.basename(destinationPath, extension);
  let counter = 1;

  while (true) {
    const candidate = path.join(directory, `${baseName}-${counter}${extension}`);
    if (!(await pathExists(candidate))) {
      return candidate;
    }
    counter += 1;
  }
}

async function pruneEmptyDirectories(startDirectory, stopDirectory) {
  let current = startDirectory;

  while (current && current.startsWith(stopDirectory) && current !== stopDirectory) {
    const entries = await fs.readdir(current);
    if (entries.length > 0) {
      break;
    }
    await fs.rmdir(current);
    current = path.dirname(current);
  }
}

async function moveImagesIntoSourceFolder(folderFsPath, images, sourceFolderName) {
  const movedImages = [];

  for (const image of ensureArray(images)) {
    const currentRelativePath = normalizeRelativePath(image.relativePath);
    if (currentRelativePath.startsWith(`${sourceFolderName}/`)) {
      movedImages.push({
        ...image,
        relativePath: currentRelativePath,
      });
      continue;
    }

    const sourceAbsolutePath = path.join(folderFsPath, currentRelativePath);
    const desiredRelativePath = normalizeRelativePath(path.join(sourceFolderName, currentRelativePath));
    const desiredAbsolutePath = path.join(folderFsPath, desiredRelativePath);
    const finalAbsolutePath = await resolveUniqueDestination(desiredAbsolutePath);
    const finalRelativePath = normalizeRelativePath(path.relative(folderFsPath, finalAbsolutePath));

    await fs.mkdir(path.dirname(finalAbsolutePath), { recursive: true });
    await fs.rename(sourceAbsolutePath, finalAbsolutePath);
    await pruneEmptyDirectories(path.dirname(sourceAbsolutePath), folderFsPath);

    movedImages.push({
      ...image,
      relativePath: finalRelativePath,
      absolutePath: finalAbsolutePath,
      fileName: path.basename(finalRelativePath),
      directory: normalizeRelativePath(path.dirname(finalRelativePath)).replace(/^\.$/, ""),
    });
  }

  return movedImages;
}

async function writeGeneratedFiles(folderFsPath, files) {
  const generatedImagePaths = [];

  for (const file of ensureArray(files)) {
    const outputPath = path.join(folderFsPath, file.name);
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, file.buffer);
    if (/\.(png|jpg|jpeg)$/i.test(file.name)) {
      generatedImagePaths.push(normalizeRelativePath(file.name));
    }
  }

  return generatedImagePaths;
}

async function exportAtlasPackage(folderFsPath, images, settings, textureName) {
  const manifest = await readManifest(folderFsPath);
  const shouldMoveSprites = Boolean(settings?.moveSpritesIntoFolder);
  const sourceFolderName = manifest.sourceFolderName || SOURCE_FOLDER_NAME;

  const exportImages = shouldMoveSprites
    ? await moveImagesIntoSourceFolder(folderFsPath, images, sourceFolderName)
    : images;

  const resolvedTextureName = getTextureName(folderFsPath, textureName);
  const files = await generateAtlasFiles(folderFsPath, exportImages, settings, resolvedTextureName);
  const generatedImagePaths = await writeGeneratedFiles(folderFsPath, files);

  await writeManifest(folderFsPath, {
    sourceFolderName,
    generatedImagePaths: [
      ...(manifest.generatedImagePaths || []),
      ...generatedImagePaths,
    ],
  });

  return {
    textureName: resolvedTextureName,
    movedImages: shouldMoveSprites,
    sourceFolderName,
    ...buildPreviewPayload(files),
  };
}

async function deleteImages(folderFsPath, relativePaths) {
  for (const relativePath of ensureArray(relativePaths)) {
    const normalized = normalizeRelativePath(relativePath);
    if (!normalized) {
      continue;
    }
    const absolutePath = path.join(folderFsPath, normalized);
    await fs.rm(absolutePath, { force: true });
    await pruneEmptyDirectories(path.dirname(absolutePath), folderFsPath);
  }
}

module.exports = {
  deleteImages,
  exportAtlasPackage,
  generateAtlasPreview,
  getTextureName,
};
