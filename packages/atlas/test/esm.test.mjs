import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseLibgdxAtlas,
  writeLibgdxAtlas,
  parseTexturePackerJson,
  writeTexturePackerJson,
  parseSparrowXml,
  parseCocosPlist,
  parseCocosJson,
  writeCocosPlist,
  writeCocosJson,
  detectAtlasFormat,
  unpackAtlas,
  detectSprites
} from "@toolbuddyio/atlas";

describe("ESM import", () => {
  it("supports named ESM imports from @toolbuddyio/atlas", () => {
    assert.equal(typeof parseLibgdxAtlas, "function");
    assert.equal(typeof writeLibgdxAtlas, "function");
    assert.equal(typeof parseTexturePackerJson, "function");
    assert.equal(typeof writeTexturePackerJson, "function");
    assert.equal(typeof parseSparrowXml, "function");
    assert.equal(typeof parseCocosPlist, "function");
    assert.equal(typeof parseCocosJson, "function");
    assert.equal(typeof writeCocosPlist, "function");
    assert.equal(typeof writeCocosJson, "function");
    assert.equal(typeof detectAtlasFormat, "function");
    assert.equal(typeof unpackAtlas, "function");
    assert.equal(typeof detectSprites, "function");

    const parsed = parseLibgdxAtlas("p.png\nsize: 32, 32\na\n  bounds: 0, 0, 8, 8\n");
    assert.equal(parsed.pages[0].regions[0].name, "a");
  });
});
