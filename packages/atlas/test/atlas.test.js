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
  parseSparrowXml,
  parseCocosPlist,
  parseCocosJson,
  writeCocosPlist,
  writeCocosJson,
  packSprites,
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
    assert.equal(
      detectAtlasFormat(
        '<?xml version="1.0"?><TextureAtlas imagePath="a.png"><SubTexture name="a" x="0" y="0" width="10" height="10"/></TextureAtlas>'
      ),
      "sparrow-xml"
    );
    assert.equal(
      detectAtlasFormat(
        '<?xml version="1.0"?><plist version="1.0"><dict><key>frames</key><dict/></dict></plist>'
      ),
      "cocos-plist"
    );
    assert.equal(
      detectAtlasFormat('<plist version="1.0"><dict><key>CFBundleName</key><string>App</string></dict></plist>'),
      null
    );
    assert.equal(detectAtlasFormat("<svg></svg>"), null);
    assert.equal(detectAtlasFormat("<TextureAtlas"), null);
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
    assert.equal(parsed1.pages[0].regions[0].rotation, 0);
    assert.equal(parsed1.pages[0].regions[0].rotated, false);
    assert.equal(parsed1.pages[0].regions[1].rotation, 90);
    assert.equal(parsed1.pages[0].regions[1].rotated, true);
    assert.equal(parsed1.pages[0].regions[1].index, 0);

    const written = writeLibgdxAtlas(parsed1, { style: "3.x" });
    const parsed2 = parseLibgdxAtlas(written);
    assert.deepStrictEqual(parsed2, parsed1);
  });

  it("round-trips libGDX 4.x style including multi-page, pma, bounds, offsets, rotate: 90/180/270", () => {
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
spear
  rotate: 180
  bounds: 70, 8, 10, 30
axe
  rotate: 270
  bounds: 90, 8, 14, 20

page2.png
size: 256, 256
filter: Linear, Linear
gem
  bounds: 0, 0, 14, 14
`;
    const parsed1 = parseLibgdxAtlas(atlas4x);
    assert.equal(parsed1.pages.length, 2);
    assert.equal(parsed1.pages[0].regions[0].rotation, 90);
    assert.equal(parsed1.pages[0].regions[0].rotated, true);
    assert.equal(parsed1.pages[0].regions[0].trimmed, true);
    assert.equal(parsed1.pages[0].regions[1].rotation, 0);
    assert.equal(parsed1.pages[0].regions[1].rotated, false);
    assert.equal(parsed1.pages[0].regions[1].trimmed, false);
    assert.equal(parsed1.pages[0].regions[1].index, 2);
    assert.equal(parsed1.pages[0].regions[2].rotation, 180);
    assert.equal(parsed1.pages[0].regions[2].rotated, true);
    assert.equal(parsed1.pages[0].regions[3].rotation, 270);
    assert.equal(parsed1.pages[0].regions[3].rotated, true);

    const written = writeLibgdxAtlas(parsed1, { style: "4.x" });
    const parsed2 = parseLibgdxAtlas(written);
    assert.deepStrictEqual(parsed2, parsed1);

    assert.throws(
      () => writeLibgdxAtlas(parsed1, { style: "3.x" }),
      (err) => err && err.code === "ROTATION_NOT_REPRESENTABLE"
    );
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
    assert.equal(parsedHash.pages[0].regions[0].rotation, 0);
    assert.equal(parsedHash.pages[0].regions[0].rotated, false);
    assert.equal(parsedHash.pages[0].regions[1].rotation, 270);
    assert.equal(parsedHash.pages[0].regions[1].rotated, true);

    const writtenHash = writeTexturePackerJson(parsedHash, { layout: "hash" });
    assert.equal(detectAtlasFormat(writtenHash), "texturepacker-hash");
    assert.deepStrictEqual(parseTexturePackerJson(writtenHash), parsedHash);

    const writtenArray = writeTexturePackerJson(parsedHash, { layout: "array" });
    assert.equal(detectAtlasFormat(writtenArray), "texturepacker-array");
    assert.deepStrictEqual(parseTexturePackerJson(writtenArray), parsedHash);
  });

  it("handles cross-format conversion and throws ROTATION_NOT_REPRESENTABLE for incompatible rotations", () => {
    // Unrotated regions round-trip across libGDX 4.x -> TexturePacker JSON -> libGDX 3.x
    const libgdxUnrotated = `pack.png
size: 128, 128
filter: Linear, Linear
item_a
  bounds: 2, 2, 16, 20
  offsets: 1, 3, 20, 26
`;
    const fromLibgdxUnrotated = parseLibgdxAtlas(libgdxUnrotated);
    const asJsonHash = writeTexturePackerJson(fromLibgdxUnrotated, { layout: "hash" });
    const fromJsonUnrotated = parseTexturePackerJson(asJsonHash);
    const backToLibgdx3 = writeLibgdxAtlas(fromJsonUnrotated, { style: "3.x" });
    assert.deepStrictEqual(parseLibgdxAtlas(backToLibgdx3), fromLibgdxUnrotated);

    // libGDX rotate: 90 (CCW) cannot be represented in TexturePacker JSON (which only has 90° CW = 270° CCW)
    const libgdxRotate90 = `pack.png
size: 128, 128
filter: Linear, Linear
item_90
  rotate: 90
  bounds: 30, 2, 10, 22
`;
    assert.throws(
      () => writeTexturePackerJson(parseLibgdxAtlas(libgdxRotate90), { layout: "hash" }),
      (err) => err && err.code === "ROTATION_NOT_REPRESENTABLE"
    );

    // libGDX rotate: 180 cannot be represented in TexturePacker JSON either
    const libgdxRotate180 = `pack.png
size: 128, 128
filter: Linear, Linear
item_180
  rotate: 180
  bounds: 30, 2, 10, 22
`;
    assert.throws(
      () => writeTexturePackerJson(parseLibgdxAtlas(libgdxRotate180), { layout: "array" }),
      (err) => err && err.code === "ROTATION_NOT_REPRESENTABLE"
    );

    // TexturePacker rotated: true (90° CW = 270° CCW) -> libGDX 4.x writes rotate: 270 and round-trips
    const tpRotated = {
      frames: {
        "item_cw.png": {
          frame: { x: 10, y: 20, w: 12, h: 18 },
          rotated: true,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: 12, h: 18 },
          sourceSize: { w: 12, h: 18 }
        }
      },
      meta: { image: "pack.png", size: { w: 128, h: 128 } }
    };
    const fromTp = parseTexturePackerJson(tpRotated);
    assert.equal(fromTp.pages[0].regions[0].rotation, 270);
    const asLibgdx4 = writeLibgdxAtlas(fromTp, { style: "4.x" });
    assert.match(asLibgdx4, /^\s*rotate: 270$/m);
    const reparsedLibgdx4 = parseLibgdxAtlas(asLibgdx4);
    assert.deepStrictEqual(reparsedLibgdx4, fromTp);
    const backToTp = parseTexturePackerJson(writeTexturePackerJson(reparsedLibgdx4));
    assert.deepStrictEqual(backToTp, fromTp);
  });
});

function createAsymmetricSprite3x5() {
  const origW = 3;
  const origH = 5;
  const png = createBlankPng(origW, origH);
  fillRect(png, 0, 0, origW, origH, 40, 80, 120, 255);
  // Left edge green, unique top-left yellow, top-right red, middle magenta, bottom-right blue
  for (let y = 0; y < origH; y++) {
    setPixel(png, 0, y, 0, 255, 0, 255);
  }
  setPixel(png, 0, 0, 255, 255, 0, 255);
  setPixel(png, origW - 1, 0, 255, 0, 0, 255);
  setPixel(png, 1, 2, 255, 0, 255, 255);
  setPixel(png, origW - 1, origH - 1, 0, 0, 255, 255);
  return png;
}

describe("unpackAtlas", () => {
  it("unpacks libGDX rotate: true (3.x) and rotate: 90 (4.x) stored 90° CCW", () => {
    const origPng = createAsymmetricSprite3x5();
    const origW = origPng.width; // 3
    const origH = origPng.height; // 5

    // Page holds the 3x5 sprite rotated 90° COUNTER-CLOCKWISE:
    // (sx, sy) -> (px = sy, py = origW - 1 - sx); packed box is origH x origW (5 x 3).
    const sheet = createBlankPng(16, 16);
    const packX = 4;
    const packY = 6;
    for (let sy = 0; sy < origH; sy++) {
      for (let sx = 0; sx < origW; sx++) {
        const [r, g, b, a] = getPixel(origPng, sx, sy);
        const px = sy;
        const py = origW - 1 - sx;
        setPixel(sheet, packX + px, packY + py, r, g, b, a);
      }
    }
    const sheetBuf = encodePng(sheet);

    const atlas3x = parseLibgdxAtlas(`sheet.png
size: 16, 16
asym
  rotate: true
  xy: ${packX}, ${packY}
  size: ${origW}, ${origH}
  orig: ${origW}, ${origH}
  offset: 0, 0
  index: -1
`);
    const frames3x = unpackAtlas(sheetBuf, atlas3x.pages[0]);
    assert.equal(frames3x.length, 1);
    assert.equal(frames3x[0].width, origW);
    assert.equal(frames3x[0].height, origH);
    const decoded3x = PNG.sync.read(frames3x[0].png);
    assert.deepStrictEqual(Buffer.from(decoded3x.data), Buffer.from(origPng.data));

    const atlas4x = parseLibgdxAtlas(`sheet.png
size: 16, 16
asym
  rotate: 90
  bounds: ${packX}, ${packY}, ${origW}, ${origH}
`);
    const frames4x = unpackAtlas(sheetBuf, atlas4x.pages[0]);
    assert.equal(frames4x.length, 1);
    const decoded4x = PNG.sync.read(frames4x[0].png);
    assert.deepStrictEqual(Buffer.from(decoded4x.data), Buffer.from(origPng.data));
  });

  it("unpacks libGDX rotate: 180 stored 180° CCW", () => {
    const origPng = createAsymmetricSprite3x5();
    const origW = origPng.width; // 3
    const origH = origPng.height; // 5

    // Page holds the 3x5 sprite rotated 180° COUNTER-CLOCKWISE:
    // (sx, sy) -> (px = origW - 1 - sx, py = origH - 1 - sy); packed box is origW x origH (3 x 5).
    const sheet = createBlankPng(16, 16);
    const packX = 5;
    const packY = 3;
    for (let sy = 0; sy < origH; sy++) {
      for (let sx = 0; sx < origW; sx++) {
        const [r, g, b, a] = getPixel(origPng, sx, sy);
        const px = origW - 1 - sx;
        const py = origH - 1 - sy;
        setPixel(sheet, packX + px, packY + py, r, g, b, a);
      }
    }

    const atlas4x = parseLibgdxAtlas(`sheet.png
size: 16, 16
asym180
  rotate: 180
  bounds: ${packX}, ${packY}, ${origW}, ${origH}
`);
    const frames = unpackAtlas(encodePng(sheet), atlas4x.pages[0]);
    assert.equal(frames.length, 1);
    assert.equal(frames[0].width, origW);
    assert.equal(frames[0].height, origH);
    const decoded = PNG.sync.read(frames[0].png);
    assert.deepStrictEqual(Buffer.from(decoded.data), Buffer.from(origPng.data));
  });

  it("unpacks libGDX rotate: 270 stored 270° CCW (90° CW)", () => {
    const origPng = createAsymmetricSprite3x5();
    const origW = origPng.width; // 3
    const origH = origPng.height; // 5

    // Page holds the 3x5 sprite rotated 270° COUNTER-CLOCKWISE (= 90° CLOCKWISE):
    // (sx, sy) -> (px = origH - 1 - sy, py = sx); packed box is origH x origW (5 x 3).
    const sheet = createBlankPng(16, 16);
    const packX = 2;
    const packY = 7;
    for (let sy = 0; sy < origH; sy++) {
      for (let sx = 0; sx < origW; sx++) {
        const [r, g, b, a] = getPixel(origPng, sx, sy);
        const px = origH - 1 - sy;
        const py = sx;
        setPixel(sheet, packX + px, packY + py, r, g, b, a);
      }
    }

    const atlas4x = parseLibgdxAtlas(`sheet.png
size: 16, 16
asym270
  rotate: 270
  bounds: ${packX}, ${packY}, ${origW}, ${origH}
`);
    const frames = unpackAtlas(encodePng(sheet), atlas4x.pages[0]);
    assert.equal(frames.length, 1);
    assert.equal(frames[0].width, origW);
    assert.equal(frames[0].height, origH);
    const decoded = PNG.sync.read(frames[0].png);
    assert.deepStrictEqual(Buffer.from(decoded.data), Buffer.from(origPng.data));
  });

  it("unpacks TexturePacker rotated: true stored 90° CW (270° CCW)", () => {
    const origPng = createAsymmetricSprite3x5();
    const origW = origPng.width; // 3
    const origH = origPng.height; // 5

    // Page holds the 3x5 sprite rotated 90° CLOCKWISE (= 270° COUNTER-CLOCKWISE):
    // (sx, sy) -> (px = origH - 1 - sy, py = sx); packed box is origH x origW (5 x 3).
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

    const tpAtlas = parseTexturePackerJson({
      frames: {
        asym: {
          frame: { x: packX, y: packY, w: origW, h: origH },
          rotated: true,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: origW, h: origH },
          sourceSize: { w: origW, h: origH }
        }
      },
      meta: { image: "sheet.png", size: { w: 16, h: 16 } }
    });

    const frames = unpackAtlas(encodePng(sheet), tpAtlas.pages[0]);
    assert.equal(frames.length, 1);
    assert.equal(frames[0].width, origW);
    assert.equal(frames[0].height, origH);
    const decoded = PNG.sync.read(frames[0].png);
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
      rotation: 0,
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
        rotation: 0,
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

function createAsymmetricSprite4x3() {
  const png = createBlankPng(4, 3);
  fillRect(png, 0, 0, 4, 3, 60, 100, 140, 255);
  setPixel(png, 0, 0, 255, 0, 0, 255);
  setPixel(png, 3, 0, 0, 255, 0, 255);
  setPixel(png, 1, 1, 255, 255, 0, 255);
  setPixel(png, 0, 2, 0, 0, 255, 255);
  setPixel(png, 3, 2, 255, 0, 255, 255);
  return png;
}

function escapeXmlTest(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Mirrors ToolBuddy's buildXmlAtlas writer (frames[].width/height = packed page rect size).
function buildToolBuddyXmlAtlas(result, imageNames) {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];

  for (const [atlasIndex, atlas] of result.atlases.entries()) {
    lines.push(`<TextureAtlas imagePath="${escapeXmlTest(imageNames[atlasIndex] ?? "")}">`);
    for (const frame of atlas.frames) {
      const attributes = [
        `name="${escapeXmlTest(frame.exportKey)}"`,
        `x="${frame.x}"`,
        `y="${frame.y}"`,
        `width="${frame.width}"`,
        `height="${frame.height}"`
      ];
      if (frame.trimmed) {
        attributes.push(
          `frameX="${-frame.sourceX}"`,
          `frameY="${-frame.sourceY}"`,
          `frameWidth="${frame.sourceWidth}"`,
          `frameHeight="${frame.sourceHeight}"`
        );
      }
      if (frame.rotated) {
        attributes.push('rotated="true"');
      }
      lines.push(`  <SubTexture ${attributes.join(" ")}/>`);
    }
    lines.push("</TextureAtlas>");
  }

  return `${lines.join("\n")}\n`;
}

// Mirrors ToolBuddy's buildCocosFramePlistEntry / buildSingleAtlasCocosPlist writer.
function buildToolBuddyCocosFramePlistEntry(frame, frameFileName) {
  const textureRect = `{{${frame.x},${frame.y}},{${frame.width},${frame.height}}}`;
  const spriteSize = `{${frame.sourceTrimWidth},${frame.sourceTrimHeight}}`;
  const spriteSourceSize = `{${frame.sourceWidth},${frame.sourceHeight}}`;
  const trimCenterX = frame.sourceX + frame.sourceTrimWidth / 2;
  const trimCenterY = frame.sourceY + frame.sourceTrimHeight / 2;
  const sourceCenterX = frame.sourceWidth / 2;
  const sourceCenterY = frame.sourceHeight / 2;
  const spriteOffsetX = trimCenterX - sourceCenterX;
  const spriteOffsetY = sourceCenterY - trimCenterY;
  const spriteOffset = `{${spriteOffsetX},${spriteOffsetY}}`;

  return [
    `<key>${escapeXmlTest(frameFileName)}</key>`,
    "<dict>",
    "  <key>spriteOffset</key>",
    `  <string>${escapeXmlTest(spriteOffset)}</string>`,
    "  <key>spriteSize</key>",
    `  <string>${escapeXmlTest(spriteSize)}</string>`,
    "  <key>spriteSourceSize</key>",
    `  <string>${escapeXmlTest(spriteSourceSize)}</string>`,
    "  <key>textureRect</key>",
    `  <string>${escapeXmlTest(textureRect)}</string>`,
    "  <key>textureRotated</key>",
    frame.rotated ? "  <true/>" : "  <false/>",
    "</dict>"
  ].join("\n");
}

function buildToolBuddySingleAtlasCocosPlist(atlas, imageName) {
  const frameEntries = atlas.frames
    .map((frame) => buildToolBuddyCocosFramePlistEntry(frame, frame.exportKey))
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>frames</key>",
    "  <dict>",
    frameEntries
      .split("\n")
      .map((line) => `    ${line}`)
      .join("\n"),
    "  </dict>",
    "  <key>metadata</key>",
    "  <dict>",
    "    <key>format</key>",
    "    <integer>3</integer>",
    "    <key>size</key>",
    `    <string>{${atlas.width},${atlas.height}}</string>`,
    "    <key>textureFileName</key>",
    `    <string>${escapeXmlTest(imageName)}</string>`,
    "  </dict>",
    "</dict>",
    "</plist>"
  ].join("\n");
}

function padSprite(core, originalWidth, originalHeight, offsetX, offsetY) {
  const out = createBlankPng(originalWidth, originalHeight);
  for (let y = 0; y < core.height; y++) {
    for (let x = 0; x < core.width; x++) {
      const [r, g, b, a] = getPixel(core, x, y);
      setPixel(out, offsetX + x, offsetY + y, r, g, b, a);
    }
  }
  return out;
}

function drawFrameOntoSheet(sheet, core, frame) {
  if (frame.rotated) {
    // ToolBuddy draws rotated frames with context.translate(x + width, y); context.rotate(Math.PI / 2)
    // where frame.width = contentHeight and frame.height = contentWidth.
    for (let sy = 0; sy < core.height; sy++) {
      for (let sx = 0; sx < core.width; sx++) {
        const [r, g, b, a] = getPixel(core, sx, sy);
        const px = core.height - 1 - sy;
        const py = sx;
        setPixel(sheet, frame.x + px, frame.y + py, r, g, b, a);
      }
    }
  } else {
    for (let sy = 0; sy < core.height; sy++) {
      for (let sx = 0; sx < core.width; sx++) {
        const [r, g, b, a] = getPixel(core, sx, sy);
        setPixel(sheet, frame.x + sx, frame.y + sy, r, g, b, a);
      }
    }
  }
}

function createSyntheticPageForXmlAndPlist() {
  const plain = createAsymmetricSprite4x3(); // 4x3
  const trimmedCore = createAsymmetricSprite4x3(); // 4x3 inside 8x7 at (2, 3)
  const trimmedOriginal = padSprite(trimmedCore, 8, 7, 2, 3);
  const rotatedOriginal = createAsymmetricSprite3x5(); // 3x5
  // Odd trimmed 3x5 inside even 8x8 at (2, 1) -> spriteOffset = {-0.5, 0.5}
  const rotatedTrimmedCore = createAsymmetricSprite3x5();
  const rotatedTrimmedOriginal = padSprite(rotatedTrimmedCore, 8, 8, 2, 1);

  const frames = [
    {
      exportKey: "plain",
      x: 1,
      y: 1,
      width: 4,
      height: 3,
      rotated: false,
      trimmed: false,
      sourceWidth: 4,
      sourceHeight: 3,
      sourceX: 0,
      sourceY: 0,
      sourceTrimWidth: 4,
      sourceTrimHeight: 3
    },
    {
      exportKey: "trimmed",
      x: 8,
      y: 2,
      width: 4,
      height: 3,
      rotated: false,
      trimmed: true,
      sourceWidth: 8,
      sourceHeight: 7,
      sourceX: 2,
      sourceY: 3,
      sourceTrimWidth: 4,
      sourceTrimHeight: 3
    },
    {
      exportKey: "rotated",
      x: 16,
      y: 4,
      width: 5, // page width = sourceTrimHeight
      height: 3, // page height = sourceTrimWidth
      rotated: true,
      trimmed: false,
      sourceWidth: 3,
      sourceHeight: 5,
      sourceX: 0,
      sourceY: 0,
      sourceTrimWidth: 3,
      sourceTrimHeight: 5
    },
    {
      exportKey: "rotated_trimmed",
      x: 24,
      y: 4,
      width: 5, // page width = sourceTrimHeight
      height: 3, // page height = sourceTrimWidth
      rotated: true,
      trimmed: true,
      sourceWidth: 8,
      sourceHeight: 8,
      sourceX: 2,
      sourceY: 1,
      sourceTrimWidth: 3,
      sourceTrimHeight: 5
    }
  ];

  const sheet = createBlankPng(32, 16);
  drawFrameOntoSheet(sheet, plain, frames[0]);
  drawFrameOntoSheet(sheet, trimmedCore, frames[1]);
  drawFrameOntoSheet(sheet, rotatedOriginal, frames[2]);
  drawFrameOntoSheet(sheet, rotatedTrimmedCore, frames[3]);

  const atlas = { width: 32, height: 16, frames };

  return {
    sheetBuf: encodePng(sheet),
    atlas,
    xmlText: buildToolBuddyXmlAtlas({ atlases: [atlas] }, ["sheet.png"]),
    plist3Text: buildToolBuddySingleAtlasCocosPlist(atlas, "sheet.png"),
    originals: {
      plain,
      trimmed: trimmedOriginal,
      rotated: rotatedOriginal,
      rotated_trimmed: rotatedTrimmedOriginal
    }
  };
}

describe("Sparrow / Starling XML parser", () => {
  it("parses plain, trimmed, rotated, and rotated+trimmed regions from ToolBuddy XML writer and unpacks exact pixels", () => {
    const { sheetBuf, xmlText, originals } = createSyntheticPageForXmlAndPlist();

    assert.equal(detectAtlasFormat(xmlText), "sparrow-xml");
    const parsed = parseSparrowXml(xmlText);
    assert.equal(parsed.pages.length, 1);
    assert.equal(parsed.pages[0].image, "sheet.png");
    assert.equal(parsed.pages[0].width, 0);
    assert.equal(parsed.pages[0].height, 0);

    const [rPlain, rTrim, rRot, rRotTrim] = parsed.pages[0].regions;
    assert.deepStrictEqual(rPlain, {
      name: "plain",
      x: 1,
      y: 1,
      width: 4,
      height: 3,
      rotation: 0,
      rotated: false,
      trimmed: false,
      offsetX: 0,
      offsetY: 0,
      originalWidth: 4,
      originalHeight: 3
    });
    assert.deepStrictEqual(rTrim, {
      name: "trimmed",
      x: 8,
      y: 2,
      width: 4,
      height: 3,
      rotation: 0,
      rotated: false,
      trimmed: true,
      offsetX: 2,
      offsetY: 3,
      originalWidth: 8,
      originalHeight: 7
    });
    assert.deepStrictEqual(rRot, {
      name: "rotated",
      x: 16,
      y: 4,
      width: 3,
      height: 5,
      rotation: 270,
      rotated: true,
      trimmed: false,
      offsetX: 0,
      offsetY: 0,
      originalWidth: 3,
      originalHeight: 5
    });
    assert.deepStrictEqual(rRotTrim, {
      name: "rotated_trimmed",
      x: 24,
      y: 4,
      width: 3,
      height: 5,
      rotation: 270,
      rotated: true,
      trimmed: true,
      offsetX: 2,
      offsetY: 1,
      originalWidth: 8,
      originalHeight: 8
    });

    const frames = unpackAtlas(sheetBuf, parsed.pages[0]);
    assert.equal(frames.length, 4);
    for (const f of frames) {
      assert.deepStrictEqual(
        Buffer.from(PNG.sync.read(f.png).data),
        Buffer.from(originals[f.name].data),
        `pixel mismatch for Sparrow frame "${f.name}"`
      );
    }
  });

  it("decodes XML entities in attributes, handles comments/quotes/page size, and converts to json-hash", () => {
    const xml = `<!-- Created with Starling -->
<TextureAtlas imagePath='a &amp; b.png' width='64' height='32'>
  <!-- Ignored comment with fake <SubTexture name="fake" x="0" y="0" width="1" height="1"/> -->
  <SubTexture name="hero &lt;1&gt; &quot;idle&quot; &apos;v&apos; &amp;lt;" x="0" y="0" width="4" height="3" frameX="0" frameY="0" frameWidth="4" frameHeight="3"></SubTexture>
  <SubTexture name="rot" x="10" y="0" width="5" height="3" rotated="true"/>
</TextureAtlas>`;
    const parsed = parseSparrowXml(xml);
    assert.equal(parsed.pages[0].image, "a & b.png");
    assert.equal(parsed.pages[0].width, 64);
    assert.equal(parsed.pages[0].height, 32);
    assert.equal(parsed.pages[0].regions[0].name, "hero <1> \"idle\" 'v' &lt;");
    assert.equal(parsed.pages[0].regions[0].trimmed, false);
    assert.equal(parsed.pages[0].regions[1].width, 3);
    assert.equal(parsed.pages[0].regions[1].height, 5);
    assert.equal(parsed.pages[0].regions[1].rotation, 270);

    const jsonText = writeTexturePackerJson(parsed, { layout: "hash" });
    const reparsed = parseTexturePackerJson(jsonText);
    assert.deepStrictEqual(reparsed, parsed);

    assert.throws(
      () => writeLibgdxAtlas(parsed, { style: "3.x" }),
      (err) => err && err.code === "ROTATION_NOT_REPRESENTABLE"
    );
    assert.throws(
      () => parseSparrowXml("<OtherRoot/>"),
      (err) => err && err.code === "INVALID_ATLAS"
    );
  });
});

describe("Cocos2d / TexturePacker PLIST parser", () => {
  it("parses format 2 plist (sourceColorRect) with page-size frame rects and unpacks exact pixels", () => {
    const { sheetBuf, originals } = createSyntheticPageForXmlAndPlist();

    const plist2 = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>frames</key>
  <dict>
    <key>plain</key>
    <dict>
      <key>frame</key>
      <string>{{1,1},{4,3}}</string>
      <key>offset</key>
      <string>{0,0}</string>
      <key>rotated</key>
      <false/>
      <key>sourceColorRect</key>
      <string>{{0,0},{4,3}}</string>
      <key>sourceSize</key>
      <string>{4,3}</string>
    </dict>
    <key>trimmed</key>
    <dict>
      <key>frame</key>
      <string>{{8,2},{4,3}}</string>
      <key>offset</key>
      <string>{0,-1}</string>
      <key>rotated</key>
      <false/>
      <key>sourceColorRect</key>
      <string>{{2,3},{4,3}}</string>
      <key>sourceSize</key>
      <string>{8,7}</string>
    </dict>
    <key>rotated</key>
    <dict>
      <key>frame</key>
      <string>{{16,4},{5,3}}</string>
      <key>offset</key>
      <string>{0,0}</string>
      <key>rotated</key>
      <true/>
      <key>sourceColorRect</key>
      <string>{{0,0},{3,5}}</string>
      <key>sourceSize</key>
      <string>{3,5}</string>
    </dict>
    <key>rotated_trimmed</key>
    <dict>
      <key>frame</key>
      <string>{{24,4},{5,3}}</string>
      <key>offset</key>
      <string>{-0.5,0.5}</string>
      <key>rotated</key>
      <true/>
      <key>sourceColorRect</key>
      <string>{{2,1},{3,5}}</string>
      <key>sourceSize</key>
      <string>{8,8}</string>
    </dict>
  </dict>
  <key>metadata</key>
  <dict>
    <key>format</key>
    <integer>2</integer>
    <key>realTextureFileName</key>
    <string>sheet.png</string>
    <key>size</key>
    <string>{32,16}</string>
    <key>textureFileName</key>
    <string>sheet.png</string>
  </dict>
</dict>
</plist>
`;
    assert.equal(detectAtlasFormat(plist2), "cocos-plist");
    const parsed = parseCocosPlist(plist2);
    assert.equal(parsed.pages[0].image, "sheet.png");
    assert.equal(parsed.pages[0].width, 32);
    assert.equal(parsed.pages[0].height, 16);

    assert.equal(parsed.pages[0].regions[0].trimmed, false);
    assert.equal(parsed.pages[0].regions[1].trimmed, true);
    assert.equal(parsed.pages[0].regions[1].offsetX, 2);
    assert.equal(parsed.pages[0].regions[1].offsetY, 3);
    assert.equal(parsed.pages[0].regions[2].width, 3);
    assert.equal(parsed.pages[0].regions[2].height, 5);
    assert.equal(parsed.pages[0].regions[2].rotation, 270);
    assert.equal(parsed.pages[0].regions[2].rotated, true);
    assert.equal(parsed.pages[0].regions[3].width, 3);
    assert.equal(parsed.pages[0].regions[3].height, 5);
    assert.equal(parsed.pages[0].regions[3].offsetX, 2);
    assert.equal(parsed.pages[0].regions[3].offsetY, 1);
    assert.equal(parsed.pages[0].regions[3].originalWidth, 8);
    assert.equal(parsed.pages[0].regions[3].originalHeight, 8);

    const frames = unpackAtlas(sheetBuf, parsed.pages[0]);
    assert.equal(frames.length, 4);
    for (const f of frames) {
      assert.deepStrictEqual(
        Buffer.from(PNG.sync.read(f.png).data),
        Buffer.from(originals[f.name].data),
        `pixel mismatch for Cocos format 2 frame "${f.name}"`
      );
    }
  });

  it("parses format 3 plist from ToolBuddy writer (including .5 spriteOffset), unpacks exact pixels, and converts to libGDX 4.x", () => {
    const { sheetBuf, plist3Text, originals } = createSyntheticPageForXmlAndPlist();

    assert.equal(detectAtlasFormat(plist3Text), "cocos-plist");
    const parsed = parseCocosPlist(plist3Text);
    assert.equal(parsed.pages[0].image, "sheet.png");
    assert.equal(parsed.pages[0].width, 32);
    assert.equal(parsed.pages[0].height, 16);

    const [rPlain, rTrim, rRot, rRotTrim] = parsed.pages[0].regions;
    assert.equal(rPlain.trimmed, false);
    assert.equal(rTrim.offsetX, 2);
    assert.equal(rTrim.offsetY, 3);
    assert.equal(rRot.width, 3);
    assert.equal(rRot.height, 5);
    assert.equal(rRot.rotation, 270);
    assert.equal(rRotTrim.width, 3);
    assert.equal(rRotTrim.height, 5);
    assert.equal(rRotTrim.offsetX, 2);
    assert.equal(rRotTrim.offsetY, 1);
    assert.equal(rRotTrim.originalWidth, 8);
    assert.equal(rRotTrim.originalHeight, 8);
    assert.equal(rRotTrim.rotation, 270);
    assert.equal(rRotTrim.trimmed, true);

    const frames = unpackAtlas(sheetBuf, parsed.pages[0]);
    assert.equal(frames.length, 4);
    for (const f of frames) {
      assert.deepStrictEqual(
        Buffer.from(PNG.sync.read(f.png).data),
        Buffer.from(originals[f.name].data),
        `pixel mismatch for Cocos format 3 frame "${f.name}"`
      );
    }

    const libgdxText = writeLibgdxAtlas(parsed, { style: "4.x" });
    assert.match(libgdxText, /^\s*rotate: 270$/m);
    assert.deepStrictEqual(parseLibgdxAtlas(libgdxText), parsed);

    assert.throws(
      () => writeLibgdxAtlas(parsed, { style: "3.x" }),
      (err) => err && err.code === "ROTATION_NOT_REPRESENTABLE"
    );
  });

  it("handles spriteSize/sourceColorRect precedence over textureRect/frame and swapped fallback when absent", () => {
    const plistMixed = `<plist version="1.0"><dict>
  <key>frames</key><dict>
    <key>f3_unrot_rect_with_spriteSize</key><dict>
      <key>spriteOffset</key><string>{-0.5,0.5}</string>
      <key>spriteSize</key><string>{3,5}</string>
      <key>spriteSourceSize</key><string>{8,8}</string>
      <key>textureRect</key><string>{{16,4},{3,5}}</string>
      <key>textureRotated</key><true/>
    </dict>
    <key>f3_missing_spriteSize</key><dict>
      <key>spriteOffset</key><string>{0,0}</string>
      <key>spriteSourceSize</key><string>{3,5}</string>
      <key>textureRect</key><string>{{16,4},{5,3}}</string>
      <key>textureRotated</key><true/>
    </dict>
    <key>f2_missing_sourceColorRect</key><dict>
      <key>frame</key><string>{{16,4},{5,3}}</string>
      <key>offset</key><string>{-0.5,0.5}</string>
      <key>rotated</key><true/>
      <key>sourceSize</key><string>{8,8}</string>
    </dict>
  </dict>
  <key>metadata</key><dict><key>format</key><integer>3</integer></dict>
</dict></plist>`;

    const parsed = parseCocosPlist(plistMixed);
    const [a, b, c] = parsed.pages[0].regions;
    assert.equal(a.width, 3);
    assert.equal(a.height, 5);
    assert.equal(a.offsetX, 2);
    assert.equal(a.offsetY, 1);

    assert.equal(b.width, 3);
    assert.equal(b.height, 5);
    assert.equal(b.rotation, 270);

    assert.equal(c.width, 3);
    assert.equal(c.height, 5);
    assert.equal(c.offsetX, 2);
    assert.equal(c.offsetY, 1);
    assert.equal(c.rotation, 270);
  });

  it("supports format 0 and format 1 plist compatibility and fractional center offsets", () => {
    const plist1 = `<plist version="1.0"><dict>
  <key>frames</key><dict>
    <key>odd_trim</key><dict>
      <key>frame</key><string>{{0,0},{4,6}}</string>
      <key>offset</key><string>{-2.5,1}</string>
      <key>sourceSize</key><string>{11,12}</string>
    </dict>
  </dict>
  <key>metadata</key><dict>
    <key>format</key><integer>1</integer>
    <key>textureFileName</key><string>f1.png</string>
  </dict>
</dict></plist>`;
    const parsed1 = parseCocosPlist(plist1);
    assert.equal(parsed1.pages[0].image, "f1.png");
    // (11 - 4)/2 + (-2.5) = 1; (12 - 6)/2 - 1 = 2
    assert.equal(parsed1.pages[0].regions[0].offsetX, 1);
    assert.equal(parsed1.pages[0].regions[0].offsetY, 2);

    const plist0 = `<plist version="1.0"><dict>
  <key>frames</key><dict>
    <key>tile0</key><dict>
      <key>x</key><integer>4</integer>
      <key>y</key><integer>8</integer>
      <key>width</key><integer>10</integer>
      <key>height</key><integer>12</integer>
      <key>offsetX</key><real>-1</real>
      <key>offsetY</key><real>2</real>
      <key>originalWidth</key><integer>14</integer>
      <key>originalHeight</key><integer>18</integer>
    </dict>
  </dict>
  <key>metadata</key><dict><key>format</key><integer>0</integer></dict>
</dict></plist>`;
    const parsed0 = parseCocosPlist(plist0);
    // (14 - 10)/2 + (-1) = 1; (18 - 12)/2 - 2 = 1
    assert.equal(parsed0.pages[0].regions[0].x, 4);
    assert.equal(parsed0.pages[0].regions[0].y, 8);
    assert.equal(parsed0.pages[0].regions[0].offsetX, 1);
    assert.equal(parsed0.pages[0].regions[0].offsetY, 1);
    assert.equal(parsed0.pages[0].regions[0].trimmed, true);
  });
});

describe("Cocos2d / Cocos2d-JS writers and JSON parser", () => {
  // Mirror of cocos2d-js v3 cc.spriteFrameCache._parseFrameConfig for format 3.
  function cocosEngineFrame(entry) {
    const nums = (raw) => raw.match(/[-+]?\d*\.?\d+/g).map(Number);
    const [rx, ry] = nums(entry.textureRect);
    const [sw, sh] = nums(entry.spriteSize);
    const [ox, oy] = nums(entry.spriteOffset);
    const [w, h] = nums(entry.spriteSourceSize);
    return { rect: [rx, ry, sw, sh], rotated: entry.textureRotated, offset: [ox, oy], size: [w, h] };
  }

  it("writes format 3 plist and JSON that read back to the same model and pixels", () => {
    const { sheetBuf, plist3Text, originals } = createSyntheticPageForXmlAndPlist();
    const source = parseCocosPlist(plist3Text);

    const plistOut = writeCocosPlist(source);
    assert.equal(detectAtlasFormat(plistOut), "cocos-plist");
    assert.deepStrictEqual(parseCocosPlist(plistOut), source);

    const jsonOut = writeCocosJson(source);
    assert.equal(detectAtlasFormat(jsonOut), "cocos-json");
    const fromJson = parseCocosJson(jsonOut);
    assert.deepStrictEqual(fromJson, source);

    for (const f of unpackAtlas(sheetBuf, fromJson.pages[0])) {
      assert.deepStrictEqual(
        Buffer.from(PNG.sync.read(f.png).data),
        Buffer.from(originals[f.name].data),
        `pixel mismatch for Cocos JSON frame "${f.name}"`
      );
    }
  });

  it("matches what the Cocos2d-JS engine reads from the ToolBuddy web exporter", () => {
    const { plist3Text } = createSyntheticPageForXmlAndPlist();
    const source = parseCocosPlist(plist3Text);
    const doc = JSON.parse(writeCocosJson(source));

    assert.equal(doc.metadata.format, 3);
    assert.equal(doc.metadata.textureFileName, "sheet.png");
    assert.equal(doc.metadata.size, "{32,16}");
    assert.deepStrictEqual(cocosEngineFrame(doc.frames.rotated_trimmed), {
      rect: [24, 4, 3, 5],
      rotated: true,
      offset: [-0.5, 0.5],
      size: [8, 8]
    });
    assert.deepStrictEqual(cocosEngineFrame(doc.frames.trimmed), {
      rect: [8, 2, 4, 3],
      rotated: false,
      offset: [0, -1],
      size: [8, 7]
    });
    assert.equal(doc.frames.rotated.textureRect, "{{16,4},{5,3}}");

    // Plist carries the same values for the engine.
    const plistFrames = parseCocosPlist(writeCocosPlist(source)).pages[0].regions;
    assert.deepStrictEqual(plistFrames, source.pages[0].regions);
  });

  it("reads Cocos JSON with a string format and keeps TexturePacker JSON detection", () => {
    const json = JSON.stringify({
      frames: {
        "hero/run_01.png": {
          frame: "{{2,4},{6,8}}",
          offset: "{1,-1}",
          rotated: false,
          sourceSize: "{10,12}"
        }
      },
      metadata: { format: "2", textureFileName: "hero.png", size: "{64,64}" }
    });
    assert.equal(detectAtlasFormat(json), "cocos-json");
    const region = parseCocosJson(json).pages[0].regions[0];
    assert.equal(region.name, "hero/run_01.png");
    // (10 - 6)/2 + 1 = 3; (12 - 8)/2 - (-1) = 3
    assert.equal(region.offsetX, 3);
    assert.equal(region.offsetY, 3);

    const tp = writeTexturePackerJson(parseCocosJson(json));
    assert.equal(detectAtlasFormat(tp), "texturepacker-hash");
  });

  it("rejects multi-page atlases without pageIndex and unsupported rotations", () => {
    const page = (image) => ({ image, width: 8, height: 8, regions: [{ name: "a", x: 0, y: 0, width: 2, height: 2 }] });
    const atlas = { pages: [page("p1.png"), page("p2.png")] };
    assert.throws(() => writeCocosJson(atlas), (err) => err.code === "MULTI_PAGE_UNSUPPORTED");
    assert.match(writeCocosPlist(atlas, { pageIndex: 1 }), /<string>p2\.png<\/string>/);

    const rotated90 = { pages: [{ image: "r.png", width: 8, height: 8, regions: [{ name: "a", width: 2, height: 2, rotation: 90 }] }] };
    assert.throws(() => writeCocosPlist(rotated90), (err) => err.code === "ROTATION_NOT_REPRESENTABLE");
  });
});

describe("packSprites", () => {
  // Same generator as the parity script that produced fixtures/web-packer-layouts.json from the
  // ToolBuddy web packer (lib/texturepacker.ts packTextureAtlases).
  function makeParitySprites() {
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    return Array.from({ length: 60 }, (_, i) => {
      const w = 4 + Math.floor(rand() * 90);
      const h = 4 + Math.floor(rand() * 90);
      const png = new PNG({ width: w, height: h });
      const l = Math.floor((rand() * w) / 3);
      const t = Math.floor((rand() * h) / 3);
      const r = w - 1 - Math.floor((rand() * w) / 3);
      const b = h - 1 - Math.floor((rand() * h) / 3);
      for (let y = t; y <= b; y++) {
        for (let x = l; x <= r; x++) {
          const k = (y * w + x) * 4;
          png.data[k] = (x * 7 + i) & 255;
          png.data[k + 1] = y & 255;
          png.data[k + 2] = i & 255;
          png.data[k + 3] = 255;
        }
      }
      return { name: `s${String(i).padStart(3, "0")}.png`, contents: PNG.sync.write(png), png };
    });
  }

  it("lays sprites out exactly like the ToolBuddy web Texture Packer", async () => {
    const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/web-packer-layouts.json"), "utf8"));
    const sprites = makeParitySprites();
    for (const { label, options, pages } of fixture) {
      const { atlas } = await packSprites(sprites, options);
      const got = atlas.pages.map((p) => ({
        w: p.width,
        h: p.height,
        frames: Object.fromEntries(
          p.regions.map((r) => [
            r.name,
            r.rotation === 270 ? [r.x, r.y, r.height, r.width, true] : [r.x, r.y, r.width, r.height, false]
          ])
        )
      }));
      assert.deepStrictEqual(got, pages, `layout differs from the web packer for "${label}"`);
    }
  });

  it("renders every page pixel-exact across multipack, rotation, trim and extrude", async () => {
    const sprites = makeParitySprites();
    const originals = Object.fromEntries(sprites.map((s) => [s.name, s.png]));
    const { files, atlas } = await packSprites(sprites, {
      format: "json-hash",
      width: 128,
      height: 128,
      extrude: 1,
      textureName: "multi"
    });
    assert.ok(atlas.pages.length > 1);
    assert.ok(atlas.pages.some((p) => p.regions.some((r) => r.rotation === 270)));
    assert.deepStrictEqual(
      files.map((f) => f.name).slice(0, 4),
      ["multi-1.png", "multi-1.json", "multi-2.png", "multi-2.json"]
    );
    for (const page of atlas.pages) {
      const image = files.find((f) => f.name === page.image).buffer;
      for (const frame of unpackAtlas(image, page)) {
        assert.deepStrictEqual(
          Buffer.from(PNG.sync.read(frame.png).data),
          Buffer.from(originals[frame.name].data),
          `pixel mismatch for "${frame.name}"`
        );
      }
    }
    // Extrude repeats the edge: the pixel left of a frame equals the frame's first column.
    const page = atlas.pages[0];
    const sheet = PNG.sync.read(files.find((f) => f.name === page.image).buffer);
    const r = page.regions[0];
    const at = (x, y) => Array.from(sheet.data.subarray((y * sheet.width + x) * 4, (y * sheet.width + x) * 4 + 4));
    assert.deepStrictEqual(at(r.x - 1, r.y), at(r.x, r.y));
  });

  it("aliases identical sprites, keeps CSS untrimmed and unrotated, and rejects oversize sprites", async () => {
    const [a] = makeParitySprites();
    const twin = { name: "copy/twin.png", contents: a.contents };
    const { atlas } = await packSprites([a, twin], { detectIdentical: true });
    const [r1, r2] = atlas.pages[0].regions;
    assert.equal(r2.name, "copy/twin.png");
    assert.deepStrictEqual([r1.x, r1.y], [r2.x, r2.y]);

    const css = await packSprites(makeParitySprites(), { format: "css", textureName: "ui" });
    assert.deepStrictEqual(css.files.map((f) => f.name), ["ui.png", "ui.css"]);
    assert.ok(css.atlas.pages[0].regions.every((r) => r.rotation === 0 && !r.trimmed));

    await assert.rejects(
      packSprites([a], { width: 8, height: 8 }),
      (err) => err.code === "SPRITE_TOO_LARGE"
    );
    await assert.rejects(packSprites([{ name: "a.gif", contents: Buffer.alloc(4) }]), (err) => err.code === "INVALID_IMAGE");
  });
});

describe("CLI atlas pack", () => {
  it("round-trips a Cocos sheet: unpack, add a frame, repack as Cocos2d-JS JSON and plist", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "toolbuddy-atlas-pack-"));
    try {
      const { sheetBuf, plist3Text, originals } = createSyntheticPageForXmlAndPlist();
      fs.writeFileSync(path.join(tmpDir, "sheet.png"), sheetBuf);
      fs.writeFileSync(path.join(tmpDir, "sheet.plist"), plist3Text);

      const run = (...args) => spawnSync(process.execPath, [CLI_PATH, ...args], { encoding: "utf8" });

      const unpacked = run("unpack", path.join(tmpDir, "sheet.png"), "--atlas", path.join(tmpDir, "sheet.plist"));
      assert.equal(unpacked.status, 0, unpacked.stderr);
      const framesDir = path.join(tmpDir, "sheet-frames");

      // Add a new frame in a sub-folder, as a user would before repacking.
      const added = createAsymmetricSprite3x5();
      fs.mkdirSync(path.join(framesDir, "fx"));
      fs.writeFileSync(path.join(framesDir, "fx", "spark.png"), encodePng(added));
      const expected = { ...originals, "fx/spark": added };

      // Refuses to overwrite the original sheet without --force.
      const refused = run("pack", framesDir, "--format", "cocos-plist");
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /--force/);

      for (const [format, ext, parse] of [
        ["cocos-json", "json", parseCocosJson],
        ["cocos-plist", "plist", parseCocosPlist]
      ]) {
        const packed = run("pack", framesDir, "--format", format, "--remove-extension", "--shape-padding", "1", "--force");
        assert.equal(packed.status, 0, packed.stderr);

        const dataText = fs.readFileSync(path.join(tmpDir, `sheet.${ext}`), "utf8");
        assert.equal(detectAtlasFormat(dataText), `cocos-${ext}`);
        const atlas = parse(dataText);
        assert.equal(atlas.pages[0].image, "sheet.png");
        assert.deepStrictEqual(
          atlas.pages[0].regions.map((r) => r.name).sort(),
          Object.keys(expected).sort()
        );

        const frames = unpackAtlas(fs.readFileSync(path.join(tmpDir, "sheet.png")), atlas.pages[0]);
        for (const f of frames) {
          assert.deepStrictEqual(
            Buffer.from(PNG.sync.read(f.png).data),
            Buffer.from(expected[f.name].data),
            `pixel mismatch for repacked ${format} frame "${f.name}"`
          );
        }
      }

      const badFormat = run("pack", framesDir, "--format", "nope");
      assert.equal(badFormat.status, 2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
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

  it("handles info, unpack, and convert for Sparrow XML and Cocos PLIST inputs", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "toolbuddy-atlas-cli-xml-"));
    try {
      const { sheetBuf, xmlText, plist3Text, originals } = createSyntheticPageForXmlAndPlist();
      const sheetPath = path.join(tmpDir, "sheet.png");
      fs.writeFileSync(sheetPath, sheetBuf);

      const sparrowPath = path.join(tmpDir, "sheet.xml");
      fs.writeFileSync(sparrowPath, xmlText, "utf8");

      const sparrowInfo = spawnSync(process.execPath, [CLI_PATH, "info", sparrowPath], {
        encoding: "utf8"
      });
      assert.equal(sparrowInfo.status, 0);
      assert.match(sparrowInfo.stdout, /Format: sparrow-xml/);
      assert.match(sparrowInfo.stdout, /Pages: 1/);
      assert.match(sparrowInfo.stdout, /Regions: 4/);

      const sparrowFramesDir = path.join(tmpDir, "sparrow-frames");
      const sparrowUnpack = spawnSync(
        process.execPath,
        [CLI_PATH, "unpack", sheetPath, "--atlas", sparrowPath, "--out", sparrowFramesDir],
        { encoding: "utf8" }
      );
      assert.equal(sparrowUnpack.status, 0);
      for (const [name, expected] of Object.entries(originals)) {
        assert.deepStrictEqual(
          Buffer.from(PNG.sync.read(fs.readFileSync(path.join(sparrowFramesDir, `${name}.png`))).data),
          Buffer.from(expected.data),
          `CLI Sparrow unpack mismatch for "${name}"`
        );
      }

      const sparrowJsonOut = path.join(tmpDir, "from-sparrow.json");
      const sparrowConvert = spawnSync(
        process.execPath,
        [CLI_PATH, "convert", sparrowPath, "--to", "json-hash", "--out", sparrowJsonOut],
        { encoding: "utf8" }
      );
      assert.equal(sparrowConvert.status, 0);
      const convertedJson = JSON.parse(fs.readFileSync(sparrowJsonOut, "utf8"));
      assert.equal(convertedJson.frames.rotated.rotated, true);
      assert.equal(convertedJson.frames.rotated_trimmed.rotated, true);
      assert.equal(convertedJson.frames.rotated_trimmed.trimmed, true);
      assert.equal(convertedJson.frames.trimmed.trimmed, true);

      const plistPath = path.join(tmpDir, "sheet.plist");
      fs.writeFileSync(plistPath, plist3Text, "utf8");

      const plistInfo = spawnSync(process.execPath, [CLI_PATH, "info", plistPath], {
        encoding: "utf8"
      });
      assert.equal(plistInfo.status, 0);
      assert.match(plistInfo.stdout, /Format: cocos-plist/);
      assert.match(plistInfo.stdout, /Pages: 1/);
      assert.match(plistInfo.stdout, /Regions: 4/);

      const plistFramesDir = path.join(tmpDir, "plist-frames");
      const plistUnpack = spawnSync(
        process.execPath,
        [CLI_PATH, "unpack", sheetPath, "--atlas", plistPath, "--out", plistFramesDir],
        { encoding: "utf8" }
      );
      assert.equal(plistUnpack.status, 0);
      for (const [name, expected] of Object.entries(originals)) {
        assert.deepStrictEqual(
          Buffer.from(PNG.sync.read(fs.readFileSync(path.join(plistFramesDir, `${name}.png`))).data),
          Buffer.from(expected.data),
          `CLI PLIST unpack mismatch for "${name}"`
        );
      }

      const plistLibgdxOut = path.join(tmpDir, "from-plist.atlas");
      const plistConvert = spawnSync(
        process.execPath,
        [CLI_PATH, "convert", plistPath, "--to", "libgdx", "--out", plistLibgdxOut],
        { encoding: "utf8" }
      );
      assert.equal(plistConvert.status, 0);
      const convertedAtlas = fs.readFileSync(plistLibgdxOut, "utf8");
      assert.match(convertedAtlas, /^\s*rotate: 270$/m);
      assert.equal(parseLibgdxAtlas(convertedAtlas).pages[0].regions.length, 4);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
