const { createHmac, timingSafeEqual } = require("node:crypto");

// RFC 6238 one-time codes (SHA-1, 6 digits, 30 seconds), as authenticator apps expect.
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const stepMs = 30_000;

function encodeSecret(bytes) {
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  return bits.match(/.{1,5}/g).map((chunk) => alphabet[parseInt(chunk.padEnd(5, "0"), 2)]).join("");
}

function decodeSecret(text) {
  const clean = String(text || "").replace(/[\s=-]/g, "").toUpperCase();
  if (!/^[A-Z2-7]+$/.test(clean)) return null;
  const bits = [...clean].map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const bytes = Buffer.from((bits.match(/.{8}/g) || []).map((byte) => parseInt(byte, 2)));
  return bytes.length >= 20 && bytes.length <= 64 ? bytes : null;
}

function codeAt(key, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

// Accepts the current step and one either side for clock drift. Returns the matching step, or null.
function matchStep(key, code, at) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const current = Math.floor(at / stepMs);
  let matched = null;
  for (const step of [current - 1, current, current + 1]) {
    if (timingSafeEqual(Buffer.from(codeAt(key, step)), Buffer.from(code))) matched = step;
  }
  return matched;
}

module.exports = { codeAt, decodeSecret, encodeSecret, matchStep, stepMs };
