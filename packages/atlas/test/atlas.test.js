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

function createSyntheticPageForXmlAndPlist() {
  const plain = createAsymmetricSprite4x3(); // 4x3
  const trimmedCore = createAsymmetricSprite4x3(); // 4x3 inside 8x7 at offset (2, 3)
  const trimmedOriginal = createBlankPng(8, 7);
  for (let y = 0; y < trimmedCore.height; y++) {
    for (let x = 0; x < trimmedCore.width; x++) {
      const [r, g, b, a] = getPixel(trimmedCore, x, y);
      setPixel(trimmedOriginal, 2 + x, 3 + y, r, g, b, a);
    }
  }
  const rotatedOriginal = createAsymmetricSprite3x5(); // 3x5

  const sheet = createBlankPng(32, 16);
  // 1) plain at (1, 1) unrotated
  for (let y = 0; y < plain.height; y++) {
    for (let x = 0; x < plain.width; x++) {
      const [r, g, b, a] = getPixel(plain, x, y);
      setPixel(sheet, 1 + x, 1 + y, r, g, b, a);
    }
  }
  // 2) trimmed core at (8, 2) unrotated
  for (let y = 0; y < trimmedCore.height; y++) {
    for (let x = 0; x < trimmedCore.width; x++) {
      const [r, g, b, a] = getPixel(trimmedCore, x, y);
      setPixel(sheet, 8 + x, 2 + y, r, g, b, a);
    }
  }
  // 3) rotated 90° CW (= 270° CCW) at (16, 4), packed box is 5x3
  for (let sy = 0; sy < rotatedOriginal.height; sy++) {
    for (let sx = 0; sx < rotatedOriginal.width; sx++) {
      const [r, g, b, a] = getPixel(rotatedOriginal, sx, sy);
      const px = rotatedOriginal.height - 1 - sy;
      const py = sx;
      setPixel(sheet, 16 + px, 4 + py, r, g, b, a);
    }
  }

  return {
    sheetBuf: encodePng(sheet),
    plain,
    trimmedOriginal,
    rotatedOriginal
  };
}

describe("Sparrow / Starling XML parser", () => {
  it("parses plain, trimmed, and rotated regions and unpacks exact pixels without page dimensions", () => {
    const { sheetBuf, plain, trimmedOriginal, rotatedOriginal } =
      createSyntheticPageForXmlAndPlist();

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Created with Adobe Animate / Starling -->
<TextureAtlas imagePath='sheet.png'>
  <!-- Ignored comment with fake <SubTexture name="fake" x="0" y="0" width="1" height="1"/> -->
  <SubTexture name="plain" x="1" y="1" width="4" height="3" pivotX="2" pivotY="1.5"/>
  <SubTexture name='trimmed' x='8' y='2' width='4' height='3' frameX='-2' frameY='-3' frameWidth='8' frameHeight='7'></SubTexture>
  <SubTexture name="rotated_cw" x="16" y="4" width="3" height="5" rotated="true"/>
</TextureAtlas>
`;
    assert.equal(detectAtlasFormat(xml), "sparrow-xml");
    const parsed = parseSparrowXml(xml);
    assert.equal(parsed.pages.length, 1);
    assert.equal(parsed.pages[0].image, "sheet.png");
    assert.equal(parsed.pages[0].width, 0);
    assert.equal(parsed.pages[0].height, 0);

    const [rPlain, rTrim, rRot] = parsed.pages[0].regions;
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
      name: "rotated_cw",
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

    const frames = unpackAtlas(sheetBuf, parsed.pages[0]);
    assert.equal(frames.length, 3);
    assert.deepStrictEqual(Buffer.from(PNG.sync.read(frames[0].png).data), Buffer.from(plain.data));
    assert.deepStrictEqual(
      Buffer.from(PNG.sync.read(frames[1].png).data),
      Buffer.from(trimmedOriginal.data)
    );
    assert.deepStrictEqual(
      Buffer.from(PNG.sync.read(frames[2].png).data),
      Buffer.from(rotatedOriginal.data)
    );
  });

  it("decodes XML entities in attributes, handles page size, and converts to json-hash", () => {
    const xml = `<TextureAtlas imagePath="a &amp; b.png" width="64" height="32">
  <SubTexture name="hero &lt;1&gt; &quot;idle&quot; &apos;v&apos; &amp;lt;" x="0" y="0" width="4" height="3" frameX="0" frameY="0" frameWidth="4" frameHeight="3"/>
  <SubTexture name="rot" x="10" y="0" width="3" height="5" rotated="true"/>
</TextureAtlas>`;
    const parsed = parseSparrowXml(xml);
    assert.equal(parsed.pages[0].image, "a & b.png");
    assert.equal(parsed.pages[0].width, 64);
    assert.equal(parsed.pages[0].height, 32);
    assert.equal(parsed.pages[0].regions[0].name, "hero <1> \"idle\" 'v' &lt;");
    assert.equal(parsed.pages[0].regions[0].trimmed, false);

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
  it("parses format 2 plist (sourceColorRect) and unpacks exact pixels", () => {
    const { sheetBuf, plain, trimmedOriginal, rotatedOriginal } =
      createSyntheticPageForXmlAndPlist();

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
    <key>rotated_cw</key>
    <dict>
      <key>frame</key>
      <string>{{16,4},{3,5}}</string>
      <key>offset</key>
      <string>{0,0}</string>
      <key>rotated</key>
      <true/>
      <key>sourceColorRect</key>
      <string>{{0,0},{3,5}}</string>
      <key>sourceSize</key>
      <string>{3,5}</string>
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
    assert.equal(parsed.pages[0].regions[1].originalWidth, 8);
    assert.equal(parsed.pages[0].regions[1].originalHeight, 7);
    assert.equal(parsed.pages[0].regions[2].rotation, 270);
    assert.equal(parsed.pages[0].regions[2].rotated, true);

    const frames = unpackAtlas(sheetBuf, parsed.pages[0]);
    assert.deepStrictEqual(Buffer.from(PNG.sync.read(frames[0].png).data), Buffer.from(plain.data));
    assert.deepStrictEqual(
      Buffer.from(PNG.sync.read(frames[1].png).data),
      Buffer.from(trimmedOriginal.data)
    );
    assert.deepStrictEqual(
      Buffer.from(PNG.sync.read(frames[2].png).data),
      Buffer.from(rotatedOriginal.data)
    );
  });

  it("parses format 3 plist (spriteOffset + aliases), unpacks exact pixels, and converts to libGDX 4.x", () => {
    const { sheetBuf, plain, trimmedOriginal, rotatedOriginal } =
      createSyntheticPageForXmlAndPlist();

    const plist3 = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>frames</key>
  <dict>
    <key>plain &amp; clean</key>
    <dict>
      <key>aliases</key>
      <array/>
      <key>spriteOffset</key>
      <string>{0,0}</string>
      <key>spriteSize</key>
      <string>{4,3}</string>
      <key>spriteSourceSize</key>
      <string>{4,3}</string>
      <key>textureRect</key>
      <string>{{1,1},{4,3}}</string>
      <key>textureRotated</key>
      <false/>
    </dict>
    <key>trimmed</key>
    <dict>
      <key>aliases</key>
      <array>
        <string>trimmed_old</string>
      </array>
      <key>spriteOffset</key>
      <string>{0,-1}</string>
      <key>spriteSize</key>
      <string>{4,3}</string>
      <key>spriteSourceSize</key>
      <string>{8,7}</string>
      <key>textureRect</key>
      <string>{{8,2},{4,3}}</string>
      <key>textureRotated</key>
      <false/>
    </dict>
    <key>rotated_cw</key>
    <dict>
      <key>spriteOffset</key>
      <string>{0,0}</string>
      <key>spriteSize</key>
      <string>{3,5}</string>
      <key>spriteSourceSize</key>
      <string>{3,5}</string>
      <key>textureRect</key>
      <string>{{16,4},{3,5}}</string>
      <key>textureRotated</key>
      <true/>
    </dict>
  </dict>
  <key>metadata</key>
  <dict>
    <key>format</key>
    <integer>3</integer>
    <key>pixelFormat</key>
    <string>RGBA8888</string>
    <key>premultiplyAlpha</key>
    <false/>
    <key>realTextureFileName</key>
    <string>sheet.png</string>
    <key>scale</key>
    <real>1.0</real>
    <key>size</key>
    <string>{32,16}</string>
  </dict>
</dict>
</plist>
`;
    assert.equal(detectAtlasFormat(plist3), "cocos-plist");
    const parsed = parseCocosPlist(plist3);
    assert.equal(parsed.pages[0].regions[0].name, "plain & clean");
    assert.equal(parsed.pages[0].regions[1].offsetX, 2);
    assert.equal(parsed.pages[0].regions[1].offsetY, 3);
    assert.equal(parsed.pages[0].regions[2].rotation, 270);

    const frames = unpackAtlas(sheetBuf, parsed.pages[0]);
    assert.deepStrictEqual(Buffer.from(PNG.sync.read(frames[0].png).data), Buffer.from(plain.data));
    assert.deepStrictEqual(
      Buffer.from(PNG.sync.read(frames[1].png).data),
      Buffer.from(trimmedOriginal.data)
    );
    assert.deepStrictEqual(
      Buffer.from(PNG.sync.read(frames[2].png).data),
      Buffer.from(rotatedOriginal.data)
    );

    const libgdxText = writeLibgdxAtlas(parsed, { style: "4.x" });
    assert.match(libgdxText, /^\s*rotate: 270$/m);
    assert.deepStrictEqual(parseLibgdxAtlas(libgdxText), parsed);

    assert.throws(
      () => writeLibgdxAtlas(parsed, { style: "3.x" }),
      (err) => err && err.code === "ROTATION_NOT_REPRESENTABLE"
    );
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
      const { sheetBuf, plain, trimmedOriginal, rotatedOriginal } =
        createSyntheticPageForXmlAndPlist();
      const sheetPath = path.join(tmpDir, "sheet.png");
      fs.writeFileSync(sheetPath, sheetBuf);

      const sparrowPath = path.join(tmpDir, "sheet.xml");
      const sparrowXml = `<?xml version="1.0" encoding="UTF-8"?>
<TextureAtlas imagePath="sheet.png">
  <SubTexture name="plain" x="1" y="1" width="4" height="3"/>
  <SubTexture name="trimmed" x="8" y="2" width="4" height="3" frameX="-2" frameY="-3" frameWidth="8" frameHeight="7"/>
  <SubTexture name="rotated_cw" x="16" y="4" width="3" height="5" rotated="true"/>
</TextureAtlas>
`;
      fs.writeFileSync(sparrowPath, sparrowXml, "utf8");

      const sparrowInfo = spawnSync(process.execPath, [CLI_PATH, "info", sparrowPath], {
        encoding: "utf8"
      });
      assert.equal(sparrowInfo.status, 0);
      assert.match(sparrowInfo.stdout, /Format: sparrow-xml/);
      assert.match(sparrowInfo.stdout, /Pages: 1/);
      assert.match(sparrowInfo.stdout, /Regions: 3/);

      const sparrowFramesDir = path.join(tmpDir, "sparrow-frames");
      const sparrowUnpack = spawnSync(
        process.execPath,
        [CLI_PATH, "unpack", sheetPath, "--atlas", sparrowPath, "--out", sparrowFramesDir],
        { encoding: "utf8" }
      );
      assert.equal(sparrowUnpack.status, 0);
      assert.deepStrictEqual(
        Buffer.from(PNG.sync.read(fs.readFileSync(path.join(sparrowFramesDir, "plain.png"))).data),
        Buffer.from(plain.data)
      );
      assert.deepStrictEqual(
        Buffer.from(PNG.sync.read(fs.readFileSync(path.join(sparrowFramesDir, "trimmed.png"))).data),
        Buffer.from(trimmedOriginal.data)
      );
      assert.deepStrictEqual(
        Buffer.from(
          PNG.sync.read(fs.readFileSync(path.join(sparrowFramesDir, "rotated_cw.png"))).data
        ),
        Buffer.from(rotatedOriginal.data)
      );

      const sparrowJsonOut = path.join(tmpDir, "from-sparrow.json");
      const sparrowConvert = spawnSync(
        process.execPath,
        [CLI_PATH, "convert", sparrowPath, "--to", "json-hash", "--out", sparrowJsonOut],
        { encoding: "utf8" }
      );
      assert.equal(sparrowConvert.status, 0);
      const convertedJson = JSON.parse(fs.readFileSync(sparrowJsonOut, "utf8"));
      assert.equal(convertedJson.frames.rotated_cw.rotated, true);
      assert.equal(convertedJson.frames.trimmed.trimmed, true);

      const plistPath = path.join(tmpDir, "sheet.plist");
      const plistXml = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>frames</key>
  <dict>
    <key>plain</key>
    <dict>
      <key>textureRect</key><string>{{1,1},{4,3}}</string>
      <key>spriteOffset</key><string>{0,0}</string>
      <key>spriteSize</key><string>{4,3}</string>
      <key>spriteSourceSize</key><string>{4,3}</string>
      <key>textureRotated</key><false/>
    </dict>
    <key>trimmed</key>
    <dict>
      <key>textureRect</key><string>{{8,2},{4,3}}</string>
      <key>spriteOffset</key><string>{0,-1}</string>
      <key>spriteSize</key><string>{4,3}</string>
      <key>spriteSourceSize</key><string>{8,7}</string>
      <key>textureRotated</key><false/>
    </dict>
    <key>rotated_cw</key>
    <dict>
      <key>textureRect</key><string>{{16,4},{3,5}}</string>
      <key>spriteOffset</key><string>{0,0}</string>
      <key>spriteSize</key><string>{3,5}</string>
      <key>spriteSourceSize</key><string>{3,5}</string>
      <key>textureRotated</key><true/>
    </dict>
  </dict>
  <key>metadata</key>
  <dict>
    <key>format</key><integer>3</integer>
    <key>realTextureFileName</key><string>sheet.png</string>
    <key>size</key><string>{32,16}</string>
  </dict>
</dict>
</plist>
`;
      fs.writeFileSync(plistPath, plistXml, "utf8");

      const plistInfo = spawnSync(process.execPath, [CLI_PATH, "info", plistPath], {
        encoding: "utf8"
      });
      assert.equal(plistInfo.status, 0);
      assert.match(plistInfo.stdout, /Format: cocos-plist/);
      assert.match(plistInfo.stdout, /Pages: 1/);
      assert.match(plistInfo.stdout, /Regions: 3/);

      const plistFramesDir = path.join(tmpDir, "plist-frames");
      const plistUnpack = spawnSync(
        process.execPath,
        [CLI_PATH, "unpack", sheetPath, "--atlas", plistPath, "--out", plistFramesDir],
        { encoding: "utf8" }
      );
      assert.equal(plistUnpack.status, 0);
      assert.deepStrictEqual(
        Buffer.from(PNG.sync.read(fs.readFileSync(path.join(plistFramesDir, "plain.png"))).data),
        Buffer.from(plain.data)
      );
      assert.deepStrictEqual(
        Buffer.from(PNG.sync.read(fs.readFileSync(path.join(plistFramesDir, "trimmed.png"))).data),
        Buffer.from(trimmedOriginal.data)
      );
      assert.deepStrictEqual(
        Buffer.from(
          PNG.sync.read(fs.readFileSync(path.join(plistFramesDir, "rotated_cw.png"))).data
        ),
        Buffer.from(rotatedOriginal.data)
      );

      const plistLibgdxOut = path.join(tmpDir, "from-plist.atlas");
      const plistConvert = spawnSync(
        process.execPath,
        [CLI_PATH, "convert", plistPath, "--to", "libgdx", "--out", plistLibgdxOut],
        { encoding: "utf8" }
      );
      assert.equal(plistConvert.status, 0);
      const convertedAtlas = fs.readFileSync(plistLibgdxOut, "utf8");
      assert.match(convertedAtlas, /^\s*rotate: 270$/m);
      assert.equal(parseLibgdxAtlas(convertedAtlas).pages[0].regions.length, 3);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
