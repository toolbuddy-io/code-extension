"use strict";

const { createCodedError } = require("./model");

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'"
};

/**
 * Decode standard XML named and numeric character entities in a single pass.
 * @param {string} str
 * @returns {string}
 */
function decodeXmlEntities(str) {
  if (!str.includes("&")) return str;
  return str.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (match, body) => {
    if (body[0] === "#") {
      const codePoint =
        body[1] === "x"
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      if (!Number.isFinite(codePoint) || codePoint < 0 || codePoint > 0x10ffff) {
        return match;
      }
      return String.fromCodePoint(codePoint);
    }
    return NAMED_ENTITIES[body];
  });
}

function isWhitespace(ch) {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function isNameChar(ch) {
  return ch !== "" && !isWhitespace(ch) && ch !== ">" && ch !== "/" && ch !== "=" && ch !== "<";
}

/**
 * Parse a lightweight XML document into a tree of `{ tag, attrs, children, text }` nodes.
 * Supports declarations, DOCTYPE, comments, CDATA, single/double quotes, self-closing tags,
 * and standard XML entities.
 *
 * @param {string} rawText
 * @returns {{ tag: string, attrs: Record<string, string>, children: object[], text: string }}
 */
function parseXml(rawText) {
  if (typeof rawText !== "string") {
    throw createCodedError("XML atlas input must be a string", "INVALID_ATLAS");
  }

  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const len = text.length;
  let pos = 0;
  let root = null;
  const stack = [];

  const skipWhitespace = () => {
    while (pos < len && isWhitespace(text[pos])) {
      pos++;
    }
  };

  const skipDoctype = () => {
    // Advance past "<!DOCTYPE"
    pos += 2;
    let quote = "";
    let bracketDepth = 0;
    while (pos < len) {
      const ch = text[pos++];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === "[") {
        bracketDepth++;
      } else if (ch === "]") {
        if (bracketDepth > 0) bracketDepth--;
      } else if (ch === ">" && bracketDepth === 0) {
        return;
      }
    }
    throw createCodedError("Unclosed XML <!DOCTYPE> declaration", "INVALID_ATLAS");
  };

  while (pos < len) {
    if (text[pos] !== "<") {
      const nextTag = text.indexOf("<", pos);
      const end = nextTag === -1 ? len : nextTag;
      const chunk = text.slice(pos, end);
      pos = end;

      if (stack.length > 0) {
        stack[stack.length - 1].text += decodeXmlEntities(chunk);
      } else if (chunk.trim() !== "") {
        throw createCodedError("Unexpected text outside root XML element", "INVALID_ATLAS");
      }
      continue;
    }

    if (text.startsWith("<!--", pos)) {
      const end = text.indexOf("-->", pos + 4);
      if (end === -1) {
        throw createCodedError("Unclosed XML comment", "INVALID_ATLAS");
      }
      pos = end + 3;
      continue;
    }

    if (text.startsWith("<?", pos)) {
      const end = text.indexOf("?>", pos + 2);
      if (end === -1) {
        throw createCodedError("Unclosed XML processing instruction", "INVALID_ATLAS");
      }
      pos = end + 2;
      continue;
    }

    if (text.startsWith("<![CDATA[", pos)) {
      const end = text.indexOf("]]>", pos + 9);
      if (end === -1) {
        throw createCodedError("Unclosed XML CDATA section", "INVALID_ATLAS");
      }
      if (stack.length > 0) {
        stack[stack.length - 1].text += text.slice(pos + 9, end);
      }
      pos = end + 3;
      continue;
    }

    if (text.startsWith("<!", pos)) {
      skipDoctype();
      continue;
    }

    if (text.startsWith("</", pos)) {
      pos += 2;
      const nameStart = pos;
      while (pos < len && isNameChar(text[pos])) {
        pos++;
      }
      const closeTag = text.slice(nameStart, pos);
      skipWhitespace();
      if (!closeTag || text[pos] !== ">") {
        throw createCodedError(`Malformed closing XML tag </${closeTag}>`, "INVALID_ATLAS");
      }
      pos++;

      const openNode = stack.pop();
      if (!openNode || openNode.tag !== closeTag) {
        throw createCodedError(
          `Mismatched XML closing tag </${closeTag}>${openNode ? ` (expected </${openNode.tag}>)` : ""}`,
          "INVALID_ATLAS"
        );
      }
      continue;
    }

    // Opening tag
    pos++;
    const tagStart = pos;
    while (pos < len && isNameChar(text[pos])) {
      pos++;
    }
    const tag = text.slice(tagStart, pos);
    if (!tag) {
      throw createCodedError("Malformed XML opening tag", "INVALID_ATLAS");
    }

    const attrs = {};
    let selfClosing = false;

    while (true) {
      skipWhitespace();
      if (pos >= len) {
        throw createCodedError(`Unclosed XML tag <${tag}>`, "INVALID_ATLAS");
      }
      if (text.startsWith("/>", pos)) {
        selfClosing = true;
        pos += 2;
        break;
      }
      if (text[pos] === ">") {
        pos++;
        break;
      }

      const attrStart = pos;
      while (pos < len && isNameChar(text[pos])) {
        pos++;
      }
      const attrName = text.slice(attrStart, pos);
      if (!attrName) {
        throw createCodedError(`Malformed attribute in XML tag <${tag}>`, "INVALID_ATLAS");
      }

      skipWhitespace();
      if (text[pos] !== "=") {
        throw createCodedError(`Expected '=' after attribute "${attrName}" in <${tag}>`, "INVALID_ATLAS");
      }
      pos++;
      skipWhitespace();

      const quote = text[pos];
      if (quote !== '"' && quote !== "'") {
        throw createCodedError(`Expected quoted value for attribute "${attrName}" in <${tag}>`, "INVALID_ATLAS");
      }
      pos++;

      const valStart = pos;
      const valEnd = text.indexOf(quote, pos);
      if (valEnd === -1) {
        throw createCodedError(`Unclosed quote for attribute "${attrName}" in <${tag}>`, "INVALID_ATLAS");
      }
      attrs[attrName] = decodeXmlEntities(text.slice(valStart, valEnd));
      pos = valEnd + 1;

      if (pos < len && !isWhitespace(text[pos]) && text[pos] !== ">" && !text.startsWith("/>", pos)) {
        throw createCodedError(`Expected whitespace after attribute "${attrName}" in <${tag}>`, "INVALID_ATLAS");
      }
    }

    const node = { tag, attrs, children: [], text: "" };
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else if (root) {
      throw createCodedError("Multiple root elements in XML document", "INVALID_ATLAS");
    } else {
      root = node;
    }

    if (!selfClosing) {
      stack.push(node);
    }
  }

  if (stack.length > 0) {
    throw createCodedError(`Unclosed XML tag <${stack[stack.length - 1].tag}>`, "INVALID_ATLAS");
  }
  if (!root) {
    throw createCodedError("Empty XML document", "INVALID_ATLAS");
  }

  return root;
}

module.exports = {
  decodeXmlEntities,
  parseXml
};
