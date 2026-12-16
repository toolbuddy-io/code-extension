"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const sharp = require("sharp");
const { detectAtlasFormat } = require("@toolbuddyio/atlas");

const { exportAtlasPackage } = require("../src/atlas-service");
const { unpackFromAtlasFile } = require("../src/unpack-helper");

async function makeSprite(width, height, seed) {
  const raw = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      raw[i] = (x * 37 + seed) % 256;
      raw[i + 1] = (y * 53 + seed) % 256;
      raw[i + 2] = (x * y + seed) % 256;
      raw[i + 3] = 255;
    }
  }
  return sharp(raw, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

async function rawPixels(buffer) {
  return sharp(buffer).ensureAlpha().raw().toBuffer();
}

describe("Cocos2d / Cocos2d-JS export", () => {
  for (const [outputFormat, ext] of [
    ["cocos-json", "json"],
    ["cocos", "plist"],
  ]) {
    it(`exports ${outputFormat}, unpacks it, and repacks with an added frame`, async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tp-cocos-test-"));
      try {
        const sprites = {
          "hero/run_01.png": await makeSprite(6, 30, 1),
          "hero/run_02.png": await makeSprite(20, 4, 2),
          "ui/button.png": await makeSprite(9, 9, 3),
        };
        const srcDir = path.join(dir, "src");
        for (const [name, buffer] of Object.entries(sprites)) {
          await fs.mkdir(path.dirname(path.join(srcDir, name)), { recursive: true });
          await fs.writeFile(path.join(srcDir, name), buffer);
        }
        const images = Object.keys(sprites).map((relativePath) => ({ relativePath, fileName: path.basename(relativePath) }));
        const settings = { outputFormat, width: 64, height: 64, padding: 1 };

        const first = await exportAtlasPackage(srcDir, images, settings, "sheet");
        assert.deepStrictEqual(first.outputFiles.map((f) => f.name).sort(), [`sheet.${ext}`, "sheet.png"]);
        const atlasPath = path.join(srcDir, `sheet.${ext}`);
        assert.equal(detectAtlasFormat(await fs.readFile(atlasPath, "utf8")), `cocos-${ext === "json" ? "json" : "plist"}`);

        // Unpack -> add a frame -> repack, the Cocos2d-JS update loop.
        const framesDir = path.join(dir, "sheet-frames");
        const unpacked = await unpackFromAtlasFile(atlasPath, { outputDir: framesDir });
        assert.equal(unpacked.frameCount, 3);
        sprites["fx/spark.png"] = await makeSprite(5, 7, 4);
        await fs.mkdir(path.join(framesDir, "fx"));
        await fs.writeFile(path.join(framesDir, "fx/spark.png"), sprites["fx/spark.png"]);

        const repackImages = Object.keys(sprites).map((relativePath) => ({ relativePath, fileName: path.basename(relativePath) }));
        await exportAtlasPackage(framesDir, repackImages, settings, "sheet");

        const checkDir = path.join(dir, "check");
        const check = await unpackFromAtlasFile(path.join(framesDir, `sheet.${ext}`), { outputDir: checkDir });
        assert.equal(check.frameCount, 4);
        for (const [name, buffer] of Object.entries(sprites)) {
          const out = await fs.readFile(path.join(checkDir, name));
          assert.deepStrictEqual(await rawPixels(out), await rawPixels(buffer), `pixel mismatch for ${name}`);
        }
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    });
  }
});
