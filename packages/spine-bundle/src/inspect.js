"use strict";

const {
  normalizePathPart,
  normalizeAtlasText,
  parseAtlas,
  detectPremultipliedAlpha,
} = require("./atlas");
const {
  isSupportedSeries,
  parseSkeletonJson,
  collectAttachmentRegionHints,
  parseBinarySkeletonHeader,
} = require("./skeleton");

const ACCEPTED_EXTENSIONS = new Set([
  "json",
  "skel",
  "atlas",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "avif",
]);
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "avif"]);
const utf8Decoder = new TextDecoder("utf-8", { fatal: false });
const utf8Encoder = new TextEncoder();

function normalizeFileName(name) {
  return normalizePathPart(name)
    .trim()
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");
}

function splitFilePath(normalizedName) {
  const parts = normalizedName.split("/");
  const fileName = parts.pop() || normalizedName;
  const dirName = parts.join("/");
  const dotIndex = fileName.lastIndexOf(".");
  const extension = dotIndex > 0 ? fileName.slice(dotIndex + 1).toLowerCase() : "";
  return { fileName, dirName, extension };
}

function decodeText(data) {
  if (typeof data === "string") {
    return data;
  }
  if (data instanceof Uint8Array) {
    return utf8Decoder.decode(data);
  }
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(data)) {
    return data.toString("utf8");
  }
  return String(data ?? "");
}

function getByteSize(data) {
  if (typeof data === "string") {
    return utf8Encoder.encode(data).byteLength;
  }
  if (data && typeof data.byteLength === "number") {
    return data.byteLength;
  }
  return 0;
}

function getFileNameVariants(relativePath) {
  const normalized = normalizePathPart(relativePath).trim();
  const baseName = normalized.split("/").pop() || normalized;
  const variants = new Set();

  const addVariant = (value) => {
    const clean = normalizePathPart(value).trim();
    if (!clean) {
      return;
    }
    variants.add(clean);

    const withoutDotSlash = clean.replace(/^\.\//, "");
    if (withoutDotSlash) {
      variants.add(withoutDotSlash);
    }

    const withoutLeadingSlash = withoutDotSlash.replace(/^\/+/, "");
    if (withoutLeadingSlash) {
      variants.add(withoutLeadingSlash);
      variants.add(`./${withoutLeadingSlash}`);
      const plainBase = withoutLeadingSlash.split("/").pop();
      if (plainBase) {
        variants.add(plainBase);
        variants.add(`./${plainBase}`);
      }
    }
  };

  addVariant(normalized);
  addVariant(baseName);
  return variants;
}

function toComparableSpineStem(fileName) {
  const normalized = normalizePathPart(fileName).split("/").pop() || fileName;
  return normalized
    .toLowerCase()
    .replace(/\.(json|skel|atlas)$/i, "")
    .replace(/[-_](pro|ess|pma|run)$/g, "");
}

function scoreSkeletonAtlasPair(skeletonEntry, atlasEntry) {
  let score = 0;
  const skeletonStem = toComparableSpineStem(skeletonEntry.name);
  const atlasStem = toComparableSpineStem(atlasEntry.name);

  if (skeletonStem === atlasStem) {
    score += 100;
  } else if (skeletonStem.startsWith(atlasStem) || atlasStem.startsWith(skeletonStem)) {
    score += 40;
  }

  if (skeletonEntry.dirName === atlasEntry.dirName) {
    score += 20;
  }

  const regionSet = atlasEntry.regionNameSet;
  for (const hint of skeletonEntry.attachmentHints) {
    if (regionSet.has(hint.toLowerCase())) {
      score += 1;
    }
  }

  return score;
}

function resolveAtlasImageRef(atlasDirName, pageRef, imageByExactPath, imageByVariant) {
  const cleanRef = normalizeFileName(pageRef);
  if (!cleanRef) {
    return null;
  }
  if (atlasDirName) {
    const relativeToAtlas = `${atlasDirName}/${cleanRef}`;
    if (imageByExactPath.has(relativeToAtlas)) {
      return imageByExactPath.get(relativeToAtlas);
    }
  }
  if (imageByExactPath.has(cleanRef)) {
    return imageByExactPath.get(cleanRef);
  }
  for (const variant of getFileNameVariants(pageRef)) {
    if (imageByVariant.has(variant)) {
      return imageByVariant.get(variant);
    }
  }
  return null;
}

/**
 * Pure in-memory Spine bundle inspection (no filesystem access).
 * Accepts an array of { name: string, data: string | Buffer | Uint8Array }.
 */
function inspectSpineFiles(files) {
  if (!Array.isArray(files)) {
    throw new TypeError("inspectSpineFiles expects an array of { name, data } objects.");
  }

  const normalizedFiles = [];
  for (const item of files) {
    if (!item || typeof item.name !== "string") {
      throw new TypeError("Each file entry must be an object with a string 'name' property.");
    }
    const name = normalizeFileName(item.name);
    const { fileName, dirName, extension } = splitFilePath(name);
    if (!ACCEPTED_EXTENSIONS.has(extension)) {
      continue;
    }
    normalizedFiles.push({
      name,
      fileName,
      dirName,
      extension,
      data: item.data ?? "",
      size: getByteSize(item.data),
    });
  }

  const errors = [];
  const warnings = [];
  const skeletons = [];
  const internalSkeletons = [];

  for (const file of normalizedFiles) {
    if (file.extension === "json") {
      const text = decodeText(file.data);
      try {
        const meta = parseSkeletonJson(text);
        const skeletonRecord = {
          name: file.name,
          format: "json",
          ...meta,
        };
        skeletons.push(skeletonRecord);
        internalSkeletons.push({
          ...skeletonRecord,
          dirName: file.dirName,
          valid: true,
          attachmentHints: collectAttachmentRegionHints(text),
        });

        if (!isSupportedSeries(meta.series)) {
          errors.push({
            code: "UNSUPPORTED_VERSION",
            message: meta.spineVersion
              ? `Unsupported Spine version "${meta.spineVersion}" in "${file.name}". Supported series are 3.6 through 4.3.`
              : `Missing or unrecognizable Spine version in "${file.name}". Supported series are 3.6 through 4.3.`,
          });
        }
        if (meta.animations.length === 0) {
          errors.push({
            code: "NO_ANIMATIONS",
            message: `No animations found in skeleton "${file.name}".`,
          });
        }
      } catch (err) {
        const errorMessage = err && err.message ? err.message : String(err);
        skeletons.push({
          name: file.name,
          format: "json",
          spineVersion: null,
          series: null,
          bounds: null,
          bones: 0,
          slots: 0,
          skins: [],
          animations: [],
          events: [],
          error: errorMessage,
        });
        errors.push({
          code: "INVALID_JSON",
          message: `Invalid JSON in "${file.name}": ${errorMessage}`,
        });
      }
    } else if (file.extension === "skel") {
      const header = parseBinarySkeletonHeader(file.data);
      const skeletonRecord = {
        name: file.name,
        format: "binary",
        spineVersion: header.spineVersion,
        series: header.series,
      };
      skeletons.push(skeletonRecord);
      internalSkeletons.push({
        ...skeletonRecord,
        animations: [],
        skins: [],
        dirName: file.dirName,
        valid: true,
        attachmentHints: [],
      });

      if (header.spineVersion === null) {
        warnings.push({
          code: "BINARY_VERSION_UNKNOWN",
          message: `Could not read Spine version from binary skeleton header "${file.name}".`,
        });
      } else if (!isSupportedSeries(header.series)) {
        errors.push({
          code: "UNSUPPORTED_VERSION",
          message: `Unsupported Spine version "${header.spineVersion}" in "${file.name}". Supported series are 3.6 through 4.3.`,
        });
      }
    }
  }

  const imageFiles = normalizedFiles.filter((file) => IMAGE_EXTENSIONS.has(file.extension));
  const images = imageFiles.map((file) => ({
    name: file.name,
    size: file.size,
  }));

  const imageByExactPath = new Map();
  const imageByVariant = new Map();
  for (const imageFile of imageFiles) {
    imageByExactPath.set(imageFile.name, imageFile);
    for (const variant of getFileNameVariants(imageFile.name)) {
      if (!imageByVariant.has(variant)) {
        imageByVariant.set(variant, imageFile);
      }
    }
  }

  const atlases = [];
  const internalAtlases = [];
  const globallyUsedImages = new Set();

  for (const file of normalizedFiles) {
    if (file.extension !== "atlas") {
      continue;
    }
    const text = normalizeAtlasText(decodeText(file.data));
    const parsed = parseAtlas(text);
    const imageRefs = Array.from(
      new Set(parsed.pages.map((page) => page.name).filter(Boolean)),
    );
    const regionNames = Array.from(
      new Set(
        parsed.pages.flatMap((page) => page.regions.map((region) => region.name)).filter(Boolean),
      ),
    );
    const regionNameSet = new Set(regionNames.map((entry) => entry.toLowerCase()));

    const missingImages = [];
    for (const ref of imageRefs) {
      const resolved = resolveAtlasImageRef(
        file.dirName,
        ref,
        imageByExactPath,
        imageByVariant,
      );
      if (resolved) {
        globallyUsedImages.add(resolved.name);
      } else {
        missingImages.push(ref);
      }
    }

    if (missingImages.length > 0) {
      errors.push({
        code: "MISSING_IMAGE",
        message: `Atlas "${file.name}" references missing image(s): ${missingImages.join(", ")}`,
      });
    }

    const atlasRecord = {
      name: file.name,
      pages: parsed.pages,
      imageRefs,
      regionCount: regionNames.length,
      premultipliedAlpha: detectPremultipliedAlpha(file.fileName, text, imageRefs),
    };
    atlases.push(atlasRecord);
    internalAtlases.push({
      ...atlasRecord,
      dirName: file.dirName,
      regionNameSet,
      missingImages,
    });
  }

  if (skeletons.length === 0) {
    errors.push({
      code: "NO_SKELETON",
      message: "No Spine skeleton file (.json or .skel) found.",
    });
  }

  if (atlases.length === 0) {
    errors.push({
      code: "NO_ATLAS",
      message: "No Spine atlas file (.atlas) found.",
    });
  }

  const unusedImages = imageFiles
    .map((img) => img.name)
    .filter((imgName) => !globallyUsedImages.has(imgName));

  const pairs = [];
  if (internalAtlases.length > 0) {
    for (const skeleton of internalSkeletons) {
      let bestAtlas = internalAtlases[0];
      let bestScore = Number.NEGATIVE_INFINITY;
      for (const atlas of internalAtlases) {
        const score = scoreSkeletonAtlasPair(skeleton, atlas);
        if (score > bestScore) {
          bestScore = score;
          bestAtlas = atlas;
        }
      }

      pairs.push({
        skeleton: skeleton.name,
        atlas: bestAtlas.name,
        spineVersion: skeleton.spineVersion,
        series: skeleton.series,
        animations: skeleton.animations || [],
        skins: skeleton.skins || [],
        missingImages: [...bestAtlas.missingImages],
        unusedImages: [...unusedImages],
      });
    }
  }

  return {
    ok: errors.length === 0,
    skeletons,
    atlases,
    images,
    pairs,
    errors,
    warnings,
  };
}

module.exports = {
  ACCEPTED_EXTENSIONS,
  IMAGE_EXTENSIONS,
  inspectSpineFiles,
};
