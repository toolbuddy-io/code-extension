# Changelog

All notable changes to `@toolbuddyio/atlas` will be documented in this file.

## 0.1.0 - 2026-12-04

### Added

- `parseLibgdxAtlas` and `writeLibgdxAtlas` supporting both libGDX/Spine 3.x (`xy`/`size`/`orig`/`offset`/`index`, boolean `rotate`) and 4.x (`bounds`/`offsets`/`rotate: 90|180|270`, page `size:`/`pma:`, multi-page) `.atlas` formats using explicit counter-clockwise `rotation` degrees (`0 | 90 | 180 | 270`) plus derived `rotated` boolean.
- `parseTexturePackerJson` and `writeTexturePackerJson` supporting TexturePacker JSON Hash and JSON Array formats (`rotated: true` mapped to `rotation: 270`, throwing `ROTATION_NOT_REPRESENTABLE` when exporting `90` or `180` without re-packing).
- `detectAtlasFormat` returning `"libgdx"`, `"texturepacker-hash"`, `"texturepacker-array"`, or `null`.
- `unpackAtlas` extracting PNG frames from PNG or JPEG sprite sheets with 0°/90°/180°/270° clockwise restoration for counter-clockwise packed regions and optional trim restoration (`restoreTrim`).
- `detectSprites` supporting 8-connected alpha-island detection (with `alphaThreshold`, `minSize`, `padding`, `mergeDistance`, row-grouped sorting) and grid slicing (`columns`/`rows` or `cellWidth`/`cellHeight` with margins, spacing, and `skipEmpty`).
- `atlas` CLI with `unpack`, `convert`, `info`, `--help`, and `--version`.
