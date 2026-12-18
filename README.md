# ToolBuddy Developer Tools

Open-source VS Code extensions and npm packages from [ToolBuddy](https://www.toolbuddy.io), free browser tools for PDF, image, video, audio and game-dev work.

| Name | What it does | VS Code Marketplace | Open VSX | Web version |
| --- | --- | --- | --- | --- |
| Spine Animation Player | Preview Spine 3.7 and 3.8 export folders in VS Code. | [Marketplace](https://marketplace.visualstudio.com/items?itemName=toolbuddy.toolbuddy-spine-viewer) | coming soon | [toolbuddy.io/spine-viewer](https://www.toolbuddy.io/spine-viewer) |
| Texture Packer | Create sprite atlases from nested image folders inside VS Code. | [Marketplace](https://marketplace.visualstudio.com/items?itemName=toolbuddy.toolbuddy-texture-packer) | coming soon | [toolbuddy.io/texturepacker](https://www.toolbuddy.io/texturepacker) |

Spine Animation Player bundles the Spine Player runtime; each user needs their own Spine Editor license (see the extension README).

## npm packages

| Package | What it does | npm | Source |
| --- | --- | --- | --- |
| `@toolbuddyio/spine-bundle` | Inspect and validate Spine export folders (skeleton, atlas, textures) from Node or CLI. | [npm](https://www.npmjs.com/package/@toolbuddyio/spine-bundle) | [packages/spine-bundle](packages/spine-bundle) |
| `@toolbuddyio/atlas` | Pack sprite folders into atlases (Cocos2d plist, Cocos2d-JS JSON, TexturePacker JSON, libGDX and more), read, write and convert atlases, and unpack sprite sheets into frames, in Node or CLI. | [npm](https://www.npmjs.com/package/@toolbuddyio/atlas) | [packages/atlas](packages/atlas) |

## Repository layout

- `extensions/spine-viewer/` - Spine Animation Player VS Code extension
- `extensions/texture-packer/` - Texture Packer VS Code extension
- `packages/` - Shared npm packages

## Development

Install workspace dependencies from the repository root:

```sh
npm install
```

Run tests across all workspaces:

```sh
npm test
```

Package an extension from inside its directory:

```sh
cd extensions/spine-viewer
npx @vscode/vsce package
```

## Contributing

Issues and pull requests are welcome at [GitHub Issues](https://github.com/toolbuddy-io/code-extension/issues).

## License

ToolBuddy code is MIT licensed. Third-party components keep their own licences; see THIRD_PARTY_NOTICES.md.

- [Repository MIT License](LICENSE)
- [Spine Animation Player Third-Party Notices](extensions/spine-viewer/THIRD_PARTY_NOTICES.md)
- [Texture Packer Third-Party Notices](extensions/texture-packer/THIRD_PARTY_NOTICES.md)
