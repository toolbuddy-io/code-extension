#!/usr/bin/env node
"use strict";

const { inspectSpineBundle, SUPPORTED_SERIES } = require("../src/index");
const { version } = require("../package.json");

function printHelp() {
  process.stdout.write(
    [
      "Usage: spine-bundle <folder> [--json] [--recursive]",
      "",
      "Inspect and validate a Spine export folder (skeleton, atlas, and textures).",
      "",
      "Options:",
      "  --json            Output machine-readable JSON report",
      "  -r, --recursive   Scan subdirectories recursively",
      "  -h, --help        Show this help message",
      "  -v, --version     Show package version",
      "",
      "Exit codes:",
      "  0  Bundle is complete and valid",
      "  1  Validation errors found",
      "  2  Invalid usage or unreadable directory",
      "",
    ].join("\n"),
  );
}

function parseArgs(argv) {
  const options = {
    json: false,
    recursive: false,
    help: false,
    version: false,
    folder: null,
  };

  for (const arg of argv) {
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--recursive" || arg === "-r") {
      options.recursive = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--version" || arg === "-v") {
      options.version = true;
    } else if (arg.startsWith("-")) {
      return { error: `Unknown option: ${arg}` };
    } else if (options.folder === null) {
      options.folder = arg;
    } else {
      return { error: `Unexpected argument: ${arg}` };
    }
  }

  return { options };
}

function pluralize(count, singular) {
  return count === 1 ? singular : `${singular}s`;
}

function isPairValid(pair, skeletonByName) {
  if (pair.missingImages && pair.missingImages.length > 0) {
    return false;
  }
  const skeleton = skeletonByName.get(pair.skeleton);
  if (!skeleton) {
    return false;
  }
  if (skeleton.error) {
    return false;
  }
  if (skeleton.format === "json") {
    if (!pair.series || !SUPPORTED_SERIES.has(pair.series)) {
      return false;
    }
    if (!pair.animations || pair.animations.length === 0) {
      return false;
    }
  } else if (skeleton.format === "binary") {
    if (pair.series !== null && !SUPPORTED_SERIES.has(pair.series)) {
      return false;
    }
  }
  return true;
}

function formatHumanReport(report) {
  const lines = [];
  const skeletonByName = new Map(report.skeletons.map((item) => [item.name, item]));

  for (const pair of report.pairs) {
    const skeleton = skeletonByName.get(pair.skeleton);
    const valid = isPairValid(pair, skeletonByName);
    const symbol = valid ? "✔" : "✖";
    const versionText = pair.spineVersion ? `Spine ${pair.spineVersion}` : "Spine unknown";

    if (skeleton && skeleton.format === "binary") {
      lines.push(`${symbol} ${pair.skeleton} + ${pair.atlas} — ${versionText} — binary`);
    } else {
      const animCount = pair.animations.length;
      const skinCount = pair.skins.length;
      lines.push(
        `${symbol} ${pair.skeleton} + ${pair.atlas} — ${versionText} — ${animCount} ${pluralize(animCount, "animation")}, ${skinCount} ${pluralize(skinCount, "skin")}`,
      );
    }
  }

  if (report.pairs.length === 0 && report.errors.length > 0) {
    lines.push("✖ Spine bundle validation failed");
  }

  for (const err of report.errors) {
    lines.push(`✖ ${err.code}: ${err.message}`);
  }

  for (const warn of report.warnings) {
    lines.push(`! ${warn.code}: ${warn.message}`);
  }

  return `${lines.join("\n")}\n`;
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.error) {
    process.stderr.write(`${parsed.error}\nRun "spine-bundle --help" for usage.\n`);
    process.exitCode = 2;
    return;
  }

  const { options } = parsed;
  if (options.help) {
    printHelp();
    process.exitCode = 0;
    return;
  }

  if (options.version) {
    process.stdout.write(`${version}\n`);
    process.exitCode = 0;
    return;
  }

  if (!options.folder) {
    process.stderr.write("Missing required <folder> argument.\nRun \"spine-bundle --help\" for usage.\n");
    process.exitCode = 2;
    return;
  }

  let report;
  try {
    report = await inspectSpineBundle(options.folder, { recursive: options.recursive });
  } catch (err) {
    process.stderr.write(`${err && err.message ? err.message : String(err)}\n`);
    process.exitCode = 2;
    return;
  }

  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(formatHumanReport(report));
  }

  process.exitCode = report.ok ? 0 : 1;
}

main();
