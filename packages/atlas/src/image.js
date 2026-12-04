"use strict";

const { PNG } = require("pngjs");
const jpeg = require("jpeg-js");
const { createCodedError } = require("./model");

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) {
    return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  }
  return null;
}

function isPng(buf) {
  if (buf.length < PNG_MAGIC.length) return false;
  for (let i = 0; i < PNG_MAGIC.length; i++) {
    if (buf[i] !== PNG_MAGIC[i]) return false;
  }
  return true;
}

function isJpeg(buf) {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

/**
 * Decode a PNG or JPEG image buffer (detected via magic bytes) into raw RGBA pixels.
 * @param {Buffer | Uint8Array} imageBuffer
 * @returns {{ width: number, height: number, data: Uint8Array }}
 */
function decodeImage(imageBuffer) {
  const buf = toBuffer(imageBuffer);
  if (!buf || buf.length === 0) {
    throw createCodedError("Unsupported image format: expected non-empty PNG or JPEG buffer", "UNSUPPORTED_IMAGE");
  }

  if (isPng(buf)) {
    const decoded = PNG.sync.read(buf);
    return {
      width: decoded.width,
      height: decoded.height,
      data: decoded.data
    };
  }

  if (isJpeg(buf)) {
    const decoded = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
    return {
      width: decoded.width,
      height: decoded.height,
      data: decoded.data
    };
  }

  throw createCodedError("Unsupported image format: expected PNG or JPEG", "UNSUPPORTED_IMAGE");
}

/**
 * Encode raw RGBA pixels into a PNG Buffer.
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array | Buffer} rgba
 * @returns {Buffer}
 */
function encodePng(width, height, rgba) {
  const png = new PNG({ width, height });
  const src = Buffer.isBuffer(rgba)
    ? rgba
    : Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  src.copy(png.data, 0, 0, width * height * 4);
  return PNG.sync.write(png);
}

module.exports = {
  decodeImage,
  encodePng
};
