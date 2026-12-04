"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { normalizePathPart } = require("./atlas");
const { ACCEPTED_EXTENSIONS, inspectSpineFiles } = require("./inspect");

async function collectFiles(rootDir, recursive) {
  const collected = [];

  async function walk(currentDir) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (recursive) {
          await walk(fullPath);
        }
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const extension = path.extname(entry.name).replace(/^\./, "").toLowerCase();
      if (!ACCEPTED_EXTENSIONS.has(extension)) {
        continue;
      }
      const relativePath = normalizePathPart(path.relative(rootDir, fullPath));
      const data = await fs.readFile(fullPath);
      collected.push({ name: relativePath, data });
    }
  }

  await walk(rootDir);
  return collected;
}

/**
 * Inspect a Spine export folder on disk.
 * Non-recursive by default; pass { recursive: true } to scan subdirectories.
 */
async function inspectSpineBundle(dir, options = {}) {
  if (typeof dir !== "string" || !dir.trim()) {
    throw new TypeError("inspectSpineBundle expects a non-empty directory path string.");
  }

  const absoluteDir = path.resolve(dir);
  let stats;
  try {
    stats = await fs.stat(absoluteDir);
  } catch (err) {
    const error = new Error(`Directory not found: ${absoluteDir}`);
    error.cause = err;
    throw error;
  }

  if (!stats.isDirectory()) {
    throw new Error(`Path is not a directory: ${absoluteDir}`);
  }

  const recursive = Boolean(options && options.recursive);
  const files = await collectFiles(absoluteDir, recursive);
  return inspectSpineFiles(files);
}

module.exports = {
  inspectSpineBundle,
};
