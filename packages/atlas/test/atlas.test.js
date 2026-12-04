"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { PNG } = require("pngjs");
const jpeg = require("jpeg-js");

const {
  parseLibgdxAtlas,
  writeLibgdxAtlas,
  parseTexturePackerJson,
  writeTexturePackerJson,
  detectAtlasFormat,
  unpackAtlas,
  detectSprites
} = require("../src/index");

const CLI_PATH = path.resolve(__dirname, "../bin/atlas.js");

function createBlankPng(width, height) {
  const png = new PNG({ width, height });
  png.data.fill(0);
  return png;
}

function setPixel(png, x, y, r, g, b, a = 255) {
  const idx = (y * png.width + x) * 4;
  png.data[idx] = r;
  png.data[idx + 1] = g;
  png.data[idx + 2] = b;
  png.data[idx + 3] = a;
}

function getPixel(png, x, y) {
  const idx = (y * png.width + x) * 4;
  return [png.data[idx], png.data[idx + 1], png.data[idx + 2], png.data[idx + 3]];
}

function fillRect(png, x, y, w, h, r, g, b, a = 255) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      setPixel(png, px, py, r, g, b, a);
    }
  }
}

function encodePng(png) {
  return PNG.sync.write(png);
}

describe("detectAtlasFormat", () => {
  it("detects libgdx, texturepacker-hash, texturepacker-array, and null", () => {
    const libgdxText = `page1.png
size: 128, 128
filter: Linear, Linear
hero
  bounds: 0, 0, 32, 32
`;
    const hashText = JSON.stringify({
      frames: { "a.png": { frame: { x: 0, y: 0, w: 10, h: 10 } } },
      meta: { image: "a.png", size: { w: 64, h: 64 } }
    });
    const arrayText = JSON.stringify({
      frames: [{ filename: "a.png", frame: { x: 0, y: 0, w: 10, h: 10 } }],
      meta: { image: "a.png", size: { w: 64, h: 64 } }
    });

    assert.equal(detectAtlasFormat(libgdxText), "libgdx");
    assert.equal(detectAtlasFormat(hashText), "texturepacker-hash");
    assert.equal(detectAtlasFormat(arrayText), "texturepacker-array");
    assert.equal(detectAtlasFormat("not an atlas\njust random text"), null);
    assert.equal(detectAtlasFormat("{broken json"), null);
    assert.equal(detectAtlasFormat(""), null);
  });
});

describe("libGDX parser and writer", () => {
  it("round-trips libGDX 3.x style including rotated, trimmed, and index", () => {
    const atlas3x = `sheet.png
size: 256, 256
format: RGBA8888
filter: Linear, Linear
repeat: none
hero_idle
  rotate: false
  xy: 2, 4
  size: 20, 30
  orig: 24, 36
  offset: 1, 2
  index: -1
hero_walk
  rotate: true
  xy: 30, 4
  size: 16, 24
  orig: 20, 28
  offset: 2, 1
  index: 0

sheet2.png
size: 128, 128
format: RGBA8888
filter: Linear, Linear
repeat: none
coin
  rotate: false
  xy: 0, 0
  size: 16, 16
  orig: 16, 16
  offset: 0, 0
  index: 3
`;
    const parsed1 = parseLibgdxAtlas(atlas3x);
    assert.equal(parsed1.pages.length, 2);
    assert.equal(parsed1.pages[0].regions[0].offsetX, 1);
    // bottom offset 2 on origH 36 and h 30 -> top offsetY = 36 - 30 - 2 = 4
    assert.equal(parsed1.pages[0].regions[0].offsetY, 4);
    assert.equal(parsed1.pages[0].regions[0].index, undefined);
    assert.equal(parsed1.pages[0].regions[1].rotated, true);
    assert.equal(parsed1.pages[0].regions[1].index, 0);

    const written = writeLibgdxAtlas(parsed1, { style: "3.x" });
    const parsed2 = parseLibgdxAtlas(written);
    assert.deepStrictEqual(parsed2, parsed1);
  });

  it("round-trips libGDX 4.x style including multi-page, pma, bounds, offsets, rotate:90", () => {
    const atlas4x = `page1.png
size: 512, 256
filter: Linear, Linear
pma: true
sword
  rotate: 90
  bounds: 4, 8, 12, 28
  offsets: 2, 4, 16, 36
shield
  bounds: 40, 8, 24, 24
  index: 2

page2.png
size: 256, 256
filter: Linear, Linear
gem
  bounds: 0, 0, 14, 14
`;
    const parsed1 = parseLibgdxAtlas(atlas4x);
    assert.equal(parsed1.pages.length, 2);
    assert.equal(parsed1.pages[0].regions[0].rotated, true);
    assert.equal(parsed1.pages[0].regions[0].trimmed, true);
    assert.equal(parsed1.pages[0].regions[1].trimmed, false);
    assert.equal(parsed1.pages[0].regions[1].index, 2);

    const written = writeLibgdxAtlas(parsed1, { style: "4.x" });
    const parsed2 = parseLibgdxAtlas(written);
    assert.deepStrictEqual(parsed2, parsed1);
  });
});

describe("TexturePacker JSON parser and writer", () => {
  it("round-trips TexturePacker JSON Hash and JSON Array", () => {
    const tpHash = {
      frames: {
        "alpha.png": {
          frame: { x: 0, y: 0, w: 20, h: 10 },
          rotated: false,
          trimmed: true,
          spriteSourceSize: { x: 2, y: 3, w: 20, h: 10 },
          sourceSize: { w: 24, h: 16 }
        },
        "beta.png": {
          frame: { x: 24, y: 0, w: 12, h: 18 },
          rotated: true,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: 12, h: 18 },
          sourceSize: { w: 12, h: 18 }
        }
      },
      meta: {
        image: "sprites.png",
        size: { w: 128, h: 64 }
      }
    };

    const parsedHash = parseTexturePackerJson(tpHash);
    const writtenHash = writeTexturePackerJson(parsedHash, { layout: "hash" });
    assert.equal(detectAtlasFormat(writtenHash), "texturepacker-hash");
    assert.deepStrictEqual(parseTexturePackerJson(writtenHash), parsedHash);

    const writtenArray = writeTexturePackerJson(parsedHash, { layout: "array" });
    assert.equal(detectAtlasFormat(writtenArray), "texturepacker-array");
    assert.deepStrictEqual(parseTexturePackerJson(writtenArray), parsedHash);
  });

  it("converts cross-format while keeping all regions intact", () => {
    const libgdx4 = `pack.png
size: 128, 128
filter: Linear, Linear
item_a
  bounds: 2, 2, 16, 20
  offsets: 1, 3, 20, 26
item_b
  rotate: 90
  bounds: 30, 2, 10, 22
`;
    const fromLibgdx = parseLibgdxAtlas(libgdx4);
    const asJsonHash = writeTexturePackerJson(fromLibgdx, { layout: "hash" });
    const fromJson = parseTexturePackerJson(asJsonHash);
    const backToLibgdx3 = writeLibgdxAtlas(fromJson, { style: "3.x" });
    const roundTripped = parseLibgdxAtlas(backToLibgdx3);

    assert.deepStrictEqual(roundTripped, fromLibgdx);
  });
});

describe("unpackAtlas", () => {
  it("correctly un-rotates a 90-degree clockwise rotated asymmetric sprite", () => {
    // Original asymmetric sprite: 6 wide x 4 tall
    const origW = 6;
    const origH = 4;
    const origPng = createBlankPng(origW, origH);
    // Draw an asymmetric L-shape with distinct corner colors
    for (let y = 0; y < origH; y++) {
      setPixel(origPng, 0, y, 255, 0, 0, 255); // left stem red
    }
    for (let x = 0; x < origW; x++) {
      setPixel(origPng, x, origH - 1, 0, 255, 0, 255); // bottom bar green
    }
    setPixel(origPng, 0, 0, 255, 255, 0, 255); // top-left yellow
    setPixel(origPng, origW - 1, 0, 0, 0, 255, 255); // top-right blue dot
    setPixel(origPng, origW - 1, origH - 1, 255, 0, 255, 255); // bottom-right magenta

    // Pack into a 16x16 sheet at (3, 5) rotated 90 degrees clockwise:
    // (sx, sy) -> (px = origH - 1 - sy, py = sx), packed box is origH x origW (4 x 6)
    const sheet = createBlankPng(16, 16);
    const packX = 3;
    const packY = 5;
    for (let sy = 0; sy < origH; sy++) {
      for (let sx = 0; sx < origW; sx++) {
        const [r, g, b, a] = getPixel(origPng, sx, sy);
        const px = origH - 1 - sy;
        const py = sx;
        setPixel(sheet, packX + px, packY + py, r, g, b, a);
      }
    }

    const frames = unpackAtlas(encodePng(sheet), [
      {
        name: "asym",
        x: packX,
        y: packY,
        width: origW,
        height: origH,
        rotated: true,
        trimmed: false,
        offsetX: 0,
        offsetY: 0,
        originalWidth: origW,
        originalHeight: origH
      }
    ]);

    assert.equal(frames.length, 1);
    assert.equal(frames[0].width, origW);
    assert.equal(frames[0].height, origH);
    const decoded = PNG.sync.read(frames[0].png);
    assert.equal(decoded.width, origW);
    assert.equal(decoded.height, origH);
    assert.deepStrictEqual(Buffer.from(decoded.data), Buffer.from(origPng.data));
  });

  it("restores trimmed margins when restoreTrim is true and skips when false", () => {
    const sheet = createBlankPng(16, 16);
    fillRect(sheet, 2, 3, 4, 5, 10, 120, 240, 255);

    const region = {
      name: "trimmed_sprite",
      x: 2,
      y: 3,
      width: 4,
      height: 5,
      rotated: false,
      trimmed: true,
      offsetX: 3,
      offsetY: 2,
      originalWidth: 10,
      originalHeight: 12
    };

    const restored = unpackAtlas(encodePng(sheet), [region], { restoreTrim: true });
    assert.equal(restored[0].width, 10);
    assert.equal(restored[0].height, 12);
    const restoredPng = PNG.sync.read(restored[0].png);
    assert.deepStrictEqual(getPixel(restoredPng, 0, 0), [0, 0, 0, 0]);
    assert.deepStrictEqual(getPixel(restoredPng, 3, 2), [10, 120, 240, 255]);
    assert.deepStrictEqual(getPixel(restoredPng, 6, 6), [10, 120, 240, 255]);
    assert.deepStrictEqual(getPixel(restoredPng, 7, 6), [0, 0, 0, 0]);

    const untrimmed = unpackAtlas(encodePng(sheet), [region], { restoreTrim: false });
    assert.equal(untrimmed[0].width, 4);
    assert.equal(untrimmed[0].height, 5);
  });

  it("decodes JPEG input sheets and outputs PNG frames", () => {
    const width = 16;
    const height = 16;
    const rgba = Buffer.alloc(width * height * 4, 255);
    const encodedJpeg = jpeg.encode({ data: rgba, width, height }, 90).data;

    const frames = unpackAtlas(encodedJpeg, [
      {
        name: "jpeg_tile",
        x: 2,
        y: 2,
        width: 8,
        height: 6,
        rotated: false,
        trimmed: false,
        offsetX: 0,
        offsetY: 0,
        originalWidth: 8,
        originalHeight: 6
      }
    ]);

    assert.equal(frames.length, 1);
    const decoded = PNG.sync.read(frames[0].png);
    assert.equal(decoded.width, 8);
    assert.equal(decoded.height, 6);
  });

  it("throws UNSUPPORTED_IMAGE on non-PNG/non-JPEG input", () => {
    assert.throws(
      () => unpackAtlas(Buffer.from("GIF89a......"), []),
      (err) => err && err.code === "UNSUPPORTED_IMAGE"
    );
    assert.throws(
      () => detectSprites(Buffer.from([1, 2, 3, 4])),
      (err) => err && err.code === "UNSUPPORTED_IMAGE"
    );
  });
});

describe("detectSprites", () => {
  it("finds alpha islands in row-grouped order and ignores specks below minSize", () => {
    const sheet = createBlankPng(64, 48);
    // Row 1 (overlapping Y): right sprite slightly higher (y=4..14) than left sprite (y=8..18)
    fillRect(sheet, 40, 4, 10, 10, 255, 0, 0, 255);
    fillRect(sheet, 4, 8, 12, 10, 0, 255, 0, 255);
    // Row 2: sprite at y=28..38
    fillRect(sheet, 10, 28, 8, 10, 0, 0, 255, 255);
    // 1x1 speck (below default minSize: 2)
    setPixel(sheet, 60, 40, 255, 255, 255, 255);

    const regions = detectSprites(encodePng(sheet), { mode: "alpha", minSize: 2 });
    assert.equal(regions.length, 3);
    assert.deepStrictEqual(
      regions.map((r) => [r.name, r.x, r.y, r.width, r.height]),
      [
        ["sprite_000", 4, 8, 12, 10],
        ["sprite_001", 40, 4, 10, 10],
        ["sprite_002", 10, 28, 8, 10]
      ]
    );
  });

  it("supports padding and mergeDistance in alpha mode", () => {
    const sheet = createBlankPng(32, 32);
    fillRect(sheet, 4, 4, 4, 4, 255, 0, 0, 255);
    fillRect(sheet, 10, 4, 4, 4, 0, 255, 0, 255); // gap is 2px (x=8..9)

    const merged = detectSprites(encodePng(sheet), {
      mode: "alpha",
      mergeDistance: 2,
      padding: 1
    });
    assert.equal(merged.length, 1);
    assert.equal(merged[0].x, 3);
    assert.equal(merged[0].y, 3);
    assert.equal(merged[0].width, 12);
    assert.equal(merged[0].height, 6);
  });

  it("supports grid detection by columns/rows and by cellWidth/cellHeight with margins, spacing, and skipEmpty", () => {
    // 2x2 grid of 8x8 cells with 1px margin and 2px spacing -> width = 1 + 8 + 2 + 8 + 1 = 20
    const sheet = createBlankPng(20, 20);
    fillRect(sheet, 1, 1, 8, 8, 255, 0, 0, 255); // cell (0,0)
    // cell (1,0) empty
    fillRect(sheet, 1, 11, 8, 8, 0, 255, 0, 255); // cell (0,1)
    fillRect(sheet, 11, 11, 8, 8, 0, 0, 255, 255); // cell (1,1)

    const byCell = detectSprites(encodePng(sheet), {
      mode: "grid",
      cellWidth: 8,
      cellHeight: 8,
      marginX: 1,
      marginY: 1,
      spacingX: 2,
      spacingY: 2,
      skipEmpty: true
    });
    assert.equal(byCell.length, 3);
    assert.deepStrictEqual(
      byCell.map((r) => [r.x, r.y, r.width, r.height]),
      [
        [1, 1, 8, 8],
        [1, 11, 8, 8],
        [11, 11, 8, 8]
      ]
    );

    const byGridKeepEmpty = detectSprites(encodePng(sheet), {
      mode: "grid",
      columns: 2,
      rows: 2,
      marginX: 1,
      marginY: 1,
      spacingX: 2,
      spacingY: 2,
      skipEmpty: false
    });
    assert.equal(byGridKeepEmpty.length, 4);
  });
});

describe("CLI atlas", () => {
  it("handles unpack, convert, info, --help, --version, and exit codes", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "toolbuddy-atlas-test-"));
    try {
      const sheetPath = path.join(tmpDir, "sheet.png");
      const atlasPath = path.join(tmpDir, "sheet.atlas");
      const jsonOutPath = path.join(tmpDir, "sheet.json");
      const framesDir = path.join(tmpDir, "frames");

      const sheet = createBlankPng(32, 16);
      fillRect(sheet, 2, 2, 6, 8, 255, 100, 0, 255);
      fillRect(sheet, 14, 2, 8, 10, 0, 150, 255, 255);
      fs.writeFileSync(sheetPath, encodePng(sheet));

      const atlasText = `sheet.png
size: 32, 16
filter: Linear, Linear
first
  bounds: 2, 2, 6, 8
second
  bounds: 14, 2, 8, 10
`;
      fs.writeFileSync(atlasPath, atlasText, "utf8");

      const helpRes = spawnSync(process.execPath, [CLI_PATH, "--help"], { encoding: "utf8" });
      assert.equal(helpRes.status, 0);
      assert.match(helpRes.stdout, /atlas unpack/);

      const verRes = spawnSync(process.execPath, [CLI_PATH, "--version"], { encoding: "utf8" });
      assert.equal(verRes.status, 0);
      assert.equal(verRes.stdout.trim(), require("../package.json").version);

      const infoRes = spawnSync(process.execPath, [CLI_PATH, "info", atlasPath], { encoding: "utf8" });
      assert.equal(infoRes.status, 0);
      assert.match(infoRes.stdout, /Format: libgdx/);
      assert.match(infoRes.stdout, /Pages: 1/);
      assert.match(infoRes.stdout, /Regions: 2/);

      const convRes = spawnSync(
        process.execPath,
        [CLI_PATH, "convert", atlasPath, "--to", "json-hash", "--out", jsonOutPath],
        { encoding: "utf8" }
      );
      assert.equal(convRes.status, 0);
      const converted = JSON.parse(fs.readFileSync(jsonOutPath, "utf8"));
      assert.ok(converted.frames.first);
      assert.ok(converted.frames.second);

      const unpackRes = spawnSync(
        process.execPath,
        [CLI_PATH, "unpack", sheetPath, "--atlas", atlasPath, "--out", framesDir],
        { encoding: "utf8" }
      );
      assert.equal(unpackRes.status, 0);
      assert.ok(fs.existsSync(path.join(framesDir, "first.png")));
      assert.ok(fs.existsSync(path.join(framesDir, "second.png")));

      const badUsageRes = spawnSync(process.execPath, [CLI_PATH, "unpack"], { encoding: "utf8" });
      assert.equal(badUsageRes.status, 2);

      const missingFileRes = spawnSync(
        process.execPath,
        [CLI_PATH, "info", path.join(tmpDir, "missing.atlas")],
        { encoding: "utf8" }
      );
      assert.equal(missingFileRes.status, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
