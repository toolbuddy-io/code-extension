"use strict";

const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const {
  inspectSpineBundle,
  inspectSpineFiles,
  parseAtlas,
  parseSkeletonJson,
  SUPPORTED_SERIES,
} = require("../src/index");

const execFileAsync = promisify(execFile);
const CLI_PATH = path.resolve(__dirname, "..", "bin", "spine-bundle.js");
const PKG_DIR = path.resolve(__dirname, "..");

const PNG_1X1 = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

function makeSkeleton38(overrides = {}) {
  return JSON.stringify(
    {
      skeleton: {
        hash: "abc123",
        spine: "3.8.99",
        x: -32,
        y: -64,
        width: 64,
        height: 128,
        ...(overrides.skeleton || {}),
      },
      bones: overrides.bones || [{ name: "root" }, { name: "body", parent: "root" }],
      slots: overrides.slots || [{ name: "body", bone: "body", attachment: "body" }],
      skins:
        overrides.skins !== undefined
          ? overrides.skins
          : {
              default: {
                body: {
                  body: { width: 64, height: 64 },
                },
              },
              armor: {
                body: {
                  body: { name: "armor_body", width: 64, height: 64 },
                },
              },
            },
      events: overrides.events || { footstep: {} },
      animations:
        overrides.animations !== undefined
          ? overrides.animations
          : {
              idle: { bones: { root: { translate: [{ time: 0 }] } } },
              walk: { bones: { root: { translate: [{ time: 0 }, { time: 0.5, x: 10 }] } } },
            },
    },
    null,
    2,
  );
}

function makeSkeleton42(overrides = {}) {
  return JSON.stringify(
    {
      skeleton: {
        hash: "def456",
        spine: "4.2.33",
        x: -50,
        y: 0,
        width: 100,
        height: 200,
        ...(overrides.skeleton || {}),
      },
      bones: overrides.bones || [
        { name: "root" },
        { name: "torso", parent: "root" },
        { name: "head", parent: "torso" },
      ],
      slots: overrides.slots || [
        { name: "torso", bone: "torso", attachment: "torso" },
        { name: "head", bone: "head", attachment: "head" },
      ],
      skins:
        overrides.skins !== undefined
          ? overrides.skins
          : [
              {
                name: "default",
                attachments: {
                  torso: { torso: { width: 64, height: 96 } },
                  head: { head: { width: 48, height: 48 } },
                },
              },
              {
                name: "knight",
                attachments: {
                  head: { head: { path: "knight_head", width: 48, height: 48 } },
                },
              },
              {
                name: "mage",
                attachments: {
                  head: { head: { path: "mage_head", width: 48, height: 48 } },
                },
              },
            ],
      events: overrides.events || { hit: {}, jump: {} },
      animations:
        overrides.animations !== undefined
          ? overrides.animations
          : {
              idle: { bones: { root: { translate: [{}] } } },
              run: { bones: { root: { translate: [{}, { time: 0.4, x: 20 }] } } },
              attack: { bones: { torso: { rotate: [{}] } } },
            },
    },
    null,
    2,
  );
}

function makeAtlas3x(imageName = "hero.png") {
  return [
    imageName,
    "size: 512, 256",
    "format: RGBA8888",
    "filter: Linear, Linear",
    "repeat: none",
    "body",
    "  rotate: false",
    "  xy: 2, 2",
    "  size: 64, 64",
    "  orig: 64, 64",
    "  offset: 0, 0",
    "  index: -1",
    "armor_body",
    "  rotate: 90",
    "  xy: 68, 2",
    "  size: 64, 64",
    "  orig: 64, 64",
    "  offset: 0, 0",
    "  index: 1",
    "",
  ].join("\n");
}

function makeAtlas4x(imageName = "hero.png") {
  return [
    imageName,
    "size:1024,512",
    "format:RGBA8888",
    "filter:Linear,Linear",
    "repeat:none",
    "torso",
    "bounds:2,2,64,96",
    "offsets:0,0,64,96",
    "head",
    "bounds:68,2,48,48",
    "rotate:90",
    "index:0",
    "",
  ].join("\n");
}

function encodeSpineString(str) {
  const utf8 = Buffer.from(str, "utf8");
  const byteCount = utf8.length + 1;
  const varint = [];
  let value = byteCount >>> 0;
  do {
    let byte = value & 0x7f;
    value >>>= 7;
    if (value !== 0) {
      byte |= 0x80;
    }
    varint.push(byte);
  } while (value !== 0);
  return Buffer.concat([Buffer.from(varint), utf8]);
}

function makeBinarySkel4x(version = "4.2.33") {
  const hashBytes = Buffer.from([0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88]);
  return Buffer.concat([hashBytes, encodeSpineString(version), Buffer.from([0x00, 0x00])]);
}

function makeBinarySkel3x(version = "3.8.99") {
  return Buffer.concat([
    encodeSpineString("xYzHash1234"),
    encodeSpineString(version),
    Buffer.from([0x00, 0x00]),
  ]);
}

async function createTempBundleDir(t, filesMap) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "spine-bundle-test-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  for (const [relPath, content] of Object.entries(filesMap)) {
    const fullPath = path.join(dir, relPath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content);
  }
  return dir;
}

async function runCli(args) {
  try {
    const result = await execFileAsync(process.execPath, [CLI_PATH, ...args]);
    return { code: 0, stdout: result.stdout, stderr: result.stderr };
  } catch (err) {
    return {
      code: typeof err.code === "number" ? err.code : 1,
      stdout: err.stdout || "",
      stderr: err.stderr || "",
    };
  }
}

describe("parsers", () => {
  test("parseAtlas parses 3.x format (xy/size/orig/offset) and multi-page atlases", () => {
    const atlasText = [
      "\uFEFF",
      "page1.png",
      "size: 512, 256",
      "format: RGBA8888",
      "filter: Linear, Linear",
      "repeat: none",
      "head",
      "  rotate: false",
      "  xy: 2, 4",
      "  size: 64, 32",
      "  orig: 64, 32",
      "  offset: 0, 0",
      "  index: -1",
      "",
      "page2.png",
      "size: 256, 256",
      "sword",
      "  rotate: true",
      "  xy: 10, 20",
      "  size: 16, 48",
      "  index: 2",
    ].join("\r\n");

    const parsed = parseAtlas(atlasText);
    assert.equal(parsed.pages.length, 2);
    assert.deepEqual(parsed.pages[0], {
      name: "page1.png",
      size: { width: 512, height: 256 },
      format: "RGBA8888",
      filter: "Linear, Linear",
      repeat: "none",
      regions: [
        {
          name: "head",
          bounds: { x: 2, y: 4, width: 64, height: 32 },
          rotate: false,
          index: -1,
        },
      ],
    });
    assert.deepEqual(parsed.pages[1], {
      name: "page2.png",
      size: { width: 256, height: 256 },
      regions: [
        {
          name: "sword",
          bounds: { x: 10, y: 20, width: 16, height: 48 },
          rotate: true,
          index: 2,
        },
      ],
    });
  });

  test("parseAtlas parses 4.x format (bounds/offsets/rotate, page size:)", () => {
    const parsed = parseAtlas(makeAtlas4x("hero.png"));
    assert.equal(parsed.pages.length, 1);
    assert.deepEqual(parsed.pages[0], {
      name: "hero.png",
      size: { width: 1024, height: 512 },
      format: "RGBA8888",
      filter: "Linear,Linear",
      repeat: "none",
      regions: [
        {
          name: "torso",
          bounds: { x: 2, y: 2, width: 64, height: 96 },
        },
        {
          name: "head",
          bounds: { x: 68, y: 2, width: 48, height: 48 },
          rotate: 90,
          index: 0,
        },
      ],
    });
  });

  test("parseSkeletonJson handles 3.x object skins and 4.x array skins", () => {
    const s38 = parseSkeletonJson(makeSkeleton38());
    assert.deepEqual(s38, {
      spineVersion: "3.8.99",
      series: "3.8",
      hash: "abc123",
      bounds: { x: -32, y: -64, width: 64, height: 128 },
      bones: 2,
      slots: 1,
      skins: ["default", "armor"],
      animations: ["idle", "walk"],
      events: ["footstep"],
    });

    const s42 = parseSkeletonJson(makeSkeleton42());
    assert.deepEqual(s42, {
      spineVersion: "4.2.33",
      series: "4.2",
      hash: "def456",
      bounds: { x: -50, y: 0, width: 100, height: 200 },
      bones: 3,
      slots: 2,
      skins: ["default", "knight", "mage"],
      animations: ["idle", "run", "attack"],
      events: ["hit", "jump"],
    });
  });
});

describe("inspectSpineBundle and inspectSpineFiles", () => {
  test("validates a complete 4.2 bundle as ok", async (t) => {
    const dir = await createTempBundleDir(t, {
      "hero.json": makeSkeleton42(),
      "hero.atlas": makeAtlas4x("hero.png"),
      "hero.png": PNG_1X1,
    });

    const report = await inspectSpineBundle(dir);
    assert.equal(report.ok, true);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.warnings, []);
    assert.equal(report.skeletons.length, 1);
    assert.equal(report.atlases.length, 1);
    assert.equal(report.images.length, 1);
    assert.equal(report.pairs.length, 1);
    assert.deepEqual(report.pairs[0], {
      skeleton: "hero.json",
      atlas: "hero.atlas",
      spineVersion: "4.2.33",
      series: "4.2",
      animations: ["idle", "run", "attack"],
      skins: ["default", "knight", "mage"],
      missingImages: [],
      unusedImages: [],
    });
  });

  test("supports every Spine series from 3.6 to 4.3", () => {
    const expectedSeries = ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2", "4.3"];
    assert.deepEqual(Array.from(SUPPORTED_SERIES), expectedSeries);

    for (const series of expectedSeries) {
      const isLegacy = series.startsWith("3.");
      const skeleton = isLegacy
        ? makeSkeleton38({ skeleton: { spine: `${series}.1` } })
        : makeSkeleton42({ skeleton: { spine: `${series}.1` } });
      const atlas = isLegacy ? makeAtlas3x("hero.png") : makeAtlas4x("hero.png");

      const report = inspectSpineFiles([
        { name: "hero.json", data: skeleton },
        { name: "hero.atlas", data: atlas },
        { name: "hero.png", data: PNG_1X1 },
      ]);
      assert.equal(report.ok, true, `Expected series ${series} to be supported`);
      assert.equal(report.pairs[0].series, series);
    }
  });

  test("reports MISSING_IMAGE and unusedImages", async (t) => {
    const dir = await createTempBundleDir(t, {
      "hero.json": makeSkeleton38(),
      "hero.atlas": makeAtlas3x("missing_page.png"),
      "extra.png": PNG_1X1,
    });

    const report = await inspectSpineBundle(dir);
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((e) => e.code === "MISSING_IMAGE"));
    assert.deepEqual(report.pairs[0].missingImages, ["missing_page.png"]);
    assert.deepEqual(report.pairs[0].unusedImages, ["extra.png"]);
  });

  test("reports NO_ATLAS when .atlas is absent", async (t) => {
    const dir = await createTempBundleDir(t, {
      "hero.json": makeSkeleton42(),
      "hero.png": PNG_1X1,
    });

    const report = await inspectSpineBundle(dir);
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((e) => e.code === "NO_ATLAS"));
    assert.deepEqual(report.pairs, []);
  });

  test("reports NO_SKELETON when skeleton is absent", async (t) => {
    const dir = await createTempBundleDir(t, {
      "hero.atlas": makeAtlas4x("hero.png"),
      "hero.png": PNG_1X1,
    });

    const report = await inspectSpineBundle(dir);
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((e) => e.code === "NO_SKELETON"));
  });

  test("reports INVALID_JSON without throwing", async (t) => {
    const dir = await createTempBundleDir(t, {
      "broken.json": "{ not valid json",
      "hero.atlas": makeAtlas4x("hero.png"),
      "hero.png": PNG_1X1,
    });

    const report = await inspectSpineBundle(dir);
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((e) => e.code === "INVALID_JSON"));
    assert.ok(!report.errors.some((e) => e.code === "NO_SKELETON"));
  });

  test("reports NO_ANIMATIONS and UNSUPPORTED_VERSION", () => {
    const report = inspectSpineFiles([
      {
        name: "hero.json",
        data: makeSkeleton42({
          skeleton: { spine: "3.5.50" },
          animations: {},
        }),
      },
      { name: "hero.atlas", data: makeAtlas4x("hero.png") },
      { name: "hero.png", data: PNG_1X1 },
    ]);

    assert.equal(report.ok, false);
    assert.ok(report.errors.some((e) => e.code === "UNSUPPORTED_VERSION"));
    assert.ok(report.errors.some((e) => e.code === "NO_ANIMATIONS"));
  });

  test("handles binary .skel headers for 4.x, 3.x, and unknown bytes", () => {
    const report4x = inspectSpineFiles([
      { name: "hero.skel", data: makeBinarySkel4x("4.2.33") },
      { name: "hero.atlas", data: makeAtlas4x("hero.png") },
      { name: "hero.png", data: PNG_1X1 },
    ]);
    assert.equal(report4x.ok, true);
    assert.equal(report4x.skeletons[0].format, "binary");
    assert.equal(report4x.skeletons[0].spineVersion, "4.2.33");
    assert.equal(report4x.skeletons[0].series, "4.2");
    assert.deepEqual(report4x.warnings, []);

    const report3x = inspectSpineFiles([
      { name: "hero.skel", data: makeBinarySkel3x("3.8.99") },
      { name: "hero.atlas", data: makeAtlas3x("hero.png") },
      { name: "hero.png", data: PNG_1X1 },
    ]);
    assert.equal(report3x.ok, true);
    assert.equal(report3x.skeletons[0].format, "binary");
    assert.equal(report3x.skeletons[0].spineVersion, "3.8.99");
    assert.equal(report3x.skeletons[0].series, "3.8");
    assert.deepEqual(report3x.warnings, []);

    const reportUnknown = inspectSpineFiles([
      { name: "hero.skel", data: Buffer.from([0x01, 0x02, 0x03, 0xff]) },
      { name: "hero.atlas", data: makeAtlas4x("hero.png") },
      { name: "hero.png", data: PNG_1X1 },
    ]);
    assert.equal(reportUnknown.ok, true);
    assert.equal(reportUnknown.skeletons[0].format, "binary");
    assert.equal(reportUnknown.skeletons[0].spineVersion, null);
    assert.ok(reportUnknown.warnings.some((w) => w.code === "BINARY_VERSION_UNKNOWN"));
  });

  test("respects recursive option and matches inspectSpineFiles parity", async (t) => {
    const files = {
      "nested/hero.json": makeSkeleton42(),
      "nested/hero.atlas": makeAtlas4x("hero.png"),
      "nested/hero.png": PNG_1X1,
    };
    const dir = await createTempBundleDir(t, files);

    const nonRecursive = await inspectSpineBundle(dir);
    assert.equal(nonRecursive.ok, false);
    assert.ok(nonRecursive.errors.some((e) => e.code === "NO_SKELETON"));

    const recursiveReport = await inspectSpineBundle(dir, { recursive: true });
    const memoryReport = inspectSpineFiles(
      Object.entries(files).map(([name, data]) => ({ name, data })),
    );

    assert.equal(recursiveReport.ok, true);
    assert.deepEqual(recursiveReport, memoryReport);
  });
});

describe("CLI and ESM interop", () => {
  test("CLI --help and --version exit 0", async () => {
    const help = await runCli(["--help"]);
    assert.equal(help.code, 0);
    assert.match(help.stdout, /Usage: spine-bundle/);

    const ver = await runCli(["--version"]);
    assert.equal(ver.code, 0);
    assert.equal(ver.stdout.trim(), require("../package.json").version);
  });

  test("CLI returns exit code 2 on bad usage or missing directory", async () => {
    const noArgs = await runCli([]);
    assert.equal(noArgs.code, 2);

    const badFlag = await runCli(["--unknown-flag"]);
    assert.equal(badFlag.code, 2);

    const missingDir = await runCli(["/path/that/does/not/exist/spine-bundle-xyz"]);
    assert.equal(missingDir.code, 2);
  });

  test("CLI returns exit code 0 and human output for complete bundle", async (t) => {
    const dir = await createTempBundleDir(t, {
      "hero.json": makeSkeleton42(),
      "hero.atlas": makeAtlas4x("hero.png"),
      "hero.png": PNG_1X1,
    });

    const res = await runCli([dir]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /✔ hero\.json \+ hero\.atlas — Spine 4\.2\.33 — 3 animations, 3 skins/);
  });

  test("CLI returns exit code 1 and --json output for invalid bundle", async (t) => {
    const dir = await createTempBundleDir(t, {
      "hero.json": makeSkeleton38(),
      "hero.atlas": makeAtlas3x("missing.png"),
    });

    const human = await runCli([dir]);
    assert.equal(human.code, 1);
    assert.match(human.stdout, /✖ hero\.json \+ hero\.atlas/);
    assert.match(human.stdout, /MISSING_IMAGE/);

    const jsonRes = await runCli([dir, "--json"]);
    assert.equal(jsonRes.code, 1);
    const parsed = JSON.parse(jsonRes.stdout);
    assert.equal(parsed.ok, false);
    assert.ok(parsed.errors.some((e) => e.code === "MISSING_IMAGE"));
  });

  test("CLI supports --recursive flag", async (t) => {
    const dir = await createTempBundleDir(t, {
      "sub/hero.json": makeSkeleton42(),
      "sub/hero.atlas": makeAtlas4x("hero.png"),
      "sub/hero.png": PNG_1X1,
    });

    const withoutRecursive = await runCli([dir]);
    assert.equal(withoutRecursive.code, 1);

    const withRecursive = await runCli([dir, "--recursive"]);
    assert.equal(withRecursive.code, 0);
    assert.match(withRecursive.stdout, /✔ sub\/hero\.json \+ sub\/hero\.atlas/);
  });

  test("ESM consumer can import named exports via Node CJS interop", async () => {
    const script = `
      import {
        inspectSpineBundle,
        inspectSpineFiles,
        parseAtlas,
        parseSkeletonJson,
      } from "@toolbuddyio/spine-bundle";

      if (typeof inspectSpineBundle !== "function") throw new Error("Missing inspectSpineBundle");
      if (typeof inspectSpineFiles !== "function") throw new Error("Missing inspectSpineFiles");
      if (typeof parseAtlas !== "function") throw new Error("Missing parseAtlas");
      if (typeof parseSkeletonJson !== "function") throw new Error("Missing parseSkeletonJson");

      const atlas = parseAtlas("hero.png\\nsize:64,64\\nhead\\nbounds:0,0,32,32\\n");
      if (atlas.pages.length !== 1 || atlas.pages[0].regions[0].name !== "head") {
        throw new Error("Unexpected parseAtlas result");
      }
      console.log("ESM_OK");
    `;

    const res = await execFileAsync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: PKG_DIR,
    });
    assert.equal(res.stdout.trim(), "ESM_OK");
  });
});
