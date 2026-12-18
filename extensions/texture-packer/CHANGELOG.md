# Changelog

All notable changes to the **Texture Packer** VS Code extension are documented in this file.

## [0.3.0] - 2026-12-16

### Added

- `Cocos2d-JS (.json)` output: format 3 sprite frames loadable with `cc.spriteFrameCache.addSpriteFrames("sheet.json")`.
- Unpack Sprite Sheet reads Cocos2d-JS `.json` sprite-frame files, so a Cocos sheet can be unpacked, edited and repacked in either format.

### Changed

- `Cocos` output is now `Cocos2d (.plist)` in format 3, written by `@toolbuddyio/atlas` with exact trim offsets.
- Packing moved into `@toolbuddyio/atlas` 0.3.0 (`packSprites`), the ToolBuddy web Texture Packer's MaxRects packer: the extension, the `atlas pack` CLI and toolbuddy.io/texturepacker now lay out sprites identically. `free-tex-packer-core` (and with it `jimp` and `tinify`) is no longer bundled.
- `Padding` now means space around each sprite, as on the web (the gap between two sprites is twice the value).
- `npm run package:targets` packs the local `@toolbuddyio/atlas` when its version is not yet on npm.

## [0.2.0] - 2026-12-04

### Added

- **Unpack Sprite Sheet** command (`toolbuddyTexturePacker.unpackSpriteSheet`) available from the Explorer context menu on `.png`, `.jpg`, `.jpeg`, `.atlas`, `.json`, `.xml`, and `.plist` files, as well as the Command Palette.
- Powered by `@toolbuddyio/atlas` with:
  - Sibling atlas auto-lookup (`.atlas`, `.json`, `.xml`, `.plist`) and auto-detected format parsing (libGDX/Spine 3.x & 4.x, TexturePacker JSON Hash/Array, Sparrow/Starling XML, Cocos2d PLIST).
  - Fallback detection modes when no sibling atlas exists: **Auto-detect sprites (transparent background)** and **Grid…** (`columns x rows`).
  - Multi-page atlas unpacking by resolving every page image referenced in the atlas model.
  - Output folder `<image-name>-frames/` next to the source with overwrite / choose another folder / cancel prompt, progress notification with frame count, and an **Open Folder** (`revealFileInOS`) action on completion.
- Unit and smoke tests under `test/` runnable via `npm test`.

### Fixed

- Per-platform VSIX packaging (`npm run package:targets` / `scripts/package-targets.mjs`) builds outside the npm-workspaces root so `sharp` (with target `@img/sharp-<platform>` prebuilds), `free-tex-packer-core`, and `@toolbuddyio/atlas` are bundled inside every `.vsix` for `win32-x64`, `win32-arm64`, `linux-x64`, `linux-arm64`, `darwin-x64`, and `darwin-arm64`.
- Added `.vscodeignore` rules to keep packaged `.vsix` archives lean while retaining `LICENSE`, `THIRD_PARTY_NOTICES.md`, `README.md`, and `CHANGELOG.md`.

## [0.1.1] - 2026-11-30

- Refined Marketplace description and section structure.
- Added issue-reporting, contribution, and license links.
- Removed unused direct dependency (`xmlbuilder`).

## [0.1.0] - 2026-11-28

- Initial public release.
- Explorer folder action to create sprite atlases with PNG/JPG/JPEG/WebP support.
- ToolBuddy-style layout, sprite, and output controls with multi-atlas preview and export.
