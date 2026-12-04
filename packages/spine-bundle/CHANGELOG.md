# Changelog

All notable changes to `@toolbuddyio/spine-bundle` will be documented in this file.

## 0.1.1 - 2026-12-04

### Changed

- 0.1.1 — package.json metadata normalised (no code changes)

## 0.1.0 - 2026-12-04

### Added

- `inspectSpineBundle(dir, options)` for inspecting Spine export directories (`recursive` option supported).
- `inspectSpineFiles(files)` for pure in-memory inspection of file `{ name, data }` entries without filesystem access.
- `parseAtlas(text)` supporting both Spine 3.x (`xy`/`size`/`orig`/`offset`) and Spine 4.x (`bounds`/`offsets`/`rotate`, page `size:`) `.atlas` formats.
- `parseSkeletonJson(text)` extracting version, series, hash, bounds, bone/slot counts, skins (3.x object and 4.x array forms), animations, and events.
- Best-effort binary `.skel` header version extraction with `BINARY_VERSION_UNKNOWN` warning fallback.
- Validation across Spine series 3.6 through 4.3 (`3.6`, `3.7`, `3.8`, `4.0`, `4.1`, `4.2`, `4.3`).
- `spine-bundle` CLI with `--json`, `--recursive`, `--help`, `--version`, and standard exit codes (`0`, `1`, `2`).
