"use strict";

const vscode = require("vscode");
const { COMMANDS } = require("./constants");
const { unpackSpriteSheet } = require("./unpack-command");
const { openTexturePacker } = require("./viewer");

function registerSafeCommand(context, commandId, handler) {
  const disposable = vscode.commands.registerCommand(commandId, async (resourceUri) => {
    try {
      await handler(resourceUri);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Texture Packer: ${message}`);
    }
  });
  context.subscriptions.push(disposable);
}

function activate(context) {
  registerSafeCommand(context, COMMANDS.OPEN_FOLDER, (resourceUri) =>
    openTexturePacker(context, resourceUri),
  );
  registerSafeCommand(context, COMMANDS.UNPACK_SPRITE_SHEET, (resourceUri) =>
    unpackSpriteSheet(resourceUri),
  );
}

function deactivate() {}

module.exports = {
  activate,
  deactivate,
};
