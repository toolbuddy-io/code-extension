#!/usr/bin/env node
"use strict";

import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EXT_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(EXT_DIR, "../..");
const ATLAS_PKG_DIR = path.join(REPO_ROOT, "packages", "atlas");
const DIST_VSIX_DIR = path.join(EXT_DIR, "dist-vsix");

const TARGETS = [
  { target: "win32-x64", os: "win32", cpu: "x64" },
  { target: "win32-arm64", os: "win32", cpu: "arm64" },
  { target: "linux-x64", os: "linux", cpu: "x64", libc: "glibc" },
  { target: "linux-arm64", os: "linux", cpu: "arm64", libc: "glibc" },
  { target: "darwin-x64", os: "darwin", cpu: "x64" },
  { target: "darwin-arm64", os: "darwin", cpu: "arm64" },
];

const EXCLUDED_NAMES = new Set([
  "node_modules",
  "dist-vsix",
  "package-lock.json",
  ".git",
  ".DS_Store",
]);

function run(command, args, cwd, capture = false) {
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
}

function isAtlasPublishedOnNpm(version) {
  try {
    const out = run("npm", ["view", `@toolbuddyio/atlas@${version}`, "version"], EXT_DIR, true);
    return out.trim() === version;
  } catch {
    return false;
  }
}

async function copyExtensionToTemp(destDir) {
  await fs.cp(EXT_DIR, destDir, {
    recursive: true,
    filter: (srcPath) => {
      if (srcPath === EXT_DIR) {
        return true;
      }
      const name = path.basename(srcPath);
      if (EXCLUDED_NAMES.has(name) || name.endsWith(".vsix")) {
        return false;
      }
      return true;
    },
  });
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) {
    return `${mb.toFixed(2)} MB (${bytes} bytes)`;
  }
  return `${(bytes / 1024).toFixed(1)} KB (${bytes} bytes)`;
}

function verifyVsixContents(vsixPath, target) {
  const listing = run("unzip", ["-l", vsixPath], EXT_DIR, true);
  const requiredPrefixes = [
    "extension/node_modules/sharp/",
    `extension/node_modules/@img/sharp-${target}`,
    "extension/node_modules/@toolbuddyio/atlas/",
  ];

  const missing = requiredPrefixes.filter((prefix) => !listing.includes(prefix));
  if (missing.length > 0) {
    throw new Error(
      `Verification failed for ${path.basename(vsixPath)}; missing entries:\n  - ${missing.join("\n  - ")}`,
    );
  }
}

async function main() {
  const rootPkg = JSON.parse(await fs.readFile(path.join(EXT_DIR, "package.json"), "utf8"));
  const atlasVersionRange = rootPkg.dependencies?.["@toolbuddyio/atlas"] || "^0.3.0";

  await fs.mkdir(DIST_VSIX_DIR, { recursive: true });

  let tempPackDir = null;
  let atlasTarballPath = null;
  const atlasLocalVersion = JSON.parse(
    await fs.readFile(path.join(ATLAS_PKG_DIR, "package.json"), "utf8"),
  ).version;
  const published = isAtlasPublishedOnNpm(atlasLocalVersion);

  if (published) {
    console.log(`Found @toolbuddyio/atlas@${atlasLocalVersion} on npm; using published range`, atlasVersionRange);
  } else {
    tempPackDir = await fs.mkdtemp(path.join(os.tmpdir(), "tb-atlas-pack-"));
    console.log(`@toolbuddyio/atlas@${atlasLocalVersion} not on npm yet; packing local ./packages/atlas...`);
    const packedName = run(
      "npm",
      ["pack", ATLAS_PKG_DIR, "--pack-destination", tempPackDir],
      REPO_ROOT,
      true,
    )
      .trim()
      .split(/\r?\n/)
      .pop();
    atlasTarballPath = path.join(tempPackDir, packedName);
    console.log(`Packed local tarball: ${atlasTarballPath}`);
  }

  const results = [];

  try {
    for (const { target, os: targetOs, cpu, libc } of TARGETS) {
      const tempBuildDir = await fs.mkdtemp(path.join(os.tmpdir(), `tb-tp-${target}-`));
      console.log(`\n=== Packaging target: ${target} ===`);

      try {
        await copyExtensionToTemp(tempBuildDir);

        const tempPkgPath = path.join(tempBuildDir, "package.json");
        const tempPkg = JSON.parse(await fs.readFile(tempPkgPath, "utf8"));
        tempPkg.dependencies = tempPkg.dependencies || {};
        tempPkg.dependencies["@toolbuddyio/atlas"] = atlasTarballPath
          ? `file:${atlasTarballPath}`
          : atlasVersionRange.replace(/^workspace:/, "");
        await fs.writeFile(tempPkgPath, JSON.stringify(tempPkg, null, 2) + "\n", "utf8");

        const installArgs = [
          "install",
          "--omit=dev",
          `--os=${targetOs}`,
          `--cpu=${cpu}`,
          ...(libc ? [`--libc=${libc}`] : []),
          "--include=optional",
        ];
        run("npm", installArgs, tempBuildDir);

        if (atlasTarballPath) {
          // Restore clean semver range in packaged manifest after installing local tarball.
          tempPkg.dependencies["@toolbuddyio/atlas"] = atlasVersionRange;
          await fs.writeFile(tempPkgPath, JSON.stringify(tempPkg, null, 2) + "\n", "utf8");
        }

        const expectedVsix = path.join(
          DIST_VSIX_DIR,
          `${tempPkg.name}-${target}-${tempPkg.version}.vsix`,
        );

        run(
          "npx",
          ["--yes", "@vscode/vsce", "package", "--target", target, "-o", expectedVsix],
          tempBuildDir,
        );

        verifyVsixContents(expectedVsix, target);
        const stat = await fs.stat(expectedVsix);
        results.push({ target, path: expectedVsix, size: stat.size });
      } finally {
        await fs.rm(tempBuildDir, { recursive: true, force: true });
      }
    }
  } finally {
    if (tempPackDir) {
      await fs.rm(tempPackDir, { recursive: true, force: true });
    }
  }

  console.log("\n=== Packaged VSIX Summary ===");
  for (const entry of results) {
    console.log(`- ${entry.target}: ${path.basename(entry.path)} — ${formatBytes(entry.size)}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
