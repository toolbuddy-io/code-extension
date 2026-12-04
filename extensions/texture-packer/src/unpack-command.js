"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const vscode = require("vscode");
const {
  classifyUnpackInput,
  executeAtlasUnpack,
  findSiblingAtlas,
  getDefaultOutputDir,
  parseGridInput,
  prepareAtlasUnpack,
  unpackFromImage,
  validateGridInput,
} = require("./unpack-helper");

const QUICK_PICK_ALPHA = {
  label: "Auto-detect sprites (transparent background)",
  mode: "alpha",
};

const QUICK_PICK_GRID = {
  label: "Grid…",
  description: "Slice into uniform columns x rows",
  mode: "grid",
};

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function resolveTargetFileUri(resourceUri) {
  if (resourceUri) {
    return resourceUri;
  }

  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    canSelectFiles: true,
    canSelectFolders: false,
    openLabel: "Select Sprite Sheet or Atlas",
    filters: {
      "Sprite Sheets & Atlases": ["png", "jpg", "jpeg", "atlas", "json", "xml", "plist"],
      "Sprite Sheet Images": ["png", "jpg", "jpeg"],
      "Atlas Data Files": ["atlas", "json", "xml", "plist"],
    },
  });

  if (!picked?.length) {
    return null;
  }

  return picked[0];
}

async function resolveOutputDirectory(defaultOutputDir) {
  if (!(await pathExists(defaultOutputDir))) {
    return defaultOutputDir;
  }

  const folderName = path.basename(defaultOutputDir);
  const decision = await vscode.window.showWarningMessage(
    `Output folder "${folderName}" already exists.`,
    { modal: true },
    "Overwrite",
    "Choose another folder",
  );

  if (decision === "Overwrite") {
    return defaultOutputDir;
  }

  if (decision === "Choose another folder") {
    const picked = await vscode.window.showOpenDialog({
      canSelectMany: false,
      canSelectFiles: false,
      canSelectFolders: true,
      defaultUri: vscode.Uri.file(path.dirname(defaultOutputDir)),
      openLabel: "Select Output Folder",
    });
    if (!picked?.length) {
      return null;
    }
    return picked[0].fsPath;
  }

  return null;
}

async function promptImageUnpackMode() {
  const picked = await vscode.window.showQuickPick(
    [QUICK_PICK_ALPHA, QUICK_PICK_GRID],
    {
      title: "Unpack Sprite Sheet",
      placeHolder: "No sibling atlas found. Choose how to detect frames:",
      ignoreFocusOut: true,
    },
  );

  if (!picked) {
    return null;
  }

  if (picked.mode === "grid") {
    const rawGrid = await vscode.window.showInputBox({
      title: "Grid Dimensions",
      prompt: 'Enter grid size as "columns x rows" (e.g. 4x3)',
      placeHolder: "4x3",
      ignoreFocusOut: true,
      validateInput: validateGridInput,
    });
    if (rawGrid === undefined) {
      return null;
    }
    const { columns, rows } = parseGridInput(rawGrid);
    return { mode: "grid", columns, rows };
  }

  return { mode: "alpha" };
}

async function unpackSpriteSheet(resourceUri) {
  const targetUri = await resolveTargetFileUri(resourceUri);
  if (!targetUri) {
    return;
  }

  const stat = await vscode.workspace.fs.stat(targetUri);
  if ((stat.type & vscode.FileType.Directory) !== 0) {
    throw new Error("Selected resource is a folder. Select a sprite sheet image or atlas file.");
  }

  const filePath = targetUri.fsPath;
  const inputKind = classifyUnpackInput(filePath);
  if (!inputKind) {
    throw new Error(
      `Unsupported file "${path.basename(filePath)}". Use a .png, .jpg, .jpeg image or a .atlas, .json, .xml, .plist atlas file.`,
    );
  }

  let runTask;
  let defaultOutputDir;

  if (inputKind === "atlas") {
    const prepared = await prepareAtlasUnpack(filePath);
    defaultOutputDir = prepared.defaultOutputDir;
    runTask = (outputDir, onProgress) => executeAtlasUnpack(prepared, outputDir, onProgress);
  } else {
    const siblingAtlas = await findSiblingAtlas(filePath);
    let imageOptions;
    if (siblingAtlas) {
      imageOptions = { imagePath: filePath, mode: "atlas", atlasPath: siblingAtlas };
    } else {
      const modeChoice = await promptImageUnpackMode();
      if (!modeChoice) {
        return;
      }
      imageOptions = { imagePath: filePath, ...modeChoice };
    }
    defaultOutputDir = getDefaultOutputDir(filePath);
    runTask = (outputDir, onProgress) =>
      unpackFromImage({ ...imageOptions, outputDir, onProgress });
  }

  const outputDir = await resolveOutputDirectory(defaultOutputDir);
  if (!outputDir) {
    return;
  }

  const result = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "Unpacking Sprite Sheet",
      cancellable: false,
    },
    async (progress) => {
      progress.report({ message: "Reading sprite sheet..." });
      let lastPercent = 0;
      const onProgress = ({ written, total, fileName }) => {
        const nextPercent = total > 0 ? Math.floor((written / total) * 100) : 100;
        const increment = Math.max(0, nextPercent - lastPercent);
        lastPercent = nextPercent;
        progress.report({
          increment,
          message: `${written}/${total} frames (${fileName})`,
        });
      };

      return runTask(outputDir, onProgress);
    },
  );

  const count = result.frameCount;
  const action = await vscode.window.showInformationMessage(
    `Unpacked ${count} ${count === 1 ? "frame" : "frames"}`,
    "Open Folder",
  );
  if (action === "Open Folder") {
    await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(result.outputDir));
  }
}

module.exports = {
  unpackSpriteSheet,
};
