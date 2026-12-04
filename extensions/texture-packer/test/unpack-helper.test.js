"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const sharp = require("sharp");

const {
  classifyUnpackInput,
  findSiblingAtlas,
  getDefaultOutputDir,
  parseAtlasText,
  parseGridInput,
  resolveFrameOutputPath,
  resolvePageImagePath,
  selectPageForImage,
  unpackFromAtlasFile,
  unpackFromImage,
  validateGridInput,
} = require("../src/unpack-helper");

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tp-unpack-test-"));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function createSyntheticSheetPng(filePath, width, height, boxes) {
  const rgba = Buffer.alloc(width * height * 4, 0);
  for (const box of boxes) {
    for (let y = box.y; y < box.y + box.height; y++) {
      for (let x = box.x; x < box.x + box.width; x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = box.r;
        rgba[idx + 1] = box.g;
        rgba[idx + 2] = box.b;
        rgba[idx + 3] = 255;
      }
    }
  }
  await sharp(rgba, { raw: { width, height, channels: 4 } }).png().toFile(filePath);
}

describe("classifyUnpackInput", () => {
  it("classifies supported image and atlas extensions case-insensitively", () => {
    assert.equal(classifyUnpackInput("/a/hero.png"), "image");
    assert.equal(classifyUnpackInput("/a/hero.JPG"), "image");
    assert.equal(classifyUnpackInput("/a/hero.jpeg"), "image");
    assert.equal(classifyUnpackInput("/a/hero.atlas"), "atlas");
    assert.equal(classifyUnpackInput("/a/hero.JSON"), "atlas");
    assert.equal(classifyUnpackInput("/a/hero.xml"), "atlas");
    assert.equal(classifyUnpackInput("/a/hero.plist"), "atlas");
    assert.equal(classifyUnpackInput("/a/hero.webp"), null);
    assert.equal(classifyUnpackInput("/a/hero.txt"), null);
    assert.equal(classifyUnpackInput(""), null);
  });
});

describe("parseGridInput and validateGridInput", () => {
  it("parses valid columns x rows inputs", () => {
    assert.deepEqual(parseGridInput("4x3"), { columns: 4, rows: 3 });
    assert.deepEqual(parseGridInput(" 12 x 8 "), { columns: 12, rows: 8 });
    assert.deepEqual(parseGridInput("4X3"), { columns: 4, rows: 3 });
    assert.deepEqual(parseGridInput("5×2"), { columns: 5, rows: 2 });
    assert.equal(validateGridInput("4x3"), null);
  });

  it("rejects invalid or non-positive grid dimensions", () => {
    for (const bad of ["", "4", "0x3", "4x0", "-1x3", "4x3x2", "abc", "4.5x2"]) {
      assert.throws(() => parseGridInput(bad), /Invalid grid|positive integers/);
      assert.equal(typeof validateGridInput(bad), "string");
    }
  });
});

describe("findSiblingAtlas", () => {
  it("finds sibling atlas files in priority order (.atlas, .json, .xml, .plist)", async () => {
    await withTempDir(async (dir) => {
      const imgPath = path.join(dir, "hero.png");
      await fs.writeFile(imgPath, "");

      assert.equal(await findSiblingAtlas(imgPath), null);

      const plistPath = path.join(dir, "hero.plist");
      await fs.writeFile(plistPath, "");
      assert.equal(await findSiblingAtlas(imgPath), plistPath);

      const xmlPath = path.join(dir, "hero.xml");
      await fs.writeFile(xmlPath, "");
      assert.equal(await findSiblingAtlas(imgPath), xmlPath);

      const jsonPath = path.join(dir, "hero.json");
      await fs.writeFile(jsonPath, "");
      assert.equal(await findSiblingAtlas(imgPath), jsonPath);

      const atlasPath = path.join(dir, "hero.atlas");
      await fs.writeFile(atlasPath, "");
      assert.equal(await findSiblingAtlas(imgPath), atlasPath);
    });
  });

  it("ignores directories matching sibling atlas names", async () => {
    await withTempDir(async (dir) => {
      const imgPath = path.join(dir, "hero.png");
      await fs.writeFile(imgPath, "");
      await fs.mkdir(path.join(dir, "hero.atlas"));
      assert.equal(await findSiblingAtlas(imgPath), null);
    });
  });
});

describe("getDefaultOutputDir", () => {
  it("computes <image-name>-frames next to source files", () => {
    assert.equal(
      getDefaultOutputDir("/workspace/assets/hero.png"),
      path.join("/workspace/assets", "hero-frames"),
    );
    assert.equal(
      getDefaultOutputDir("/workspace/assets/data.json", "sprites/hero_sheet.png"),
      path.join("/workspace/assets", "hero_sheet-frames"),
    );
    assert.equal(
      getDefaultOutputDir("/workspace/assets/hero.atlas"),
      path.join("/workspace/assets", "hero-frames"),
    );
  });
});

describe("parseAtlasText, selectPageForImage, resolveFrameOutputPath", () => {
  it("throws clear error on unreadable atlas text", () => {
    assert.throws(
      () => parseAtlasText("not an atlas at all", "/tmp/bad.atlas"),
      /Unreadable or unrecognized atlas file "bad\.atlas"/,
    );
  });

  it("selects matching page by filename in multi-page atlas", () => {
    const atlas = {
      pages: [
        { image: "sheet_0.png", regions: [{ name: "a" }] },
        { image: "sub/sheet_1.png", regions: [{ name: "b" }] },
      ],
    };
    assert.equal(selectPageForImage(atlas, "/tmp/sheet_1.png"), atlas.pages[1]);
    assert.equal(selectPageForImage(atlas, "/tmp/other.png"), atlas.pages[0]);
  });

  it("guards against path traversal in region names", () => {
    const out = path.resolve("/tmp/frames");
    assert.equal(resolveFrameOutputPath(out, "idle/001"), path.join(out, "idle", "001.png"));
    assert.equal(resolveFrameOutputPath(out, "hero.png"), path.join(out, "hero.png"));
    assert.throws(() => resolveFrameOutputPath(out, "../escape"), /Unsafe region name/);
  });

  it("throws clear error when page image is missing next to atlas", async () => {
    await withTempDir(async (dir) => {
      const atlasPath = path.join(dir, "hero.atlas");
      await assert.rejects(
        () => resolvePageImagePath(atlasPath, "missing.png", 1),
        /Could not find page image "missing\.png"/,
      );
    });
  });
});

describe("unpack smoke tests (synthetic sheet + atlas)", () => {
  it("unpacks frames from an atlas file across multiple pages", async () => {
    await withTempDir(async (dir) => {
      const page1Path = path.join(dir, "sheet1.png");
      const page2Path = path.join(dir, "sheet2.png");
      await createSyntheticSheetPng(page1Path, 32, 16, [
        { x: 0, y: 0, width: 12, height: 12, r: 220, g: 30, b: 30 },
        { x: 16, y: 0, width: 10, height: 14, r: 30, g: 200, b: 30 },
      ]);
      await createSyntheticSheetPng(page2Path, 16, 16, [
        { x: 2, y: 2, width: 8, height: 8, r: 30, g: 60, b: 240 },
      ]);

      const atlasPath = path.join(dir, "bundle.atlas");
      const atlasText = [
        "sheet1.png",
        "size: 32, 16",
        "hero",
        "  bounds: 0, 0, 12, 12",
        "ui/coin",
        "  bounds: 16, 0, 10, 14",
        "",
        "sheet2.png",
        "size: 16, 16",
        "gem",
        "  bounds: 2, 2, 8, 8",
      ].join("\n");
      await fs.writeFile(atlasPath, atlasText, "utf8");

      const progressEvents = [];
      const result = await unpackFromAtlasFile(atlasPath, {
        onProgress: (ev) => progressEvents.push(ev),
      });

      assert.equal(result.outputDir, path.join(dir, "sheet1-frames"));
      assert.equal(result.frameCount, 3);
      assert.equal(progressEvents.length, 3);
      assert.equal(progressEvents[2].written, 3);
      assert.equal(progressEvents[2].total, 3);

      const heroMeta = await sharp(path.join(result.outputDir, "hero.png")).metadata();
      assert.equal(heroMeta.width, 12);
      assert.equal(heroMeta.height, 12);

      const coinMeta = await sharp(path.join(result.outputDir, "ui", "coin.png")).metadata();
      assert.equal(coinMeta.width, 10);
      assert.equal(coinMeta.height, 14);

      const gemMeta = await sharp(path.join(result.outputDir, "gem.png")).metadata();
      assert.equal(gemMeta.width, 8);
      assert.equal(gemMeta.height, 8);
    });
  });

  it("unpacks from image with sibling TexturePacker JSON, alpha auto-detect, and grid mode", async () => {
    await withTempDir(async (dir) => {
      const sheetPath = path.join(dir, "sprites.png");
      await createSyntheticSheetPng(sheetPath, 32, 16, [
        { x: 1, y: 2, width: 10, height: 10, r: 255, g: 128, b: 0 },
        { x: 18, y: 2, width: 10, height: 10, r: 0, g: 128, b: 255 },
      ]);

      const jsonPath = path.join(dir, "sprites.json");
      await fs.writeFile(
        jsonPath,
        JSON.stringify({
          frames: {
            "a.png": { frame: { x: 1, y: 2, w: 10, h: 10 }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: 10, h: 10 }, sourceSize: { w: 10, h: 10 } },
            "b.png": { frame: { x: 18, y: 2, w: 10, h: 10 }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: 10, h: 10 }, sourceSize: { w: 10, h: 10 } },
          },
          meta: { image: "sprites.png", size: { w: 32, h: 16 } },
        }),
        "utf8",
      );

      // 1. Sibling atlas
      const sibling = await findSiblingAtlas(sheetPath);
      assert.equal(sibling, jsonPath);
      const atlasRes = await unpackFromImage({ imagePath: sheetPath, mode: "atlas", atlasPath: sibling });
      assert.equal(atlasRes.frameCount, 2);
      assert.equal((await sharp(path.join(atlasRes.outputDir, "a.png")).metadata()).width, 10);

      // 2. Alpha auto-detect into custom folder
      const alphaOut = path.join(dir, "alpha-out");
      const alphaRes = await unpackFromImage({ imagePath: sheetPath, mode: "alpha", outputDir: alphaOut });
      assert.equal(alphaRes.frameCount, 2);
      assert.equal((await sharp(path.join(alphaOut, "sprite_000.png")).metadata()).width, 10);

      // 3. Grid 2x1 into custom folder
      const gridOut = path.join(dir, "grid-out");
      const gridRes = await unpackFromImage({
        imagePath: sheetPath,
        mode: "grid",
        columns: 2,
        rows: 1,
        outputDir: gridOut,
      });
      assert.equal(gridRes.frameCount, 2);
      assert.equal((await sharp(path.join(gridOut, "sprite_000.png")).metadata()).width, 16);
      assert.equal((await sharp(path.join(gridOut, "sprite_000.png")).metadata()).height, 16);
    });
  });

  it("reports clear errors for unsupported images", async () => {
    await withTempDir(async (dir) => {
      const badImg = path.join(dir, "bad.png");
      await fs.writeFile(badImg, "not a png");
      await assert.rejects(
        () => unpackFromImage({ imagePath: badImg, mode: "alpha" }),
        /Unsupported image format|Failed to inspect/,
      );
    });
  });
});
