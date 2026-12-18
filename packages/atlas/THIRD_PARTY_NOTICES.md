# Third-Party Notices

`@toolbuddyio/atlas` uses the following third-party open-source packages at runtime:

## pngjs (MIT)

- Package: `pngjs` (`^7.0.0`)
- Homepage: https://github.com/lukeapage/pngjs
- License: MIT
- Copyright:
  - `pngjs original work Copyright (c) 2015 Luke Page & Original Contributors`
  - `pngjs derived work Copyright (c) 2012 Kuba Niegowski`

## jpeg-js (BSD-3-Clause)

- Package: `jpeg-js` (`^0.4.4`)
- Homepage: https://github.com/eugeneware/jpeg-js
- License: BSD-3-Clause
- Copyright:
  - `Copyright (c) 2014, Eugene Ware`

## sharp (Apache-2.0), optional

- Package: `sharp` (optional peer dependency, `>=0.33.0`); not installed with this package. When the user installs it, `packSprites` uses it only to decode WebP sprites.
- Homepage: https://sharp.pixelplumbing.com
- License: Apache-2.0; its prebuilt `libvips` binaries are LGPL-3.0-or-later.

The MaxRects packer is ToolBuddy's own code, ported from the ToolBuddy web Texture Packer.
