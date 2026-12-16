# Texture Packer (VS Code Extension)

Texture Packer brings sprite atlas generation directly into Visual Studio Code. It scans nested image folders, lets you control packing behavior, and exports atlas packages for common game engines without leaving your workspace.

## Features

- Folder context command in Explorer: `ToolBuddy: Create Sprite Atlas`
- File context command in Explorer: `ToolBuddy: Unpack Sprite Sheet` (`.png`, `.jpg`, `.jpeg`, `.atlas`, `.json`, `.xml`, `.plist`)
- Recursive scan of nested folders
- Source support for `.png`, `.jpg`, `.jpeg`, and `.webp`
- Three-panel workspace for selection, preview, and configuration
- Atlas preview controls for zoom, page switching, and outline visibility
- Layout size options from `512` to `4096`
- Size constraint modes: `Any size`, `Power of two`, `Square`, `Power-of-two square`
- Scale options from `0.25` to `2.0`
- Sprite controls for padding, extrude, trim, rotation, and identical-sprite detection
- Multipack output using the ToolBuddy-refined packing flow
- Export metadata targets: `Cocos2d (.plist)`, `Cocos2d-JS (.json)`, `Unity`, `Phaser`, `CSS`, `Json`
- Optional workflow to move selected sprites into a dedicated folder before export
- Download flow with naming prompt and automatic parent-folder fallback

## Getting Started

1. In VS Code Explorer, right-click a folder.
2. Click `ToolBuddy: Create Sprite Atlas`.
3. Review scanned files and remove any item you do not want included.
4. Configure layout, sprite, and output settings.
5. Click `Download`, then choose the destination and file name.

## Cocos2d-JS: unpack, edit, repack

1. Right-click `sheet.png` (next to `sheet.plist` or `sheet.json`) and run `ToolBuddy: Unpack Sprite Sheet`; frames land in `sheet-frames/`.
2. Add, replace or delete PNGs in `sheet-frames/`.
3. Right-click `sheet-frames/`, run `ToolBuddy: Create Sprite Atlas`, choose `Cocos2d (.plist)` or `Cocos2d-JS (.json)` under Output, and download as `sheet`.

Frame names keep their sub-folders (`hero/run_01.png`). If the original names had no `.png`, turn on `Remove File Extension` so the names match.

## Unpack Sprite Sheet

Extract individual PNG frames from an existing sprite sheet or atlas file:

1. In VS Code Explorer, right-click a sprite sheet image (`.png`, `.jpg`, `.jpeg`) or atlas data file (`.atlas`, `.json`, `.xml`, `.plist`), or run `ToolBuddy: Unpack Sprite Sheet` from the Command Palette.
2. When invoked on an image:
   - If a sibling atlas file with the same base name (`.atlas`, `.json`, `.xml`, `.plist`) exists, its format is auto-detected and used to unpack the sheet.
   - Otherwise, choose **Auto-detect sprites (transparent background)** or **Grid…** (enter `columns x rows`, such as `4x3`).
3. When invoked on an atlas file, all page images referenced by the atlas are resolved next to the atlas file and unpacked.
4. Frames are written to `<image-name>-frames/` next to the source (if it already exists, choose **Overwrite**, **Choose another folder**, or **Cancel**).
5. When finished, click **Open Folder** on the notification to reveal the extracted frames.

> Need more formats or visual editing tools? Try the web [ToolBuddy Sprite Sheet Unpacker](https://www.toolbuddy.io/sprite-sheet-unpacker).

## Commands

- `ToolBuddy: Create Sprite Atlas`  
  Opens the Texture Packer panel for the selected folder and scans supported images.
- `ToolBuddy: Unpack Sprite Sheet`  
  Unpacks a sprite sheet image or atlas file (`.atlas`, `.json`, `.xml`, `.plist`) into individual PNG frames.

## Requirements

- Visual Studio Code `1.90.0` or higher

## Notes

- Atlas generation is powered by `@toolbuddyio/atlas` (`packSprites`): the same MaxRects packer as [toolbuddy.io/texturepacker](https://www.toolbuddy.io/texturepacker) and the `atlas pack` command line, so all three lay out the same sprites identically. `Padding` is the space around each sprite.
- Sprite sheet unpacking and atlas parsing are powered by `@toolbuddyio/atlas`.
- Generated atlas pages are tracked in `.toolbuddy-texture-packer.json` to prevent previously exported pages from being re-ingested on future scans.
- Original product references: [ToolBuddy Texture Packer](https://www.toolbuddy.io/texturepacker) and [ToolBuddy Sprite Sheet Unpacker](https://www.toolbuddy.io/sprite-sheet-unpacker).

## Known Issues

- Very large source folders can take longer to scan and preview, especially with high-resolution assets.

## Found a bug?

To file a new issue, go to Visual Studio Code's `Help > Report Issue`.

In the popup UI:
- Select `An extension` in the `File on` dropdown.
- Select `Texture Packer` in the extension dropdown.

Submitting this form will open the issue flow on GitHub.

Alternatively, file an issue directly on the GitHub repository:  
[https://github.com/toolbuddy-io/code-extension/issues](https://github.com/toolbuddy-io/code-extension/issues)

## Release Notes

### 0.2.0

- Added `ToolBuddy: Unpack Sprite Sheet` command (Explorer context menu and Command Palette) powered by `@toolbuddyio/atlas`
- Supports libGDX/Spine `.atlas`, TexturePacker `.json`, Sparrow/Starling `.xml`, and Cocos2d `.plist`, plus transparent-background auto-detection and grid slicing
- Fixed per-platform `.vsix` packaging to bundle `sharp` native binaries, `free-tex-packer-core`, and `@toolbuddyio/atlas`

### 0.1.1

- Refined Marketplace description and section structure
- Added issue-reporting, contribution, and license links
- Removed unused direct dependency (`xmlbuilder`)

### 0.1.0

- Initial public release
- Explorer folder action to create sprite atlases
- Nested image scanning with PNG/JPG/JPEG/WebP support
- ToolBuddy-style layout, sprite, and output controls
- Multi-atlas preview with zoom and outline toggle
- Export/download workflow for Cocos, Unity, Phaser, CSS, and Json metadata formats

## Contributing

Contributions are welcome. Please feel free to submit a Pull Request on GitHub:  
[https://github.com/toolbuddy-io/code-extension/pulls](https://github.com/toolbuddy-io/code-extension/pulls)

## License

ToolBuddy code is MIT licensed. Third-party components keep their own licences; see THIRD_PARTY_NOTICES.md.

- [LICENSE](https://github.com/toolbuddy-io/code-extension/blob/master/extensions/texture-packer/LICENSE)
- [THIRD_PARTY_NOTICES.md](https://github.com/toolbuddy-io/code-extension/blob/master/extensions/texture-packer/THIRD_PARTY_NOTICES.md)
