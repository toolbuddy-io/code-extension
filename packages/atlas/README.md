# @toolbuddyio/atlas

Read, write and convert sprite atlases (libGDX/Spine `.atlas`, TexturePacker JSON, Sparrow/Starling XML, Cocos2d PLIST) and unpack sprite sheets into PNG frames, in Node.js or from the command line.

Try it in the browser: [Sprite Sheet Unpacker](https://www.toolbuddy.io/sprite-sheet-unpacker) and [Texture Packer](https://www.toolbuddy.io/texturepacker).

For packing sprite sheets directly inside VS Code, see the [Texture Packer VS Code extension](https://marketplace.visualstudio.com/items?itemName=toolbuddy.toolbuddy-texture-packer).

## Install

```sh
npm install @toolbuddyio/atlas
```

For global CLI usage:

```sh
npm install -g @toolbuddyio/atlas
```

Requires Node.js >= 18.

## Supported Formats

| Format | Read | Write | Auto-detect value | Notes |
| --- | --- | --- | --- | --- |
| libGDX / Spine 3.x (`.atlas`) | Yes | Yes | `"libgdx"` | `xy`, `size`, `orig`, `offset`, `index`, `rotate: true\|false` |
| libGDX / Spine 4.x (`.atlas`) | Yes | Yes | `"libgdx"` | `bounds`, `offsets`, `rotate: 90\|180\|270`, page `size:`/`pma:`, multi-page |
| TexturePacker JSON Hash | Yes | Yes | `"texturepacker-hash"` | `frames` object keyed by frame name, `meta.image`, `meta.size` |
| TexturePacker JSON Array | Yes | Yes | `"texturepacker-array"` | `frames` array with `filename` entries, `meta.image`, `meta.size` |
| Sparrow / Starling XML | Yes | No | `"sparrow-xml"` | `<TextureAtlas>` / `<SubTexture>`, negative `frameX`/`frameY`, `rotated="true"` |
| Cocos2d / TexturePacker PLIST | Yes | No | `"cocos-plist"` | Apple XML plist formats 2 & 3 (plus 0/1), `rotated` / `textureRotated` |
| PNG sprite sheet | Input | Output | Magic bytes | Decoded and encoded with `pngjs` |
| JPEG sprite sheet | Input | No | Magic bytes | Decoded with `jpeg-js`; unpacked frames are written as PNG |

## CLI Usage

```sh
atlas unpack <image> [--atlas <file>] [--out <dir>] [--grid <cols>x<rows> | --cell <w>x<h>] [--no-restore-trim]
atlas convert <in> --to libgdx|json-hash|json-array [--out <file>]
atlas info <file>
atlas --help
atlas --version
```

### CLI Examples

Unpack frames using an atlas file (format auto-detected):

```sh
atlas unpack spritesheet.png --atlas spritesheet.atlas --out ./frames
```

Unpack a sprite sheet automatically using alpha-island detection:

```sh
atlas unpack spritesheet.png
```

Slice a regular grid by columns and rows, or by cell size:

```sh
atlas unpack tiles.png --grid 4x2 --out ./tiles
atlas unpack tiles.png --cell 32x32 --out ./tiles
```

Unpack trimmed regions without padding them back to their original canvas dimensions:

```sh
atlas unpack spritesheet.png --atlas spritesheet.json --no-restore-trim
```

Convert between atlas formats:

```sh
atlas convert spritesheet.atlas --to json-hash --out spritesheet.json
atlas convert spritesheet.json --to libgdx --out spritesheet.atlas
```

Inspect an atlas file:

```sh
atlas info spritesheet.atlas
```

Exit codes: `0` on success, `1` on runtime or parse error, `2` on invalid CLI usage.

## Normalized Atlas Model

Every parser returns the same normalized object structure, allowing lossless conversion between formats and direct unpacking:

```js
{
  pages: [
    {
      image: "sheet.png",
      width: 512,
      height: 512,
      regions: [
        {
          name: "hero_idle",
          x: 0,
          y: 0,
          width: 48,
          height: 64,
          rotation: 0,
          rotated: false,
          trimmed: true,
          offsetX: 8,
          offsetY: 4,
          originalWidth: 64,
          originalHeight: 72
          // index?: number (included when present and not -1)
        }
      ]
    }
  ]
}
```

Coordinate conventions in the normalized model:

- `x`, `y` are top-left pixel coordinates on the atlas page.
- `width`, `height` are the unrotated trimmed region dimensions (`spriteSourceSize.w/h` in TexturePacker; `size`/`bounds` width/height in libGDX). When `rotated` is `true`, the packed rectangle on the page occupies `height` pixels horizontally and `width` pixels vertically.
- `offsetX`, `offsetY` are top-left offsets inside the `originalWidth` x `originalHeight` frame. When converting libGDX `offset` / `offsets` (whose `offsetY` is measured from the bottom edge), the parser/writer translates between bottom-up and top-down `offsetY`.

### Rotation conventions

`rotation` in the normalized model is always the number of degrees **counter-clockwise** (`0`, `90`, `180`, or `270`) that the region is stored rotated on the atlas page; `rotated` is a derived convenience boolean (`rotation !== 0`).

- **libGDX / Spine (`.atlas`)** stores regions rotated **counter-clockwise**:
  - 3.x: `rotate: false` → `0`, `rotate: true` → `90` (90° CCW). `180` and `270` cannot be represented in 3.x.
  - 4.x: `rotate: 90` / `180` / `270` → `90`, `180`, or `270` CCW.
- **CodeAndWeb TexturePacker JSON** stores rotated regions **90° clockwise**, which equals **270° counter-clockwise**:
  - `rotated: false` → `0`, `rotated: true` → `270`.
- **Sparrow / Starling XML** (Adobe Animate / Starling / Phaser / HaxeFlixel) stores `rotated="true"` regions **90° clockwise**, which equals **270° counter-clockwise**:
  - omitted or `rotated="false"` → `0`, `rotated="true"` → `270`; `width` and `height` attributes describe the region as stored on the page (so when `rotated="true"`, unrotated `width`/`height` are `(height, width)`); `frameX`/`frameY` are negative top-down trim offsets (`offsetX = -frameX`, `offsetY = -frameY`).
- **Cocos2d / TexturePacker PLIST** stores `rotated` (format 2) or `textureRotated` (format 3) `<true/>` regions **90° clockwise**, which equals **270° counter-clockwise**:
  - `<false/>` or omitted → `0`, `<true/>` → `270`; unrotated trimmed dimensions come from `spriteSize` (format 3) or `sourceColorRect` size (format 2), falling back to `textureRect`/`frame` size (swapped when rotated); trim offsets come from `sourceColorRect.x/y` when present or `(sourceSize - size)/2 ± offset`.
- **Packed rectangle on the page**: for `90` and `270`, the packed rectangle on the sheet is `height` pixels wide by `width` pixels tall; for `0` and `180`, it is `width` by `height`.
- **Cross-format conversion**: converting a region whose rotation cannot be represented in the target format without re-packing (e.g. libGDX `rotate: 90` or `180` → TexturePacker JSON, or `180`/`270` → libGDX 3.x) throws an `Error` with `err.code === "ROTATION_NOT_REPRESENTABLE"`. Converting `0` works in all formats, and TexturePacker / Sparrow / Cocos `270` converts cleanly to libGDX 4.x (`rotate: 270`) and TexturePacker JSON (`rotated: true`).

## API Reference

Both CommonJS (`require`) and ES module named imports (`import`) are supported.

```js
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
} = require("@toolbuddyio/atlas");
```

```js
import {
  parseLibgdxAtlas,
  writeLibgdxAtlas,
  parseTexturePackerJson,
  writeTexturePackerJson,
  parseSparrowXml,
  parseCocosPlist,
  detectAtlasFormat,
  unpackAtlas,
  detectSprites
} from "@toolbuddyio/atlas";
```

### `detectAtlasFormat(text)`

Detects the format of an atlas text string. Returns `"libgdx"`, `"texturepacker-hash"`, `"texturepacker-array"`, `"sparrow-xml"`, `"cocos-plist"`, or `null`.

```js
const format = detectAtlasFormat(atlasText);
```

### `parseLibgdxAtlas(text)`

Parses a libGDX / Spine `.atlas` string (3.x or 4.x style, single or multi-page) into the normalized model.

```js
const atlas = parseLibgdxAtlas(atlasText);
```

### `writeLibgdxAtlas(atlas, options)`

Serializes a normalized atlas model to libGDX `.atlas` text.

- `options.style`: `"4.x"` (default) or `"3.x"`.

```js
const text4x = writeLibgdxAtlas(atlas, { style: "4.x" });
const text3x = writeLibgdxAtlas(atlas, { style: "3.x" });
```

### `parseTexturePackerJson(textOrObject)`

Parses TexturePacker JSON Hash or JSON Array (as a JSON string or parsed object) into the normalized model.

```js
const atlas = parseTexturePackerJson(jsonText);
```

### `writeTexturePackerJson(atlas, options)`

Serializes a normalized atlas model to formatted TexturePacker JSON string.

- `options.layout`: `"hash"` (default) or `"array"`.

```js
const jsonHash = writeTexturePackerJson(atlas, { layout: "hash" });
const jsonArray = writeTexturePackerJson(atlas, { layout: "array" });
```

### `parseSparrowXml(text)`

Parses a Sparrow / Starling XML (`<TextureAtlas>`) atlas string into the normalized model. Page `width` and `height` default to `0` when omitted on `<TextureAtlas>`.

```js
const atlas = parseSparrowXml(xmlText);
```

### `parseCocosPlist(text)`

Parses a Cocos2d / TexturePacker Apple XML `.plist` atlas string (formats 2 and 3, plus 0 and 1 compatibility) into the normalized model.

```js
const atlas = parseCocosPlist(plistText);
```

### `unpackAtlas(imageBuffer, regionsOrPage, options)`

Extracts individual sprite regions from a PNG or JPEG sheet buffer and returns an array of PNG buffers: `[{ name, png, width, height }]`.

- `regionsOrPage`: a `region[]` array or an atlas page object (`atlas.pages[0]`).
- `options.restoreTrim`: boolean (default `true`). When `true`, trimmed regions are padded back to `originalWidth` x `originalHeight` using `offsetX` and `offsetY`.
- Throws an `Error` with `err.code === "UNSUPPORTED_IMAGE"` if `imageBuffer` is neither PNG nor JPEG.

```js
const fs = require("node:fs");

const sheet = fs.readFileSync("spritesheet.png");
const atlas = parseLibgdxAtlas(fs.readFileSync("spritesheet.atlas", "utf8"));
const frames = unpackAtlas(sheet, atlas.pages[0], { restoreTrim: true });

for (const frame of frames) {
  fs.writeFileSync(`out/${frame.name}.png`, frame.png);
}
```

### `detectSprites(imageBuffer, options)`

Detects sprite regions in a PNG or JPEG sheet without an atlas file, returning normalized region objects named `sprite_000`, `sprite_001`, ...

Alpha-island mode (`mode: "alpha"`, default):

- `alphaThreshold`: minimum alpha byte `0..255` treated as opaque (default `1`).
- `minSize`: minimum region width and height in pixels (default `2`).
- `padding`: extra pixels added around each detected box, clamped to image bounds (default `0`).
- `mergeDistance`: merge boxes whose horizontal and vertical gap is within this many pixels (default `0`).

Detected islands use 8-connectivity and are sorted top-to-bottom then left-to-right with row grouping by vertical overlap.

```js
const regions = detectSprites(sheet, {
  mode: "alpha",
  alphaThreshold: 1,
  minSize: 2,
  padding: 0,
  mergeDistance: 0
});
const frames = unpackAtlas(sheet, regions);
```

Grid mode (`mode: "grid"`):

By column and row count:

```js
const regions = detectSprites(sheet, {
  mode: "grid",
  columns: 4,
  rows: 2,
  skipEmpty: true
});
```

By cell size with optional margins and spacing:

```js
const regions = detectSprites(sheet, {
  mode: "grid",
  cellWidth: 32,
  cellHeight: 32,
  marginX: 2,
  marginY: 2,
  spacingX: 4,
  spacingY: 4,
  skipEmpty: true
});
```

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

TexturePacker is a trademark of CodeAndWeb GmbH; libGDX and Spine names are used only to describe file formats. Not affiliated with CodeAndWeb, libGDX or Esoteric Software.
