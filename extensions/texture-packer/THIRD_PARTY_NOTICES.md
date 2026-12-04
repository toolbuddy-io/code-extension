# Third-Party Notices

ToolBuddy's own extension code is licensed under the MIT License (see [LICENSE](LICENSE)). Third-party dependencies declared in [package.json](package.json) retain their own licences:

## Direct Runtime Dependencies (`package.json` `"dependencies"`)

### `@toolbuddyio/atlas`

- **Installed version:** `0.2.0` (`^0.2.0` in `package.json`)
- **License:** `MIT`
- **Author:** ToolBuddy / Ankit Kumar
- **Repository:** https://github.com/toolbuddy-io/code-extension/tree/master/packages/atlas

### `free-tex-packer-core`

- **Installed version:** `0.3.9` (`^0.3.5` in `package.json`)
- **License:** `MIT`
- **Author:** Oleksandr Norynchak
- **Repository:** https://github.com/odrick/free-tex-packer-core

### `sharp`

- **Installed version:** `0.35.6` (`^0.35.3` in `package.json`)
- **License:** `Apache-2.0`
- **Author:** Lovell Fuller
- **Homepage / Repository:** https://sharp.pixelplumbing.com / https://github.com/lovell/sharp

#### Bundled `libvips` binaries (`@img/sharp-libvips-*`)

- **Installed version:** `1.3.5` (for `sharp` `0.35.6`)
- **License:** `LGPL-3.0-or-later`
- **Project / Packaging Repository:** https://github.com/libvips/libvips / https://github.com/lovell/sharp-libvips

## Transitive Runtime Dependencies

Transitive runtime dependencies installed for `@toolbuddyio/atlas`, `sharp`, and `free-tex-packer-core` in `node_modules` include:

- `@img/colour` (`1.1.0`, `MIT`)
- `@img/sharp-<platform>` (`0.35.6`, `Apache-2.0`) platform prebuilds
- `@jvitela/mustache-wax` (`1.0.4`, `MIT`)
- `detect-libc` (`2.1.2`, `Apache-2.0`)
- `jimp` (`1.7.0`, `MIT`)
- `jpeg-js` (`0.4.4`, `BSD-3-Clause`, Eugene Ware) — used by `@toolbuddyio/atlas`
- `maxrects-packer` (`2.7.3`, `MIT`)
- `mustache` (`4.2.0`, `MIT`)
- `pngjs` (`7.0.0`, `MIT`, Luke Page & Original Contributors) — used by `@toolbuddyio/atlas`
- `semver` (`7.8.6`, `ISC`)
- `tinify` (`1.9.0`, `MIT`)
