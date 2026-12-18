# Changelog

All notable changes to `@toolbuddyio/atlas` will be documented in this file.

## 0.3.0 - 2026-12-16

### Added

- `packSprites` and `readSpriteFolder`: pack PNG/JPEG (and WebP with the optional `sharp`) into atlas pages with the ToolBuddy web Texture Packer's MaxRects packer, ported line for line so the same sprites and settings give the same layout (checked against a fixture taken from the web packer). Settings: max/fixed size, power of two, square, multipack, scale (smooth/pixelated), shape and border padding, extrude, trim with alpha threshold and margin, rotation, identical-sprite detection, heuristic, transparent-pixel colour clearing. Outputs `cocos-plist`, `cocos-json`, `json-hash`, `json-array`, `libgdx`, `unity`, `phaser` and `css`.
- `atlas pack <folder>` CLI command with the same settings; default output goes next to the folder and existing files are only replaced with `--force`. Together with `atlas unpack` this gives an unpack -> edit -> repack loop that keeps frame names.
- `writeCocosPlist` and `writeCocosJson` (format 3), and `parseCocosJson` for Cocos2d-JS `.json` sprite-frame files.
- `detectAtlasFormat` returns `"cocos-json"`; `atlas convert --to cocos-plist|cocos-json`; `info`, `unpack` and `convert` accept Cocos2d-JS JSON.

### Changed

- `sharp` is an optional peer dependency, used only to decode WebP sprites. No other new dependencies.

## 0.2.0 - 2026-12-04

### Added

- `parseSparrowXml` reading Sparrow / Starling XML (`<TextureAtlas>` / `<SubTexture>`), including negative `frameX`/`frameY` trim offsets, `frameWidth`/`frameHeight`, `rotated="true"` mapped to `rotation: 270`, optional page `width`/`height`, XML declarations/comments, single/double quotes, self-closing and paired tags, and XML entity decoding.
- `parseCocosPlist` reading Cocos2d / TexturePacker Apple XML `.plist` atlases (formats 2 and 3, plus 0 and 1 compatibility), resolving `sourceColorRect` or Cocos center-relative `offset`/`spriteOffset` trim coordinates, `rotated`/`textureRotated` mapped to `rotation: 270`, and `aliases` via a dependency-free hand-written XML/plist parser.
- `detectAtlasFormat` now detects `"sparrow-xml"` and `"cocos-plist"`.
- `atlas` CLI (`info`, `unpack --atlas`, `convert` input) now accepts Sparrow XML and Cocos PLIST files.

### Fixed

- Sparrow XML and Cocos PLIST rotated frames follow the packed (page) size convention.

## 0.1.0 - 2026-12-04

### Added

- `parseLibgdxAtlas` and `writeLibgdxAtlas` supporting both libGDX/Spine 3.x (`xy`/`size`/`orig`/`offset`/`index`, boolean `rotate`) and 4.x (`bounds`/`offsets`/`rotate: 90|180|270`, page `size:`/`pma:`, multi-page) `.atlas` formats using explicit counter-clockwise `rotation` degrees (`0 | 90 | 180 | 270`) plus derived `rotated` boolean.
- `parseTexturePackerJson` and `writeTexturePackerJson` supporting TexturePacker JSON Hash and JSON Array formats (`rotated: true` mapped to `rotation: 270`, throwing `ROTATION_NOT_REPRESENTABLE` when exporting `90` or `180` without re-packing).
- `detectAtlasFormat` returning `"libgdx"`, `"texturepacker-hash"`, `"texturepacker-array"`, or `null`.
- `unpackAtlas` extracting PNG frames from PNG or JPEG sprite sheets with 0°/90°/180°/270° clockwise restoration for counter-clockwise packed regions and optional trim restoration (`restoreTrim`).
- `detectSprites` supporting 8-connected alpha-island detection (with `alphaThreshold`, `minSize`, `padding`, `mergeDistance`, row-grouped sorting) and grid slicing (`columns`/`rows` or `cellWidth`/`cellHeight` with margins, spacing, and `skipEmpty`).
- `atlas` CLI with `unpack`, `convert`, `info`, `--help`, and `--version`.
