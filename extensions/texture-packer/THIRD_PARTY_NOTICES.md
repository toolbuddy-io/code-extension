# Third-Party Notices

ToolBuddy's own extension code is licensed under the MIT License (see [LICENSE](LICENSE)). Third-party dependencies declared in [package.json](package.json) retain their own licences:

## Direct Runtime Dependencies (`package.json` `"dependencies"`)

### `free-tex-packer-core`

- **Installed version:** `0.3.9` (`^0.3.5` in `package.json`)
- **License:** `MIT`
- **Author:** Oleksandr Norynchak
- **Repository:** https://github.com/odrick/free-tex-packer-core

### `sharp`

- **Installed version:** `0.33.5` (`^0.33.5` in `package.json`)
- **License:** `Apache-2.0`
- **Author:** Lovell Fuller
- **Homepage / Repository:** https://sharp.pixelplumbing.com / https://github.com/lovell/sharp

#### Bundled `libvips` binaries (`@img/sharp-libvips-*`)

- **Installed version:** `1.0.4` (for `sharp` `0.33.5`; `1.3.5` when resolved under `free-tex-packer-core` `0.3.9` -> `sharp` `0.35.6`)
- **License:** `LGPL-3.0-or-later`
- **Project / Packaging Repository:** https://github.com/libvips/libvips / https://github.com/lovell/sharp-libvips

## Transitive Runtime Dependencies

No other direct runtime dependencies are listed in `extensions/texture-packer/package.json` `"dependencies"`. Transitive runtime dependencies installed for `sharp` and `free-tex-packer-core` in `node_modules` include:

- `@img/sharp-darwin-arm64` (`0.33.5`, `Apache-2.0`) and platform prebuilds
- `color` (`4.2.3`, `MIT`)
- `detect-libc` (`2.1.2`, `Apache-2.0`)
- `semver` (`7.8.6`, `ISC`)
- `@jvitela/mustache-wax` (`1.0.4`, `MIT`)
- `jimp` (`1.7.0`, `MIT`)
- `maxrects-packer` (`2.7.3`, `MIT`)
- `mustache` (`4.2.0`, `MIT`)
- `sharp` (`0.35.6`, `Apache-2.0`, nested under `free-tex-packer-core`)
- `tinify` (`1.9.0`, `MIT`)
