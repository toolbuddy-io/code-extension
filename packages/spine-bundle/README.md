# @toolbuddyio/spine-bundle

Inspect and validate Spine animation export folders (skeleton, atlas, and texture images) from Node.js, browser bundlers, or the command line.

Preview your Spine export in the browser: https://www.toolbuddy.io/spine-viewer

Also available as a VS Code extension: [Spine Animation Player on Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=toolbuddy.toolbuddy-spine-viewer)

## What it does

- Scans a Spine export folder (or an in-memory list of `{ name, data }` file entries) for `.json` / `.skel` skeletons, `.atlas` files, and image pages (`.png`, `.jpg`, `.jpeg`, `.webp`, `.avif`).
- Parses both Spine 3.x and Spine 4.x `.atlas` files and skeleton JSON files.
- Pairs skeletons with their matching atlas using filename stems, folder proximity, and attachment-to-region matching.
- Checks that every atlas page image is present, flags unused images, and verifies animation presence and Spine version compatibility (`3.6` through `4.3`).
- Reads binary `.skel` header version strings on a best-effort basis without throwing.

Zero runtime dependencies. Requires Node.js 18 or newer for CLI and filesystem usage.

## Install

```sh
npm install @toolbuddyio/spine-bundle
```

Or run the CLI directly without installing:

```sh
npx @toolbuddyio/spine-bundle ./path/to/export
```

## CLI usage

```sh
spine-bundle <folder> [--json] [--recursive]
```

Options:

- `--json` — Print the full report as JSON.
- `-r, --recursive` — Scan subdirectories recursively (non-recursive by default).
- `-h, --help` — Show usage help.
- `-v, --version` — Print the package version.

Sample output (valid bundle, exit code `0`):

```text
✔ hero.json + hero.atlas — Spine 4.2.33 — 12 animations, 3 skins
```

Sample output (missing image, exit code `1`):

```text
✖ hero.json + hero.atlas — Spine 4.2.33 — 12 animations, 3 skins
✖ MISSING_IMAGE: Atlas "hero.atlas" references missing image(s): hero2.png
```

Exit codes:

- `0` — Bundle is complete and valid (`report.ok === true`).
- `1` — One or more validation errors found (`report.ok === false`).
- `2` — Bad CLI arguments or unreadable directory.

## API

Supports both CommonJS (`require`) and ESM (`import` via Node CJS interop).

```js
// CommonJS
const {
  inspectSpineBundle,
  inspectSpineFiles,
  parseAtlas,
  parseSkeletonJson,
} = require("@toolbuddyio/spine-bundle");
```

```js
// ESM
import {
  inspectSpineBundle,
  inspectSpineFiles,
  parseAtlas,
  parseSkeletonJson,
} from "@toolbuddyio/spine-bundle";
```

### `inspectSpineBundle(dir, options?) -> Promise<Report>`

Scans a directory on disk and validates the Spine export.

- `dir` (`string`): Path to the folder to inspect.
- `options.recursive` (`boolean`, default `false`): Scan subdirectories when `true`.

```js
const report = await inspectSpineBundle("./exports/hero", { recursive: true });
if (!report.ok) {
  console.error(report.errors);
}
```

### `inspectSpineFiles(files) -> Report`

Pure in-memory validator with no filesystem dependencies (safe for browsers and bundlers).

- `files`: `Array<{ name: string, data: string | Buffer | Uint8Array }>`

```js
const report = inspectSpineFiles([
  { name: "hero.json", data: skeletonJsonText },
  { name: "hero.atlas", data: atlasText },
  { name: "hero.png", data: pngBytes },
]);
```

### `parseAtlas(text)`

Parses both 3.x (`xy`, `size`, `orig`, `offset`) and 4.x (`bounds`, `offsets`, `rotate`, page `size:`) `.atlas` formats.

```js
const atlas = parseAtlas(atlasText);
// {
//   pages: [
//     {
//       name: "hero.png",
//       size: { width: 1024, height: 512 },
//       format: "RGBA8888",
//       filter: "Linear,Linear",
//       repeat: "none",
//       regions: [
//         { name: "head", bounds: { x: 2, y: 2, width: 64, height: 64 }, rotate: 90, index: 0 }
//       ]
//     }
//   ]
// }
```

### `parseSkeletonJson(text)`

Parses Spine skeleton JSON metadata, supporting both 3.x object-form `skins` and 4.x array-form `skins`. Throws on invalid JSON.

```js
const meta = parseSkeletonJson(skeletonJsonText);
// {
//   spineVersion: "4.2.33",
//   series: "4.2",
//   hash: "...",
//   bounds: { x: -50, y: 0, width: 100, height: 200 },
//   bones: 24,
//   slots: 18,
//   skins: ["default", "knight"],
//   animations: ["idle", "walk", "attack"],
//   events: ["footstep"]
// }
```

## Report format

```js
{
  ok: true, // false if errors.length > 0
  skeletons: [
    {
      name: "hero.json",
      format: "json", // or "binary" for .skel
      spineVersion: "4.2.33",
      series: "4.2",
      bounds: { x: -50, y: 0, width: 100, height: 200 },
      bones: 24,
      slots: 18,
      skins: ["default", "knight"],
      animations: ["idle", "walk"],
      events: []
    }
  ],
  atlases: [
    {
      name: "hero.atlas",
      pages: [/* ... */],
      imageRefs: ["hero.png"],
      regionCount: 14,
      premultipliedAlpha: false
    }
  ],
  images: [
    { name: "hero.png", size: 128400 }
  ],
  pairs: [
    {
      skeleton: "hero.json",
      atlas: "hero.atlas",
      spineVersion: "4.2.33",
      series: "4.2",
      animations: ["idle", "walk"],
      skins: ["default", "knight"],
      missingImages: [],
      unusedImages: []
    }
  ],
  errors: [
    // { code, message }
  ],
  warnings: [
    // { code, message }
  ]
}
```

### Error and warning codes

Errors (`report.ok === false`):

- `NO_SKELETON` — No `.json` or `.skel` file found.
- `NO_ATLAS` — No `.atlas` file found.
- `MISSING_IMAGE` — An atlas page references an image file that is not present.
- `INVALID_JSON` — A `.json` file could not be parsed as valid JSON object data.
- `NO_ANIMATIONS` — A JSON skeleton contains zero animations.
- `UNSUPPORTED_VERSION` — The Spine version is missing or outside `3.6`–`4.3`.

Warnings (do not fail `report.ok`):

- `BINARY_VERSION_UNKNOWN` — Could not determine the Spine version from a `.skel` binary header (`spineVersion` is set to `null`).

## Supported versions

- Spine series `3.6`, `3.7`, `3.8`, `4.0`, `4.1`, `4.2`, and `4.3`.
- Binary `.skel` files are listed in `skeletons` with `format: "binary"`. Version detection checks the 4.x header layout (8-byte hash followed by a varint-prefixed version string) and the 3.x header layout (varint-prefixed hash string followed by a varint-prefixed version string). If neither layout yields a valid version string, `spineVersion` is `null` and a `BINARY_VERSION_UNKNOWN` warning is emitted.

## License

MIT — Copyright (c) 2026 ToolBuddy.

Not affiliated with or endorsed by Esoteric Software. Spine is a trademark of Esoteric Software LLC. This package does not include or require the Spine Runtimes.
