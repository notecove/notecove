
// Crypto polyfill for JavaScriptCore (required by lib0/Yjs)
if (typeof crypto === 'undefined') {
  globalThis.crypto = {
    getRandomValues: function(array) {
      for (var i = 0; i < array.length; i++) {
        array[i] = Math.floor(Math.random() * 256);
      }
      return array;
    },
    randomUUID: function() {
      // Generate a v4 UUID using getRandomValues
      var bytes = new Uint8Array(16);
      this.getRandomValues(bytes);
      // Set version (4) and variant (10xx) bits
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      // Convert to hex string with dashes
      var hex = '';
      for (var i = 0; i < 16; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
      }
      return hex.slice(0,8) + '-' + hex.slice(8,12) + '-' + hex.slice(12,16) + '-' + hex.slice(16,20) + '-' + hex.slice(20);
    }
  };
} else if (typeof crypto.randomUUID === 'undefined') {
  // crypto exists but randomUUID doesn't
  crypto.randomUUID = function() {
    var bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    var hex = '';
    for (var i = 0; i < 16; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex.slice(0,8) + '-' + hex.slice(8,12) + '-' + hex.slice(12,16) + '-' + hex.slice(16,20) + '-' + hex.slice(20);
  };
}
// TextEncoder/TextDecoder polyfill for JavaScriptCore
if (typeof TextEncoder === 'undefined') {
  globalThis.TextEncoder = function() {};
  TextEncoder.prototype.encode = function(str) {
    var bytes = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) {
        bytes.push(c);
      } else if (c < 0x800) {
        bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c < 0xd800 || c >= 0xe000) {
        bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      } else {
        i++;
        c = 0x10000 + (((c & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff));
        bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return new Uint8Array(bytes);
  };
}
if (typeof TextDecoder === 'undefined') {
  globalThis.TextDecoder = function() {};
  TextDecoder.prototype.decode = function(bytes) {
    var str = '';
    var i = 0;
    while (i < bytes.length) {
      var c = bytes[i++];
      if (c < 0x80) {
        str += String.fromCharCode(c);
      } else if (c < 0xe0) {
        str += String.fromCharCode(((c & 0x1f) << 6) | (bytes[i++] & 0x3f));
      } else if (c < 0xf0) {
        str += String.fromCharCode(((c & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
      } else {
        var cp = ((c & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
        cp -= 0x10000;
        str += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      }
    }
    return str;
  };
}
// Base64 polyfill for JavaScriptCore
if (typeof atob === 'undefined') {
  globalThis.atob = function(str) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
    let output = '';
    str = String(str).replace(/=+$/, '');
    for (let bc = 0, bs, buffer, idx = 0; buffer = str.charAt(idx++);
      ~buffer && (bs = bc % 4 ? bs * 64 + buffer : buffer, bc++ % 4)
        ? output += String.fromCharCode(255 & bs >> (-2 * bc & 6))
        : 0) {
      buffer = chars.indexOf(buffer);
    }
    return output;
  };
}
if (typeof btoa === 'undefined') {
  globalThis.btoa = function(str) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
    let output = '';
    for (let block, charCode, idx = 0, map = chars;
      str.charAt(idx | 0) || (map = '=', idx % 1);
      output += map.charAt(63 & block >> 8 - idx % 1 * 8)) {
      charCode = str.charCodeAt(idx += 3/4);
      block = block << 8 | charCode;
    }
    return output;
  };
}
// Minimal console polyfill for JavaScriptCore
if (typeof console === 'undefined') {
  globalThis.console = {
    log: function() {},
    warn: function() {},
    error: function() {},
    info: function() {},
    debug: function() {}
  };
}

"use strict";
var __iosBridgeModule = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __export = (target, all2) => {
    for (var name in all2)
      __defProp(target, name, { get: all2[name], enumerable: true });
  };
  var __copyProps = (to, from2, except, desc) => {
    if (from2 && typeof from2 === "object" || typeof from2 === "function") {
      for (let key of __getOwnPropNames(from2))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from2[key], enumerable: !(desc = __getOwnPropDesc(from2, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // src/ios-bridge/index.ts
  var index_exports = {};
  __export(index_exports, {
    default: () => index_default
  });

  // src/storage/log-file-order.ts
  function parseLogFileTimestamp(filename) {
    const match2 = filename.match(/[._](\d+)\.crdtlog(?:\.zst)?$/);
    const digits = match2?.[1];
    return digits === void 0 ? null : parseInt(digits, 10);
  }
  function isLogFileCoveredByClock(filename, clockFile) {
    const fileTimestamp = parseLogFileTimestamp(filename);
    const clockTimestamp = parseLogFileTimestamp(clockFile);
    if (fileTimestamp === null || clockTimestamp === null) return false;
    if (fileTimestamp !== clockTimestamp) return fileTimestamp < clockTimestamp;
    return filename <= clockFile;
  }

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/map.js
  var create = () => /* @__PURE__ */ new Map();
  var copy = (m) => {
    const r = create();
    m.forEach((v, k) => {
      r.set(k, v);
    });
    return r;
  };
  var setIfUndefined = (map2, key, createT) => {
    let set = map2.get(key);
    if (set === void 0) {
      map2.set(key, set = createT());
    }
    return set;
  };
  var map = (m, f) => {
    const res = [];
    for (const [key, value] of m) {
      res.push(f(value, key));
    }
    return res;
  };
  var any = (m, f) => {
    for (const [key, value] of m) {
      if (f(value, key)) {
        return true;
      }
    }
    return false;
  };

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/set.js
  var create2 = () => /* @__PURE__ */ new Set();

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/array.js
  var last = (arr) => arr[arr.length - 1];
  var appendTo = (dest, src) => {
    for (let i = 0; i < src.length; i++) {
      dest.push(src[i]);
    }
  };
  var from = Array.from;
  var every = (arr, f) => {
    for (let i = 0; i < arr.length; i++) {
      if (!f(arr[i], i, arr)) {
        return false;
      }
    }
    return true;
  };
  var some = (arr, f) => {
    for (let i = 0; i < arr.length; i++) {
      if (f(arr[i], i, arr)) {
        return true;
      }
    }
    return false;
  };
  var unfold = (len, f) => {
    const array = new Array(len);
    for (let i = 0; i < len; i++) {
      array[i] = f(i, array);
    }
    return array;
  };
  var isArray = Array.isArray;

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/observable.js
  var ObservableV2 = class {
    constructor() {
      this._observers = create();
    }
    /**
     * @template {keyof EVENTS & string} NAME
     * @param {NAME} name
     * @param {EVENTS[NAME]} f
     */
    on(name, f) {
      setIfUndefined(
        this._observers,
        /** @type {string} */
        name,
        create2
      ).add(f);
      return f;
    }
    /**
     * @template {keyof EVENTS & string} NAME
     * @param {NAME} name
     * @param {EVENTS[NAME]} f
     */
    once(name, f) {
      const _f = (...args2) => {
        this.off(
          name,
          /** @type {any} */
          _f
        );
        f(...args2);
      };
      this.on(
        name,
        /** @type {any} */
        _f
      );
    }
    /**
     * @template {keyof EVENTS & string} NAME
     * @param {NAME} name
     * @param {EVENTS[NAME]} f
     */
    off(name, f) {
      const observers = this._observers.get(name);
      if (observers !== void 0) {
        observers.delete(f);
        if (observers.size === 0) {
          this._observers.delete(name);
        }
      }
    }
    /**
     * Emit a named event. All registered event listeners that listen to the
     * specified name will receive the event.
     *
     * @todo This should catch exceptions
     *
     * @template {keyof EVENTS & string} NAME
     * @param {NAME} name The event name.
     * @param {Parameters<EVENTS[NAME]>} args The arguments that are applied to the event listener.
     */
    emit(name, args2) {
      return from((this._observers.get(name) || create()).values()).forEach((f) => f(...args2));
    }
    destroy() {
      this._observers = create();
    }
  };

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/math.js
  var floor = Math.floor;
  var abs = Math.abs;
  var min = (a, b) => a < b ? a : b;
  var max = (a, b) => a > b ? a : b;
  var isNaN2 = Number.isNaN;
  var isNegativeZero = (n) => n !== 0 ? n < 0 : 1 / n < 0;

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/binary.js
  var BIT1 = 1;
  var BIT2 = 2;
  var BIT3 = 4;
  var BIT4 = 8;
  var BIT6 = 32;
  var BIT7 = 64;
  var BIT8 = 128;
  var BIT18 = 1 << 17;
  var BIT19 = 1 << 18;
  var BIT20 = 1 << 19;
  var BIT21 = 1 << 20;
  var BIT22 = 1 << 21;
  var BIT23 = 1 << 22;
  var BIT24 = 1 << 23;
  var BIT25 = 1 << 24;
  var BIT26 = 1 << 25;
  var BIT27 = 1 << 26;
  var BIT28 = 1 << 27;
  var BIT29 = 1 << 28;
  var BIT30 = 1 << 29;
  var BIT31 = 1 << 30;
  var BIT32 = 1 << 31;
  var BITS5 = 31;
  var BITS6 = 63;
  var BITS7 = 127;
  var BITS17 = BIT18 - 1;
  var BITS18 = BIT19 - 1;
  var BITS19 = BIT20 - 1;
  var BITS20 = BIT21 - 1;
  var BITS21 = BIT22 - 1;
  var BITS22 = BIT23 - 1;
  var BITS23 = BIT24 - 1;
  var BITS24 = BIT25 - 1;
  var BITS25 = BIT26 - 1;
  var BITS26 = BIT27 - 1;
  var BITS27 = BIT28 - 1;
  var BITS28 = BIT29 - 1;
  var BITS29 = BIT30 - 1;
  var BITS30 = BIT31 - 1;
  var BITS31 = 2147483647;

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/number.js
  var MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;
  var MIN_SAFE_INTEGER = Number.MIN_SAFE_INTEGER;
  var LOWEST_INT32 = 1 << 31;
  var isInteger = Number.isInteger || ((num) => typeof num === "number" && isFinite(num) && floor(num) === num);
  var isNaN3 = Number.isNaN;
  var parseInt2 = Number.parseInt;

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/string.js
  var fromCharCode = String.fromCharCode;
  var fromCodePoint = String.fromCodePoint;
  var MAX_UTF16_CHARACTER = fromCharCode(65535);
  var toLowerCase = (s) => s.toLowerCase();
  var trimLeftRegex = /^\s*/g;
  var trimLeft = (s) => s.replace(trimLeftRegex, "");
  var fromCamelCaseRegex = /([A-Z])/g;
  var fromCamelCase = (s, separator) => trimLeft(s.replace(fromCamelCaseRegex, (match2) => `${separator}${toLowerCase(match2)}`));
  var _encodeUtf8Polyfill = (str) => {
    const encodedString = unescape(encodeURIComponent(str));
    const len = encodedString.length;
    const buf = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      buf[i] = /** @type {number} */
      encodedString.codePointAt(i);
    }
    return buf;
  };
  var utf8TextEncoder = (
    /** @type {TextEncoder} */
    typeof TextEncoder !== "undefined" ? new TextEncoder() : null
  );
  var _encodeUtf8Native = (str) => utf8TextEncoder.encode(str);
  var encodeUtf8 = utf8TextEncoder ? _encodeUtf8Native : _encodeUtf8Polyfill;
  var utf8TextDecoder = typeof TextDecoder === "undefined" ? null : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  if (utf8TextDecoder && utf8TextDecoder.decode(new Uint8Array()).length === 1) {
    utf8TextDecoder = null;
  }
  var repeat = (source, n) => unfold(n, () => source).join("");

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/encoding.js
  var Encoder = class {
    constructor() {
      this.cpos = 0;
      this.cbuf = new Uint8Array(100);
      this.bufs = [];
    }
  };
  var createEncoder = () => new Encoder();
  var length = (encoder) => {
    let len = encoder.cpos;
    for (let i = 0; i < encoder.bufs.length; i++) {
      len += encoder.bufs[i].length;
    }
    return len;
  };
  var toUint8Array = (encoder) => {
    const uint8arr = new Uint8Array(length(encoder));
    let curPos = 0;
    for (let i = 0; i < encoder.bufs.length; i++) {
      const d = encoder.bufs[i];
      uint8arr.set(d, curPos);
      curPos += d.length;
    }
    uint8arr.set(new Uint8Array(encoder.cbuf.buffer, 0, encoder.cpos), curPos);
    return uint8arr;
  };
  var verifyLen = (encoder, len) => {
    const bufferLen = encoder.cbuf.length;
    if (bufferLen - encoder.cpos < len) {
      encoder.bufs.push(new Uint8Array(encoder.cbuf.buffer, 0, encoder.cpos));
      encoder.cbuf = new Uint8Array(max(bufferLen, len) * 2);
      encoder.cpos = 0;
    }
  };
  var write = (encoder, num) => {
    const bufferLen = encoder.cbuf.length;
    if (encoder.cpos === bufferLen) {
      encoder.bufs.push(encoder.cbuf);
      encoder.cbuf = new Uint8Array(bufferLen * 2);
      encoder.cpos = 0;
    }
    encoder.cbuf[encoder.cpos++] = num;
  };
  var writeUint8 = write;
  var writeVarUint = (encoder, num) => {
    while (num > BITS7) {
      write(encoder, BIT8 | BITS7 & num);
      num = floor(num / 128);
    }
    write(encoder, BITS7 & num);
  };
  var writeVarInt = (encoder, num) => {
    const isNegative = isNegativeZero(num);
    if (isNegative) {
      num = -num;
    }
    write(encoder, (num > BITS6 ? BIT8 : 0) | (isNegative ? BIT7 : 0) | BITS6 & num);
    num = floor(num / 64);
    while (num > 0) {
      write(encoder, (num > BITS7 ? BIT8 : 0) | BITS7 & num);
      num = floor(num / 128);
    }
  };
  var _strBuffer = new Uint8Array(3e4);
  var _maxStrBSize = _strBuffer.length / 3;
  var _writeVarStringNative = (encoder, str) => {
    if (str.length < _maxStrBSize) {
      const written = utf8TextEncoder.encodeInto(str, _strBuffer).written || 0;
      writeVarUint(encoder, written);
      for (let i = 0; i < written; i++) {
        write(encoder, _strBuffer[i]);
      }
    } else {
      writeVarUint8Array(encoder, encodeUtf8(str));
    }
  };
  var _writeVarStringPolyfill = (encoder, str) => {
    const encodedString = unescape(encodeURIComponent(str));
    const len = encodedString.length;
    writeVarUint(encoder, len);
    for (let i = 0; i < len; i++) {
      write(
        encoder,
        /** @type {number} */
        encodedString.codePointAt(i)
      );
    }
  };
  var writeVarString = utf8TextEncoder && /** @type {any} */
  utf8TextEncoder.encodeInto ? _writeVarStringNative : _writeVarStringPolyfill;
  var writeUint8Array = (encoder, uint8Array) => {
    const bufferLen = encoder.cbuf.length;
    const cpos = encoder.cpos;
    const leftCopyLen = min(bufferLen - cpos, uint8Array.length);
    const rightCopyLen = uint8Array.length - leftCopyLen;
    encoder.cbuf.set(uint8Array.subarray(0, leftCopyLen), cpos);
    encoder.cpos += leftCopyLen;
    if (rightCopyLen > 0) {
      encoder.bufs.push(encoder.cbuf);
      encoder.cbuf = new Uint8Array(max(bufferLen * 2, rightCopyLen));
      encoder.cbuf.set(uint8Array.subarray(leftCopyLen));
      encoder.cpos = rightCopyLen;
    }
  };
  var writeVarUint8Array = (encoder, uint8Array) => {
    writeVarUint(encoder, uint8Array.byteLength);
    writeUint8Array(encoder, uint8Array);
  };
  var writeOnDataView = (encoder, len) => {
    verifyLen(encoder, len);
    const dview = new DataView(encoder.cbuf.buffer, encoder.cpos, len);
    encoder.cpos += len;
    return dview;
  };
  var writeFloat32 = (encoder, num) => writeOnDataView(encoder, 4).setFloat32(0, num, false);
  var writeFloat64 = (encoder, num) => writeOnDataView(encoder, 8).setFloat64(0, num, false);
  var writeBigInt64 = (encoder, num) => (
    /** @type {any} */
    writeOnDataView(encoder, 8).setBigInt64(0, num, false)
  );
  var floatTestBed = new DataView(new ArrayBuffer(4));
  var isFloat32 = (num) => {
    floatTestBed.setFloat32(0, num);
    return floatTestBed.getFloat32(0) === num;
  };
  var writeAny = (encoder, data) => {
    switch (typeof data) {
      case "string":
        write(encoder, 119);
        writeVarString(encoder, data);
        break;
      case "number":
        if (isInteger(data) && abs(data) <= BITS31) {
          write(encoder, 125);
          writeVarInt(encoder, data);
        } else if (isFloat32(data)) {
          write(encoder, 124);
          writeFloat32(encoder, data);
        } else {
          write(encoder, 123);
          writeFloat64(encoder, data);
        }
        break;
      case "bigint":
        write(encoder, 122);
        writeBigInt64(encoder, data);
        break;
      case "object":
        if (data === null) {
          write(encoder, 126);
        } else if (isArray(data)) {
          write(encoder, 117);
          writeVarUint(encoder, data.length);
          for (let i = 0; i < data.length; i++) {
            writeAny(encoder, data[i]);
          }
        } else if (data instanceof Uint8Array) {
          write(encoder, 116);
          writeVarUint8Array(encoder, data);
        } else {
          write(encoder, 118);
          const keys2 = Object.keys(data);
          writeVarUint(encoder, keys2.length);
          for (let i = 0; i < keys2.length; i++) {
            const key = keys2[i];
            writeVarString(encoder, key);
            writeAny(encoder, data[key]);
          }
        }
        break;
      case "boolean":
        write(encoder, data ? 120 : 121);
        break;
      default:
        write(encoder, 127);
    }
  };
  var RleEncoder = class extends Encoder {
    /**
     * @param {function(Encoder, T):void} writer
     */
    constructor(writer) {
      super();
      this.w = writer;
      this.s = null;
      this.count = 0;
    }
    /**
     * @param {T} v
     */
    write(v) {
      if (this.s === v) {
        this.count++;
      } else {
        if (this.count > 0) {
          writeVarUint(this, this.count - 1);
        }
        this.count = 1;
        this.w(this, v);
        this.s = v;
      }
    }
  };
  var flushUintOptRleEncoder = (encoder) => {
    if (encoder.count > 0) {
      writeVarInt(encoder.encoder, encoder.count === 1 ? encoder.s : -encoder.s);
      if (encoder.count > 1) {
        writeVarUint(encoder.encoder, encoder.count - 2);
      }
    }
  };
  var UintOptRleEncoder = class {
    constructor() {
      this.encoder = new Encoder();
      this.s = 0;
      this.count = 0;
    }
    /**
     * @param {number} v
     */
    write(v) {
      if (this.s === v) {
        this.count++;
      } else {
        flushUintOptRleEncoder(this);
        this.count = 1;
        this.s = v;
      }
    }
    /**
     * Flush the encoded state and transform this to a Uint8Array.
     *
     * Note that this should only be called once.
     */
    toUint8Array() {
      flushUintOptRleEncoder(this);
      return toUint8Array(this.encoder);
    }
  };
  var flushIntDiffOptRleEncoder = (encoder) => {
    if (encoder.count > 0) {
      const encodedDiff = encoder.diff * 2 + (encoder.count === 1 ? 0 : 1);
      writeVarInt(encoder.encoder, encodedDiff);
      if (encoder.count > 1) {
        writeVarUint(encoder.encoder, encoder.count - 2);
      }
    }
  };
  var IntDiffOptRleEncoder = class {
    constructor() {
      this.encoder = new Encoder();
      this.s = 0;
      this.count = 0;
      this.diff = 0;
    }
    /**
     * @param {number} v
     */
    write(v) {
      if (this.diff === v - this.s) {
        this.s = v;
        this.count++;
      } else {
        flushIntDiffOptRleEncoder(this);
        this.count = 1;
        this.diff = v - this.s;
        this.s = v;
      }
    }
    /**
     * Flush the encoded state and transform this to a Uint8Array.
     *
     * Note that this should only be called once.
     */
    toUint8Array() {
      flushIntDiffOptRleEncoder(this);
      return toUint8Array(this.encoder);
    }
  };
  var StringEncoder = class {
    constructor() {
      this.sarr = [];
      this.s = "";
      this.lensE = new UintOptRleEncoder();
    }
    /**
     * @param {string} string
     */
    write(string) {
      this.s += string;
      if (this.s.length > 19) {
        this.sarr.push(this.s);
        this.s = "";
      }
      this.lensE.write(string.length);
    }
    toUint8Array() {
      const encoder = new Encoder();
      this.sarr.push(this.s);
      this.s = "";
      writeVarString(encoder, this.sarr.join(""));
      writeUint8Array(encoder, this.lensE.toUint8Array());
      return toUint8Array(encoder);
    }
  };

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/error.js
  var create3 = (s) => new Error(s);
  var methodUnimplemented = () => {
    throw create3("Method unimplemented");
  };
  var unexpectedCase = () => {
    throw create3("Unexpected case");
  };

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/decoding.js
  var errorUnexpectedEndOfArray = create3("Unexpected end of array");
  var errorIntegerOutOfRange = create3("Integer out of Range");
  var Decoder = class {
    /**
     * @param {Uint8Array<Buf>} uint8Array Binary data to decode
     */
    constructor(uint8Array) {
      this.arr = uint8Array;
      this.pos = 0;
    }
  };
  var createDecoder = (uint8Array) => new Decoder(uint8Array);
  var hasContent = (decoder) => decoder.pos !== decoder.arr.length;
  var readUint8Array = (decoder, len) => {
    const view = new Uint8Array(decoder.arr.buffer, decoder.pos + decoder.arr.byteOffset, len);
    decoder.pos += len;
    return view;
  };
  var readVarUint8Array = (decoder) => readUint8Array(decoder, readVarUint(decoder));
  var readUint8 = (decoder) => decoder.arr[decoder.pos++];
  var readVarUint = (decoder) => {
    let num = 0;
    let mult = 1;
    const len = decoder.arr.length;
    while (decoder.pos < len) {
      const r = decoder.arr[decoder.pos++];
      num = num + (r & BITS7) * mult;
      mult *= 128;
      if (r < BIT8) {
        return num;
      }
      if (num > MAX_SAFE_INTEGER) {
        throw errorIntegerOutOfRange;
      }
    }
    throw errorUnexpectedEndOfArray;
  };
  var readVarInt = (decoder) => {
    let r = decoder.arr[decoder.pos++];
    let num = r & BITS6;
    let mult = 64;
    const sign = (r & BIT7) > 0 ? -1 : 1;
    if ((r & BIT8) === 0) {
      return sign * num;
    }
    const len = decoder.arr.length;
    while (decoder.pos < len) {
      r = decoder.arr[decoder.pos++];
      num = num + (r & BITS7) * mult;
      mult *= 128;
      if (r < BIT8) {
        return sign * num;
      }
      if (num > MAX_SAFE_INTEGER) {
        throw errorIntegerOutOfRange;
      }
    }
    throw errorUnexpectedEndOfArray;
  };
  var _readVarStringPolyfill = (decoder) => {
    let remainingLen = readVarUint(decoder);
    if (remainingLen === 0) {
      return "";
    } else {
      let encodedString = String.fromCodePoint(readUint8(decoder));
      if (--remainingLen < 100) {
        while (remainingLen--) {
          encodedString += String.fromCodePoint(readUint8(decoder));
        }
      } else {
        while (remainingLen > 0) {
          const nextLen = remainingLen < 1e4 ? remainingLen : 1e4;
          const bytes = decoder.arr.subarray(decoder.pos, decoder.pos + nextLen);
          decoder.pos += nextLen;
          encodedString += String.fromCodePoint.apply(
            null,
            /** @type {any} */
            bytes
          );
          remainingLen -= nextLen;
        }
      }
      return decodeURIComponent(escape(encodedString));
    }
  };
  var _readVarStringNative = (decoder) => (
    /** @type any */
    utf8TextDecoder.decode(readVarUint8Array(decoder))
  );
  var readVarString = utf8TextDecoder ? _readVarStringNative : _readVarStringPolyfill;
  var readFromDataView = (decoder, len) => {
    const dv = new DataView(decoder.arr.buffer, decoder.arr.byteOffset + decoder.pos, len);
    decoder.pos += len;
    return dv;
  };
  var readFloat32 = (decoder) => readFromDataView(decoder, 4).getFloat32(0, false);
  var readFloat64 = (decoder) => readFromDataView(decoder, 8).getFloat64(0, false);
  var readBigInt64 = (decoder) => (
    /** @type {any} */
    readFromDataView(decoder, 8).getBigInt64(0, false)
  );
  var readAnyLookupTable = [
    (decoder) => void 0,
    // CASE 127: undefined
    (decoder) => null,
    // CASE 126: null
    readVarInt,
    // CASE 125: integer
    readFloat32,
    // CASE 124: float32
    readFloat64,
    // CASE 123: float64
    readBigInt64,
    // CASE 122: bigint
    (decoder) => false,
    // CASE 121: boolean (false)
    (decoder) => true,
    // CASE 120: boolean (true)
    readVarString,
    // CASE 119: string
    (decoder) => {
      const len = readVarUint(decoder);
      const obj = {};
      for (let i = 0; i < len; i++) {
        const key = readVarString(decoder);
        obj[key] = readAny(decoder);
      }
      return obj;
    },
    (decoder) => {
      const len = readVarUint(decoder);
      const arr = [];
      for (let i = 0; i < len; i++) {
        arr.push(readAny(decoder));
      }
      return arr;
    },
    readVarUint8Array
    // CASE 116: Uint8Array
  ];
  var readAny = (decoder) => readAnyLookupTable[127 - readUint8(decoder)](decoder);
  var RleDecoder = class extends Decoder {
    /**
     * @param {Uint8Array} uint8Array
     * @param {function(Decoder):T} reader
     */
    constructor(uint8Array, reader) {
      super(uint8Array);
      this.reader = reader;
      this.s = null;
      this.count = 0;
    }
    read() {
      if (this.count === 0) {
        this.s = this.reader(this);
        if (hasContent(this)) {
          this.count = readVarUint(this) + 1;
        } else {
          this.count = -1;
        }
      }
      this.count--;
      return (
        /** @type {T} */
        this.s
      );
    }
  };
  var UintOptRleDecoder = class extends Decoder {
    /**
     * @param {Uint8Array} uint8Array
     */
    constructor(uint8Array) {
      super(uint8Array);
      this.s = 0;
      this.count = 0;
    }
    read() {
      if (this.count === 0) {
        this.s = readVarInt(this);
        const isNegative = isNegativeZero(this.s);
        this.count = 1;
        if (isNegative) {
          this.s = -this.s;
          this.count = readVarUint(this) + 2;
        }
      }
      this.count--;
      return (
        /** @type {number} */
        this.s
      );
    }
  };
  var IntDiffOptRleDecoder = class extends Decoder {
    /**
     * @param {Uint8Array} uint8Array
     */
    constructor(uint8Array) {
      super(uint8Array);
      this.s = 0;
      this.count = 0;
      this.diff = 0;
    }
    /**
     * @return {number}
     */
    read() {
      if (this.count === 0) {
        const diff = readVarInt(this);
        const hasCount = diff & 1;
        this.diff = floor(diff / 2);
        this.count = 1;
        if (hasCount) {
          this.count = readVarUint(this) + 2;
        }
      }
      this.s += this.diff;
      this.count--;
      return this.s;
    }
  };
  var StringDecoder = class {
    /**
     * @param {Uint8Array} uint8Array
     */
    constructor(uint8Array) {
      this.decoder = new UintOptRleDecoder(uint8Array);
      this.str = readVarString(this.decoder);
      this.spos = 0;
    }
    /**
     * @return {string}
     */
    read() {
      const end = this.spos + this.decoder.read();
      const res = this.str.slice(this.spos, end);
      this.spos = end;
      return res;
    }
  };

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/webcrypto.js
  var subtle = crypto.subtle;
  var getRandomValues = crypto.getRandomValues.bind(crypto);

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/random.js
  var uint32 = () => getRandomValues(new Uint32Array(1))[0];
  var uuidv4Template = "10000000-1000-4000-8000" + -1e11;
  var uuidv4 = () => uuidv4Template.replace(
    /[018]/g,
    /** @param {number} c */
    (c) => (c ^ uint32() & 15 >> c / 4).toString(16)
  );

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/time.js
  var getUnixTime = Date.now;

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/promise.js
  var create4 = (f) => (
    /** @type {Promise<T>} */
    new Promise(f)
  );
  var all = Promise.all.bind(Promise);

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/conditions.js
  var undefinedToNull = (v) => v === void 0 ? null : v;

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/storage.js
  var VarStoragePolyfill = class {
    constructor() {
      this.map = /* @__PURE__ */ new Map();
    }
    /**
     * @param {string} key
     * @param {any} newValue
     */
    setItem(key, newValue) {
      this.map.set(key, newValue);
    }
    /**
     * @param {string} key
     */
    getItem(key) {
      return this.map.get(key);
    }
  };
  var _localStorage = new VarStoragePolyfill();
  var usePolyfill = true;
  try {
    if (typeof localStorage !== "undefined" && localStorage) {
      _localStorage = localStorage;
      usePolyfill = false;
    }
  } catch (e) {
  }
  var varStorage = _localStorage;

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/trait/equality.js
  var EqualityTraitSymbol = /* @__PURE__ */ Symbol("Equality");
  var equals = (a, b) => a === b || !!a?.[EqualityTraitSymbol]?.(b) || false;

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/object.js
  var isObject = (o) => typeof o === "object";
  var assign = Object.assign;
  var keys = Object.keys;
  var forEach = (obj, f) => {
    for (const key in obj) {
      f(obj[key], key);
    }
  };
  var size = (obj) => keys(obj).length;
  var isEmpty = (obj) => {
    for (const _k in obj) {
      return false;
    }
    return true;
  };
  var every2 = (obj, f) => {
    for (const key in obj) {
      if (!f(obj[key], key)) {
        return false;
      }
    }
    return true;
  };
  var hasProperty = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  var equalFlat = (a, b) => a === b || size(a) === size(b) && every2(a, (val, key) => (val !== void 0 || hasProperty(b, key)) && equals(b[key], val));
  var freeze = Object.freeze;
  var deepFreeze = (o) => {
    for (const key in o) {
      const c = o[key];
      if (typeof c === "object" || typeof c === "function") {
        deepFreeze(o[key]);
      }
    }
    return freeze(o);
  };

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/function.js
  var callAll = (fs, args2, i = 0) => {
    try {
      for (; i < fs.length; i++) {
        fs[i](...args2);
      }
    } finally {
      if (i < fs.length) {
        callAll(fs, args2, i + 1);
      }
    }
  };
  var id = (a) => a;
  var equalityDeep = (a, b) => {
    if (a === b) {
      return true;
    }
    if (a == null || b == null || a.constructor !== b.constructor && (a.constructor || Object) !== (b.constructor || Object)) {
      return false;
    }
    if (a[EqualityTraitSymbol] != null) {
      return a[EqualityTraitSymbol](b);
    }
    switch (a.constructor) {
      case ArrayBuffer:
        a = new Uint8Array(a);
        b = new Uint8Array(b);
      // eslint-disable-next-line no-fallthrough
      case Uint8Array: {
        if (a.byteLength !== b.byteLength) {
          return false;
        }
        for (let i = 0; i < a.length; i++) {
          if (a[i] !== b[i]) {
            return false;
          }
        }
        break;
      }
      case Set: {
        if (a.size !== b.size) {
          return false;
        }
        for (const value of a) {
          if (!b.has(value)) {
            return false;
          }
        }
        break;
      }
      case Map: {
        if (a.size !== b.size) {
          return false;
        }
        for (const key of a.keys()) {
          if (!b.has(key) || !equalityDeep(a.get(key), b.get(key))) {
            return false;
          }
        }
        break;
      }
      case void 0:
      case Object:
        if (size(a) !== size(b)) {
          return false;
        }
        for (const key in a) {
          if (!hasProperty(a, key) || !equalityDeep(a[key], b[key])) {
            return false;
          }
        }
        break;
      case Array:
        if (a.length !== b.length) {
          return false;
        }
        for (let i = 0; i < a.length; i++) {
          if (!equalityDeep(a[i], b[i])) {
            return false;
          }
        }
        break;
      default:
        return false;
    }
    return true;
  };
  var isOneOf = (value, options) => options.includes(value);

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/environment.js
  var isNode = typeof process !== "undefined" && process.release && /node|io\.js/.test(process.release.name) && Object.prototype.toString.call(typeof process !== "undefined" ? process : 0) === "[object process]";
  var isMac = typeof navigator !== "undefined" ? /Mac/.test(navigator.platform) : false;
  var params;
  var args = [];
  var computeParams = () => {
    if (params === void 0) {
      if (isNode) {
        params = create();
        const pargs = process.argv;
        let currParamName = null;
        for (let i = 0; i < pargs.length; i++) {
          const parg = pargs[i];
          if (parg[0] === "-") {
            if (currParamName !== null) {
              params.set(currParamName, "");
            }
            currParamName = parg;
          } else {
            if (currParamName !== null) {
              params.set(currParamName, parg);
              currParamName = null;
            } else {
              args.push(parg);
            }
          }
        }
        if (currParamName !== null) {
          params.set(currParamName, "");
        }
      } else if (typeof location === "object") {
        params = create();
        (location.search || "?").slice(1).split("&").forEach((kv) => {
          if (kv.length !== 0) {
            const [key, value] = kv.split("=");
            params.set(`--${fromCamelCase(key, "-")}`, value);
            params.set(`-${fromCamelCase(key, "-")}`, value);
          }
        });
      } else {
        params = create();
      }
    }
    return params;
  };
  var hasParam = (name) => computeParams().has(name);
  var getVariable = (name) => isNode ? undefinedToNull(process.env[name.toUpperCase().replaceAll("-", "_")]) : undefinedToNull(varStorage.getItem(name));
  var hasConf = (name) => hasParam("--" + name) || getVariable(name) !== null;
  var production = hasConf("production");
  var forceColor = isNode && isOneOf(process.env.FORCE_COLOR, ["true", "1", "2"]);
  var supportsColor = forceColor || !hasParam("--no-colors") && // @todo deprecate --no-colors
  !hasConf("no-color") && (!isNode || process.stdout.isTTY) && (!isNode || hasParam("--color") || getVariable("COLORTERM") !== null || (getVariable("TERM") || "").includes("color"));

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/buffer.js
  var createUint8ArrayFromLen = (len) => new Uint8Array(len);
  var copyUint8Array = (uint8Array) => {
    const newBuf = createUint8ArrayFromLen(uint8Array.byteLength);
    newBuf.set(uint8Array);
    return newBuf;
  };

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/pair.js
  var Pair = class {
    /**
     * @param {L} left
     * @param {R} right
     */
    constructor(left, right) {
      this.left = left;
      this.right = right;
    }
  };
  var create5 = (left, right) => new Pair(left, right);

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/prng.js
  var bool = (gen) => gen.next() >= 0.5;
  var int53 = (gen, min3, max3) => floor(gen.next() * (max3 + 1 - min3) + min3);
  var int32 = (gen, min3, max3) => floor(gen.next() * (max3 + 1 - min3) + min3);
  var int31 = (gen, min3, max3) => int32(gen, min3, max3);
  var letter = (gen) => fromCharCode(int31(gen, 97, 122));
  var word = (gen, minLen = 0, maxLen = 20) => {
    const len = int31(gen, minLen, maxLen);
    let str = "";
    for (let i = 0; i < len; i++) {
      str += letter(gen);
    }
    return str;
  };
  var oneOf = (gen, array) => array[int31(gen, 0, array.length - 1)];

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/schema.js
  var schemaSymbol = /* @__PURE__ */ Symbol("0schema");
  var ValidationError = class {
    constructor() {
      this._rerrs = [];
    }
    /**
     * @param {string?} path
     * @param {string} expected
     * @param {string} has
     * @param {string?} message
     */
    extend(path, expected, has, message = null) {
      this._rerrs.push({ path, expected, has, message });
    }
    toString() {
      const s = [];
      for (let i = this._rerrs.length - 1; i > 0; i--) {
        const r = this._rerrs[i];
        s.push(repeat(" ", (this._rerrs.length - i) * 2) + `${r.path != null ? `[${r.path}] ` : ""}${r.has} doesn't match ${r.expected}. ${r.message}`);
      }
      return s.join("\n");
    }
  };
  var shapeExtends = (a, b) => {
    if (a === b) return true;
    if (a == null || b == null || a.constructor !== b.constructor) return false;
    if (a[EqualityTraitSymbol]) return equals(a, b);
    if (isArray(a)) {
      return every(
        a,
        (aitem) => some(b, (bitem) => shapeExtends(aitem, bitem))
      );
    } else if (isObject(a)) {
      return every2(
        a,
        (aitem, akey) => shapeExtends(aitem, b[akey])
      );
    }
    return false;
  };
  var Schema = class {
    /**
     * @param {Schema<any>} other
     */
    extends(other) {
      let [a, b] = [
        /** @type {any} */
        this.shape,
        /** @type {any} */
        other.shape
      ];
      if (
        /** @type {typeof Schema<any>} */
        this.constructor._dilutes
      ) [b, a] = [a, b];
      return shapeExtends(a, b);
    }
    /**
     * Overwrite this when necessary. By default, we only check the `shape` property which every shape
     * should have.
     * @param {Schema<any>} other
     */
    equals(other) {
      return this.constructor === other.constructor && equalityDeep(this.shape, other.shape);
    }
    [schemaSymbol]() {
      return true;
    }
    /**
     * @param {object} other
     */
    [EqualityTraitSymbol](other) {
      return this.equals(
        /** @type {any} */
        other
      );
    }
    /**
     * Use `schema.validate(obj)` with a typed parameter that is already of typed to be an instance of
     * Schema. Validate will check the structure of the parameter and return true iff the instance
     * really is an instance of Schema.
     *
     * @param {T} o
     * @return {boolean}
     */
    validate(o) {
      return this.check(o);
    }
    /* c8 ignore start */
    /**
     * Similar to validate, but this method accepts untyped parameters.
     *
     * @param {any} _o
     * @param {ValidationError} [_err]
     * @return {_o is T}
     */
    check(_o, _err) {
      methodUnimplemented();
    }
    /* c8 ignore stop */
    /**
     * @type {Schema<T?>}
     */
    get nullable() {
      return $union(this, $null);
    }
    /**
     * @type {$Optional<Schema<T>>}
     */
    get optional() {
      return new $Optional(
        /** @type {Schema<T>} */
        this
      );
    }
    /**
     * Cast a variable to a specific type. Returns the casted value, or throws an exception otherwise.
     * Use this if you know that the type is of a specific type and you just want to convince the type
     * system.
     *
     * **Do not rely on these error messages!**
     * Performs an assertion check only if not in a production environment.
     *
     * @template OO
     * @param {OO} o
     * @return {Extract<OO, T> extends never ? T : (OO extends Array<never> ? T : Extract<OO,T>)}
     */
    cast(o) {
      assert(o, this);
      return (
        /** @type {any} */
        o
      );
    }
    /**
     * EXPECTO PATRONUM!! 🪄
     * This function protects against type errors. Though it may not work in the real world.
     *
     * "After all this time?"
     * "Always." - Snape, talking about type safety
     *
     * Ensures that a variable is a a specific type. Returns the value, or throws an exception if the assertion check failed.
     * Use this if you know that the type is of a specific type and you just want to convince the type
     * system.
     *
     * Can be useful when defining lambdas: `s.lambda(s.$number, s.$void).expect((n) => n + 1)`
     *
     * **Do not rely on these error messages!**
     * Performs an assertion check if not in a production environment.
     *
     * @param {T} o
     * @return {o extends T ? T : never}
     */
    expect(o) {
      assert(o, this);
      return o;
    }
  };
  // this.shape must not be defined on Schema. Otherwise typecheck on metatypes (e.g. $$object) won't work as expected anymore
  /**
   * If true, the more things are added to the shape the more objects this schema will accept (e.g.
   * union). By default, the more objects are added, the the fewer objects this schema will accept.
   * @protected
   */
  __publicField(Schema, "_dilutes", false);
  var $ConstructedBy = class extends Schema {
    /**
     * @param {C} c
     * @param {((o:Instance<C>)=>boolean)|null} check
     */
    constructor(c, check) {
      super();
      this.shape = c;
      this._c = check;
    }
    /**
     * @param {any} o
     * @param {ValidationError} [err]
     * @return {o is C extends ((...args:any[]) => infer T) ? T : (C extends (new (...args:any[]) => any) ? InstanceType<C> : never)} o
     */
    check(o, err2 = void 0) {
      const c = o?.constructor === this.shape && (this._c == null || this._c(o));
      !c && err2?.extend(null, this.shape.name, o?.constructor.name, o?.constructor !== this.shape ? "Constructor match failed" : "Check failed");
      return c;
    }
  };
  var $constructedBy = (c, check = null) => new $ConstructedBy(c, check);
  var $$constructedBy = $constructedBy($ConstructedBy);
  var $Custom = class extends Schema {
    /**
     * @param {(o:any) => boolean} check
     */
    constructor(check) {
      super();
      this.shape = check;
    }
    /**
     * @param {any} o
     * @param {ValidationError} err
     * @return {o is any}
     */
    check(o, err2) {
      const c = this.shape(o);
      !c && err2?.extend(null, "custom prop", o?.constructor.name, "failed to check custom prop");
      return c;
    }
  };
  var $custom = (check) => new $Custom(check);
  var $$custom = $constructedBy($Custom);
  var $Literal = class extends Schema {
    /**
     * @param {Array<T>} literals
     */
    constructor(literals) {
      super();
      this.shape = literals;
    }
    /**
     *
     * @param {any} o
     * @param {ValidationError} [err]
     * @return {o is T}
     */
    check(o, err2) {
      const c = this.shape.some((a) => a === o);
      !c && err2?.extend(null, this.shape.join(" | "), o.toString());
      return c;
    }
  };
  var $literal = (...literals) => new $Literal(literals);
  var $$literal = $constructedBy($Literal);
  var _regexEscape = (
    /** @type {any} */
    RegExp.escape || /** @type {(str:string) => string} */
    ((str) => str.replace(/[().|&,$^[\]]/g, (s) => "\\" + s))
  );
  var _schemaStringTemplateToRegex = (s) => {
    if ($string.check(s)) {
      return [_regexEscape(s)];
    }
    if ($$literal.check(s)) {
      return (
        /** @type {Array<string|number>} */
        s.shape.map((v) => v + "")
      );
    }
    if ($$number.check(s)) {
      return ["[+-]?\\d+.?\\d*"];
    }
    if ($$string.check(s)) {
      return [".*"];
    }
    if ($$union.check(s)) {
      return s.shape.map(_schemaStringTemplateToRegex).flat(1);
    }
    unexpectedCase();
  };
  var $StringTemplate = class extends Schema {
    /**
     * @param {T} shape
     */
    constructor(shape) {
      super();
      this.shape = shape;
      this._r = new RegExp("^" + shape.map(_schemaStringTemplateToRegex).map((opts) => `(${opts.join("|")})`).join("") + "$");
    }
    /**
     * @param {any} o
     * @param {ValidationError} [err]
     * @return {o is CastStringTemplateArgsToTemplate<T>}
     */
    check(o, err2) {
      const c = this._r.exec(o) != null;
      !c && err2?.extend(null, this._r.toString(), o.toString(), "String doesn't match string template.");
      return c;
    }
  };
  var $$stringTemplate = $constructedBy($StringTemplate);
  var isOptionalSymbol = /* @__PURE__ */ Symbol("optional");
  var $Optional = class extends Schema {
    /**
     * @param {S} shape
     */
    constructor(shape) {
      super();
      this.shape = shape;
    }
    /**
     * @param {any} o
     * @param {ValidationError} [err]
     * @return {o is (Unwrap<S>|undefined)}
     */
    check(o, err2) {
      const c = o === void 0 || this.shape.check(o);
      !c && err2?.extend(null, "undefined (optional)", "()");
      return c;
    }
    get [isOptionalSymbol]() {
      return true;
    }
  };
  var $$optional = $constructedBy($Optional);
  var $Never = class extends Schema {
    /**
     * @param {any} _o
     * @param {ValidationError} [err]
     * @return {_o is never}
     */
    check(_o, err2) {
      err2?.extend(null, "never", typeof _o);
      return false;
    }
  };
  var $never = new $Never();
  var $$never = $constructedBy($Never);
  var _$Object = class _$Object extends Schema {
    /**
     * @param {S} shape
     * @param {boolean} partial
     */
    constructor(shape, partial = false) {
      super();
      this.shape = shape;
      this._isPartial = partial;
    }
    /**
     * @type {Schema<Partial<$ObjectToType<S>>>}
     */
    get partial() {
      return new _$Object(this.shape, true);
    }
    /**
     * @param {any} o
     * @param {ValidationError} err
     * @return {o is $ObjectToType<S>}
     */
    check(o, err2) {
      if (o == null) {
        err2?.extend(null, "object", "null");
        return false;
      }
      return every2(this.shape, (vv, vk) => {
        const c = this._isPartial && !hasProperty(o, vk) || vv.check(o[vk], err2);
        !c && err2?.extend(vk.toString(), vv.toString(), typeof o[vk], "Object property does not match");
        return c;
      });
    }
  };
  __publicField(_$Object, "_dilutes", true);
  var $Object = _$Object;
  var $object = (def) => (
    /** @type {any} */
    new $Object(def)
  );
  var $$object = $constructedBy($Object);
  var $objectAny = $custom((o) => o != null && (o.constructor === Object || o.constructor == null));
  var $Record = class extends Schema {
    /**
     * @param {Keys} keys
     * @param {Values} values
     */
    constructor(keys2, values) {
      super();
      this.shape = {
        keys: keys2,
        values
      };
    }
    /**
     * @param {any} o
     * @param {ValidationError} err
     * @return {o is { [key in Unwrap<Keys>]: Unwrap<Values> }}
     */
    check(o, err2) {
      return o != null && every2(o, (vv, vk) => {
        const ck = this.shape.keys.check(vk, err2);
        !ck && err2?.extend(vk + "", "Record", typeof o, ck ? "Key doesn't match schema" : "Value doesn't match value");
        return ck && this.shape.values.check(vv, err2);
      });
    }
  };
  var $record = (keys2, values) => new $Record(keys2, values);
  var $$record = $constructedBy($Record);
  var $Tuple = class extends Schema {
    /**
     * @param {S} shape
     */
    constructor(shape) {
      super();
      this.shape = shape;
    }
    /**
     * @param {any} o
     * @param {ValidationError} err
     * @return {o is { [K in keyof S]: S[K] extends Schema<infer Type> ? Type : never }}
     */
    check(o, err2) {
      return o != null && every2(this.shape, (vv, vk) => {
        const c = (
          /** @type {Schema<any>} */
          vv.check(o[vk], err2)
        );
        !c && err2?.extend(vk.toString(), "Tuple", typeof vv);
        return c;
      });
    }
  };
  var $tuple = (...def) => new $Tuple(def);
  var $$tuple = $constructedBy($Tuple);
  var $Array = class extends Schema {
    /**
     * @param {Array<S>} v
     */
    constructor(v) {
      super();
      this.shape = v.length === 1 ? v[0] : new $Union(v);
    }
    /**
     * @param {any} o
     * @param {ValidationError} [err]
     * @return {o is Array<S extends Schema<infer T> ? T : never>} o
     */
    check(o, err2) {
      const c = isArray(o) && every(o, (oi) => this.shape.check(oi));
      !c && err2?.extend(null, "Array", "");
      return c;
    }
  };
  var $array = (...def) => new $Array(def);
  var $$array = $constructedBy($Array);
  var $arrayAny = $custom((o) => isArray(o));
  var $InstanceOf = class extends Schema {
    /**
     * @param {new (...args:any) => T} constructor
     * @param {((o:T) => boolean)|null} check
     */
    constructor(constructor, check) {
      super();
      this.shape = constructor;
      this._c = check;
    }
    /**
     * @param {any} o
     * @param {ValidationError} err
     * @return {o is T}
     */
    check(o, err2) {
      const c = o instanceof this.shape && (this._c == null || this._c(o));
      !c && err2?.extend(null, this.shape.name, o?.constructor.name);
      return c;
    }
  };
  var $instanceOf = (c, check = null) => new $InstanceOf(c, check);
  var $$instanceOf = $constructedBy($InstanceOf);
  var $$schema = $instanceOf(Schema);
  var $Lambda = class extends Schema {
    /**
     * @param {Args} args
     */
    constructor(args2) {
      super();
      this.len = args2.length - 1;
      this.args = $tuple(...args2.slice(-1));
      this.res = args2[this.len];
    }
    /**
     * @param {any} f
     * @param {ValidationError} err
     * @return {f is _LArgsToLambdaDef<Args>}
     */
    check(f, err2) {
      const c = f.constructor === Function && f.length <= this.len;
      !c && err2?.extend(null, "function", typeof f);
      return c;
    }
  };
  var $$lambda = $constructedBy($Lambda);
  var $function = $custom((o) => typeof o === "function");
  var $Intersection = class extends Schema {
    /**
     * @param {T} v
     */
    constructor(v) {
      super();
      this.shape = v;
    }
    /**
     * @param {any} o
     * @param {ValidationError} [err]
     * @return {o is Intersect<UnwrapArray<T>>}
     */
    check(o, err2) {
      const c = every(this.shape, (check) => check.check(o, err2));
      !c && err2?.extend(null, "Intersectinon", typeof o);
      return c;
    }
  };
  var $$intersect = $constructedBy($Intersection, (o) => o.shape.length > 0);
  var $Union = class extends Schema {
    /**
     * @param {Array<Schema<S>>} v
     */
    constructor(v) {
      super();
      this.shape = v;
    }
    /**
     * @param {any} o
     * @param {ValidationError} [err]
     * @return {o is S}
     */
    check(o, err2) {
      const c = some(this.shape, (vv) => vv.check(o, err2));
      err2?.extend(null, "Union", typeof o);
      return c;
    }
  };
  __publicField($Union, "_dilutes", true);
  var $union = (...schemas) => schemas.findIndex(($s) => $$union.check($s)) >= 0 ? $union(...schemas.map(($s) => $($s)).map(($s) => $$union.check($s) ? $s.shape : [$s]).flat(1)) : schemas.length === 1 ? schemas[0] : new $Union(schemas);
  var $$union = (
    /** @type {Schema<$Union<any>>} */
    $constructedBy($Union)
  );
  var _t = () => true;
  var $any = $custom(_t);
  var $$any = (
    /** @type {Schema<Schema<any>>} */
    $constructedBy($Custom, (o) => o.shape === _t)
  );
  var $bigint = $custom((o) => typeof o === "bigint");
  var $$bigint = (
    /** @type {Schema<Schema<BigInt>>} */
    $custom((o) => o === $bigint)
  );
  var $symbol = $custom((o) => typeof o === "symbol");
  var $$symbol = (
    /** @type {Schema<Schema<Symbol>>} */
    $custom((o) => o === $symbol)
  );
  var $number = $custom((o) => typeof o === "number");
  var $$number = (
    /** @type {Schema<Schema<number>>} */
    $custom((o) => o === $number)
  );
  var $string = $custom((o) => typeof o === "string");
  var $$string = (
    /** @type {Schema<Schema<string>>} */
    $custom((o) => o === $string)
  );
  var $boolean = $custom((o) => typeof o === "boolean");
  var $$boolean = (
    /** @type {Schema<Schema<Boolean>>} */
    $custom((o) => o === $boolean)
  );
  var $undefined = $literal(void 0);
  var $$undefined = (
    /** @type {Schema<Schema<undefined>>} */
    $constructedBy($Literal, (o) => o.shape.length === 1 && o.shape[0] === void 0)
  );
  var $void = $literal(void 0);
  var $null = $literal(null);
  var $$null = (
    /** @type {Schema<Schema<null>>} */
    $constructedBy($Literal, (o) => o.shape.length === 1 && o.shape[0] === null)
  );
  var $uint8Array = $constructedBy(Uint8Array);
  var $$uint8Array = (
    /** @type {Schema<Schema<Uint8Array>>} */
    $constructedBy($ConstructedBy, (o) => o.shape === Uint8Array)
  );
  var $primitive = $union($number, $string, $null, $undefined, $bigint, $boolean, $symbol);
  var $json = (() => {
    const $jsonArr = (
      /** @type {$Array<$any>} */
      $array($any)
    );
    const $jsonRecord = (
      /** @type {$Record<$string,$any>} */
      $record($string, $any)
    );
    const $json2 = $union($number, $string, $null, $boolean, $jsonArr, $jsonRecord);
    $jsonArr.shape = $json2;
    $jsonRecord.shape.values = $json2;
    return $json2;
  })();
  var $ = (o) => {
    if ($$schema.check(o)) {
      return (
        /** @type {any} */
        o
      );
    } else if ($objectAny.check(o)) {
      const o2 = {};
      for (const k in o) {
        o2[k] = $(o[k]);
      }
      return (
        /** @type {any} */
        $object(o2)
      );
    } else if ($arrayAny.check(o)) {
      return (
        /** @type {any} */
        $union(...o.map($))
      );
    } else if ($primitive.check(o)) {
      return (
        /** @type {any} */
        $literal(o)
      );
    } else if ($function.check(o)) {
      return (
        /** @type {any} */
        $constructedBy(
          /** @type {any} */
          o
        )
      );
    }
    unexpectedCase();
  };
  var assert = production ? () => {
  } : (o, schema) => {
    const err2 = new ValidationError();
    if (!schema.check(o, err2)) {
      throw create3(`Expected value to be of type ${schema.constructor.name}.
${err2.toString()}`);
    }
  };
  var PatternMatcher = class {
    /**
     * @param {Schema<State>} [$state]
     */
    constructor($state) {
      this.patterns = [];
      this.$state = $state;
    }
    /**
     * @template P
     * @template R
     * @param {P} pattern
     * @param {(o:NoInfer<Unwrap<ReadSchema<P>>>,s:State)=>R} handler
     * @return {PatternMatcher<State,Patterns|Pattern<Unwrap<ReadSchema<P>>,R>>}
     */
    if(pattern, handler) {
      this.patterns.push({ if: $(pattern), h: handler });
      return this;
    }
    /**
     * @template R
     * @param {(o:any,s:State)=>R} h
     */
    else(h) {
      return this.if($any, h);
    }
    /**
     * @return {State extends undefined
     *   ? <In extends Unwrap<Patterns['if']>>(o:In,state?:undefined)=>PatternMatchResult<Patterns,In>
     *   : <In extends Unwrap<Patterns['if']>>(o:In,state:State)=>PatternMatchResult<Patterns,In>}
     */
    done() {
      return (
        /** @type {any} */
        (o, s) => {
          for (let i = 0; i < this.patterns.length; i++) {
            const p = this.patterns[i];
            if (p.if.check(o)) {
              return p.h(o, s);
            }
          }
          throw create3("Unhandled pattern");
        }
      );
    }
  };
  var match = (state) => new PatternMatcher(
    /** @type {any} */
    state
  );
  var _random = (
    /** @type {any} */
    match(
      /** @type {Schema<prng.PRNG>} */
      $any
    ).if($$number, (_o, gen) => int53(gen, MIN_SAFE_INTEGER, MAX_SAFE_INTEGER)).if($$string, (_o, gen) => word(gen)).if($$boolean, (_o, gen) => bool(gen)).if($$bigint, (_o, gen) => BigInt(int53(gen, MIN_SAFE_INTEGER, MAX_SAFE_INTEGER))).if($$union, (o, gen) => random(gen, oneOf(gen, o.shape))).if($$object, (o, gen) => {
      const res = {};
      for (const k in o.shape) {
        let prop = o.shape[k];
        if ($$optional.check(prop)) {
          if (bool(gen)) {
            continue;
          }
          prop = prop.shape;
        }
        res[k] = _random(prop, gen);
      }
      return res;
    }).if($$array, (o, gen) => {
      const arr = [];
      const n = int32(gen, 0, 42);
      for (let i = 0; i < n; i++) {
        arr.push(random(gen, o.shape));
      }
      return arr;
    }).if($$literal, (o, gen) => {
      return oneOf(gen, o.shape);
    }).if($$null, (o, gen) => {
      return null;
    }).if($$lambda, (o, gen) => {
      const res = random(gen, o.res);
      return () => res;
    }).if($$any, (o, gen) => random(gen, oneOf(gen, [
      $number,
      $string,
      $null,
      $undefined,
      $bigint,
      $boolean,
      $array($number),
      $record($union("a", "b", "c"), $number)
    ]))).if($$record, (o, gen) => {
      const res = {};
      const keysN = int53(gen, 0, 3);
      for (let i = 0; i < keysN; i++) {
        const key = random(gen, o.shape.keys);
        const val = random(gen, o.shape.values);
        res[key] = val;
      }
      return res;
    }).done()
  );
  var random = (gen, schema) => (
    /** @type {any} */
    _random($(schema), gen)
  );

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/dom.js
  var doc = (
    /** @type {Document} */
    typeof document !== "undefined" ? document : {}
  );
  var $fragment = $custom((el) => el.nodeType === DOCUMENT_FRAGMENT_NODE);
  var domParser = (
    /** @type {DOMParser} */
    typeof DOMParser !== "undefined" ? new DOMParser() : null
  );
  var $element = $custom((el) => el.nodeType === ELEMENT_NODE);
  var $text = $custom((el) => el.nodeType === TEXT_NODE);
  var mapToStyleString = (m) => map(m, (value, key) => `${key}:${value};`).join("");
  var ELEMENT_NODE = doc.ELEMENT_NODE;
  var TEXT_NODE = doc.TEXT_NODE;
  var CDATA_SECTION_NODE = doc.CDATA_SECTION_NODE;
  var COMMENT_NODE = doc.COMMENT_NODE;
  var DOCUMENT_NODE = doc.DOCUMENT_NODE;
  var DOCUMENT_TYPE_NODE = doc.DOCUMENT_TYPE_NODE;
  var DOCUMENT_FRAGMENT_NODE = doc.DOCUMENT_FRAGMENT_NODE;
  var $node = $custom((el) => el.nodeType === DOCUMENT_NODE);

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/symbol.js
  var create6 = Symbol;

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/logging.common.js
  var BOLD = create6();
  var UNBOLD = create6();
  var BLUE = create6();
  var GREY = create6();
  var GREEN = create6();
  var RED = create6();
  var PURPLE = create6();
  var ORANGE = create6();
  var UNCOLOR = create6();
  var computeNoColorLoggingArgs = (args2) => {
    if (args2.length === 1 && args2[0]?.constructor === Function) {
      args2 = /** @type {Array<string|Symbol|Object|number>} */
      /** @type {[function]} */
      args2[0]();
    }
    const strBuilder = [];
    const logArgs = [];
    let i = 0;
    for (; i < args2.length; i++) {
      const arg = args2[i];
      if (arg === void 0) {
        break;
      } else if (arg.constructor === String || arg.constructor === Number) {
        strBuilder.push(arg);
      } else if (arg.constructor === Object) {
        break;
      }
    }
    if (i > 0) {
      logArgs.push(strBuilder.join(""));
    }
    for (; i < args2.length; i++) {
      const arg = args2[i];
      if (!(arg instanceof Symbol)) {
        logArgs.push(arg);
      }
    }
    return logArgs;
  };
  var lastLoggingTime = getUnixTime();

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/logging.js
  var _browserStyleMap = {
    [BOLD]: create5("font-weight", "bold"),
    [UNBOLD]: create5("font-weight", "normal"),
    [BLUE]: create5("color", "blue"),
    [GREEN]: create5("color", "green"),
    [GREY]: create5("color", "grey"),
    [RED]: create5("color", "red"),
    [PURPLE]: create5("color", "purple"),
    [ORANGE]: create5("color", "orange"),
    // not well supported in chrome when debugging node with inspector - TODO: deprecate
    [UNCOLOR]: create5("color", "black")
  };
  var computeBrowserLoggingArgs = (args2) => {
    if (args2.length === 1 && args2[0]?.constructor === Function) {
      args2 = /** @type {Array<string|Symbol|Object|number>} */
      /** @type {[function]} */
      args2[0]();
    }
    const strBuilder = [];
    const styles = [];
    const currentStyle = create();
    let logArgs = [];
    let i = 0;
    for (; i < args2.length; i++) {
      const arg = args2[i];
      const style = _browserStyleMap[arg];
      if (style !== void 0) {
        currentStyle.set(style.left, style.right);
      } else {
        if (arg === void 0) {
          break;
        }
        if (arg.constructor === String || arg.constructor === Number) {
          const style2 = mapToStyleString(currentStyle);
          if (i > 0 || style2.length > 0) {
            strBuilder.push("%c" + arg);
            styles.push(style2);
          } else {
            strBuilder.push(arg);
          }
        } else {
          break;
        }
      }
    }
    if (i > 0) {
      logArgs = styles;
      logArgs.unshift(strBuilder.join(""));
    }
    for (; i < args2.length; i++) {
      const arg = args2[i];
      if (!(arg instanceof Symbol)) {
        logArgs.push(arg);
      }
    }
    return logArgs;
  };
  var computeLoggingArgs = supportsColor ? computeBrowserLoggingArgs : computeNoColorLoggingArgs;
  var print = (...args2) => {
    console.log(...computeLoggingArgs(args2));
    vconsoles.forEach((vc) => vc.print(args2));
  };
  var warn = (...args2) => {
    console.warn(...computeLoggingArgs(args2));
    args2.unshift(ORANGE);
    vconsoles.forEach((vc) => vc.print(args2));
  };
  var vconsoles = create2();

  // ../../node_modules/.pnpm/lib0@0.2.117/node_modules/lib0/iterator.js
  var createIterator = (next) => ({
    /**
     * @return {IterableIterator<T>}
     */
    [Symbol.iterator]() {
      return this;
    },
    // @ts-ignore
    next
  });
  var iteratorFilter = (iterator, filter) => createIterator(() => {
    let res;
    do {
      res = iterator.next();
    } while (!res.done && !filter(res.value));
    return res;
  });
  var iteratorMap = (iterator, fmap) => createIterator(() => {
    const { done, value } = iterator.next();
    return { done, value: done ? void 0 : fmap(value) };
  });

  // ../../node_modules/.pnpm/yjs@13.6.30/node_modules/yjs/dist/yjs.mjs
  var DeleteItem = class {
    /**
     * @param {number} clock
     * @param {number} len
     */
    constructor(clock, len) {
      this.clock = clock;
      this.len = len;
    }
  };
  var DeleteSet = class {
    constructor() {
      this.clients = /* @__PURE__ */ new Map();
    }
  };
  var iterateDeletedStructs = (transaction, ds, f) => ds.clients.forEach((deletes, clientid) => {
    const structs = (
      /** @type {Array<GC|Item>} */
      transaction.doc.store.clients.get(clientid)
    );
    if (structs != null) {
      const lastStruct = structs[structs.length - 1];
      const clockState = lastStruct.id.clock + lastStruct.length;
      for (let i = 0, del = deletes[i]; i < deletes.length && del.clock < clockState; del = deletes[++i]) {
        iterateStructs(transaction, structs, del.clock, del.len, f);
      }
    }
  });
  var findIndexDS = (dis, clock) => {
    let left = 0;
    let right = dis.length - 1;
    while (left <= right) {
      const midindex = floor((left + right) / 2);
      const mid = dis[midindex];
      const midclock = mid.clock;
      if (midclock <= clock) {
        if (clock < midclock + mid.len) {
          return midindex;
        }
        left = midindex + 1;
      } else {
        right = midindex - 1;
      }
    }
    return null;
  };
  var isDeleted = (ds, id2) => {
    const dis = ds.clients.get(id2.client);
    return dis !== void 0 && findIndexDS(dis, id2.clock) !== null;
  };
  var sortAndMergeDeleteSet = (ds) => {
    ds.clients.forEach((dels) => {
      dels.sort((a, b) => a.clock - b.clock);
      let i, j;
      for (i = 1, j = 1; i < dels.length; i++) {
        const left = dels[j - 1];
        const right = dels[i];
        if (left.clock + left.len >= right.clock) {
          dels[j - 1] = new DeleteItem(left.clock, max(left.len, right.clock + right.len - left.clock));
        } else {
          if (j < i) {
            dels[j] = right;
          }
          j++;
        }
      }
      dels.length = j;
    });
  };
  var mergeDeleteSets = (dss) => {
    const merged = new DeleteSet();
    for (let dssI = 0; dssI < dss.length; dssI++) {
      dss[dssI].clients.forEach((delsLeft, client) => {
        if (!merged.clients.has(client)) {
          const dels = delsLeft.slice();
          for (let i = dssI + 1; i < dss.length; i++) {
            appendTo(dels, dss[i].clients.get(client) || []);
          }
          merged.clients.set(client, dels);
        }
      });
    }
    sortAndMergeDeleteSet(merged);
    return merged;
  };
  var addToDeleteSet = (ds, client, clock, length3) => {
    setIfUndefined(ds.clients, client, () => (
      /** @type {Array<DeleteItem>} */
      []
    )).push(new DeleteItem(clock, length3));
  };
  var createDeleteSet = () => new DeleteSet();
  var createDeleteSetFromStructStore = (ss) => {
    const ds = createDeleteSet();
    ss.clients.forEach((structs, client) => {
      const dsitems = [];
      for (let i = 0; i < structs.length; i++) {
        const struct = structs[i];
        if (struct.deleted) {
          const clock = struct.id.clock;
          let len = struct.length;
          if (i + 1 < structs.length) {
            for (let next = structs[i + 1]; i + 1 < structs.length && next.deleted; next = structs[++i + 1]) {
              len += next.length;
            }
          }
          dsitems.push(new DeleteItem(clock, len));
        }
      }
      if (dsitems.length > 0) {
        ds.clients.set(client, dsitems);
      }
    });
    return ds;
  };
  var writeDeleteSet = (encoder, ds) => {
    writeVarUint(encoder.restEncoder, ds.clients.size);
    from(ds.clients.entries()).sort((a, b) => b[0] - a[0]).forEach(([client, dsitems]) => {
      encoder.resetDsCurVal();
      writeVarUint(encoder.restEncoder, client);
      const len = dsitems.length;
      writeVarUint(encoder.restEncoder, len);
      for (let i = 0; i < len; i++) {
        const item = dsitems[i];
        encoder.writeDsClock(item.clock);
        encoder.writeDsLen(item.len);
      }
    });
  };
  var readDeleteSet = (decoder) => {
    const ds = new DeleteSet();
    const numClients = readVarUint(decoder.restDecoder);
    for (let i = 0; i < numClients; i++) {
      decoder.resetDsCurVal();
      const client = readVarUint(decoder.restDecoder);
      const numberOfDeletes = readVarUint(decoder.restDecoder);
      if (numberOfDeletes > 0) {
        const dsField = setIfUndefined(ds.clients, client, () => (
          /** @type {Array<DeleteItem>} */
          []
        ));
        for (let i2 = 0; i2 < numberOfDeletes; i2++) {
          dsField.push(new DeleteItem(decoder.readDsClock(), decoder.readDsLen()));
        }
      }
    }
    return ds;
  };
  var readAndApplyDeleteSet = (decoder, transaction, store) => {
    const unappliedDS = new DeleteSet();
    const numClients = readVarUint(decoder.restDecoder);
    for (let i = 0; i < numClients; i++) {
      decoder.resetDsCurVal();
      const client = readVarUint(decoder.restDecoder);
      const numberOfDeletes = readVarUint(decoder.restDecoder);
      const structs = store.clients.get(client) || [];
      const state = getState(store, client);
      for (let i2 = 0; i2 < numberOfDeletes; i2++) {
        const clock = decoder.readDsClock();
        const clockEnd = clock + decoder.readDsLen();
        if (clock < state) {
          if (state < clockEnd) {
            addToDeleteSet(unappliedDS, client, state, clockEnd - state);
          }
          let index = findIndexSS(structs, clock);
          let struct = structs[index];
          if (!struct.deleted && struct.id.clock < clock) {
            structs.splice(index + 1, 0, splitItem(transaction, struct, clock - struct.id.clock));
            index++;
          }
          while (index < structs.length) {
            struct = structs[index++];
            if (struct.id.clock < clockEnd) {
              if (!struct.deleted) {
                if (clockEnd < struct.id.clock + struct.length) {
                  structs.splice(index, 0, splitItem(transaction, struct, clockEnd - struct.id.clock));
                }
                struct.delete(transaction);
              }
            } else {
              break;
            }
          }
        } else {
          addToDeleteSet(unappliedDS, client, clock, clockEnd - clock);
        }
      }
    }
    if (unappliedDS.clients.size > 0) {
      const ds = new UpdateEncoderV2();
      writeVarUint(ds.restEncoder, 0);
      writeDeleteSet(ds, unappliedDS);
      return ds.toUint8Array();
    }
    return null;
  };
  var generateNewClientId = uint32;
  var Doc = class _Doc extends ObservableV2 {
    /**
     * @param {DocOpts} opts configuration
     */
    constructor({ guid = uuidv4(), collectionid = null, gc = true, gcFilter = () => true, meta = null, autoLoad = false, shouldLoad = true } = {}) {
      super();
      this.gc = gc;
      this.gcFilter = gcFilter;
      this.clientID = generateNewClientId();
      this.guid = guid;
      this.collectionid = collectionid;
      this.share = /* @__PURE__ */ new Map();
      this.store = new StructStore();
      this._transaction = null;
      this._transactionCleanups = [];
      this.subdocs = /* @__PURE__ */ new Set();
      this._item = null;
      this.shouldLoad = shouldLoad;
      this.autoLoad = autoLoad;
      this.meta = meta;
      this.isLoaded = false;
      this.isSynced = false;
      this.isDestroyed = false;
      this.whenLoaded = create4((resolve) => {
        this.on("load", () => {
          this.isLoaded = true;
          resolve(this);
        });
      });
      const provideSyncedPromise = () => create4((resolve) => {
        const eventHandler = (isSynced) => {
          if (isSynced === void 0 || isSynced === true) {
            this.off("sync", eventHandler);
            resolve();
          }
        };
        this.on("sync", eventHandler);
      });
      this.on("sync", (isSynced) => {
        if (isSynced === false && this.isSynced) {
          this.whenSynced = provideSyncedPromise();
        }
        this.isSynced = isSynced === void 0 || isSynced === true;
        if (this.isSynced && !this.isLoaded) {
          this.emit("load", [this]);
        }
      });
      this.whenSynced = provideSyncedPromise();
    }
    /**
     * Notify the parent document that you request to load data into this subdocument (if it is a subdocument).
     *
     * `load()` might be used in the future to request any provider to load the most current data.
     *
     * It is safe to call `load()` multiple times.
     */
    load() {
      const item = this._item;
      if (item !== null && !this.shouldLoad) {
        transact(
          /** @type {any} */
          item.parent.doc,
          (transaction) => {
            transaction.subdocsLoaded.add(this);
          },
          null,
          true
        );
      }
      this.shouldLoad = true;
    }
    getSubdocs() {
      return this.subdocs;
    }
    getSubdocGuids() {
      return new Set(from(this.subdocs).map((doc2) => doc2.guid));
    }
    /**
     * Changes that happen inside of a transaction are bundled. This means that
     * the observer fires _after_ the transaction is finished and that all changes
     * that happened inside of the transaction are sent as one message to the
     * other peers.
     *
     * @template T
     * @param {function(Transaction):T} f The function that should be executed as a transaction
     * @param {any} [origin] Origin of who started the transaction. Will be stored on transaction.origin
     * @return T
     *
     * @public
     */
    transact(f, origin = null) {
      return transact(this, f, origin);
    }
    /**
     * Define a shared data type.
     *
     * Multiple calls of `ydoc.get(name, TypeConstructor)` yield the same result
     * and do not overwrite each other. I.e.
     * `ydoc.get(name, Y.Array) === ydoc.get(name, Y.Array)`
     *
     * After this method is called, the type is also available on `ydoc.share.get(name)`.
     *
     * *Best Practices:*
     * Define all types right after the Y.Doc instance is created and store them in a separate object.
     * Also use the typed methods `getText(name)`, `getArray(name)`, ..
     *
     * @template {typeof AbstractType<any>} Type
     * @example
     *   const ydoc = new Y.Doc(..)
     *   const appState = {
     *     document: ydoc.getText('document')
     *     comments: ydoc.getArray('comments')
     *   }
     *
     * @param {string} name
     * @param {Type} TypeConstructor The constructor of the type definition. E.g. Y.Text, Y.Array, Y.Map, ...
     * @return {InstanceType<Type>} The created type. Constructed with TypeConstructor
     *
     * @public
     */
    get(name, TypeConstructor = (
      /** @type {any} */
      AbstractType
    )) {
      const type = setIfUndefined(this.share, name, () => {
        const t = new TypeConstructor();
        t._integrate(this, null);
        return t;
      });
      const Constr = type.constructor;
      if (TypeConstructor !== AbstractType && Constr !== TypeConstructor) {
        if (Constr === AbstractType) {
          const t = new TypeConstructor();
          t._map = type._map;
          type._map.forEach(
            /** @param {Item?} n */
            (n) => {
              for (; n !== null; n = n.left) {
                n.parent = t;
              }
            }
          );
          t._start = type._start;
          for (let n = t._start; n !== null; n = n.right) {
            n.parent = t;
          }
          t._length = type._length;
          this.share.set(name, t);
          t._integrate(this, null);
          return (
            /** @type {InstanceType<Type>} */
            t
          );
        } else {
          throw new Error(`Type with the name ${name} has already been defined with a different constructor`);
        }
      }
      return (
        /** @type {InstanceType<Type>} */
        type
      );
    }
    /**
     * @template T
     * @param {string} [name]
     * @return {YArray<T>}
     *
     * @public
     */
    getArray(name = "") {
      return (
        /** @type {YArray<T>} */
        this.get(name, YArray)
      );
    }
    /**
     * @param {string} [name]
     * @return {YText}
     *
     * @public
     */
    getText(name = "") {
      return this.get(name, YText);
    }
    /**
     * @template T
     * @param {string} [name]
     * @return {YMap<T>}
     *
     * @public
     */
    getMap(name = "") {
      return (
        /** @type {YMap<T>} */
        this.get(name, YMap)
      );
    }
    /**
     * @param {string} [name]
     * @return {YXmlElement}
     *
     * @public
     */
    getXmlElement(name = "") {
      return (
        /** @type {YXmlElement<{[key:string]:string}>} */
        this.get(name, YXmlElement)
      );
    }
    /**
     * @param {string} [name]
     * @return {YXmlFragment}
     *
     * @public
     */
    getXmlFragment(name = "") {
      return this.get(name, YXmlFragment);
    }
    /**
     * Converts the entire document into a js object, recursively traversing each yjs type
     * Doesn't log types that have not been defined (using ydoc.getType(..)).
     *
     * @deprecated Do not use this method and rather call toJSON directly on the shared types.
     *
     * @return {Object<string, any>}
     */
    toJSON() {
      const doc2 = {};
      this.share.forEach((value, key) => {
        doc2[key] = value.toJSON();
      });
      return doc2;
    }
    /**
     * Emit `destroy` event and unregister all event handlers.
     */
    destroy() {
      this.isDestroyed = true;
      from(this.subdocs).forEach((subdoc) => subdoc.destroy());
      const item = this._item;
      if (item !== null) {
        this._item = null;
        const content = (
          /** @type {ContentDoc} */
          item.content
        );
        content.doc = new _Doc({ guid: this.guid, ...content.opts, shouldLoad: false });
        content.doc._item = item;
        transact(
          /** @type {any} */
          item.parent.doc,
          (transaction) => {
            const doc2 = content.doc;
            if (!item.deleted) {
              transaction.subdocsAdded.add(doc2);
            }
            transaction.subdocsRemoved.add(this);
          },
          null,
          true
        );
      }
      this.emit("destroyed", [true]);
      this.emit("destroy", [this]);
      super.destroy();
    }
  };
  var DSDecoderV1 = class {
    /**
     * @param {decoding.Decoder} decoder
     */
    constructor(decoder) {
      this.restDecoder = decoder;
    }
    resetDsCurVal() {
    }
    /**
     * @return {number}
     */
    readDsClock() {
      return readVarUint(this.restDecoder);
    }
    /**
     * @return {number}
     */
    readDsLen() {
      return readVarUint(this.restDecoder);
    }
  };
  var UpdateDecoderV1 = class extends DSDecoderV1 {
    /**
     * @return {ID}
     */
    readLeftID() {
      return createID(readVarUint(this.restDecoder), readVarUint(this.restDecoder));
    }
    /**
     * @return {ID}
     */
    readRightID() {
      return createID(readVarUint(this.restDecoder), readVarUint(this.restDecoder));
    }
    /**
     * Read the next client id.
     * Use this in favor of readID whenever possible to reduce the number of objects created.
     */
    readClient() {
      return readVarUint(this.restDecoder);
    }
    /**
     * @return {number} info An unsigned 8-bit integer
     */
    readInfo() {
      return readUint8(this.restDecoder);
    }
    /**
     * @return {string}
     */
    readString() {
      return readVarString(this.restDecoder);
    }
    /**
     * @return {boolean} isKey
     */
    readParentInfo() {
      return readVarUint(this.restDecoder) === 1;
    }
    /**
     * @return {number} info An unsigned 8-bit integer
     */
    readTypeRef() {
      return readVarUint(this.restDecoder);
    }
    /**
     * Write len of a struct - well suited for Opt RLE encoder.
     *
     * @return {number} len
     */
    readLen() {
      return readVarUint(this.restDecoder);
    }
    /**
     * @return {any}
     */
    readAny() {
      return readAny(this.restDecoder);
    }
    /**
     * @return {Uint8Array}
     */
    readBuf() {
      return copyUint8Array(readVarUint8Array(this.restDecoder));
    }
    /**
     * Legacy implementation uses JSON parse. We use any-decoding in v2.
     *
     * @return {any}
     */
    readJSON() {
      return JSON.parse(readVarString(this.restDecoder));
    }
    /**
     * @return {string}
     */
    readKey() {
      return readVarString(this.restDecoder);
    }
  };
  var DSDecoderV2 = class {
    /**
     * @param {decoding.Decoder} decoder
     */
    constructor(decoder) {
      this.dsCurrVal = 0;
      this.restDecoder = decoder;
    }
    resetDsCurVal() {
      this.dsCurrVal = 0;
    }
    /**
     * @return {number}
     */
    readDsClock() {
      this.dsCurrVal += readVarUint(this.restDecoder);
      return this.dsCurrVal;
    }
    /**
     * @return {number}
     */
    readDsLen() {
      const diff = readVarUint(this.restDecoder) + 1;
      this.dsCurrVal += diff;
      return diff;
    }
  };
  var UpdateDecoderV2 = class extends DSDecoderV2 {
    /**
     * @param {decoding.Decoder} decoder
     */
    constructor(decoder) {
      super(decoder);
      this.keys = [];
      readVarUint(decoder);
      this.keyClockDecoder = new IntDiffOptRleDecoder(readVarUint8Array(decoder));
      this.clientDecoder = new UintOptRleDecoder(readVarUint8Array(decoder));
      this.leftClockDecoder = new IntDiffOptRleDecoder(readVarUint8Array(decoder));
      this.rightClockDecoder = new IntDiffOptRleDecoder(readVarUint8Array(decoder));
      this.infoDecoder = new RleDecoder(readVarUint8Array(decoder), readUint8);
      this.stringDecoder = new StringDecoder(readVarUint8Array(decoder));
      this.parentInfoDecoder = new RleDecoder(readVarUint8Array(decoder), readUint8);
      this.typeRefDecoder = new UintOptRleDecoder(readVarUint8Array(decoder));
      this.lenDecoder = new UintOptRleDecoder(readVarUint8Array(decoder));
    }
    /**
     * @return {ID}
     */
    readLeftID() {
      return new ID(this.clientDecoder.read(), this.leftClockDecoder.read());
    }
    /**
     * @return {ID}
     */
    readRightID() {
      return new ID(this.clientDecoder.read(), this.rightClockDecoder.read());
    }
    /**
     * Read the next client id.
     * Use this in favor of readID whenever possible to reduce the number of objects created.
     */
    readClient() {
      return this.clientDecoder.read();
    }
    /**
     * @return {number} info An unsigned 8-bit integer
     */
    readInfo() {
      return (
        /** @type {number} */
        this.infoDecoder.read()
      );
    }
    /**
     * @return {string}
     */
    readString() {
      return this.stringDecoder.read();
    }
    /**
     * @return {boolean}
     */
    readParentInfo() {
      return this.parentInfoDecoder.read() === 1;
    }
    /**
     * @return {number} An unsigned 8-bit integer
     */
    readTypeRef() {
      return this.typeRefDecoder.read();
    }
    /**
     * Write len of a struct - well suited for Opt RLE encoder.
     *
     * @return {number}
     */
    readLen() {
      return this.lenDecoder.read();
    }
    /**
     * @return {any}
     */
    readAny() {
      return readAny(this.restDecoder);
    }
    /**
     * @return {Uint8Array}
     */
    readBuf() {
      return readVarUint8Array(this.restDecoder);
    }
    /**
     * This is mainly here for legacy purposes.
     *
     * Initial we incoded objects using JSON. Now we use the much faster lib0/any-encoder. This method mainly exists for legacy purposes for the v1 encoder.
     *
     * @return {any}
     */
    readJSON() {
      return readAny(this.restDecoder);
    }
    /**
     * @return {string}
     */
    readKey() {
      const keyClock = this.keyClockDecoder.read();
      if (keyClock < this.keys.length) {
        return this.keys[keyClock];
      } else {
        const key = this.stringDecoder.read();
        this.keys.push(key);
        return key;
      }
    }
  };
  var DSEncoderV1 = class {
    constructor() {
      this.restEncoder = createEncoder();
    }
    toUint8Array() {
      return toUint8Array(this.restEncoder);
    }
    resetDsCurVal() {
    }
    /**
     * @param {number} clock
     */
    writeDsClock(clock) {
      writeVarUint(this.restEncoder, clock);
    }
    /**
     * @param {number} len
     */
    writeDsLen(len) {
      writeVarUint(this.restEncoder, len);
    }
  };
  var UpdateEncoderV1 = class extends DSEncoderV1 {
    /**
     * @param {ID} id
     */
    writeLeftID(id2) {
      writeVarUint(this.restEncoder, id2.client);
      writeVarUint(this.restEncoder, id2.clock);
    }
    /**
     * @param {ID} id
     */
    writeRightID(id2) {
      writeVarUint(this.restEncoder, id2.client);
      writeVarUint(this.restEncoder, id2.clock);
    }
    /**
     * Use writeClient and writeClock instead of writeID if possible.
     * @param {number} client
     */
    writeClient(client) {
      writeVarUint(this.restEncoder, client);
    }
    /**
     * @param {number} info An unsigned 8-bit integer
     */
    writeInfo(info) {
      writeUint8(this.restEncoder, info);
    }
    /**
     * @param {string} s
     */
    writeString(s) {
      writeVarString(this.restEncoder, s);
    }
    /**
     * @param {boolean} isYKey
     */
    writeParentInfo(isYKey) {
      writeVarUint(this.restEncoder, isYKey ? 1 : 0);
    }
    /**
     * @param {number} info An unsigned 8-bit integer
     */
    writeTypeRef(info) {
      writeVarUint(this.restEncoder, info);
    }
    /**
     * Write len of a struct - well suited for Opt RLE encoder.
     *
     * @param {number} len
     */
    writeLen(len) {
      writeVarUint(this.restEncoder, len);
    }
    /**
     * @param {any} any
     */
    writeAny(any2) {
      writeAny(this.restEncoder, any2);
    }
    /**
     * @param {Uint8Array} buf
     */
    writeBuf(buf) {
      writeVarUint8Array(this.restEncoder, buf);
    }
    /**
     * @param {any} embed
     */
    writeJSON(embed) {
      writeVarString(this.restEncoder, JSON.stringify(embed));
    }
    /**
     * @param {string} key
     */
    writeKey(key) {
      writeVarString(this.restEncoder, key);
    }
  };
  var DSEncoderV2 = class {
    constructor() {
      this.restEncoder = createEncoder();
      this.dsCurrVal = 0;
    }
    toUint8Array() {
      return toUint8Array(this.restEncoder);
    }
    resetDsCurVal() {
      this.dsCurrVal = 0;
    }
    /**
     * @param {number} clock
     */
    writeDsClock(clock) {
      const diff = clock - this.dsCurrVal;
      this.dsCurrVal = clock;
      writeVarUint(this.restEncoder, diff);
    }
    /**
     * @param {number} len
     */
    writeDsLen(len) {
      if (len === 0) {
        unexpectedCase();
      }
      writeVarUint(this.restEncoder, len - 1);
      this.dsCurrVal += len;
    }
  };
  var UpdateEncoderV2 = class extends DSEncoderV2 {
    constructor() {
      super();
      this.keyMap = /* @__PURE__ */ new Map();
      this.keyClock = 0;
      this.keyClockEncoder = new IntDiffOptRleEncoder();
      this.clientEncoder = new UintOptRleEncoder();
      this.leftClockEncoder = new IntDiffOptRleEncoder();
      this.rightClockEncoder = new IntDiffOptRleEncoder();
      this.infoEncoder = new RleEncoder(writeUint8);
      this.stringEncoder = new StringEncoder();
      this.parentInfoEncoder = new RleEncoder(writeUint8);
      this.typeRefEncoder = new UintOptRleEncoder();
      this.lenEncoder = new UintOptRleEncoder();
    }
    toUint8Array() {
      const encoder = createEncoder();
      writeVarUint(encoder, 0);
      writeVarUint8Array(encoder, this.keyClockEncoder.toUint8Array());
      writeVarUint8Array(encoder, this.clientEncoder.toUint8Array());
      writeVarUint8Array(encoder, this.leftClockEncoder.toUint8Array());
      writeVarUint8Array(encoder, this.rightClockEncoder.toUint8Array());
      writeVarUint8Array(encoder, toUint8Array(this.infoEncoder));
      writeVarUint8Array(encoder, this.stringEncoder.toUint8Array());
      writeVarUint8Array(encoder, toUint8Array(this.parentInfoEncoder));
      writeVarUint8Array(encoder, this.typeRefEncoder.toUint8Array());
      writeVarUint8Array(encoder, this.lenEncoder.toUint8Array());
      writeUint8Array(encoder, toUint8Array(this.restEncoder));
      return toUint8Array(encoder);
    }
    /**
     * @param {ID} id
     */
    writeLeftID(id2) {
      this.clientEncoder.write(id2.client);
      this.leftClockEncoder.write(id2.clock);
    }
    /**
     * @param {ID} id
     */
    writeRightID(id2) {
      this.clientEncoder.write(id2.client);
      this.rightClockEncoder.write(id2.clock);
    }
    /**
     * @param {number} client
     */
    writeClient(client) {
      this.clientEncoder.write(client);
    }
    /**
     * @param {number} info An unsigned 8-bit integer
     */
    writeInfo(info) {
      this.infoEncoder.write(info);
    }
    /**
     * @param {string} s
     */
    writeString(s) {
      this.stringEncoder.write(s);
    }
    /**
     * @param {boolean} isYKey
     */
    writeParentInfo(isYKey) {
      this.parentInfoEncoder.write(isYKey ? 1 : 0);
    }
    /**
     * @param {number} info An unsigned 8-bit integer
     */
    writeTypeRef(info) {
      this.typeRefEncoder.write(info);
    }
    /**
     * Write len of a struct - well suited for Opt RLE encoder.
     *
     * @param {number} len
     */
    writeLen(len) {
      this.lenEncoder.write(len);
    }
    /**
     * @param {any} any
     */
    writeAny(any2) {
      writeAny(this.restEncoder, any2);
    }
    /**
     * @param {Uint8Array} buf
     */
    writeBuf(buf) {
      writeVarUint8Array(this.restEncoder, buf);
    }
    /**
     * This is mainly here for legacy purposes.
     *
     * Initial we incoded objects using JSON. Now we use the much faster lib0/any-encoder. This method mainly exists for legacy purposes for the v1 encoder.
     *
     * @param {any} embed
     */
    writeJSON(embed) {
      writeAny(this.restEncoder, embed);
    }
    /**
     * Property keys are often reused. For example, in y-prosemirror the key `bold` might
     * occur very often. For a 3d application, the key `position` might occur very often.
     *
     * We cache these keys in a Map and refer to them via a unique number.
     *
     * @param {string} key
     */
    writeKey(key) {
      const clock = this.keyMap.get(key);
      if (clock === void 0) {
        this.keyClockEncoder.write(this.keyClock++);
        this.stringEncoder.write(key);
      } else {
        this.keyClockEncoder.write(clock);
      }
    }
  };
  var writeStructs = (encoder, structs, client, clock) => {
    clock = max(clock, structs[0].id.clock);
    const startNewStructs = findIndexSS(structs, clock);
    writeVarUint(encoder.restEncoder, structs.length - startNewStructs);
    encoder.writeClient(client);
    writeVarUint(encoder.restEncoder, clock);
    const firstStruct = structs[startNewStructs];
    firstStruct.write(encoder, clock - firstStruct.id.clock);
    for (let i = startNewStructs + 1; i < structs.length; i++) {
      structs[i].write(encoder, 0);
    }
  };
  var writeClientsStructs = (encoder, store, _sm) => {
    const sm = /* @__PURE__ */ new Map();
    _sm.forEach((clock, client) => {
      if (getState(store, client) > clock) {
        sm.set(client, clock);
      }
    });
    getStateVector(store).forEach((_clock, client) => {
      if (!_sm.has(client)) {
        sm.set(client, 0);
      }
    });
    writeVarUint(encoder.restEncoder, sm.size);
    from(sm.entries()).sort((a, b) => b[0] - a[0]).forEach(([client, clock]) => {
      writeStructs(
        encoder,
        /** @type {Array<GC|Item>} */
        store.clients.get(client),
        client,
        clock
      );
    });
  };
  var readClientsStructRefs = (decoder, doc2) => {
    const clientRefs = create();
    const numOfStateUpdates = readVarUint(decoder.restDecoder);
    for (let i = 0; i < numOfStateUpdates; i++) {
      const numberOfStructs = readVarUint(decoder.restDecoder);
      const refs = new Array(numberOfStructs);
      const client = decoder.readClient();
      let clock = readVarUint(decoder.restDecoder);
      clientRefs.set(client, { i: 0, refs });
      for (let i2 = 0; i2 < numberOfStructs; i2++) {
        const info = decoder.readInfo();
        switch (BITS5 & info) {
          case 0: {
            const len = decoder.readLen();
            refs[i2] = new GC(createID(client, clock), len);
            clock += len;
            break;
          }
          case 10: {
            const len = readVarUint(decoder.restDecoder);
            refs[i2] = new Skip(createID(client, clock), len);
            clock += len;
            break;
          }
          default: {
            const cantCopyParentInfo = (info & (BIT7 | BIT8)) === 0;
            const struct = new Item(
              createID(client, clock),
              null,
              // left
              (info & BIT8) === BIT8 ? decoder.readLeftID() : null,
              // origin
              null,
              // right
              (info & BIT7) === BIT7 ? decoder.readRightID() : null,
              // right origin
              cantCopyParentInfo ? decoder.readParentInfo() ? doc2.get(decoder.readString()) : decoder.readLeftID() : null,
              // parent
              cantCopyParentInfo && (info & BIT6) === BIT6 ? decoder.readString() : null,
              // parentSub
              readItemContent(decoder, info)
              // item content
            );
            refs[i2] = struct;
            clock += struct.length;
          }
        }
      }
    }
    return clientRefs;
  };
  var integrateStructs = (transaction, store, clientsStructRefs) => {
    const stack = [];
    let clientsStructRefsIds = from(clientsStructRefs.keys()).sort((a, b) => a - b);
    if (clientsStructRefsIds.length === 0) {
      return null;
    }
    const getNextStructTarget = () => {
      if (clientsStructRefsIds.length === 0) {
        return null;
      }
      let nextStructsTarget = (
        /** @type {{i:number,refs:Array<GC|Item>}} */
        clientsStructRefs.get(clientsStructRefsIds[clientsStructRefsIds.length - 1])
      );
      while (nextStructsTarget.refs.length === nextStructsTarget.i) {
        clientsStructRefsIds.pop();
        if (clientsStructRefsIds.length > 0) {
          nextStructsTarget = /** @type {{i:number,refs:Array<GC|Item>}} */
          clientsStructRefs.get(clientsStructRefsIds[clientsStructRefsIds.length - 1]);
        } else {
          return null;
        }
      }
      return nextStructsTarget;
    };
    let curStructsTarget = getNextStructTarget();
    if (curStructsTarget === null) {
      return null;
    }
    const restStructs = new StructStore();
    const missingSV = /* @__PURE__ */ new Map();
    const updateMissingSv = (client, clock) => {
      const mclock = missingSV.get(client);
      if (mclock == null || mclock > clock) {
        missingSV.set(client, clock);
      }
    };
    let stackHead = (
      /** @type {any} */
      curStructsTarget.refs[
        /** @type {any} */
        curStructsTarget.i++
      ]
    );
    const state = /* @__PURE__ */ new Map();
    const addStackToRestSS = () => {
      for (const item of stack) {
        const client = item.id.client;
        const inapplicableItems = clientsStructRefs.get(client);
        if (inapplicableItems) {
          inapplicableItems.i--;
          restStructs.clients.set(client, inapplicableItems.refs.slice(inapplicableItems.i));
          clientsStructRefs.delete(client);
          inapplicableItems.i = 0;
          inapplicableItems.refs = [];
        } else {
          restStructs.clients.set(client, [item]);
        }
        clientsStructRefsIds = clientsStructRefsIds.filter((c) => c !== client);
      }
      stack.length = 0;
    };
    while (true) {
      if (stackHead.constructor !== Skip) {
        const localClock = setIfUndefined(state, stackHead.id.client, () => getState(store, stackHead.id.client));
        const offset = localClock - stackHead.id.clock;
        if (offset < 0) {
          stack.push(stackHead);
          updateMissingSv(stackHead.id.client, stackHead.id.clock - 1);
          addStackToRestSS();
        } else {
          const missing = stackHead.getMissing(transaction, store);
          if (missing !== null) {
            stack.push(stackHead);
            const structRefs = clientsStructRefs.get(
              /** @type {number} */
              missing
            ) || { refs: [], i: 0 };
            if (structRefs.refs.length === structRefs.i) {
              updateMissingSv(
                /** @type {number} */
                missing,
                getState(store, missing)
              );
              addStackToRestSS();
            } else {
              stackHead = structRefs.refs[structRefs.i++];
              continue;
            }
          } else if (offset === 0 || offset < stackHead.length) {
            stackHead.integrate(transaction, offset);
            state.set(stackHead.id.client, stackHead.id.clock + stackHead.length);
          }
        }
      }
      if (stack.length > 0) {
        stackHead = /** @type {GC|Item} */
        stack.pop();
      } else if (curStructsTarget !== null && curStructsTarget.i < curStructsTarget.refs.length) {
        stackHead = /** @type {GC|Item} */
        curStructsTarget.refs[curStructsTarget.i++];
      } else {
        curStructsTarget = getNextStructTarget();
        if (curStructsTarget === null) {
          break;
        } else {
          stackHead = /** @type {GC|Item} */
          curStructsTarget.refs[curStructsTarget.i++];
        }
      }
    }
    if (restStructs.clients.size > 0) {
      const encoder = new UpdateEncoderV2();
      writeClientsStructs(encoder, restStructs, /* @__PURE__ */ new Map());
      writeVarUint(encoder.restEncoder, 0);
      return { missing: missingSV, update: encoder.toUint8Array() };
    }
    return null;
  };
  var writeStructsFromTransaction = (encoder, transaction) => writeClientsStructs(encoder, transaction.doc.store, transaction.beforeState);
  var readUpdateV2 = (decoder, ydoc, transactionOrigin, structDecoder = new UpdateDecoderV2(decoder)) => transact(ydoc, (transaction) => {
    transaction.local = false;
    let retry = false;
    const doc2 = transaction.doc;
    const store = doc2.store;
    const ss = readClientsStructRefs(structDecoder, doc2);
    const restStructs = integrateStructs(transaction, store, ss);
    const pending = store.pendingStructs;
    if (pending) {
      for (const [client, clock] of pending.missing) {
        if (clock < getState(store, client)) {
          retry = true;
          break;
        }
      }
      if (restStructs) {
        for (const [client, clock] of restStructs.missing) {
          const mclock = pending.missing.get(client);
          if (mclock == null || mclock > clock) {
            pending.missing.set(client, clock);
          }
        }
        pending.update = mergeUpdatesV2([pending.update, restStructs.update]);
      }
    } else {
      store.pendingStructs = restStructs;
    }
    const dsRest = readAndApplyDeleteSet(structDecoder, transaction, store);
    if (store.pendingDs) {
      const pendingDSUpdate = new UpdateDecoderV2(createDecoder(store.pendingDs));
      readVarUint(pendingDSUpdate.restDecoder);
      const dsRest2 = readAndApplyDeleteSet(pendingDSUpdate, transaction, store);
      if (dsRest && dsRest2) {
        store.pendingDs = mergeUpdatesV2([dsRest, dsRest2]);
      } else {
        store.pendingDs = dsRest || dsRest2;
      }
    } else {
      store.pendingDs = dsRest;
    }
    if (retry) {
      const update = (
        /** @type {{update: Uint8Array}} */
        store.pendingStructs.update
      );
      store.pendingStructs = null;
      applyUpdateV2(transaction.doc, update);
    }
  }, transactionOrigin, false);
  var applyUpdateV2 = (ydoc, update, transactionOrigin, YDecoder = UpdateDecoderV2) => {
    const decoder = createDecoder(update);
    readUpdateV2(decoder, ydoc, transactionOrigin, new YDecoder(decoder));
  };
  var applyUpdate = (ydoc, update, transactionOrigin) => applyUpdateV2(ydoc, update, transactionOrigin, UpdateDecoderV1);
  var writeStateAsUpdate = (encoder, doc2, targetStateVector = /* @__PURE__ */ new Map()) => {
    writeClientsStructs(encoder, doc2.store, targetStateVector);
    writeDeleteSet(encoder, createDeleteSetFromStructStore(doc2.store));
  };
  var encodeStateAsUpdateV2 = (doc2, encodedTargetStateVector = new Uint8Array([0]), encoder = new UpdateEncoderV2()) => {
    const targetStateVector = decodeStateVector(encodedTargetStateVector);
    writeStateAsUpdate(encoder, doc2, targetStateVector);
    const updates = [encoder.toUint8Array()];
    if (doc2.store.pendingDs) {
      updates.push(doc2.store.pendingDs);
    }
    if (doc2.store.pendingStructs) {
      updates.push(diffUpdateV2(doc2.store.pendingStructs.update, encodedTargetStateVector));
    }
    if (updates.length > 1) {
      if (encoder.constructor === UpdateEncoderV1) {
        return mergeUpdates(updates.map((update, i) => i === 0 ? update : convertUpdateFormatV2ToV1(update)));
      } else if (encoder.constructor === UpdateEncoderV2) {
        return mergeUpdatesV2(updates);
      }
    }
    return updates[0];
  };
  var encodeStateAsUpdate = (doc2, encodedTargetStateVector) => encodeStateAsUpdateV2(doc2, encodedTargetStateVector, new UpdateEncoderV1());
  var readStateVector = (decoder) => {
    const ss = /* @__PURE__ */ new Map();
    const ssLength = readVarUint(decoder.restDecoder);
    for (let i = 0; i < ssLength; i++) {
      const client = readVarUint(decoder.restDecoder);
      const clock = readVarUint(decoder.restDecoder);
      ss.set(client, clock);
    }
    return ss;
  };
  var decodeStateVector = (decodedState) => readStateVector(new DSDecoderV1(createDecoder(decodedState)));
  var writeStateVector = (encoder, sv) => {
    writeVarUint(encoder.restEncoder, sv.size);
    from(sv.entries()).sort((a, b) => b[0] - a[0]).forEach(([client, clock]) => {
      writeVarUint(encoder.restEncoder, client);
      writeVarUint(encoder.restEncoder, clock);
    });
    return encoder;
  };
  var writeDocumentStateVector = (encoder, doc2) => writeStateVector(encoder, getStateVector(doc2.store));
  var encodeStateVectorV2 = (doc2, encoder = new DSEncoderV2()) => {
    if (doc2 instanceof Map) {
      writeStateVector(encoder, doc2);
    } else {
      writeDocumentStateVector(encoder, doc2);
    }
    return encoder.toUint8Array();
  };
  var encodeStateVector = (doc2) => encodeStateVectorV2(doc2, new DSEncoderV1());
  var EventHandler = class {
    constructor() {
      this.l = [];
    }
  };
  var createEventHandler = () => new EventHandler();
  var addEventHandlerListener = (eventHandler, f) => eventHandler.l.push(f);
  var removeEventHandlerListener = (eventHandler, f) => {
    const l = eventHandler.l;
    const len = l.length;
    eventHandler.l = l.filter((g) => f !== g);
    if (len === eventHandler.l.length) {
      console.error("[yjs] Tried to remove event handler that doesn't exist.");
    }
  };
  var callEventHandlerListeners = (eventHandler, arg0, arg1) => callAll(eventHandler.l, [arg0, arg1]);
  var ID = class {
    /**
     * @param {number} client client id
     * @param {number} clock unique per client id, continuous number
     */
    constructor(client, clock) {
      this.client = client;
      this.clock = clock;
    }
  };
  var compareIDs = (a, b) => a === b || a !== null && b !== null && a.client === b.client && a.clock === b.clock;
  var createID = (client, clock) => new ID(client, clock);
  var findRootTypeKey = (type) => {
    for (const [key, value] of type.doc.share.entries()) {
      if (value === type) {
        return key;
      }
    }
    throw unexpectedCase();
  };
  var Snapshot = class {
    /**
     * @param {DeleteSet} ds
     * @param {Map<number,number>} sv state map
     */
    constructor(ds, sv) {
      this.ds = ds;
      this.sv = sv;
    }
  };
  var createSnapshot = (ds, sm) => new Snapshot(ds, sm);
  var emptySnapshot = createSnapshot(createDeleteSet(), /* @__PURE__ */ new Map());
  var isVisible = (item, snapshot) => snapshot === void 0 ? !item.deleted : snapshot.sv.has(item.id.client) && (snapshot.sv.get(item.id.client) || 0) > item.id.clock && !isDeleted(snapshot.ds, item.id);
  var splitSnapshotAffectedStructs = (transaction, snapshot) => {
    const meta = setIfUndefined(transaction.meta, splitSnapshotAffectedStructs, create2);
    const store = transaction.doc.store;
    if (!meta.has(snapshot)) {
      snapshot.sv.forEach((clock, client) => {
        if (clock < getState(store, client)) {
          getItemCleanStart(transaction, createID(client, clock));
        }
      });
      iterateDeletedStructs(transaction, snapshot.ds, (_item) => {
      });
      meta.add(snapshot);
    }
  };
  var StructStore = class {
    constructor() {
      this.clients = /* @__PURE__ */ new Map();
      this.pendingStructs = null;
      this.pendingDs = null;
    }
  };
  var getStateVector = (store) => {
    const sm = /* @__PURE__ */ new Map();
    store.clients.forEach((structs, client) => {
      const struct = structs[structs.length - 1];
      sm.set(client, struct.id.clock + struct.length);
    });
    return sm;
  };
  var getState = (store, client) => {
    const structs = store.clients.get(client);
    if (structs === void 0) {
      return 0;
    }
    const lastStruct = structs[structs.length - 1];
    return lastStruct.id.clock + lastStruct.length;
  };
  var addStruct = (store, struct) => {
    let structs = store.clients.get(struct.id.client);
    if (structs === void 0) {
      structs = [];
      store.clients.set(struct.id.client, structs);
    } else {
      const lastStruct = structs[structs.length - 1];
      if (lastStruct.id.clock + lastStruct.length !== struct.id.clock) {
        throw unexpectedCase();
      }
    }
    structs.push(struct);
  };
  var findIndexSS = (structs, clock) => {
    let left = 0;
    let right = structs.length - 1;
    let mid = structs[right];
    let midclock = mid.id.clock;
    if (midclock === clock) {
      return right;
    }
    let midindex = floor(clock / (midclock + mid.length - 1) * right);
    while (left <= right) {
      mid = structs[midindex];
      midclock = mid.id.clock;
      if (midclock <= clock) {
        if (clock < midclock + mid.length) {
          return midindex;
        }
        left = midindex + 1;
      } else {
        right = midindex - 1;
      }
      midindex = floor((left + right) / 2);
    }
    throw unexpectedCase();
  };
  var find = (store, id2) => {
    const structs = store.clients.get(id2.client);
    return structs[findIndexSS(structs, id2.clock)];
  };
  var getItem = (
    /** @type {function(StructStore,ID):Item} */
    find
  );
  var findIndexCleanStart = (transaction, structs, clock) => {
    const index = findIndexSS(structs, clock);
    const struct = structs[index];
    if (struct.id.clock < clock && struct instanceof Item) {
      structs.splice(index + 1, 0, splitItem(transaction, struct, clock - struct.id.clock));
      return index + 1;
    }
    return index;
  };
  var getItemCleanStart = (transaction, id2) => {
    const structs = (
      /** @type {Array<Item>} */
      transaction.doc.store.clients.get(id2.client)
    );
    return structs[findIndexCleanStart(transaction, structs, id2.clock)];
  };
  var getItemCleanEnd = (transaction, store, id2) => {
    const structs = store.clients.get(id2.client);
    const index = findIndexSS(structs, id2.clock);
    const struct = structs[index];
    if (id2.clock !== struct.id.clock + struct.length - 1 && struct.constructor !== GC) {
      structs.splice(index + 1, 0, splitItem(transaction, struct, id2.clock - struct.id.clock + 1));
    }
    return struct;
  };
  var replaceStruct = (store, struct, newStruct) => {
    const structs = (
      /** @type {Array<GC|Item>} */
      store.clients.get(struct.id.client)
    );
    structs[findIndexSS(structs, struct.id.clock)] = newStruct;
  };
  var iterateStructs = (transaction, structs, clockStart, len, f) => {
    if (len === 0) {
      return;
    }
    const clockEnd = clockStart + len;
    let index = findIndexCleanStart(transaction, structs, clockStart);
    let struct;
    do {
      struct = structs[index++];
      if (clockEnd < struct.id.clock + struct.length) {
        findIndexCleanStart(transaction, structs, clockEnd);
      }
      f(struct);
    } while (index < structs.length && structs[index].id.clock < clockEnd);
  };
  var Transaction = class {
    /**
     * @param {Doc} doc
     * @param {any} origin
     * @param {boolean} local
     */
    constructor(doc2, origin, local) {
      this.doc = doc2;
      this.deleteSet = new DeleteSet();
      this.beforeState = getStateVector(doc2.store);
      this.afterState = /* @__PURE__ */ new Map();
      this.changed = /* @__PURE__ */ new Map();
      this.changedParentTypes = /* @__PURE__ */ new Map();
      this._mergeStructs = [];
      this.origin = origin;
      this.meta = /* @__PURE__ */ new Map();
      this.local = local;
      this.subdocsAdded = /* @__PURE__ */ new Set();
      this.subdocsRemoved = /* @__PURE__ */ new Set();
      this.subdocsLoaded = /* @__PURE__ */ new Set();
      this._needFormattingCleanup = false;
    }
  };
  var writeUpdateMessageFromTransaction = (encoder, transaction) => {
    if (transaction.deleteSet.clients.size === 0 && !any(transaction.afterState, (clock, client) => transaction.beforeState.get(client) !== clock)) {
      return false;
    }
    sortAndMergeDeleteSet(transaction.deleteSet);
    writeStructsFromTransaction(encoder, transaction);
    writeDeleteSet(encoder, transaction.deleteSet);
    return true;
  };
  var addChangedTypeToTransaction = (transaction, type, parentSub) => {
    const item = type._item;
    if (item === null || item.id.clock < (transaction.beforeState.get(item.id.client) || 0) && !item.deleted) {
      setIfUndefined(transaction.changed, type, create2).add(parentSub);
    }
  };
  var tryToMergeWithLefts = (structs, pos) => {
    let right = structs[pos];
    let left = structs[pos - 1];
    let i = pos;
    for (; i > 0; right = left, left = structs[--i - 1]) {
      if (left.deleted === right.deleted && left.constructor === right.constructor) {
        if (left.mergeWith(right)) {
          if (right instanceof Item && right.parentSub !== null && /** @type {AbstractType<any>} */
          right.parent._map.get(right.parentSub) === right) {
            right.parent._map.set(
              right.parentSub,
              /** @type {Item} */
              left
            );
          }
          continue;
        }
      }
      break;
    }
    const merged = pos - i;
    if (merged) {
      structs.splice(pos + 1 - merged, merged);
    }
    return merged;
  };
  var tryGcDeleteSet = (ds, store, gcFilter) => {
    for (const [client, deleteItems] of ds.clients.entries()) {
      const structs = (
        /** @type {Array<GC|Item>} */
        store.clients.get(client)
      );
      for (let di = deleteItems.length - 1; di >= 0; di--) {
        const deleteItem = deleteItems[di];
        const endDeleteItemClock = deleteItem.clock + deleteItem.len;
        for (let si = findIndexSS(structs, deleteItem.clock), struct = structs[si]; si < structs.length && struct.id.clock < endDeleteItemClock; struct = structs[++si]) {
          const struct2 = structs[si];
          if (deleteItem.clock + deleteItem.len <= struct2.id.clock) {
            break;
          }
          if (struct2 instanceof Item && struct2.deleted && !struct2.keep && gcFilter(struct2)) {
            struct2.gc(store, false);
          }
        }
      }
    }
  };
  var tryMergeDeleteSet = (ds, store) => {
    ds.clients.forEach((deleteItems, client) => {
      const structs = (
        /** @type {Array<GC|Item>} */
        store.clients.get(client)
      );
      for (let di = deleteItems.length - 1; di >= 0; di--) {
        const deleteItem = deleteItems[di];
        const mostRightIndexToCheck = min(structs.length - 1, 1 + findIndexSS(structs, deleteItem.clock + deleteItem.len - 1));
        for (let si = mostRightIndexToCheck, struct = structs[si]; si > 0 && struct.id.clock >= deleteItem.clock; struct = structs[si]) {
          si -= 1 + tryToMergeWithLefts(structs, si);
        }
      }
    });
  };
  var cleanupTransactions = (transactionCleanups, i) => {
    if (i < transactionCleanups.length) {
      const transaction = transactionCleanups[i];
      const doc2 = transaction.doc;
      const store = doc2.store;
      const ds = transaction.deleteSet;
      const mergeStructs = transaction._mergeStructs;
      try {
        sortAndMergeDeleteSet(ds);
        transaction.afterState = getStateVector(transaction.doc.store);
        doc2.emit("beforeObserverCalls", [transaction, doc2]);
        const fs = [];
        transaction.changed.forEach(
          (subs, itemtype) => fs.push(() => {
            if (itemtype._item === null || !itemtype._item.deleted) {
              itemtype._callObserver(transaction, subs);
            }
          })
        );
        fs.push(() => {
          transaction.changedParentTypes.forEach((events, type) => {
            if (type._dEH.l.length > 0 && (type._item === null || !type._item.deleted)) {
              events = events.filter(
                (event) => event.target._item === null || !event.target._item.deleted
              );
              events.forEach((event) => {
                event.currentTarget = type;
                event._path = null;
              });
              events.sort((event1, event2) => event1.path.length - event2.path.length);
              fs.push(() => {
                callEventHandlerListeners(type._dEH, events, transaction);
              });
            }
          });
          fs.push(() => doc2.emit("afterTransaction", [transaction, doc2]));
          fs.push(() => {
            if (transaction._needFormattingCleanup) {
              cleanupYTextAfterTransaction(transaction);
            }
          });
        });
        callAll(fs, []);
      } finally {
        if (doc2.gc) {
          tryGcDeleteSet(ds, store, doc2.gcFilter);
        }
        tryMergeDeleteSet(ds, store);
        transaction.afterState.forEach((clock, client) => {
          const beforeClock = transaction.beforeState.get(client) || 0;
          if (beforeClock !== clock) {
            const structs = (
              /** @type {Array<GC|Item>} */
              store.clients.get(client)
            );
            const firstChangePos = max(findIndexSS(structs, beforeClock), 1);
            for (let i2 = structs.length - 1; i2 >= firstChangePos; ) {
              i2 -= 1 + tryToMergeWithLefts(structs, i2);
            }
          }
        });
        for (let i2 = mergeStructs.length - 1; i2 >= 0; i2--) {
          const { client, clock } = mergeStructs[i2].id;
          const structs = (
            /** @type {Array<GC|Item>} */
            store.clients.get(client)
          );
          const replacedStructPos = findIndexSS(structs, clock);
          if (replacedStructPos + 1 < structs.length) {
            if (tryToMergeWithLefts(structs, replacedStructPos + 1) > 1) {
              continue;
            }
          }
          if (replacedStructPos > 0) {
            tryToMergeWithLefts(structs, replacedStructPos);
          }
        }
        if (!transaction.local && transaction.afterState.get(doc2.clientID) !== transaction.beforeState.get(doc2.clientID)) {
          print(ORANGE, BOLD, "[yjs] ", UNBOLD, RED, "Changed the client-id because another client seems to be using it.");
          doc2.clientID = generateNewClientId();
        }
        doc2.emit("afterTransactionCleanup", [transaction, doc2]);
        if (doc2._observers.has("update")) {
          const encoder = new UpdateEncoderV1();
          const hasContent3 = writeUpdateMessageFromTransaction(encoder, transaction);
          if (hasContent3) {
            doc2.emit("update", [encoder.toUint8Array(), transaction.origin, doc2, transaction]);
          }
        }
        if (doc2._observers.has("updateV2")) {
          const encoder = new UpdateEncoderV2();
          const hasContent3 = writeUpdateMessageFromTransaction(encoder, transaction);
          if (hasContent3) {
            doc2.emit("updateV2", [encoder.toUint8Array(), transaction.origin, doc2, transaction]);
          }
        }
        const { subdocsAdded, subdocsLoaded, subdocsRemoved } = transaction;
        if (subdocsAdded.size > 0 || subdocsRemoved.size > 0 || subdocsLoaded.size > 0) {
          subdocsAdded.forEach((subdoc) => {
            subdoc.clientID = doc2.clientID;
            if (subdoc.collectionid == null) {
              subdoc.collectionid = doc2.collectionid;
            }
            doc2.subdocs.add(subdoc);
          });
          subdocsRemoved.forEach((subdoc) => doc2.subdocs.delete(subdoc));
          doc2.emit("subdocs", [{ loaded: subdocsLoaded, added: subdocsAdded, removed: subdocsRemoved }, doc2, transaction]);
          subdocsRemoved.forEach((subdoc) => subdoc.destroy());
        }
        if (transactionCleanups.length <= i + 1) {
          doc2._transactionCleanups = [];
          doc2.emit("afterAllTransactions", [doc2, transactionCleanups]);
        } else {
          cleanupTransactions(transactionCleanups, i + 1);
        }
      }
    }
  };
  var transact = (doc2, f, origin = null, local = true) => {
    const transactionCleanups = doc2._transactionCleanups;
    let initialCall = false;
    let result = null;
    if (doc2._transaction === null) {
      initialCall = true;
      doc2._transaction = new Transaction(doc2, origin, local);
      transactionCleanups.push(doc2._transaction);
      if (transactionCleanups.length === 1) {
        doc2.emit("beforeAllTransactions", [doc2]);
      }
      doc2.emit("beforeTransaction", [doc2._transaction, doc2]);
    }
    try {
      result = f(doc2._transaction);
    } finally {
      if (initialCall) {
        const finishCleanup = doc2._transaction === transactionCleanups[0];
        doc2._transaction = null;
        if (finishCleanup) {
          cleanupTransactions(transactionCleanups, 0);
        }
      }
    }
    return result;
  };
  function* lazyStructReaderGenerator(decoder) {
    const numOfStateUpdates = readVarUint(decoder.restDecoder);
    for (let i = 0; i < numOfStateUpdates; i++) {
      const numberOfStructs = readVarUint(decoder.restDecoder);
      const client = decoder.readClient();
      let clock = readVarUint(decoder.restDecoder);
      for (let i2 = 0; i2 < numberOfStructs; i2++) {
        const info = decoder.readInfo();
        if (info === 10) {
          const len = readVarUint(decoder.restDecoder);
          yield new Skip(createID(client, clock), len);
          clock += len;
        } else if ((BITS5 & info) !== 0) {
          const cantCopyParentInfo = (info & (BIT7 | BIT8)) === 0;
          const struct = new Item(
            createID(client, clock),
            null,
            // left
            (info & BIT8) === BIT8 ? decoder.readLeftID() : null,
            // origin
            null,
            // right
            (info & BIT7) === BIT7 ? decoder.readRightID() : null,
            // right origin
            // @ts-ignore Force writing a string here.
            cantCopyParentInfo ? decoder.readParentInfo() ? decoder.readString() : decoder.readLeftID() : null,
            // parent
            cantCopyParentInfo && (info & BIT6) === BIT6 ? decoder.readString() : null,
            // parentSub
            readItemContent(decoder, info)
            // item content
          );
          yield struct;
          clock += struct.length;
        } else {
          const len = decoder.readLen();
          yield new GC(createID(client, clock), len);
          clock += len;
        }
      }
    }
  }
  var LazyStructReader = class {
    /**
     * @param {UpdateDecoderV1 | UpdateDecoderV2} decoder
     * @param {boolean} filterSkips
     */
    constructor(decoder, filterSkips) {
      this.gen = lazyStructReaderGenerator(decoder);
      this.curr = null;
      this.done = false;
      this.filterSkips = filterSkips;
      this.next();
    }
    /**
     * @return {Item | GC | Skip |null}
     */
    next() {
      do {
        this.curr = this.gen.next().value || null;
      } while (this.filterSkips && this.curr !== null && this.curr.constructor === Skip);
      return this.curr;
    }
  };
  var LazyStructWriter = class {
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     */
    constructor(encoder) {
      this.currClient = 0;
      this.startClock = 0;
      this.written = 0;
      this.encoder = encoder;
      this.clientStructs = [];
    }
  };
  var mergeUpdates = (updates) => mergeUpdatesV2(updates, UpdateDecoderV1, UpdateEncoderV1);
  var sliceStruct = (left, diff) => {
    if (left.constructor === GC) {
      const { client, clock } = left.id;
      return new GC(createID(client, clock + diff), left.length - diff);
    } else if (left.constructor === Skip) {
      const { client, clock } = left.id;
      return new Skip(createID(client, clock + diff), left.length - diff);
    } else {
      const leftItem = (
        /** @type {Item} */
        left
      );
      const { client, clock } = leftItem.id;
      return new Item(
        createID(client, clock + diff),
        null,
        createID(client, clock + diff - 1),
        null,
        leftItem.rightOrigin,
        leftItem.parent,
        leftItem.parentSub,
        leftItem.content.splice(diff)
      );
    }
  };
  var mergeUpdatesV2 = (updates, YDecoder = UpdateDecoderV2, YEncoder = UpdateEncoderV2) => {
    if (updates.length === 1) {
      return updates[0];
    }
    const updateDecoders = updates.map((update) => new YDecoder(createDecoder(update)));
    let lazyStructDecoders = updateDecoders.map((decoder) => new LazyStructReader(decoder, true));
    let currWrite = null;
    const updateEncoder = new YEncoder();
    const lazyStructEncoder = new LazyStructWriter(updateEncoder);
    while (true) {
      lazyStructDecoders = lazyStructDecoders.filter((dec) => dec.curr !== null);
      lazyStructDecoders.sort(
        /** @type {function(any,any):number} */
        (dec1, dec2) => {
          if (dec1.curr.id.client === dec2.curr.id.client) {
            const clockDiff = dec1.curr.id.clock - dec2.curr.id.clock;
            if (clockDiff === 0) {
              return dec1.curr.constructor === dec2.curr.constructor ? 0 : dec1.curr.constructor === Skip ? 1 : -1;
            } else {
              return clockDiff;
            }
          } else {
            return dec2.curr.id.client - dec1.curr.id.client;
          }
        }
      );
      if (lazyStructDecoders.length === 0) {
        break;
      }
      const currDecoder = lazyStructDecoders[0];
      const firstClient = (
        /** @type {Item | GC} */
        currDecoder.curr.id.client
      );
      if (currWrite !== null) {
        let curr = (
          /** @type {Item | GC | null} */
          currDecoder.curr
        );
        let iterated = false;
        while (curr !== null && curr.id.clock + curr.length <= currWrite.struct.id.clock + currWrite.struct.length && curr.id.client >= currWrite.struct.id.client) {
          curr = currDecoder.next();
          iterated = true;
        }
        if (curr === null || // current decoder is empty
        curr.id.client !== firstClient || // check whether there is another decoder that has has updates from `firstClient`
        iterated && curr.id.clock > currWrite.struct.id.clock + currWrite.struct.length) {
          continue;
        }
        if (firstClient !== currWrite.struct.id.client) {
          writeStructToLazyStructWriter(lazyStructEncoder, currWrite.struct, currWrite.offset);
          currWrite = { struct: curr, offset: 0 };
          currDecoder.next();
        } else {
          if (currWrite.struct.id.clock + currWrite.struct.length < curr.id.clock) {
            if (currWrite.struct.constructor === Skip) {
              currWrite.struct.length = curr.id.clock + curr.length - currWrite.struct.id.clock;
            } else {
              writeStructToLazyStructWriter(lazyStructEncoder, currWrite.struct, currWrite.offset);
              const diff = curr.id.clock - currWrite.struct.id.clock - currWrite.struct.length;
              const struct = new Skip(createID(firstClient, currWrite.struct.id.clock + currWrite.struct.length), diff);
              currWrite = { struct, offset: 0 };
            }
          } else {
            const diff = currWrite.struct.id.clock + currWrite.struct.length - curr.id.clock;
            if (diff > 0) {
              if (currWrite.struct.constructor === Skip) {
                currWrite.struct.length -= diff;
              } else {
                curr = sliceStruct(curr, diff);
              }
            }
            if (!currWrite.struct.mergeWith(
              /** @type {any} */
              curr
            )) {
              writeStructToLazyStructWriter(lazyStructEncoder, currWrite.struct, currWrite.offset);
              currWrite = { struct: curr, offset: 0 };
              currDecoder.next();
            }
          }
        }
      } else {
        currWrite = { struct: (
          /** @type {Item | GC} */
          currDecoder.curr
        ), offset: 0 };
        currDecoder.next();
      }
      for (let next = currDecoder.curr; next !== null && next.id.client === firstClient && next.id.clock === currWrite.struct.id.clock + currWrite.struct.length && next.constructor !== Skip; next = currDecoder.next()) {
        writeStructToLazyStructWriter(lazyStructEncoder, currWrite.struct, currWrite.offset);
        currWrite = { struct: next, offset: 0 };
      }
    }
    if (currWrite !== null) {
      writeStructToLazyStructWriter(lazyStructEncoder, currWrite.struct, currWrite.offset);
      currWrite = null;
    }
    finishLazyStructWriting(lazyStructEncoder);
    const dss = updateDecoders.map((decoder) => readDeleteSet(decoder));
    const ds = mergeDeleteSets(dss);
    writeDeleteSet(updateEncoder, ds);
    return updateEncoder.toUint8Array();
  };
  var diffUpdateV2 = (update, sv, YDecoder = UpdateDecoderV2, YEncoder = UpdateEncoderV2) => {
    const state = decodeStateVector(sv);
    const encoder = new YEncoder();
    const lazyStructWriter = new LazyStructWriter(encoder);
    const decoder = new YDecoder(createDecoder(update));
    const reader = new LazyStructReader(decoder, false);
    while (reader.curr) {
      const curr = reader.curr;
      const currClient = curr.id.client;
      const svClock = state.get(currClient) || 0;
      if (reader.curr.constructor === Skip) {
        reader.next();
        continue;
      }
      if (curr.id.clock + curr.length > svClock) {
        writeStructToLazyStructWriter(lazyStructWriter, curr, max(svClock - curr.id.clock, 0));
        reader.next();
        while (reader.curr && reader.curr.id.client === currClient) {
          writeStructToLazyStructWriter(lazyStructWriter, reader.curr, 0);
          reader.next();
        }
      } else {
        while (reader.curr && reader.curr.id.client === currClient && reader.curr.id.clock + reader.curr.length <= svClock) {
          reader.next();
        }
      }
    }
    finishLazyStructWriting(lazyStructWriter);
    const ds = readDeleteSet(decoder);
    writeDeleteSet(encoder, ds);
    return encoder.toUint8Array();
  };
  var flushLazyStructWriter = (lazyWriter) => {
    if (lazyWriter.written > 0) {
      lazyWriter.clientStructs.push({ written: lazyWriter.written, restEncoder: toUint8Array(lazyWriter.encoder.restEncoder) });
      lazyWriter.encoder.restEncoder = createEncoder();
      lazyWriter.written = 0;
    }
  };
  var writeStructToLazyStructWriter = (lazyWriter, struct, offset) => {
    if (lazyWriter.written > 0 && lazyWriter.currClient !== struct.id.client) {
      flushLazyStructWriter(lazyWriter);
    }
    if (lazyWriter.written === 0) {
      lazyWriter.currClient = struct.id.client;
      lazyWriter.encoder.writeClient(struct.id.client);
      writeVarUint(lazyWriter.encoder.restEncoder, struct.id.clock + offset);
    }
    struct.write(lazyWriter.encoder, offset);
    lazyWriter.written++;
  };
  var finishLazyStructWriting = (lazyWriter) => {
    flushLazyStructWriter(lazyWriter);
    const restEncoder = lazyWriter.encoder.restEncoder;
    writeVarUint(restEncoder, lazyWriter.clientStructs.length);
    for (let i = 0; i < lazyWriter.clientStructs.length; i++) {
      const partStructs = lazyWriter.clientStructs[i];
      writeVarUint(restEncoder, partStructs.written);
      writeUint8Array(restEncoder, partStructs.restEncoder);
    }
  };
  var convertUpdateFormat = (update, blockTransformer, YDecoder, YEncoder) => {
    const updateDecoder = new YDecoder(createDecoder(update));
    const lazyDecoder = new LazyStructReader(updateDecoder, false);
    const updateEncoder = new YEncoder();
    const lazyWriter = new LazyStructWriter(updateEncoder);
    for (let curr = lazyDecoder.curr; curr !== null; curr = lazyDecoder.next()) {
      writeStructToLazyStructWriter(lazyWriter, blockTransformer(curr), 0);
    }
    finishLazyStructWriting(lazyWriter);
    const ds = readDeleteSet(updateDecoder);
    writeDeleteSet(updateEncoder, ds);
    return updateEncoder.toUint8Array();
  };
  var convertUpdateFormatV2ToV1 = (update) => convertUpdateFormat(update, id, UpdateDecoderV2, UpdateEncoderV1);
  var errorComputeChanges = "You must not compute changes after the event-handler fired.";
  var YEvent = class {
    /**
     * @param {T} target The changed type.
     * @param {Transaction} transaction
     */
    constructor(target, transaction) {
      this.target = target;
      this.currentTarget = target;
      this.transaction = transaction;
      this._changes = null;
      this._keys = null;
      this._delta = null;
      this._path = null;
    }
    /**
     * Computes the path from `y` to the changed type.
     *
     * @todo v14 should standardize on path: Array<{parent, index}> because that is easier to work with.
     *
     * The following property holds:
     * @example
     *   let type = y
     *   event.path.forEach(dir => {
     *     type = type.get(dir)
     *   })
     *   type === event.target // => true
     */
    get path() {
      return this._path || (this._path = getPathTo(this.currentTarget, this.target));
    }
    /**
     * Check if a struct is deleted by this event.
     *
     * In contrast to change.deleted, this method also returns true if the struct was added and then deleted.
     *
     * @param {AbstractStruct} struct
     * @return {boolean}
     */
    deletes(struct) {
      return isDeleted(this.transaction.deleteSet, struct.id);
    }
    /**
     * @type {Map<string, { action: 'add' | 'update' | 'delete', oldValue: any }>}
     */
    get keys() {
      if (this._keys === null) {
        if (this.transaction.doc._transactionCleanups.length === 0) {
          throw create3(errorComputeChanges);
        }
        const keys2 = /* @__PURE__ */ new Map();
        const target = this.target;
        const changed = (
          /** @type Set<string|null> */
          this.transaction.changed.get(target)
        );
        changed.forEach((key) => {
          if (key !== null) {
            const item = (
              /** @type {Item} */
              target._map.get(key)
            );
            let action;
            let oldValue;
            if (this.adds(item)) {
              let prev = item.left;
              while (prev !== null && this.adds(prev)) {
                prev = prev.left;
              }
              if (this.deletes(item)) {
                if (prev !== null && this.deletes(prev)) {
                  action = "delete";
                  oldValue = last(prev.content.getContent());
                } else {
                  return;
                }
              } else {
                if (prev !== null && this.deletes(prev)) {
                  action = "update";
                  oldValue = last(prev.content.getContent());
                } else {
                  action = "add";
                  oldValue = void 0;
                }
              }
            } else {
              if (this.deletes(item)) {
                action = "delete";
                oldValue = last(
                  /** @type {Item} */
                  item.content.getContent()
                );
              } else {
                return;
              }
            }
            keys2.set(key, { action, oldValue });
          }
        });
        this._keys = keys2;
      }
      return this._keys;
    }
    /**
     * This is a computed property. Note that this can only be safely computed during the
     * event call. Computing this property after other changes happened might result in
     * unexpected behavior (incorrect computation of deltas). A safe way to collect changes
     * is to store the `changes` or the `delta` object. Avoid storing the `transaction` object.
     *
     * @type {Array<{insert?: string | Array<any> | object | AbstractType<any>, retain?: number, delete?: number, attributes?: Object<string, any>}>}
     */
    get delta() {
      return this.changes.delta;
    }
    /**
     * Check if a struct is added by this event.
     *
     * In contrast to change.deleted, this method also returns true if the struct was added and then deleted.
     *
     * @param {AbstractStruct} struct
     * @return {boolean}
     */
    adds(struct) {
      return struct.id.clock >= (this.transaction.beforeState.get(struct.id.client) || 0);
    }
    /**
     * This is a computed property. Note that this can only be safely computed during the
     * event call. Computing this property after other changes happened might result in
     * unexpected behavior (incorrect computation of deltas). A safe way to collect changes
     * is to store the `changes` or the `delta` object. Avoid storing the `transaction` object.
     *
     * @type {{added:Set<Item>,deleted:Set<Item>,keys:Map<string,{action:'add'|'update'|'delete',oldValue:any}>,delta:Array<{insert?:Array<any>|string, delete?:number, retain?:number}>}}
     */
    get changes() {
      let changes = this._changes;
      if (changes === null) {
        if (this.transaction.doc._transactionCleanups.length === 0) {
          throw create3(errorComputeChanges);
        }
        const target = this.target;
        const added = create2();
        const deleted = create2();
        const delta = [];
        changes = {
          added,
          deleted,
          delta,
          keys: this.keys
        };
        const changed = (
          /** @type Set<string|null> */
          this.transaction.changed.get(target)
        );
        if (changed.has(null)) {
          let lastOp = null;
          const packOp = () => {
            if (lastOp) {
              delta.push(lastOp);
            }
          };
          for (let item = target._start; item !== null; item = item.right) {
            if (item.deleted) {
              if (this.deletes(item) && !this.adds(item)) {
                if (lastOp === null || lastOp.delete === void 0) {
                  packOp();
                  lastOp = { delete: 0 };
                }
                lastOp.delete += item.length;
                deleted.add(item);
              }
            } else {
              if (this.adds(item)) {
                if (lastOp === null || lastOp.insert === void 0) {
                  packOp();
                  lastOp = { insert: [] };
                }
                lastOp.insert = lastOp.insert.concat(item.content.getContent());
                added.add(item);
              } else {
                if (lastOp === null || lastOp.retain === void 0) {
                  packOp();
                  lastOp = { retain: 0 };
                }
                lastOp.retain += item.length;
              }
            }
          }
          if (lastOp !== null && lastOp.retain === void 0) {
            packOp();
          }
        }
        this._changes = changes;
      }
      return (
        /** @type {any} */
        changes
      );
    }
  };
  var getPathTo = (parent, child) => {
    const path = [];
    while (child._item !== null && child !== parent) {
      if (child._item.parentSub !== null) {
        path.unshift(child._item.parentSub);
      } else {
        let i = 0;
        let c = (
          /** @type {AbstractType<any>} */
          child._item.parent._start
        );
        while (c !== child._item && c !== null) {
          if (!c.deleted && c.countable) {
            i += c.length;
          }
          c = c.right;
        }
        path.unshift(i);
      }
      child = /** @type {AbstractType<any>} */
      child._item.parent;
    }
    return path;
  };
  var warnPrematureAccess = () => {
    warn("Invalid access: Add Yjs type to a document before reading data.");
  };
  var maxSearchMarker = 80;
  var globalSearchMarkerTimestamp = 0;
  var ArraySearchMarker = class {
    /**
     * @param {Item} p
     * @param {number} index
     */
    constructor(p, index) {
      p.marker = true;
      this.p = p;
      this.index = index;
      this.timestamp = globalSearchMarkerTimestamp++;
    }
  };
  var refreshMarkerTimestamp = (marker) => {
    marker.timestamp = globalSearchMarkerTimestamp++;
  };
  var overwriteMarker = (marker, p, index) => {
    marker.p.marker = false;
    marker.p = p;
    p.marker = true;
    marker.index = index;
    marker.timestamp = globalSearchMarkerTimestamp++;
  };
  var markPosition = (searchMarker, p, index) => {
    if (searchMarker.length >= maxSearchMarker) {
      const marker = searchMarker.reduce((a, b) => a.timestamp < b.timestamp ? a : b);
      overwriteMarker(marker, p, index);
      return marker;
    } else {
      const pm = new ArraySearchMarker(p, index);
      searchMarker.push(pm);
      return pm;
    }
  };
  var findMarker = (yarray, index) => {
    if (yarray._start === null || index === 0 || yarray._searchMarker === null) {
      return null;
    }
    const marker = yarray._searchMarker.length === 0 ? null : yarray._searchMarker.reduce((a, b) => abs(index - a.index) < abs(index - b.index) ? a : b);
    let p = yarray._start;
    let pindex = 0;
    if (marker !== null) {
      p = marker.p;
      pindex = marker.index;
      refreshMarkerTimestamp(marker);
    }
    while (p.right !== null && pindex < index) {
      if (!p.deleted && p.countable) {
        if (index < pindex + p.length) {
          break;
        }
        pindex += p.length;
      }
      p = p.right;
    }
    while (p.left !== null && pindex > index) {
      p = p.left;
      if (!p.deleted && p.countable) {
        pindex -= p.length;
      }
    }
    while (p.left !== null && p.left.id.client === p.id.client && p.left.id.clock + p.left.length === p.id.clock) {
      p = p.left;
      if (!p.deleted && p.countable) {
        pindex -= p.length;
      }
    }
    if (marker !== null && abs(marker.index - pindex) < /** @type {YText|YArray<any>} */
    p.parent.length / maxSearchMarker) {
      overwriteMarker(marker, p, pindex);
      return marker;
    } else {
      return markPosition(yarray._searchMarker, p, pindex);
    }
  };
  var updateMarkerChanges = (searchMarker, index, len) => {
    for (let i = searchMarker.length - 1; i >= 0; i--) {
      const m = searchMarker[i];
      if (len > 0) {
        let p = m.p;
        p.marker = false;
        while (p && (p.deleted || !p.countable)) {
          p = p.left;
          if (p && !p.deleted && p.countable) {
            m.index -= p.length;
          }
        }
        if (p === null || p.marker === true) {
          searchMarker.splice(i, 1);
          continue;
        }
        m.p = p;
        p.marker = true;
      }
      if (index < m.index || len > 0 && index === m.index) {
        m.index = max(index, m.index + len);
      }
    }
  };
  var callTypeObservers = (type, transaction, event) => {
    const changedType = type;
    const changedParentTypes = transaction.changedParentTypes;
    while (true) {
      setIfUndefined(changedParentTypes, type, () => []).push(event);
      if (type._item === null) {
        break;
      }
      type = /** @type {AbstractType<any>} */
      type._item.parent;
    }
    callEventHandlerListeners(changedType._eH, event, transaction);
  };
  var AbstractType = class {
    constructor() {
      this._item = null;
      this._map = /* @__PURE__ */ new Map();
      this._start = null;
      this.doc = null;
      this._length = 0;
      this._eH = createEventHandler();
      this._dEH = createEventHandler();
      this._searchMarker = null;
    }
    /**
     * @return {AbstractType<any>|null}
     */
    get parent() {
      return this._item ? (
        /** @type {AbstractType<any>} */
        this._item.parent
      ) : null;
    }
    /**
     * Integrate this type into the Yjs instance.
     *
     * * Save this struct in the os
     * * This type is sent to other client
     * * Observer functions are fired
     *
     * @param {Doc} y The Yjs instance
     * @param {Item|null} item
     */
    _integrate(y, item) {
      this.doc = y;
      this._item = item;
    }
    /**
     * @return {AbstractType<EventType>}
     */
    _copy() {
      throw methodUnimplemented();
    }
    /**
     * Makes a copy of this data type that can be included somewhere else.
     *
     * Note that the content is only readable _after_ it has been included somewhere in the Ydoc.
     *
     * @return {AbstractType<EventType>}
     */
    clone() {
      throw methodUnimplemented();
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} _encoder
     */
    _write(_encoder) {
    }
    /**
     * The first non-deleted item
     */
    get _first() {
      let n = this._start;
      while (n !== null && n.deleted) {
        n = n.right;
      }
      return n;
    }
    /**
     * Creates YEvent and calls all type observers.
     * Must be implemented by each type.
     *
     * @param {Transaction} transaction
     * @param {Set<null|string>} _parentSubs Keys changed on this type. `null` if list was modified.
     */
    _callObserver(transaction, _parentSubs) {
      if (!transaction.local && this._searchMarker) {
        this._searchMarker.length = 0;
      }
    }
    /**
     * Observe all events that are created on this type.
     *
     * @param {function(EventType, Transaction):void} f Observer function
     */
    observe(f) {
      addEventHandlerListener(this._eH, f);
    }
    /**
     * Observe all events that are created by this type and its children.
     *
     * @param {function(Array<YEvent<any>>,Transaction):void} f Observer function
     */
    observeDeep(f) {
      addEventHandlerListener(this._dEH, f);
    }
    /**
     * Unregister an observer function.
     *
     * @param {function(EventType,Transaction):void} f Observer function
     */
    unobserve(f) {
      removeEventHandlerListener(this._eH, f);
    }
    /**
     * Unregister an observer function.
     *
     * @param {function(Array<YEvent<any>>,Transaction):void} f Observer function
     */
    unobserveDeep(f) {
      removeEventHandlerListener(this._dEH, f);
    }
    /**
     * @abstract
     * @return {any}
     */
    toJSON() {
    }
  };
  var typeListSlice = (type, start, end) => {
    type.doc ?? warnPrematureAccess();
    if (start < 0) {
      start = type._length + start;
    }
    if (end < 0) {
      end = type._length + end;
    }
    let len = end - start;
    const cs = [];
    let n = type._start;
    while (n !== null && len > 0) {
      if (n.countable && !n.deleted) {
        const c = n.content.getContent();
        if (c.length <= start) {
          start -= c.length;
        } else {
          for (let i = start; i < c.length && len > 0; i++) {
            cs.push(c[i]);
            len--;
          }
          start = 0;
        }
      }
      n = n.right;
    }
    return cs;
  };
  var typeListToArray = (type) => {
    type.doc ?? warnPrematureAccess();
    const cs = [];
    let n = type._start;
    while (n !== null) {
      if (n.countable && !n.deleted) {
        const c = n.content.getContent();
        for (let i = 0; i < c.length; i++) {
          cs.push(c[i]);
        }
      }
      n = n.right;
    }
    return cs;
  };
  var typeListForEach = (type, f) => {
    let index = 0;
    let n = type._start;
    type.doc ?? warnPrematureAccess();
    while (n !== null) {
      if (n.countable && !n.deleted) {
        const c = n.content.getContent();
        for (let i = 0; i < c.length; i++) {
          f(c[i], index++, type);
        }
      }
      n = n.right;
    }
  };
  var typeListMap = (type, f) => {
    const result = [];
    typeListForEach(type, (c, i) => {
      result.push(f(c, i, type));
    });
    return result;
  };
  var typeListCreateIterator = (type) => {
    let n = type._start;
    let currentContent = null;
    let currentContentIndex = 0;
    return {
      [Symbol.iterator]() {
        return this;
      },
      next: () => {
        if (currentContent === null) {
          while (n !== null && n.deleted) {
            n = n.right;
          }
          if (n === null) {
            return {
              done: true,
              value: void 0
            };
          }
          currentContent = n.content.getContent();
          currentContentIndex = 0;
          n = n.right;
        }
        const value = currentContent[currentContentIndex++];
        if (currentContent.length <= currentContentIndex) {
          currentContent = null;
        }
        return {
          done: false,
          value
        };
      }
    };
  };
  var typeListGet = (type, index) => {
    type.doc ?? warnPrematureAccess();
    const marker = findMarker(type, index);
    let n = type._start;
    if (marker !== null) {
      n = marker.p;
      index -= marker.index;
    }
    for (; n !== null; n = n.right) {
      if (!n.deleted && n.countable) {
        if (index < n.length) {
          return n.content.getContent()[index];
        }
        index -= n.length;
      }
    }
  };
  var typeListInsertGenericsAfter = (transaction, parent, referenceItem, content) => {
    let left = referenceItem;
    const doc2 = transaction.doc;
    const ownClientId = doc2.clientID;
    const store = doc2.store;
    const right = referenceItem === null ? parent._start : referenceItem.right;
    let jsonContent = [];
    const packJsonContent = () => {
      if (jsonContent.length > 0) {
        left = new Item(createID(ownClientId, getState(store, ownClientId)), left, left && left.lastId, right, right && right.id, parent, null, new ContentAny(jsonContent));
        left.integrate(transaction, 0);
        jsonContent = [];
      }
    };
    content.forEach((c) => {
      if (c === null) {
        jsonContent.push(c);
      } else {
        switch (c.constructor) {
          case Number:
          case Object:
          case Boolean:
          case Array:
          case String:
            jsonContent.push(c);
            break;
          default:
            packJsonContent();
            switch (c.constructor) {
              case Uint8Array:
              case ArrayBuffer:
                left = new Item(createID(ownClientId, getState(store, ownClientId)), left, left && left.lastId, right, right && right.id, parent, null, new ContentBinary(new Uint8Array(
                  /** @type {Uint8Array} */
                  c
                )));
                left.integrate(transaction, 0);
                break;
              case Doc:
                left = new Item(createID(ownClientId, getState(store, ownClientId)), left, left && left.lastId, right, right && right.id, parent, null, new ContentDoc(
                  /** @type {Doc} */
                  c
                ));
                left.integrate(transaction, 0);
                break;
              default:
                if (c instanceof AbstractType) {
                  left = new Item(createID(ownClientId, getState(store, ownClientId)), left, left && left.lastId, right, right && right.id, parent, null, new ContentType(c));
                  left.integrate(transaction, 0);
                } else {
                  throw new Error("Unexpected content type in insert operation");
                }
            }
        }
      }
    });
    packJsonContent();
  };
  var lengthExceeded = () => create3("Length exceeded!");
  var typeListInsertGenerics = (transaction, parent, index, content) => {
    if (index > parent._length) {
      throw lengthExceeded();
    }
    if (index === 0) {
      if (parent._searchMarker) {
        updateMarkerChanges(parent._searchMarker, index, content.length);
      }
      return typeListInsertGenericsAfter(transaction, parent, null, content);
    }
    const startIndex = index;
    const marker = findMarker(parent, index);
    let n = parent._start;
    if (marker !== null) {
      n = marker.p;
      index -= marker.index;
      if (index === 0) {
        n = n.prev;
        index += n && n.countable && !n.deleted ? n.length : 0;
      }
    }
    for (; n !== null; n = n.right) {
      if (!n.deleted && n.countable) {
        if (index <= n.length) {
          if (index < n.length) {
            getItemCleanStart(transaction, createID(n.id.client, n.id.clock + index));
          }
          break;
        }
        index -= n.length;
      }
    }
    if (parent._searchMarker) {
      updateMarkerChanges(parent._searchMarker, startIndex, content.length);
    }
    return typeListInsertGenericsAfter(transaction, parent, n, content);
  };
  var typeListPushGenerics = (transaction, parent, content) => {
    const marker = (parent._searchMarker || []).reduce((maxMarker, currMarker) => currMarker.index > maxMarker.index ? currMarker : maxMarker, { index: 0, p: parent._start });
    let n = marker.p;
    if (n) {
      while (n.right) {
        n = n.right;
      }
    }
    return typeListInsertGenericsAfter(transaction, parent, n, content);
  };
  var typeListDelete = (transaction, parent, index, length3) => {
    if (length3 === 0) {
      return;
    }
    const startIndex = index;
    const startLength = length3;
    const marker = findMarker(parent, index);
    let n = parent._start;
    if (marker !== null) {
      n = marker.p;
      index -= marker.index;
    }
    for (; n !== null && index > 0; n = n.right) {
      if (!n.deleted && n.countable) {
        if (index < n.length) {
          getItemCleanStart(transaction, createID(n.id.client, n.id.clock + index));
        }
        index -= n.length;
      }
    }
    while (length3 > 0 && n !== null) {
      if (!n.deleted) {
        if (length3 < n.length) {
          getItemCleanStart(transaction, createID(n.id.client, n.id.clock + length3));
        }
        n.delete(transaction);
        length3 -= n.length;
      }
      n = n.right;
    }
    if (length3 > 0) {
      throw lengthExceeded();
    }
    if (parent._searchMarker) {
      updateMarkerChanges(
        parent._searchMarker,
        startIndex,
        -startLength + length3
        /* in case we remove the above exception */
      );
    }
  };
  var typeMapDelete = (transaction, parent, key) => {
    const c = parent._map.get(key);
    if (c !== void 0) {
      c.delete(transaction);
    }
  };
  var typeMapSet = (transaction, parent, key, value) => {
    const left = parent._map.get(key) || null;
    const doc2 = transaction.doc;
    const ownClientId = doc2.clientID;
    let content;
    if (value == null) {
      content = new ContentAny([value]);
    } else {
      switch (value.constructor) {
        case Number:
        case Object:
        case Boolean:
        case Array:
        case String:
        case Date:
        case BigInt:
          content = new ContentAny([value]);
          break;
        case Uint8Array:
          content = new ContentBinary(
            /** @type {Uint8Array} */
            value
          );
          break;
        case Doc:
          content = new ContentDoc(
            /** @type {Doc} */
            value
          );
          break;
        default:
          if (value instanceof AbstractType) {
            content = new ContentType(value);
          } else {
            throw new Error("Unexpected content type");
          }
      }
    }
    new Item(createID(ownClientId, getState(doc2.store, ownClientId)), left, left && left.lastId, null, null, parent, key, content).integrate(transaction, 0);
  };
  var typeMapGet = (parent, key) => {
    parent.doc ?? warnPrematureAccess();
    const val = parent._map.get(key);
    return val !== void 0 && !val.deleted ? val.content.getContent()[val.length - 1] : void 0;
  };
  var typeMapGetAll = (parent) => {
    const res = {};
    parent.doc ?? warnPrematureAccess();
    parent._map.forEach((value, key) => {
      if (!value.deleted) {
        res[key] = value.content.getContent()[value.length - 1];
      }
    });
    return res;
  };
  var typeMapHas = (parent, key) => {
    parent.doc ?? warnPrematureAccess();
    const val = parent._map.get(key);
    return val !== void 0 && !val.deleted;
  };
  var typeMapGetAllSnapshot = (parent, snapshot) => {
    const res = {};
    parent._map.forEach((value, key) => {
      let v = value;
      while (v !== null && (!snapshot.sv.has(v.id.client) || v.id.clock >= (snapshot.sv.get(v.id.client) || 0))) {
        v = v.left;
      }
      if (v !== null && isVisible(v, snapshot)) {
        res[key] = v.content.getContent()[v.length - 1];
      }
    });
    return res;
  };
  var createMapIterator = (type) => {
    type.doc ?? warnPrematureAccess();
    return iteratorFilter(
      type._map.entries(),
      /** @param {any} entry */
      (entry) => !entry[1].deleted
    );
  };
  var YArrayEvent = class extends YEvent {
  };
  var YArray = class _YArray extends AbstractType {
    constructor() {
      super();
      this._prelimContent = [];
      this._searchMarker = [];
    }
    /**
     * Construct a new YArray containing the specified items.
     * @template {Object<string,any>|Array<any>|number|null|string|Uint8Array} T
     * @param {Array<T>} items
     * @return {YArray<T>}
     */
    static from(items) {
      const a = new _YArray();
      a.push(items);
      return a;
    }
    /**
     * Integrate this type into the Yjs instance.
     *
     * * Save this struct in the os
     * * This type is sent to other client
     * * Observer functions are fired
     *
     * @param {Doc} y The Yjs instance
     * @param {Item} item
     */
    _integrate(y, item) {
      super._integrate(y, item);
      this.insert(
        0,
        /** @type {Array<any>} */
        this._prelimContent
      );
      this._prelimContent = null;
    }
    /**
     * @return {YArray<T>}
     */
    _copy() {
      return new _YArray();
    }
    /**
     * Makes a copy of this data type that can be included somewhere else.
     *
     * Note that the content is only readable _after_ it has been included somewhere in the Ydoc.
     *
     * @return {YArray<T>}
     */
    clone() {
      const arr = new _YArray();
      arr.insert(0, this.toArray().map(
        (el) => el instanceof AbstractType ? (
          /** @type {typeof el} */
          el.clone()
        ) : el
      ));
      return arr;
    }
    get length() {
      this.doc ?? warnPrematureAccess();
      return this._length;
    }
    /**
     * Creates YArrayEvent and calls observers.
     *
     * @param {Transaction} transaction
     * @param {Set<null|string>} parentSubs Keys changed on this type. `null` if list was modified.
     */
    _callObserver(transaction, parentSubs) {
      super._callObserver(transaction, parentSubs);
      callTypeObservers(this, transaction, new YArrayEvent(this, transaction));
    }
    /**
     * Inserts new content at an index.
     *
     * Important: This function expects an array of content. Not just a content
     * object. The reason for this "weirdness" is that inserting several elements
     * is very efficient when it is done as a single operation.
     *
     * @example
     *  // Insert character 'a' at position 0
     *  yarray.insert(0, ['a'])
     *  // Insert numbers 1, 2 at position 1
     *  yarray.insert(1, [1, 2])
     *
     * @param {number} index The index to insert content at.
     * @param {Array<T>} content The array of content
     */
    insert(index, content) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeListInsertGenerics(
            transaction,
            this,
            index,
            /** @type {any} */
            content
          );
        });
      } else {
        this._prelimContent.splice(index, 0, ...content);
      }
    }
    /**
     * Appends content to this YArray.
     *
     * @param {Array<T>} content Array of content to append.
     *
     * @todo Use the following implementation in all types.
     */
    push(content) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeListPushGenerics(
            transaction,
            this,
            /** @type {any} */
            content
          );
        });
      } else {
        this._prelimContent.push(...content);
      }
    }
    /**
     * Prepends content to this YArray.
     *
     * @param {Array<T>} content Array of content to prepend.
     */
    unshift(content) {
      this.insert(0, content);
    }
    /**
     * Deletes elements starting from an index.
     *
     * @param {number} index Index at which to start deleting elements
     * @param {number} length The number of elements to remove. Defaults to 1.
     */
    delete(index, length3 = 1) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeListDelete(transaction, this, index, length3);
        });
      } else {
        this._prelimContent.splice(index, length3);
      }
    }
    /**
     * Returns the i-th element from a YArray.
     *
     * @param {number} index The index of the element to return from the YArray
     * @return {T}
     */
    get(index) {
      return typeListGet(this, index);
    }
    /**
     * Transforms this YArray to a JavaScript Array.
     *
     * @return {Array<T>}
     */
    toArray() {
      return typeListToArray(this);
    }
    /**
     * Returns a portion of this YArray into a JavaScript Array selected
     * from start to end (end not included).
     *
     * @param {number} [start]
     * @param {number} [end]
     * @return {Array<T>}
     */
    slice(start = 0, end = this.length) {
      return typeListSlice(this, start, end);
    }
    /**
     * Transforms this Shared Type to a JSON object.
     *
     * @return {Array<any>}
     */
    toJSON() {
      return this.map((c) => c instanceof AbstractType ? c.toJSON() : c);
    }
    /**
     * Returns an Array with the result of calling a provided function on every
     * element of this YArray.
     *
     * @template M
     * @param {function(T,number,YArray<T>):M} f Function that produces an element of the new Array
     * @return {Array<M>} A new array with each element being the result of the
     *                 callback function
     */
    map(f) {
      return typeListMap(
        this,
        /** @type {any} */
        f
      );
    }
    /**
     * Executes a provided function once on every element of this YArray.
     *
     * @param {function(T,number,YArray<T>):void} f A function to execute on every element of this YArray.
     */
    forEach(f) {
      typeListForEach(this, f);
    }
    /**
     * @return {IterableIterator<T>}
     */
    [Symbol.iterator]() {
      return typeListCreateIterator(this);
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     */
    _write(encoder) {
      encoder.writeTypeRef(YArrayRefID);
    }
  };
  var readYArray = (_decoder) => new YArray();
  var YMapEvent = class extends YEvent {
    /**
     * @param {YMap<T>} ymap The YArray that changed.
     * @param {Transaction} transaction
     * @param {Set<any>} subs The keys that changed.
     */
    constructor(ymap, transaction, subs) {
      super(ymap, transaction);
      this.keysChanged = subs;
    }
  };
  var YMap = class _YMap extends AbstractType {
    /**
     *
     * @param {Iterable<readonly [string, any]>=} entries - an optional iterable to initialize the YMap
     */
    constructor(entries) {
      super();
      this._prelimContent = null;
      if (entries === void 0) {
        this._prelimContent = /* @__PURE__ */ new Map();
      } else {
        this._prelimContent = new Map(entries);
      }
    }
    /**
     * Integrate this type into the Yjs instance.
     *
     * * Save this struct in the os
     * * This type is sent to other client
     * * Observer functions are fired
     *
     * @param {Doc} y The Yjs instance
     * @param {Item} item
     */
    _integrate(y, item) {
      super._integrate(y, item);
      this._prelimContent.forEach((value, key) => {
        this.set(key, value);
      });
      this._prelimContent = null;
    }
    /**
     * @return {YMap<MapType>}
     */
    _copy() {
      return new _YMap();
    }
    /**
     * Makes a copy of this data type that can be included somewhere else.
     *
     * Note that the content is only readable _after_ it has been included somewhere in the Ydoc.
     *
     * @return {YMap<MapType>}
     */
    clone() {
      const map2 = new _YMap();
      this.forEach((value, key) => {
        map2.set(key, value instanceof AbstractType ? (
          /** @type {typeof value} */
          value.clone()
        ) : value);
      });
      return map2;
    }
    /**
     * Creates YMapEvent and calls observers.
     *
     * @param {Transaction} transaction
     * @param {Set<null|string>} parentSubs Keys changed on this type. `null` if list was modified.
     */
    _callObserver(transaction, parentSubs) {
      callTypeObservers(this, transaction, new YMapEvent(this, transaction, parentSubs));
    }
    /**
     * Transforms this Shared Type to a JSON object.
     *
     * @return {Object<string,any>}
     */
    toJSON() {
      this.doc ?? warnPrematureAccess();
      const map2 = {};
      this._map.forEach((item, key) => {
        if (!item.deleted) {
          const v = item.content.getContent()[item.length - 1];
          map2[key] = v instanceof AbstractType ? v.toJSON() : v;
        }
      });
      return map2;
    }
    /**
     * Returns the size of the YMap (count of key/value pairs)
     *
     * @return {number}
     */
    get size() {
      return [...createMapIterator(this)].length;
    }
    /**
     * Returns the keys for each element in the YMap Type.
     *
     * @return {IterableIterator<string>}
     */
    keys() {
      return iteratorMap(
        createMapIterator(this),
        /** @param {any} v */
        (v) => v[0]
      );
    }
    /**
     * Returns the values for each element in the YMap Type.
     *
     * @return {IterableIterator<MapType>}
     */
    values() {
      return iteratorMap(
        createMapIterator(this),
        /** @param {any} v */
        (v) => v[1].content.getContent()[v[1].length - 1]
      );
    }
    /**
     * Returns an Iterator of [key, value] pairs
     *
     * @return {IterableIterator<[string, MapType]>}
     */
    entries() {
      return iteratorMap(
        createMapIterator(this),
        /** @param {any} v */
        (v) => (
          /** @type {any} */
          [v[0], v[1].content.getContent()[v[1].length - 1]]
        )
      );
    }
    /**
     * Executes a provided function on once on every key-value pair.
     *
     * @param {function(MapType,string,YMap<MapType>):void} f A function to execute on every element of this YArray.
     */
    forEach(f) {
      this.doc ?? warnPrematureAccess();
      this._map.forEach((item, key) => {
        if (!item.deleted) {
          f(item.content.getContent()[item.length - 1], key, this);
        }
      });
    }
    /**
     * Returns an Iterator of [key, value] pairs
     *
     * @return {IterableIterator<[string, MapType]>}
     */
    [Symbol.iterator]() {
      return this.entries();
    }
    /**
     * Remove a specified element from this YMap.
     *
     * @param {string} key The key of the element to remove.
     */
    delete(key) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeMapDelete(transaction, this, key);
        });
      } else {
        this._prelimContent.delete(key);
      }
    }
    /**
     * Adds or updates an element with a specified key and value.
     * @template {MapType} VAL
     *
     * @param {string} key The key of the element to add to this YMap
     * @param {VAL} value The value of the element to add
     * @return {VAL}
     */
    set(key, value) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeMapSet(
            transaction,
            this,
            key,
            /** @type {any} */
            value
          );
        });
      } else {
        this._prelimContent.set(key, value);
      }
      return value;
    }
    /**
     * Returns a specified element from this YMap.
     *
     * @param {string} key
     * @return {MapType|undefined}
     */
    get(key) {
      return (
        /** @type {any} */
        typeMapGet(this, key)
      );
    }
    /**
     * Returns a boolean indicating whether the specified key exists or not.
     *
     * @param {string} key The key to test.
     * @return {boolean}
     */
    has(key) {
      return typeMapHas(this, key);
    }
    /**
     * Removes all elements from this YMap.
     */
    clear() {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          this.forEach(function(_value, key, map2) {
            typeMapDelete(transaction, map2, key);
          });
        });
      } else {
        this._prelimContent.clear();
      }
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     */
    _write(encoder) {
      encoder.writeTypeRef(YMapRefID);
    }
  };
  var readYMap = (_decoder) => new YMap();
  var equalAttrs = (a, b) => a === b || typeof a === "object" && typeof b === "object" && a && b && equalFlat(a, b);
  var ItemTextListPosition = class {
    /**
     * @param {Item|null} left
     * @param {Item|null} right
     * @param {number} index
     * @param {Map<string,any>} currentAttributes
     */
    constructor(left, right, index, currentAttributes) {
      this.left = left;
      this.right = right;
      this.index = index;
      this.currentAttributes = currentAttributes;
    }
    /**
     * Only call this if you know that this.right is defined
     */
    forward() {
      if (this.right === null) {
        unexpectedCase();
      }
      switch (this.right.content.constructor) {
        case ContentFormat:
          if (!this.right.deleted) {
            updateCurrentAttributes(
              this.currentAttributes,
              /** @type {ContentFormat} */
              this.right.content
            );
          }
          break;
        default:
          if (!this.right.deleted) {
            this.index += this.right.length;
          }
          break;
      }
      this.left = this.right;
      this.right = this.right.right;
    }
  };
  var findNextPosition = (transaction, pos, count) => {
    while (pos.right !== null && count > 0) {
      switch (pos.right.content.constructor) {
        case ContentFormat:
          if (!pos.right.deleted) {
            updateCurrentAttributes(
              pos.currentAttributes,
              /** @type {ContentFormat} */
              pos.right.content
            );
          }
          break;
        default:
          if (!pos.right.deleted) {
            if (count < pos.right.length) {
              getItemCleanStart(transaction, createID(pos.right.id.client, pos.right.id.clock + count));
            }
            pos.index += pos.right.length;
            count -= pos.right.length;
          }
          break;
      }
      pos.left = pos.right;
      pos.right = pos.right.right;
    }
    return pos;
  };
  var findPosition = (transaction, parent, index, useSearchMarker) => {
    const currentAttributes = /* @__PURE__ */ new Map();
    const marker = useSearchMarker ? findMarker(parent, index) : null;
    if (marker) {
      const pos = new ItemTextListPosition(marker.p.left, marker.p, marker.index, currentAttributes);
      return findNextPosition(transaction, pos, index - marker.index);
    } else {
      const pos = new ItemTextListPosition(null, parent._start, 0, currentAttributes);
      return findNextPosition(transaction, pos, index);
    }
  };
  var insertNegatedAttributes = (transaction, parent, currPos, negatedAttributes) => {
    while (currPos.right !== null && (currPos.right.deleted === true || currPos.right.content.constructor === ContentFormat && equalAttrs(
      negatedAttributes.get(
        /** @type {ContentFormat} */
        currPos.right.content.key
      ),
      /** @type {ContentFormat} */
      currPos.right.content.value
    ))) {
      if (!currPos.right.deleted) {
        negatedAttributes.delete(
          /** @type {ContentFormat} */
          currPos.right.content.key
        );
      }
      currPos.forward();
    }
    const doc2 = transaction.doc;
    const ownClientId = doc2.clientID;
    negatedAttributes.forEach((val, key) => {
      const left = currPos.left;
      const right = currPos.right;
      const nextFormat = new Item(createID(ownClientId, getState(doc2.store, ownClientId)), left, left && left.lastId, right, right && right.id, parent, null, new ContentFormat(key, val));
      nextFormat.integrate(transaction, 0);
      currPos.right = nextFormat;
      currPos.forward();
    });
  };
  var updateCurrentAttributes = (currentAttributes, format) => {
    const { key, value } = format;
    if (value === null) {
      currentAttributes.delete(key);
    } else {
      currentAttributes.set(key, value);
    }
  };
  var minimizeAttributeChanges = (currPos, attributes) => {
    while (true) {
      if (currPos.right === null) {
        break;
      } else if (currPos.right.deleted || currPos.right.content.constructor === ContentFormat && equalAttrs(
        attributes[
          /** @type {ContentFormat} */
          currPos.right.content.key
        ] ?? null,
        /** @type {ContentFormat} */
        currPos.right.content.value
      )) ;
      else {
        break;
      }
      currPos.forward();
    }
  };
  var insertAttributes = (transaction, parent, currPos, attributes) => {
    const doc2 = transaction.doc;
    const ownClientId = doc2.clientID;
    const negatedAttributes = /* @__PURE__ */ new Map();
    for (const key in attributes) {
      const val = attributes[key];
      const currentVal = currPos.currentAttributes.get(key) ?? null;
      if (!equalAttrs(currentVal, val)) {
        negatedAttributes.set(key, currentVal);
        const { left, right } = currPos;
        currPos.right = new Item(createID(ownClientId, getState(doc2.store, ownClientId)), left, left && left.lastId, right, right && right.id, parent, null, new ContentFormat(key, val));
        currPos.right.integrate(transaction, 0);
        currPos.forward();
      }
    }
    return negatedAttributes;
  };
  var insertText = (transaction, parent, currPos, text2, attributes) => {
    currPos.currentAttributes.forEach((_val, key) => {
      if (attributes[key] === void 0) {
        attributes[key] = null;
      }
    });
    const doc2 = transaction.doc;
    const ownClientId = doc2.clientID;
    minimizeAttributeChanges(currPos, attributes);
    const negatedAttributes = insertAttributes(transaction, parent, currPos, attributes);
    const content = text2.constructor === String ? new ContentString(
      /** @type {string} */
      text2
    ) : text2 instanceof AbstractType ? new ContentType(text2) : new ContentEmbed(text2);
    let { left, right, index } = currPos;
    if (parent._searchMarker) {
      updateMarkerChanges(parent._searchMarker, currPos.index, content.getLength());
    }
    right = new Item(createID(ownClientId, getState(doc2.store, ownClientId)), left, left && left.lastId, right, right && right.id, parent, null, content);
    right.integrate(transaction, 0);
    currPos.right = right;
    currPos.index = index;
    currPos.forward();
    insertNegatedAttributes(transaction, parent, currPos, negatedAttributes);
  };
  var formatText = (transaction, parent, currPos, length3, attributes) => {
    const doc2 = transaction.doc;
    const ownClientId = doc2.clientID;
    minimizeAttributeChanges(currPos, attributes);
    const negatedAttributes = insertAttributes(transaction, parent, currPos, attributes);
    iterationLoop: while (currPos.right !== null && (length3 > 0 || negatedAttributes.size > 0 && (currPos.right.deleted || currPos.right.content.constructor === ContentFormat))) {
      if (!currPos.right.deleted) {
        switch (currPos.right.content.constructor) {
          case ContentFormat: {
            const { key, value } = (
              /** @type {ContentFormat} */
              currPos.right.content
            );
            const attr = attributes[key];
            if (attr !== void 0) {
              if (equalAttrs(attr, value)) {
                negatedAttributes.delete(key);
              } else {
                if (length3 === 0) {
                  break iterationLoop;
                }
                negatedAttributes.set(key, value);
              }
              currPos.right.delete(transaction);
            } else {
              currPos.currentAttributes.set(key, value);
            }
            break;
          }
          default:
            if (length3 < currPos.right.length) {
              getItemCleanStart(transaction, createID(currPos.right.id.client, currPos.right.id.clock + length3));
            }
            length3 -= currPos.right.length;
            break;
        }
      }
      currPos.forward();
    }
    if (length3 > 0) {
      let newlines = "";
      for (; length3 > 0; length3--) {
        newlines += "\n";
      }
      currPos.right = new Item(createID(ownClientId, getState(doc2.store, ownClientId)), currPos.left, currPos.left && currPos.left.lastId, currPos.right, currPos.right && currPos.right.id, parent, null, new ContentString(newlines));
      currPos.right.integrate(transaction, 0);
      currPos.forward();
    }
    insertNegatedAttributes(transaction, parent, currPos, negatedAttributes);
  };
  var cleanupFormattingGap = (transaction, start, curr, startAttributes, currAttributes) => {
    let end = start;
    const endFormats = create();
    while (end && (!end.countable || end.deleted)) {
      if (!end.deleted && end.content.constructor === ContentFormat) {
        const cf = (
          /** @type {ContentFormat} */
          end.content
        );
        endFormats.set(cf.key, cf);
      }
      end = end.right;
    }
    let cleanups = 0;
    let reachedCurr = false;
    while (start !== end) {
      if (curr === start) {
        reachedCurr = true;
      }
      if (!start.deleted) {
        const content = start.content;
        switch (content.constructor) {
          case ContentFormat: {
            const { key, value } = (
              /** @type {ContentFormat} */
              content
            );
            const startAttrValue = startAttributes.get(key) ?? null;
            if (endFormats.get(key) !== content || startAttrValue === value) {
              start.delete(transaction);
              cleanups++;
              if (!reachedCurr && (currAttributes.get(key) ?? null) === value && startAttrValue !== value) {
                if (startAttrValue === null) {
                  currAttributes.delete(key);
                } else {
                  currAttributes.set(key, startAttrValue);
                }
              }
            }
            if (!reachedCurr && !start.deleted) {
              updateCurrentAttributes(
                currAttributes,
                /** @type {ContentFormat} */
                content
              );
            }
            break;
          }
        }
      }
      start = /** @type {Item} */
      start.right;
    }
    return cleanups;
  };
  var cleanupContextlessFormattingGap = (transaction, item) => {
    while (item && item.right && (item.right.deleted || !item.right.countable)) {
      item = item.right;
    }
    const attrs = /* @__PURE__ */ new Set();
    while (item && (item.deleted || !item.countable)) {
      if (!item.deleted && item.content.constructor === ContentFormat) {
        const key = (
          /** @type {ContentFormat} */
          item.content.key
        );
        if (attrs.has(key)) {
          item.delete(transaction);
        } else {
          attrs.add(key);
        }
      }
      item = item.left;
    }
  };
  var cleanupYTextFormatting = (type) => {
    let res = 0;
    transact(
      /** @type {Doc} */
      type.doc,
      (transaction) => {
        let start = (
          /** @type {Item} */
          type._start
        );
        let end = type._start;
        let startAttributes = create();
        const currentAttributes = copy(startAttributes);
        while (end) {
          if (end.deleted === false) {
            switch (end.content.constructor) {
              case ContentFormat:
                updateCurrentAttributes(
                  currentAttributes,
                  /** @type {ContentFormat} */
                  end.content
                );
                break;
              default:
                res += cleanupFormattingGap(transaction, start, end, startAttributes, currentAttributes);
                startAttributes = copy(currentAttributes);
                start = end;
                break;
            }
          }
          end = end.right;
        }
      }
    );
    return res;
  };
  var cleanupYTextAfterTransaction = (transaction) => {
    const needFullCleanup = /* @__PURE__ */ new Set();
    const doc2 = transaction.doc;
    for (const [client, afterClock] of transaction.afterState.entries()) {
      const clock = transaction.beforeState.get(client) || 0;
      if (afterClock === clock) {
        continue;
      }
      iterateStructs(
        transaction,
        /** @type {Array<Item|GC>} */
        doc2.store.clients.get(client),
        clock,
        afterClock,
        (item) => {
          if (!item.deleted && /** @type {Item} */
          item.content.constructor === ContentFormat && item.constructor !== GC) {
            needFullCleanup.add(
              /** @type {any} */
              item.parent
            );
          }
        }
      );
    }
    transact(doc2, (t) => {
      iterateDeletedStructs(transaction, transaction.deleteSet, (item) => {
        if (item instanceof GC || !/** @type {YText} */
        item.parent._hasFormatting || needFullCleanup.has(
          /** @type {YText} */
          item.parent
        )) {
          return;
        }
        const parent = (
          /** @type {YText} */
          item.parent
        );
        if (item.content.constructor === ContentFormat) {
          needFullCleanup.add(parent);
        } else {
          cleanupContextlessFormattingGap(t, item);
        }
      });
      for (const yText of needFullCleanup) {
        cleanupYTextFormatting(yText);
      }
    });
  };
  var deleteText = (transaction, currPos, length3) => {
    const startLength = length3;
    const startAttrs = copy(currPos.currentAttributes);
    const start = currPos.right;
    while (length3 > 0 && currPos.right !== null) {
      if (currPos.right.deleted === false) {
        switch (currPos.right.content.constructor) {
          case ContentType:
          case ContentEmbed:
          case ContentString:
            if (length3 < currPos.right.length) {
              getItemCleanStart(transaction, createID(currPos.right.id.client, currPos.right.id.clock + length3));
            }
            length3 -= currPos.right.length;
            currPos.right.delete(transaction);
            break;
        }
      }
      currPos.forward();
    }
    if (start) {
      cleanupFormattingGap(transaction, start, currPos.right, startAttrs, currPos.currentAttributes);
    }
    const parent = (
      /** @type {AbstractType<any>} */
      /** @type {Item} */
      (currPos.left || currPos.right).parent
    );
    if (parent._searchMarker) {
      updateMarkerChanges(parent._searchMarker, currPos.index, -startLength + length3);
    }
    return currPos;
  };
  var YTextEvent = class extends YEvent {
    /**
     * @param {YText} ytext
     * @param {Transaction} transaction
     * @param {Set<any>} subs The keys that changed
     */
    constructor(ytext, transaction, subs) {
      super(ytext, transaction);
      this.childListChanged = false;
      this.keysChanged = /* @__PURE__ */ new Set();
      subs.forEach((sub) => {
        if (sub === null) {
          this.childListChanged = true;
        } else {
          this.keysChanged.add(sub);
        }
      });
    }
    /**
     * @type {{added:Set<Item>,deleted:Set<Item>,keys:Map<string,{action:'add'|'update'|'delete',oldValue:any}>,delta:Array<{insert?:Array<any>|string, delete?:number, retain?:number}>}}
     */
    get changes() {
      if (this._changes === null) {
        const changes = {
          keys: this.keys,
          delta: this.delta,
          added: /* @__PURE__ */ new Set(),
          deleted: /* @__PURE__ */ new Set()
        };
        this._changes = changes;
      }
      return (
        /** @type {any} */
        this._changes
      );
    }
    /**
     * Compute the changes in the delta format.
     * A {@link https://quilljs.com/docs/delta/|Quill Delta}) that represents the changes on the document.
     *
     * @type {Array<{insert?:string|object|AbstractType<any>, delete?:number, retain?:number, attributes?: Object<string,any>}>}
     *
     * @public
     */
    get delta() {
      if (this._delta === null) {
        const y = (
          /** @type {Doc} */
          this.target.doc
        );
        const delta = [];
        transact(y, (transaction) => {
          const currentAttributes = /* @__PURE__ */ new Map();
          const oldAttributes = /* @__PURE__ */ new Map();
          let item = this.target._start;
          let action = null;
          const attributes = {};
          let insert = "";
          let retain = 0;
          let deleteLen = 0;
          const addOp = () => {
            if (action !== null) {
              let op = null;
              switch (action) {
                case "delete":
                  if (deleteLen > 0) {
                    op = { delete: deleteLen };
                  }
                  deleteLen = 0;
                  break;
                case "insert":
                  if (typeof insert === "object" || insert.length > 0) {
                    op = { insert };
                    if (currentAttributes.size > 0) {
                      op.attributes = {};
                      currentAttributes.forEach((value, key) => {
                        if (value !== null) {
                          op.attributes[key] = value;
                        }
                      });
                    }
                  }
                  insert = "";
                  break;
                case "retain":
                  if (retain > 0) {
                    op = { retain };
                    if (!isEmpty(attributes)) {
                      op.attributes = assign({}, attributes);
                    }
                  }
                  retain = 0;
                  break;
              }
              if (op) delta.push(op);
              action = null;
            }
          };
          while (item !== null) {
            switch (item.content.constructor) {
              case ContentType:
              case ContentEmbed:
                if (this.adds(item)) {
                  if (!this.deletes(item)) {
                    addOp();
                    action = "insert";
                    insert = item.content.getContent()[0];
                    addOp();
                  }
                } else if (this.deletes(item)) {
                  if (action !== "delete") {
                    addOp();
                    action = "delete";
                  }
                  deleteLen += 1;
                } else if (!item.deleted) {
                  if (action !== "retain") {
                    addOp();
                    action = "retain";
                  }
                  retain += 1;
                }
                break;
              case ContentString:
                if (this.adds(item)) {
                  if (!this.deletes(item)) {
                    if (action !== "insert") {
                      addOp();
                      action = "insert";
                    }
                    insert += /** @type {ContentString} */
                    item.content.str;
                  }
                } else if (this.deletes(item)) {
                  if (action !== "delete") {
                    addOp();
                    action = "delete";
                  }
                  deleteLen += item.length;
                } else if (!item.deleted) {
                  if (action !== "retain") {
                    addOp();
                    action = "retain";
                  }
                  retain += item.length;
                }
                break;
              case ContentFormat: {
                const { key, value } = (
                  /** @type {ContentFormat} */
                  item.content
                );
                if (this.adds(item)) {
                  if (!this.deletes(item)) {
                    const curVal = currentAttributes.get(key) ?? null;
                    if (!equalAttrs(curVal, value)) {
                      if (action === "retain") {
                        addOp();
                      }
                      if (equalAttrs(value, oldAttributes.get(key) ?? null)) {
                        delete attributes[key];
                      } else {
                        attributes[key] = value;
                      }
                    } else if (value !== null) {
                      item.delete(transaction);
                    }
                  }
                } else if (this.deletes(item)) {
                  oldAttributes.set(key, value);
                  const curVal = currentAttributes.get(key) ?? null;
                  if (!equalAttrs(curVal, value)) {
                    if (action === "retain") {
                      addOp();
                    }
                    attributes[key] = curVal;
                  }
                } else if (!item.deleted) {
                  oldAttributes.set(key, value);
                  const attr = attributes[key];
                  if (attr !== void 0) {
                    if (!equalAttrs(attr, value)) {
                      if (action === "retain") {
                        addOp();
                      }
                      if (value === null) {
                        delete attributes[key];
                      } else {
                        attributes[key] = value;
                      }
                    } else if (attr !== null) {
                      item.delete(transaction);
                    }
                  }
                }
                if (!item.deleted) {
                  if (action === "insert") {
                    addOp();
                  }
                  updateCurrentAttributes(
                    currentAttributes,
                    /** @type {ContentFormat} */
                    item.content
                  );
                }
                break;
              }
            }
            item = item.right;
          }
          addOp();
          while (delta.length > 0) {
            const lastOp = delta[delta.length - 1];
            if (lastOp.retain !== void 0 && lastOp.attributes === void 0) {
              delta.pop();
            } else {
              break;
            }
          }
        });
        this._delta = delta;
      }
      return (
        /** @type {any} */
        this._delta
      );
    }
  };
  var YText = class _YText extends AbstractType {
    /**
     * @param {String} [string] The initial value of the YText.
     */
    constructor(string) {
      super();
      this._pending = string !== void 0 ? [() => this.insert(0, string)] : [];
      this._searchMarker = [];
      this._hasFormatting = false;
    }
    /**
     * Number of characters of this text type.
     *
     * @type {number}
     */
    get length() {
      this.doc ?? warnPrematureAccess();
      return this._length;
    }
    /**
     * @param {Doc} y
     * @param {Item} item
     */
    _integrate(y, item) {
      super._integrate(y, item);
      try {
        this._pending.forEach((f) => f());
      } catch (e) {
        console.error(e);
      }
      this._pending = null;
    }
    _copy() {
      return new _YText();
    }
    /**
     * Makes a copy of this data type that can be included somewhere else.
     *
     * Note that the content is only readable _after_ it has been included somewhere in the Ydoc.
     *
     * @return {YText}
     */
    clone() {
      const text2 = new _YText();
      text2.applyDelta(this.toDelta());
      return text2;
    }
    /**
     * Creates YTextEvent and calls observers.
     *
     * @param {Transaction} transaction
     * @param {Set<null|string>} parentSubs Keys changed on this type. `null` if list was modified.
     */
    _callObserver(transaction, parentSubs) {
      super._callObserver(transaction, parentSubs);
      const event = new YTextEvent(this, transaction, parentSubs);
      callTypeObservers(this, transaction, event);
      if (!transaction.local && this._hasFormatting) {
        transaction._needFormattingCleanup = true;
      }
    }
    /**
     * Returns the unformatted string representation of this YText type.
     *
     * @public
     */
    toString() {
      this.doc ?? warnPrematureAccess();
      let str = "";
      let n = this._start;
      while (n !== null) {
        if (!n.deleted && n.countable && n.content.constructor === ContentString) {
          str += /** @type {ContentString} */
          n.content.str;
        }
        n = n.right;
      }
      return str;
    }
    /**
     * Returns the unformatted string representation of this YText type.
     *
     * @return {string}
     * @public
     */
    toJSON() {
      return this.toString();
    }
    /**
     * Apply a {@link Delta} on this shared YText type.
     *
     * @param {Array<any>} delta The changes to apply on this element.
     * @param {object}  opts
     * @param {boolean} [opts.sanitize] Sanitize input delta. Removes ending newlines if set to true.
     *
     *
     * @public
     */
    applyDelta(delta, { sanitize = true } = {}) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          const currPos = new ItemTextListPosition(null, this._start, 0, /* @__PURE__ */ new Map());
          for (let i = 0; i < delta.length; i++) {
            const op = delta[i];
            if (op.insert !== void 0) {
              const ins = !sanitize && typeof op.insert === "string" && i === delta.length - 1 && currPos.right === null && op.insert.slice(-1) === "\n" ? op.insert.slice(0, -1) : op.insert;
              if (typeof ins !== "string" || ins.length > 0) {
                insertText(transaction, this, currPos, ins, op.attributes || {});
              }
            } else if (op.retain !== void 0) {
              formatText(transaction, this, currPos, op.retain, op.attributes || {});
            } else if (op.delete !== void 0) {
              deleteText(transaction, currPos, op.delete);
            }
          }
        });
      } else {
        this._pending.push(() => this.applyDelta(delta));
      }
    }
    /**
     * Returns the Delta representation of this YText type.
     *
     * @param {Snapshot} [snapshot]
     * @param {Snapshot} [prevSnapshot]
     * @param {function('removed' | 'added', ID):any} [computeYChange]
     * @return {any} The Delta representation of this type.
     *
     * @public
     */
    toDelta(snapshot, prevSnapshot, computeYChange) {
      this.doc ?? warnPrematureAccess();
      const ops = [];
      const currentAttributes = /* @__PURE__ */ new Map();
      const doc2 = (
        /** @type {Doc} */
        this.doc
      );
      let str = "";
      let n = this._start;
      function packStr() {
        if (str.length > 0) {
          const attributes = {};
          let addAttributes = false;
          currentAttributes.forEach((value, key) => {
            addAttributes = true;
            attributes[key] = value;
          });
          const op = { insert: str };
          if (addAttributes) {
            op.attributes = attributes;
          }
          ops.push(op);
          str = "";
        }
      }
      const computeDelta = () => {
        while (n !== null) {
          if (isVisible(n, snapshot) || prevSnapshot !== void 0 && isVisible(n, prevSnapshot)) {
            switch (n.content.constructor) {
              case ContentString: {
                const cur = currentAttributes.get("ychange");
                if (snapshot !== void 0 && !isVisible(n, snapshot)) {
                  if (cur === void 0 || cur.user !== n.id.client || cur.type !== "removed") {
                    packStr();
                    currentAttributes.set("ychange", computeYChange ? computeYChange("removed", n.id) : { type: "removed" });
                  }
                } else if (prevSnapshot !== void 0 && !isVisible(n, prevSnapshot)) {
                  if (cur === void 0 || cur.user !== n.id.client || cur.type !== "added") {
                    packStr();
                    currentAttributes.set("ychange", computeYChange ? computeYChange("added", n.id) : { type: "added" });
                  }
                } else if (cur !== void 0) {
                  packStr();
                  currentAttributes.delete("ychange");
                }
                str += /** @type {ContentString} */
                n.content.str;
                break;
              }
              case ContentType:
              case ContentEmbed: {
                packStr();
                const op = {
                  insert: n.content.getContent()[0]
                };
                if (currentAttributes.size > 0) {
                  const attrs = (
                    /** @type {Object<string,any>} */
                    {}
                  );
                  op.attributes = attrs;
                  currentAttributes.forEach((value, key) => {
                    attrs[key] = value;
                  });
                }
                ops.push(op);
                break;
              }
              case ContentFormat:
                if (isVisible(n, snapshot)) {
                  packStr();
                  updateCurrentAttributes(
                    currentAttributes,
                    /** @type {ContentFormat} */
                    n.content
                  );
                }
                break;
            }
          }
          n = n.right;
        }
        packStr();
      };
      if (snapshot || prevSnapshot) {
        transact(doc2, (transaction) => {
          if (snapshot) {
            splitSnapshotAffectedStructs(transaction, snapshot);
          }
          if (prevSnapshot) {
            splitSnapshotAffectedStructs(transaction, prevSnapshot);
          }
          computeDelta();
        }, "cleanup");
      } else {
        computeDelta();
      }
      return ops;
    }
    /**
     * Insert text at a given index.
     *
     * @param {number} index The index at which to start inserting.
     * @param {String} text The text to insert at the specified position.
     * @param {TextAttributes} [attributes] Optionally define some formatting
     *                                    information to apply on the inserted
     *                                    Text.
     * @public
     */
    insert(index, text2, attributes) {
      if (text2.length <= 0) {
        return;
      }
      const y = this.doc;
      if (y !== null) {
        transact(y, (transaction) => {
          const pos = findPosition(transaction, this, index, !attributes);
          if (!attributes) {
            attributes = {};
            pos.currentAttributes.forEach((v, k) => {
              attributes[k] = v;
            });
          }
          insertText(transaction, this, pos, text2, attributes);
        });
      } else {
        this._pending.push(() => this.insert(index, text2, attributes));
      }
    }
    /**
     * Inserts an embed at a index.
     *
     * @param {number} index The index to insert the embed at.
     * @param {Object | AbstractType<any>} embed The Object that represents the embed.
     * @param {TextAttributes} [attributes] Attribute information to apply on the
     *                                    embed
     *
     * @public
     */
    insertEmbed(index, embed, attributes) {
      const y = this.doc;
      if (y !== null) {
        transact(y, (transaction) => {
          const pos = findPosition(transaction, this, index, !attributes);
          insertText(transaction, this, pos, embed, attributes || {});
        });
      } else {
        this._pending.push(() => this.insertEmbed(index, embed, attributes || {}));
      }
    }
    /**
     * Deletes text starting from an index.
     *
     * @param {number} index Index at which to start deleting.
     * @param {number} length The number of characters to remove. Defaults to 1.
     *
     * @public
     */
    delete(index, length3) {
      if (length3 === 0) {
        return;
      }
      const y = this.doc;
      if (y !== null) {
        transact(y, (transaction) => {
          deleteText(transaction, findPosition(transaction, this, index, true), length3);
        });
      } else {
        this._pending.push(() => this.delete(index, length3));
      }
    }
    /**
     * Assigns properties to a range of text.
     *
     * @param {number} index The position where to start formatting.
     * @param {number} length The amount of characters to assign properties to.
     * @param {TextAttributes} attributes Attribute information to apply on the
     *                                    text.
     *
     * @public
     */
    format(index, length3, attributes) {
      if (length3 === 0) {
        return;
      }
      const y = this.doc;
      if (y !== null) {
        transact(y, (transaction) => {
          const pos = findPosition(transaction, this, index, false);
          if (pos.right === null) {
            return;
          }
          formatText(transaction, this, pos, length3, attributes);
        });
      } else {
        this._pending.push(() => this.format(index, length3, attributes));
      }
    }
    /**
     * Removes an attribute.
     *
     * @note Xml-Text nodes don't have attributes. You can use this feature to assign properties to complete text-blocks.
     *
     * @param {String} attributeName The attribute name that is to be removed.
     *
     * @public
     */
    removeAttribute(attributeName) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeMapDelete(transaction, this, attributeName);
        });
      } else {
        this._pending.push(() => this.removeAttribute(attributeName));
      }
    }
    /**
     * Sets or updates an attribute.
     *
     * @note Xml-Text nodes don't have attributes. You can use this feature to assign properties to complete text-blocks.
     *
     * @param {String} attributeName The attribute name that is to be set.
     * @param {any} attributeValue The attribute value that is to be set.
     *
     * @public
     */
    setAttribute(attributeName, attributeValue) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeMapSet(transaction, this, attributeName, attributeValue);
        });
      } else {
        this._pending.push(() => this.setAttribute(attributeName, attributeValue));
      }
    }
    /**
     * Returns an attribute value that belongs to the attribute name.
     *
     * @note Xml-Text nodes don't have attributes. You can use this feature to assign properties to complete text-blocks.
     *
     * @param {String} attributeName The attribute name that identifies the
     *                               queried value.
     * @return {any} The queried attribute value.
     *
     * @public
     */
    getAttribute(attributeName) {
      return (
        /** @type {any} */
        typeMapGet(this, attributeName)
      );
    }
    /**
     * Returns all attribute name/value pairs in a JSON Object.
     *
     * @note Xml-Text nodes don't have attributes. You can use this feature to assign properties to complete text-blocks.
     *
     * @return {Object<string, any>} A JSON Object that describes the attributes.
     *
     * @public
     */
    getAttributes() {
      return typeMapGetAll(this);
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     */
    _write(encoder) {
      encoder.writeTypeRef(YTextRefID);
    }
  };
  var readYText = (_decoder) => new YText();
  var YXmlTreeWalker = class {
    /**
     * @param {YXmlFragment | YXmlElement} root
     * @param {function(AbstractType<any>):boolean} [f]
     */
    constructor(root, f = () => true) {
      this._filter = f;
      this._root = root;
      this._currentNode = /** @type {Item} */
      root._start;
      this._firstCall = true;
      root.doc ?? warnPrematureAccess();
    }
    [Symbol.iterator]() {
      return this;
    }
    /**
     * Get the next node.
     *
     * @return {IteratorResult<YXmlElement|YXmlText|YXmlHook>} The next node.
     *
     * @public
     */
    next() {
      let n = this._currentNode;
      let type = n && n.content && /** @type {any} */
      n.content.type;
      if (n !== null && (!this._firstCall || n.deleted || !this._filter(type))) {
        do {
          type = /** @type {any} */
          n.content.type;
          if (!n.deleted && (type.constructor === YXmlElement || type.constructor === YXmlFragment) && type._start !== null) {
            n = type._start;
          } else {
            while (n !== null) {
              const nxt = n.next;
              if (nxt !== null) {
                n = nxt;
                break;
              } else if (n.parent === this._root) {
                n = null;
              } else {
                n = /** @type {AbstractType<any>} */
                n.parent._item;
              }
            }
          }
        } while (n !== null && (n.deleted || !this._filter(
          /** @type {ContentType} */
          n.content.type
        )));
      }
      this._firstCall = false;
      if (n === null) {
        return { value: void 0, done: true };
      }
      this._currentNode = n;
      return { value: (
        /** @type {any} */
        n.content.type
      ), done: false };
    }
  };
  var YXmlFragment = class _YXmlFragment extends AbstractType {
    constructor() {
      super();
      this._prelimContent = [];
    }
    /**
     * @type {YXmlElement|YXmlText|null}
     */
    get firstChild() {
      const first = this._first;
      return first ? first.content.getContent()[0] : null;
    }
    /**
     * Integrate this type into the Yjs instance.
     *
     * * Save this struct in the os
     * * This type is sent to other client
     * * Observer functions are fired
     *
     * @param {Doc} y The Yjs instance
     * @param {Item} item
     */
    _integrate(y, item) {
      super._integrate(y, item);
      this.insert(
        0,
        /** @type {Array<any>} */
        this._prelimContent
      );
      this._prelimContent = null;
    }
    _copy() {
      return new _YXmlFragment();
    }
    /**
     * Makes a copy of this data type that can be included somewhere else.
     *
     * Note that the content is only readable _after_ it has been included somewhere in the Ydoc.
     *
     * @return {YXmlFragment}
     */
    clone() {
      const el = new _YXmlFragment();
      el.insert(0, this.toArray().map((item) => item instanceof AbstractType ? item.clone() : item));
      return el;
    }
    get length() {
      this.doc ?? warnPrematureAccess();
      return this._prelimContent === null ? this._length : this._prelimContent.length;
    }
    /**
     * Create a subtree of childNodes.
     *
     * @example
     * const walker = elem.createTreeWalker(dom => dom.nodeName === 'div')
     * for (let node in walker) {
     *   // `node` is a div node
     *   nop(node)
     * }
     *
     * @param {function(AbstractType<any>):boolean} filter Function that is called on each child element and
     *                          returns a Boolean indicating whether the child
     *                          is to be included in the subtree.
     * @return {YXmlTreeWalker} A subtree and a position within it.
     *
     * @public
     */
    createTreeWalker(filter) {
      return new YXmlTreeWalker(this, filter);
    }
    /**
     * Returns the first YXmlElement that matches the query.
     * Similar to DOM's {@link querySelector}.
     *
     * Query support:
     *   - tagname
     * TODO:
     *   - id
     *   - attribute
     *
     * @param {CSS_Selector} query The query on the children.
     * @return {YXmlElement|YXmlText|YXmlHook|null} The first element that matches the query or null.
     *
     * @public
     */
    querySelector(query) {
      query = query.toUpperCase();
      const iterator = new YXmlTreeWalker(this, (element2) => element2.nodeName && element2.nodeName.toUpperCase() === query);
      const next = iterator.next();
      if (next.done) {
        return null;
      } else {
        return next.value;
      }
    }
    /**
     * Returns all YXmlElements that match the query.
     * Similar to Dom's {@link querySelectorAll}.
     *
     * @todo Does not yet support all queries. Currently only query by tagName.
     *
     * @param {CSS_Selector} query The query on the children
     * @return {Array<YXmlElement|YXmlText|YXmlHook|null>} The elements that match this query.
     *
     * @public
     */
    querySelectorAll(query) {
      query = query.toUpperCase();
      return from(new YXmlTreeWalker(this, (element2) => element2.nodeName && element2.nodeName.toUpperCase() === query));
    }
    /**
     * Creates YXmlEvent and calls observers.
     *
     * @param {Transaction} transaction
     * @param {Set<null|string>} parentSubs Keys changed on this type. `null` if list was modified.
     */
    _callObserver(transaction, parentSubs) {
      callTypeObservers(this, transaction, new YXmlEvent(this, parentSubs, transaction));
    }
    /**
     * Get the string representation of all the children of this YXmlFragment.
     *
     * @return {string} The string representation of all children.
     */
    toString() {
      return typeListMap(this, (xml) => xml.toString()).join("");
    }
    /**
     * @return {string}
     */
    toJSON() {
      return this.toString();
    }
    /**
     * Creates a Dom Element that mirrors this YXmlElement.
     *
     * @param {Document} [_document=document] The document object (you must define
     *                                        this when calling this method in
     *                                        nodejs)
     * @param {Object<string, any>} [hooks={}] Optional property to customize how hooks
     *                                             are presented in the DOM
     * @param {any} [binding] You should not set this property. This is
     *                               used if DomBinding wants to create a
     *                               association to the created DOM type.
     * @return {Node} The {@link https://developer.mozilla.org/en-US/docs/Web/API/Element|Dom Element}
     *
     * @public
     */
    toDOM(_document = document, hooks = {}, binding) {
      const fragment = _document.createDocumentFragment();
      if (binding !== void 0) {
        binding._createAssociation(fragment, this);
      }
      typeListForEach(this, (xmlType) => {
        fragment.insertBefore(xmlType.toDOM(_document, hooks, binding), null);
      });
      return fragment;
    }
    /**
     * Inserts new content at an index.
     *
     * @example
     *  // Insert character 'a' at position 0
     *  xml.insert(0, [new Y.XmlText('text')])
     *
     * @param {number} index The index to insert content at
     * @param {Array<YXmlElement|YXmlText>} content The array of content
     */
    insert(index, content) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeListInsertGenerics(transaction, this, index, content);
        });
      } else {
        this._prelimContent.splice(index, 0, ...content);
      }
    }
    /**
     * Inserts new content at an index.
     *
     * @example
     *  // Insert character 'a' at position 0
     *  xml.insert(0, [new Y.XmlText('text')])
     *
     * @param {null|Item|YXmlElement|YXmlText} ref The index to insert content at
     * @param {Array<YXmlElement|YXmlText>} content The array of content
     */
    insertAfter(ref, content) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          const refItem = ref && ref instanceof AbstractType ? ref._item : ref;
          typeListInsertGenericsAfter(transaction, this, refItem, content);
        });
      } else {
        const pc = (
          /** @type {Array<any>} */
          this._prelimContent
        );
        const index = ref === null ? 0 : pc.findIndex((el) => el === ref) + 1;
        if (index === 0 && ref !== null) {
          throw create3("Reference item not found");
        }
        pc.splice(index, 0, ...content);
      }
    }
    /**
     * Deletes elements starting from an index.
     *
     * @param {number} index Index at which to start deleting elements
     * @param {number} [length=1] The number of elements to remove. Defaults to 1.
     */
    delete(index, length3 = 1) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeListDelete(transaction, this, index, length3);
        });
      } else {
        this._prelimContent.splice(index, length3);
      }
    }
    /**
     * Transforms this YArray to a JavaScript Array.
     *
     * @return {Array<YXmlElement|YXmlText|YXmlHook>}
     */
    toArray() {
      return typeListToArray(this);
    }
    /**
     * Appends content to this YArray.
     *
     * @param {Array<YXmlElement|YXmlText>} content Array of content to append.
     */
    push(content) {
      this.insert(this.length, content);
    }
    /**
     * Prepends content to this YArray.
     *
     * @param {Array<YXmlElement|YXmlText>} content Array of content to prepend.
     */
    unshift(content) {
      this.insert(0, content);
    }
    /**
     * Returns the i-th element from a YArray.
     *
     * @param {number} index The index of the element to return from the YArray
     * @return {YXmlElement|YXmlText}
     */
    get(index) {
      return typeListGet(this, index);
    }
    /**
     * Returns a portion of this YXmlFragment into a JavaScript Array selected
     * from start to end (end not included).
     *
     * @param {number} [start]
     * @param {number} [end]
     * @return {Array<YXmlElement|YXmlText>}
     */
    slice(start = 0, end = this.length) {
      return typeListSlice(this, start, end);
    }
    /**
     * Executes a provided function on once on every child element.
     *
     * @param {function(YXmlElement|YXmlText,number, typeof self):void} f A function to execute on every element of this YArray.
     */
    forEach(f) {
      typeListForEach(this, f);
    }
    /**
     * Transform the properties of this type to binary and write it to an
     * BinaryEncoder.
     *
     * This is called when this Item is sent to a remote peer.
     *
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder The encoder to write data to.
     */
    _write(encoder) {
      encoder.writeTypeRef(YXmlFragmentRefID);
    }
  };
  var readYXmlFragment = (_decoder) => new YXmlFragment();
  var YXmlElement = class _YXmlElement extends YXmlFragment {
    constructor(nodeName = "UNDEFINED") {
      super();
      this.nodeName = nodeName;
      this._prelimAttrs = /* @__PURE__ */ new Map();
    }
    /**
     * @type {YXmlElement|YXmlText|null}
     */
    get nextSibling() {
      const n = this._item ? this._item.next : null;
      return n ? (
        /** @type {YXmlElement|YXmlText} */
        /** @type {ContentType} */
        n.content.type
      ) : null;
    }
    /**
     * @type {YXmlElement|YXmlText|null}
     */
    get prevSibling() {
      const n = this._item ? this._item.prev : null;
      return n ? (
        /** @type {YXmlElement|YXmlText} */
        /** @type {ContentType} */
        n.content.type
      ) : null;
    }
    /**
     * Integrate this type into the Yjs instance.
     *
     * * Save this struct in the os
     * * This type is sent to other client
     * * Observer functions are fired
     *
     * @param {Doc} y The Yjs instance
     * @param {Item} item
     */
    _integrate(y, item) {
      super._integrate(y, item);
      /** @type {Map<string, any>} */
      this._prelimAttrs.forEach((value, key) => {
        this.setAttribute(key, value);
      });
      this._prelimAttrs = null;
    }
    /**
     * Creates an Item with the same effect as this Item (without position effect)
     *
     * @return {YXmlElement}
     */
    _copy() {
      return new _YXmlElement(this.nodeName);
    }
    /**
     * Makes a copy of this data type that can be included somewhere else.
     *
     * Note that the content is only readable _after_ it has been included somewhere in the Ydoc.
     *
     * @return {YXmlElement<KV>}
     */
    clone() {
      const el = new _YXmlElement(this.nodeName);
      const attrs = this.getAttributes();
      forEach(attrs, (value, key) => {
        el.setAttribute(
          key,
          /** @type {any} */
          value
        );
      });
      el.insert(0, this.toArray().map((v) => v instanceof AbstractType ? v.clone() : v));
      return el;
    }
    /**
     * Returns the XML serialization of this YXmlElement.
     * The attributes are ordered by attribute-name, so you can easily use this
     * method to compare YXmlElements
     *
     * @return {string} The string representation of this type.
     *
     * @public
     */
    toString() {
      const attrs = this.getAttributes();
      const stringBuilder = [];
      const keys2 = [];
      for (const key in attrs) {
        keys2.push(key);
      }
      keys2.sort();
      const keysLen = keys2.length;
      for (let i = 0; i < keysLen; i++) {
        const key = keys2[i];
        stringBuilder.push(key + '="' + attrs[key] + '"');
      }
      const nodeName = this.nodeName.toLocaleLowerCase();
      const attrsString = stringBuilder.length > 0 ? " " + stringBuilder.join(" ") : "";
      return `<${nodeName}${attrsString}>${super.toString()}</${nodeName}>`;
    }
    /**
     * Removes an attribute from this YXmlElement.
     *
     * @param {string} attributeName The attribute name that is to be removed.
     *
     * @public
     */
    removeAttribute(attributeName) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeMapDelete(transaction, this, attributeName);
        });
      } else {
        this._prelimAttrs.delete(attributeName);
      }
    }
    /**
     * Sets or updates an attribute.
     *
     * @template {keyof KV & string} KEY
     *
     * @param {KEY} attributeName The attribute name that is to be set.
     * @param {KV[KEY]} attributeValue The attribute value that is to be set.
     *
     * @public
     */
    setAttribute(attributeName, attributeValue) {
      if (this.doc !== null) {
        transact(this.doc, (transaction) => {
          typeMapSet(transaction, this, attributeName, attributeValue);
        });
      } else {
        this._prelimAttrs.set(attributeName, attributeValue);
      }
    }
    /**
     * Returns an attribute value that belongs to the attribute name.
     *
     * @template {keyof KV & string} KEY
     *
     * @param {KEY} attributeName The attribute name that identifies the
     *                               queried value.
     * @return {KV[KEY]|undefined} The queried attribute value.
     *
     * @public
     */
    getAttribute(attributeName) {
      return (
        /** @type {any} */
        typeMapGet(this, attributeName)
      );
    }
    /**
     * Returns whether an attribute exists
     *
     * @param {string} attributeName The attribute name to check for existence.
     * @return {boolean} whether the attribute exists.
     *
     * @public
     */
    hasAttribute(attributeName) {
      return (
        /** @type {any} */
        typeMapHas(this, attributeName)
      );
    }
    /**
     * Returns all attribute name/value pairs in a JSON Object.
     *
     * @param {Snapshot} [snapshot]
     * @return {{ [Key in Extract<keyof KV,string>]?: KV[Key]}} A JSON Object that describes the attributes.
     *
     * @public
     */
    getAttributes(snapshot) {
      return (
        /** @type {any} */
        snapshot ? typeMapGetAllSnapshot(this, snapshot) : typeMapGetAll(this)
      );
    }
    /**
     * Creates a Dom Element that mirrors this YXmlElement.
     *
     * @param {Document} [_document=document] The document object (you must define
     *                                        this when calling this method in
     *                                        nodejs)
     * @param {Object<string, any>} [hooks={}] Optional property to customize how hooks
     *                                             are presented in the DOM
     * @param {any} [binding] You should not set this property. This is
     *                               used if DomBinding wants to create a
     *                               association to the created DOM type.
     * @return {Node} The {@link https://developer.mozilla.org/en-US/docs/Web/API/Element|Dom Element}
     *
     * @public
     */
    toDOM(_document = document, hooks = {}, binding) {
      const dom = _document.createElement(this.nodeName);
      const attrs = this.getAttributes();
      for (const key in attrs) {
        const value = attrs[key];
        if (typeof value === "string") {
          dom.setAttribute(key, value);
        }
      }
      typeListForEach(this, (yxml) => {
        dom.appendChild(yxml.toDOM(_document, hooks, binding));
      });
      if (binding !== void 0) {
        binding._createAssociation(dom, this);
      }
      return dom;
    }
    /**
     * Transform the properties of this type to binary and write it to an
     * BinaryEncoder.
     *
     * This is called when this Item is sent to a remote peer.
     *
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder The encoder to write data to.
     */
    _write(encoder) {
      encoder.writeTypeRef(YXmlElementRefID);
      encoder.writeKey(this.nodeName);
    }
  };
  var readYXmlElement = (decoder) => new YXmlElement(decoder.readKey());
  var YXmlEvent = class extends YEvent {
    /**
     * @param {YXmlElement|YXmlText|YXmlFragment} target The target on which the event is created.
     * @param {Set<string|null>} subs The set of changed attributes. `null` is included if the
     *                   child list changed.
     * @param {Transaction} transaction The transaction instance with which the
     *                                  change was created.
     */
    constructor(target, subs, transaction) {
      super(target, transaction);
      this.childListChanged = false;
      this.attributesChanged = /* @__PURE__ */ new Set();
      subs.forEach((sub) => {
        if (sub === null) {
          this.childListChanged = true;
        } else {
          this.attributesChanged.add(sub);
        }
      });
    }
  };
  var YXmlHook = class _YXmlHook extends YMap {
    /**
     * @param {string} hookName nodeName of the Dom Node.
     */
    constructor(hookName) {
      super();
      this.hookName = hookName;
    }
    /**
     * Creates an Item with the same effect as this Item (without position effect)
     */
    _copy() {
      return new _YXmlHook(this.hookName);
    }
    /**
     * Makes a copy of this data type that can be included somewhere else.
     *
     * Note that the content is only readable _after_ it has been included somewhere in the Ydoc.
     *
     * @return {YXmlHook}
     */
    clone() {
      const el = new _YXmlHook(this.hookName);
      this.forEach((value, key) => {
        el.set(key, value);
      });
      return el;
    }
    /**
     * Creates a Dom Element that mirrors this YXmlElement.
     *
     * @param {Document} [_document=document] The document object (you must define
     *                                        this when calling this method in
     *                                        nodejs)
     * @param {Object.<string, any>} [hooks] Optional property to customize how hooks
     *                                             are presented in the DOM
     * @param {any} [binding] You should not set this property. This is
     *                               used if DomBinding wants to create a
     *                               association to the created DOM type
     * @return {Element} The {@link https://developer.mozilla.org/en-US/docs/Web/API/Element|Dom Element}
     *
     * @public
     */
    toDOM(_document = document, hooks = {}, binding) {
      const hook = hooks[this.hookName];
      let dom;
      if (hook !== void 0) {
        dom = hook.createDom(this);
      } else {
        dom = document.createElement(this.hookName);
      }
      dom.setAttribute("data-yjs-hook", this.hookName);
      if (binding !== void 0) {
        binding._createAssociation(dom, this);
      }
      return dom;
    }
    /**
     * Transform the properties of this type to binary and write it to an
     * BinaryEncoder.
     *
     * This is called when this Item is sent to a remote peer.
     *
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder The encoder to write data to.
     */
    _write(encoder) {
      encoder.writeTypeRef(YXmlHookRefID);
      encoder.writeKey(this.hookName);
    }
  };
  var readYXmlHook = (decoder) => new YXmlHook(decoder.readKey());
  var YXmlText = class _YXmlText extends YText {
    /**
     * @type {YXmlElement|YXmlText|null}
     */
    get nextSibling() {
      const n = this._item ? this._item.next : null;
      return n ? (
        /** @type {YXmlElement|YXmlText} */
        /** @type {ContentType} */
        n.content.type
      ) : null;
    }
    /**
     * @type {YXmlElement|YXmlText|null}
     */
    get prevSibling() {
      const n = this._item ? this._item.prev : null;
      return n ? (
        /** @type {YXmlElement|YXmlText} */
        /** @type {ContentType} */
        n.content.type
      ) : null;
    }
    _copy() {
      return new _YXmlText();
    }
    /**
     * Makes a copy of this data type that can be included somewhere else.
     *
     * Note that the content is only readable _after_ it has been included somewhere in the Ydoc.
     *
     * @return {YXmlText}
     */
    clone() {
      const text2 = new _YXmlText();
      text2.applyDelta(this.toDelta());
      return text2;
    }
    /**
     * Creates a Dom Element that mirrors this YXmlText.
     *
     * @param {Document} [_document=document] The document object (you must define
     *                                        this when calling this method in
     *                                        nodejs)
     * @param {Object<string, any>} [hooks] Optional property to customize how hooks
     *                                             are presented in the DOM
     * @param {any} [binding] You should not set this property. This is
     *                               used if DomBinding wants to create a
     *                               association to the created DOM type.
     * @return {Text} The {@link https://developer.mozilla.org/en-US/docs/Web/API/Element|Dom Element}
     *
     * @public
     */
    toDOM(_document = document, hooks, binding) {
      const dom = _document.createTextNode(this.toString());
      if (binding !== void 0) {
        binding._createAssociation(dom, this);
      }
      return dom;
    }
    toString() {
      return this.toDelta().map((delta) => {
        const nestedNodes = [];
        for (const nodeName in delta.attributes) {
          const attrs = [];
          for (const key in delta.attributes[nodeName]) {
            attrs.push({ key, value: delta.attributes[nodeName][key] });
          }
          attrs.sort((a, b) => a.key < b.key ? -1 : 1);
          nestedNodes.push({ nodeName, attrs });
        }
        nestedNodes.sort((a, b) => a.nodeName < b.nodeName ? -1 : 1);
        let str = "";
        for (let i = 0; i < nestedNodes.length; i++) {
          const node = nestedNodes[i];
          str += `<${node.nodeName}`;
          for (let j = 0; j < node.attrs.length; j++) {
            const attr = node.attrs[j];
            str += ` ${attr.key}="${attr.value}"`;
          }
          str += ">";
        }
        str += delta.insert;
        for (let i = nestedNodes.length - 1; i >= 0; i--) {
          str += `</${nestedNodes[i].nodeName}>`;
        }
        return str;
      }).join("");
    }
    /**
     * @return {string}
     */
    toJSON() {
      return this.toString();
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     */
    _write(encoder) {
      encoder.writeTypeRef(YXmlTextRefID);
    }
  };
  var readYXmlText = (decoder) => new YXmlText();
  var AbstractStruct = class {
    /**
     * @param {ID} id
     * @param {number} length
     */
    constructor(id2, length3) {
      this.id = id2;
      this.length = length3;
    }
    /**
     * @type {boolean}
     */
    get deleted() {
      throw methodUnimplemented();
    }
    /**
     * Merge this struct with the item to the right.
     * This method is already assuming that `this.id.clock + this.length === this.id.clock`.
     * Also this method does *not* remove right from StructStore!
     * @param {AbstractStruct} right
     * @return {boolean} whether this merged with right
     */
    mergeWith(right) {
      return false;
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder The encoder to write data to.
     * @param {number} offset
     * @param {number} encodingRef
     */
    write(encoder, offset, encodingRef) {
      throw methodUnimplemented();
    }
    /**
     * @param {Transaction} transaction
     * @param {number} offset
     */
    integrate(transaction, offset) {
      throw methodUnimplemented();
    }
  };
  var structGCRefNumber = 0;
  var GC = class extends AbstractStruct {
    get deleted() {
      return true;
    }
    delete() {
    }
    /**
     * @param {GC} right
     * @return {boolean}
     */
    mergeWith(right) {
      if (this.constructor !== right.constructor) {
        return false;
      }
      this.length += right.length;
      return true;
    }
    /**
     * @param {Transaction} transaction
     * @param {number} offset
     */
    integrate(transaction, offset) {
      if (offset > 0) {
        this.id.clock += offset;
        this.length -= offset;
      }
      addStruct(transaction.doc.store, this);
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      encoder.writeInfo(structGCRefNumber);
      encoder.writeLen(this.length - offset);
    }
    /**
     * @param {Transaction} transaction
     * @param {StructStore} store
     * @return {null | number}
     */
    getMissing(transaction, store) {
      return null;
    }
  };
  var ContentBinary = class _ContentBinary {
    /**
     * @param {Uint8Array} content
     */
    constructor(content) {
      this.content = content;
    }
    /**
     * @return {number}
     */
    getLength() {
      return 1;
    }
    /**
     * @return {Array<any>}
     */
    getContent() {
      return [this.content];
    }
    /**
     * @return {boolean}
     */
    isCountable() {
      return true;
    }
    /**
     * @return {ContentBinary}
     */
    copy() {
      return new _ContentBinary(this.content);
    }
    /**
     * @param {number} offset
     * @return {ContentBinary}
     */
    splice(offset) {
      throw methodUnimplemented();
    }
    /**
     * @param {ContentBinary} right
     * @return {boolean}
     */
    mergeWith(right) {
      return false;
    }
    /**
     * @param {Transaction} transaction
     * @param {Item} item
     */
    integrate(transaction, item) {
    }
    /**
     * @param {Transaction} transaction
     */
    delete(transaction) {
    }
    /**
     * @param {StructStore} store
     */
    gc(store) {
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      encoder.writeBuf(this.content);
    }
    /**
     * @return {number}
     */
    getRef() {
      return 3;
    }
  };
  var readContentBinary = (decoder) => new ContentBinary(decoder.readBuf());
  var ContentDeleted = class _ContentDeleted {
    /**
     * @param {number} len
     */
    constructor(len) {
      this.len = len;
    }
    /**
     * @return {number}
     */
    getLength() {
      return this.len;
    }
    /**
     * @return {Array<any>}
     */
    getContent() {
      return [];
    }
    /**
     * @return {boolean}
     */
    isCountable() {
      return false;
    }
    /**
     * @return {ContentDeleted}
     */
    copy() {
      return new _ContentDeleted(this.len);
    }
    /**
     * @param {number} offset
     * @return {ContentDeleted}
     */
    splice(offset) {
      const right = new _ContentDeleted(this.len - offset);
      this.len = offset;
      return right;
    }
    /**
     * @param {ContentDeleted} right
     * @return {boolean}
     */
    mergeWith(right) {
      this.len += right.len;
      return true;
    }
    /**
     * @param {Transaction} transaction
     * @param {Item} item
     */
    integrate(transaction, item) {
      addToDeleteSet(transaction.deleteSet, item.id.client, item.id.clock, this.len);
      item.markDeleted();
    }
    /**
     * @param {Transaction} transaction
     */
    delete(transaction) {
    }
    /**
     * @param {StructStore} store
     */
    gc(store) {
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      encoder.writeLen(this.len - offset);
    }
    /**
     * @return {number}
     */
    getRef() {
      return 1;
    }
  };
  var readContentDeleted = (decoder) => new ContentDeleted(decoder.readLen());
  var createDocFromOpts = (guid, opts) => new Doc({ guid, ...opts, shouldLoad: opts.shouldLoad || opts.autoLoad || false });
  var ContentDoc = class _ContentDoc {
    /**
     * @param {Doc} doc
     */
    constructor(doc2) {
      if (doc2._item) {
        console.error("This document was already integrated as a sub-document. You should create a second instance instead with the same guid.");
      }
      this.doc = doc2;
      const opts = {};
      this.opts = opts;
      if (!doc2.gc) {
        opts.gc = false;
      }
      if (doc2.autoLoad) {
        opts.autoLoad = true;
      }
      if (doc2.meta !== null) {
        opts.meta = doc2.meta;
      }
    }
    /**
     * @return {number}
     */
    getLength() {
      return 1;
    }
    /**
     * @return {Array<any>}
     */
    getContent() {
      return [this.doc];
    }
    /**
     * @return {boolean}
     */
    isCountable() {
      return true;
    }
    /**
     * @return {ContentDoc}
     */
    copy() {
      return new _ContentDoc(createDocFromOpts(this.doc.guid, this.opts));
    }
    /**
     * @param {number} offset
     * @return {ContentDoc}
     */
    splice(offset) {
      throw methodUnimplemented();
    }
    /**
     * @param {ContentDoc} right
     * @return {boolean}
     */
    mergeWith(right) {
      return false;
    }
    /**
     * @param {Transaction} transaction
     * @param {Item} item
     */
    integrate(transaction, item) {
      this.doc._item = item;
      transaction.subdocsAdded.add(this.doc);
      if (this.doc.shouldLoad) {
        transaction.subdocsLoaded.add(this.doc);
      }
    }
    /**
     * @param {Transaction} transaction
     */
    delete(transaction) {
      if (transaction.subdocsAdded.has(this.doc)) {
        transaction.subdocsAdded.delete(this.doc);
      } else {
        transaction.subdocsRemoved.add(this.doc);
      }
    }
    /**
     * @param {StructStore} store
     */
    gc(store) {
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      encoder.writeString(this.doc.guid);
      encoder.writeAny(this.opts);
    }
    /**
     * @return {number}
     */
    getRef() {
      return 9;
    }
  };
  var readContentDoc = (decoder) => new ContentDoc(createDocFromOpts(decoder.readString(), decoder.readAny()));
  var ContentEmbed = class _ContentEmbed {
    /**
     * @param {Object} embed
     */
    constructor(embed) {
      this.embed = embed;
    }
    /**
     * @return {number}
     */
    getLength() {
      return 1;
    }
    /**
     * @return {Array<any>}
     */
    getContent() {
      return [this.embed];
    }
    /**
     * @return {boolean}
     */
    isCountable() {
      return true;
    }
    /**
     * @return {ContentEmbed}
     */
    copy() {
      return new _ContentEmbed(this.embed);
    }
    /**
     * @param {number} offset
     * @return {ContentEmbed}
     */
    splice(offset) {
      throw methodUnimplemented();
    }
    /**
     * @param {ContentEmbed} right
     * @return {boolean}
     */
    mergeWith(right) {
      return false;
    }
    /**
     * @param {Transaction} transaction
     * @param {Item} item
     */
    integrate(transaction, item) {
    }
    /**
     * @param {Transaction} transaction
     */
    delete(transaction) {
    }
    /**
     * @param {StructStore} store
     */
    gc(store) {
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      encoder.writeJSON(this.embed);
    }
    /**
     * @return {number}
     */
    getRef() {
      return 5;
    }
  };
  var readContentEmbed = (decoder) => new ContentEmbed(decoder.readJSON());
  var ContentFormat = class _ContentFormat {
    /**
     * @param {string} key
     * @param {Object} value
     */
    constructor(key, value) {
      this.key = key;
      this.value = value;
    }
    /**
     * @return {number}
     */
    getLength() {
      return 1;
    }
    /**
     * @return {Array<any>}
     */
    getContent() {
      return [];
    }
    /**
     * @return {boolean}
     */
    isCountable() {
      return false;
    }
    /**
     * @return {ContentFormat}
     */
    copy() {
      return new _ContentFormat(this.key, this.value);
    }
    /**
     * @param {number} _offset
     * @return {ContentFormat}
     */
    splice(_offset) {
      throw methodUnimplemented();
    }
    /**
     * @param {ContentFormat} _right
     * @return {boolean}
     */
    mergeWith(_right) {
      return false;
    }
    /**
     * @param {Transaction} _transaction
     * @param {Item} item
     */
    integrate(_transaction, item) {
      const p = (
        /** @type {YText} */
        item.parent
      );
      p._searchMarker = null;
      p._hasFormatting = true;
    }
    /**
     * @param {Transaction} transaction
     */
    delete(transaction) {
    }
    /**
     * @param {StructStore} store
     */
    gc(store) {
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      encoder.writeKey(this.key);
      encoder.writeJSON(this.value);
    }
    /**
     * @return {number}
     */
    getRef() {
      return 6;
    }
  };
  var readContentFormat = (decoder) => new ContentFormat(decoder.readKey(), decoder.readJSON());
  var ContentJSON = class _ContentJSON {
    /**
     * @param {Array<any>} arr
     */
    constructor(arr) {
      this.arr = arr;
    }
    /**
     * @return {number}
     */
    getLength() {
      return this.arr.length;
    }
    /**
     * @return {Array<any>}
     */
    getContent() {
      return this.arr;
    }
    /**
     * @return {boolean}
     */
    isCountable() {
      return true;
    }
    /**
     * @return {ContentJSON}
     */
    copy() {
      return new _ContentJSON(this.arr);
    }
    /**
     * @param {number} offset
     * @return {ContentJSON}
     */
    splice(offset) {
      const right = new _ContentJSON(this.arr.slice(offset));
      this.arr = this.arr.slice(0, offset);
      return right;
    }
    /**
     * @param {ContentJSON} right
     * @return {boolean}
     */
    mergeWith(right) {
      this.arr = this.arr.concat(right.arr);
      return true;
    }
    /**
     * @param {Transaction} transaction
     * @param {Item} item
     */
    integrate(transaction, item) {
    }
    /**
     * @param {Transaction} transaction
     */
    delete(transaction) {
    }
    /**
     * @param {StructStore} store
     */
    gc(store) {
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      const len = this.arr.length;
      encoder.writeLen(len - offset);
      for (let i = offset; i < len; i++) {
        const c = this.arr[i];
        encoder.writeString(c === void 0 ? "undefined" : JSON.stringify(c));
      }
    }
    /**
     * @return {number}
     */
    getRef() {
      return 2;
    }
  };
  var readContentJSON = (decoder) => {
    const len = decoder.readLen();
    const cs = [];
    for (let i = 0; i < len; i++) {
      const c = decoder.readString();
      if (c === "undefined") {
        cs.push(void 0);
      } else {
        cs.push(JSON.parse(c));
      }
    }
    return new ContentJSON(cs);
  };
  var isDevMode = getVariable("node_env") === "development";
  var ContentAny = class _ContentAny {
    /**
     * @param {Array<any>} arr
     */
    constructor(arr) {
      this.arr = arr;
      isDevMode && deepFreeze(arr);
    }
    /**
     * @return {number}
     */
    getLength() {
      return this.arr.length;
    }
    /**
     * @return {Array<any>}
     */
    getContent() {
      return this.arr;
    }
    /**
     * @return {boolean}
     */
    isCountable() {
      return true;
    }
    /**
     * @return {ContentAny}
     */
    copy() {
      return new _ContentAny(this.arr);
    }
    /**
     * @param {number} offset
     * @return {ContentAny}
     */
    splice(offset) {
      const right = new _ContentAny(this.arr.slice(offset));
      this.arr = this.arr.slice(0, offset);
      return right;
    }
    /**
     * @param {ContentAny} right
     * @return {boolean}
     */
    mergeWith(right) {
      this.arr = this.arr.concat(right.arr);
      return true;
    }
    /**
     * @param {Transaction} transaction
     * @param {Item} item
     */
    integrate(transaction, item) {
    }
    /**
     * @param {Transaction} transaction
     */
    delete(transaction) {
    }
    /**
     * @param {StructStore} store
     */
    gc(store) {
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      const len = this.arr.length;
      encoder.writeLen(len - offset);
      for (let i = offset; i < len; i++) {
        const c = this.arr[i];
        encoder.writeAny(c);
      }
    }
    /**
     * @return {number}
     */
    getRef() {
      return 8;
    }
  };
  var readContentAny = (decoder) => {
    const len = decoder.readLen();
    const cs = [];
    for (let i = 0; i < len; i++) {
      cs.push(decoder.readAny());
    }
    return new ContentAny(cs);
  };
  var ContentString = class _ContentString {
    /**
     * @param {string} str
     */
    constructor(str) {
      this.str = str;
    }
    /**
     * @return {number}
     */
    getLength() {
      return this.str.length;
    }
    /**
     * @return {Array<any>}
     */
    getContent() {
      return this.str.split("");
    }
    /**
     * @return {boolean}
     */
    isCountable() {
      return true;
    }
    /**
     * @return {ContentString}
     */
    copy() {
      return new _ContentString(this.str);
    }
    /**
     * @param {number} offset
     * @return {ContentString}
     */
    splice(offset) {
      const right = new _ContentString(this.str.slice(offset));
      this.str = this.str.slice(0, offset);
      const firstCharCode = this.str.charCodeAt(offset - 1);
      if (firstCharCode >= 55296 && firstCharCode <= 56319) {
        this.str = this.str.slice(0, offset - 1) + "\uFFFD";
        right.str = "\uFFFD" + right.str.slice(1);
      }
      return right;
    }
    /**
     * @param {ContentString} right
     * @return {boolean}
     */
    mergeWith(right) {
      this.str += right.str;
      return true;
    }
    /**
     * @param {Transaction} transaction
     * @param {Item} item
     */
    integrate(transaction, item) {
    }
    /**
     * @param {Transaction} transaction
     */
    delete(transaction) {
    }
    /**
     * @param {StructStore} store
     */
    gc(store) {
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      encoder.writeString(offset === 0 ? this.str : this.str.slice(offset));
    }
    /**
     * @return {number}
     */
    getRef() {
      return 4;
    }
  };
  var readContentString = (decoder) => new ContentString(decoder.readString());
  var typeRefs = [
    readYArray,
    readYMap,
    readYText,
    readYXmlElement,
    readYXmlFragment,
    readYXmlHook,
    readYXmlText
  ];
  var YArrayRefID = 0;
  var YMapRefID = 1;
  var YTextRefID = 2;
  var YXmlElementRefID = 3;
  var YXmlFragmentRefID = 4;
  var YXmlHookRefID = 5;
  var YXmlTextRefID = 6;
  var ContentType = class _ContentType {
    /**
     * @param {AbstractType<any>} type
     */
    constructor(type) {
      this.type = type;
    }
    /**
     * @return {number}
     */
    getLength() {
      return 1;
    }
    /**
     * @return {Array<any>}
     */
    getContent() {
      return [this.type];
    }
    /**
     * @return {boolean}
     */
    isCountable() {
      return true;
    }
    /**
     * @return {ContentType}
     */
    copy() {
      return new _ContentType(this.type._copy());
    }
    /**
     * @param {number} offset
     * @return {ContentType}
     */
    splice(offset) {
      throw methodUnimplemented();
    }
    /**
     * @param {ContentType} right
     * @return {boolean}
     */
    mergeWith(right) {
      return false;
    }
    /**
     * @param {Transaction} transaction
     * @param {Item} item
     */
    integrate(transaction, item) {
      this.type._integrate(transaction.doc, item);
    }
    /**
     * @param {Transaction} transaction
     */
    delete(transaction) {
      let item = this.type._start;
      while (item !== null) {
        if (!item.deleted) {
          item.delete(transaction);
        } else if (item.id.clock < (transaction.beforeState.get(item.id.client) || 0)) {
          transaction._mergeStructs.push(item);
        }
        item = item.right;
      }
      this.type._map.forEach((item2) => {
        if (!item2.deleted) {
          item2.delete(transaction);
        } else if (item2.id.clock < (transaction.beforeState.get(item2.id.client) || 0)) {
          transaction._mergeStructs.push(item2);
        }
      });
      transaction.changed.delete(this.type);
    }
    /**
     * @param {StructStore} store
     */
    gc(store) {
      let item = this.type._start;
      while (item !== null) {
        item.gc(store, true);
        item = item.right;
      }
      this.type._start = null;
      this.type._map.forEach(
        /** @param {Item | null} item */
        (item2) => {
          while (item2 !== null) {
            item2.gc(store, true);
            item2 = item2.left;
          }
        }
      );
      this.type._map = /* @__PURE__ */ new Map();
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      this.type._write(encoder);
    }
    /**
     * @return {number}
     */
    getRef() {
      return 7;
    }
  };
  var readContentType = (decoder) => new ContentType(typeRefs[decoder.readTypeRef()](decoder));
  var splitItem = (transaction, leftItem, diff) => {
    const { client, clock } = leftItem.id;
    const rightItem = new Item(
      createID(client, clock + diff),
      leftItem,
      createID(client, clock + diff - 1),
      leftItem.right,
      leftItem.rightOrigin,
      leftItem.parent,
      leftItem.parentSub,
      leftItem.content.splice(diff)
    );
    if (leftItem.deleted) {
      rightItem.markDeleted();
    }
    if (leftItem.keep) {
      rightItem.keep = true;
    }
    if (leftItem.redone !== null) {
      rightItem.redone = createID(leftItem.redone.client, leftItem.redone.clock + diff);
    }
    leftItem.right = rightItem;
    if (rightItem.right !== null) {
      rightItem.right.left = rightItem;
    }
    transaction._mergeStructs.push(rightItem);
    if (rightItem.parentSub !== null && rightItem.right === null) {
      rightItem.parent._map.set(rightItem.parentSub, rightItem);
    }
    leftItem.length = diff;
    return rightItem;
  };
  var Item = class _Item extends AbstractStruct {
    /**
     * @param {ID} id
     * @param {Item | null} left
     * @param {ID | null} origin
     * @param {Item | null} right
     * @param {ID | null} rightOrigin
     * @param {AbstractType<any>|ID|null} parent Is a type if integrated, is null if it is possible to copy parent from left or right, is ID before integration to search for it.
     * @param {string | null} parentSub
     * @param {AbstractContent} content
     */
    constructor(id2, left, origin, right, rightOrigin, parent, parentSub, content) {
      super(id2, content.getLength());
      this.origin = origin;
      this.left = left;
      this.right = right;
      this.rightOrigin = rightOrigin;
      this.parent = parent;
      this.parentSub = parentSub;
      this.redone = null;
      this.content = content;
      this.info = this.content.isCountable() ? BIT2 : 0;
    }
    /**
     * This is used to mark the item as an indexed fast-search marker
     *
     * @type {boolean}
     */
    set marker(isMarked) {
      if ((this.info & BIT4) > 0 !== isMarked) {
        this.info ^= BIT4;
      }
    }
    get marker() {
      return (this.info & BIT4) > 0;
    }
    /**
     * If true, do not garbage collect this Item.
     */
    get keep() {
      return (this.info & BIT1) > 0;
    }
    set keep(doKeep) {
      if (this.keep !== doKeep) {
        this.info ^= BIT1;
      }
    }
    get countable() {
      return (this.info & BIT2) > 0;
    }
    /**
     * Whether this item was deleted or not.
     * @type {Boolean}
     */
    get deleted() {
      return (this.info & BIT3) > 0;
    }
    set deleted(doDelete) {
      if (this.deleted !== doDelete) {
        this.info ^= BIT3;
      }
    }
    markDeleted() {
      this.info |= BIT3;
    }
    /**
     * Return the creator clientID of the missing op or define missing items and return null.
     *
     * @param {Transaction} transaction
     * @param {StructStore} store
     * @return {null | number}
     */
    getMissing(transaction, store) {
      if (this.origin && this.origin.client !== this.id.client && this.origin.clock >= getState(store, this.origin.client)) {
        return this.origin.client;
      }
      if (this.rightOrigin && this.rightOrigin.client !== this.id.client && this.rightOrigin.clock >= getState(store, this.rightOrigin.client)) {
        return this.rightOrigin.client;
      }
      if (this.parent && this.parent.constructor === ID && this.id.client !== this.parent.client && this.parent.clock >= getState(store, this.parent.client)) {
        return this.parent.client;
      }
      if (this.origin) {
        this.left = getItemCleanEnd(transaction, store, this.origin);
        this.origin = this.left.lastId;
      }
      if (this.rightOrigin) {
        this.right = getItemCleanStart(transaction, this.rightOrigin);
        this.rightOrigin = this.right.id;
      }
      if (this.left && this.left.constructor === GC || this.right && this.right.constructor === GC) {
        this.parent = null;
      } else if (!this.parent) {
        if (this.left && this.left.constructor === _Item) {
          this.parent = this.left.parent;
          this.parentSub = this.left.parentSub;
        } else if (this.right && this.right.constructor === _Item) {
          this.parent = this.right.parent;
          this.parentSub = this.right.parentSub;
        }
      } else if (this.parent.constructor === ID) {
        const parentItem = getItem(store, this.parent);
        if (parentItem.constructor === GC) {
          this.parent = null;
        } else {
          this.parent = /** @type {ContentType} */
          parentItem.content.type;
        }
      }
      return null;
    }
    /**
     * @param {Transaction} transaction
     * @param {number} offset
     */
    integrate(transaction, offset) {
      if (offset > 0) {
        this.id.clock += offset;
        this.left = getItemCleanEnd(transaction, transaction.doc.store, createID(this.id.client, this.id.clock - 1));
        this.origin = this.left.lastId;
        this.content = this.content.splice(offset);
        this.length -= offset;
      }
      if (this.parent) {
        if (!this.left && (!this.right || this.right.left !== null) || this.left && this.left.right !== this.right) {
          let left = this.left;
          let o;
          if (left !== null) {
            o = left.right;
          } else if (this.parentSub !== null) {
            o = /** @type {AbstractType<any>} */
            this.parent._map.get(this.parentSub) || null;
            while (o !== null && o.left !== null) {
              o = o.left;
            }
          } else {
            o = /** @type {AbstractType<any>} */
            this.parent._start;
          }
          const conflictingItems = /* @__PURE__ */ new Set();
          const itemsBeforeOrigin = /* @__PURE__ */ new Set();
          while (o !== null && o !== this.right) {
            itemsBeforeOrigin.add(o);
            conflictingItems.add(o);
            if (compareIDs(this.origin, o.origin)) {
              if (o.id.client < this.id.client) {
                left = o;
                conflictingItems.clear();
              } else if (compareIDs(this.rightOrigin, o.rightOrigin)) {
                break;
              }
            } else if (o.origin !== null && itemsBeforeOrigin.has(getItem(transaction.doc.store, o.origin))) {
              if (!conflictingItems.has(getItem(transaction.doc.store, o.origin))) {
                left = o;
                conflictingItems.clear();
              }
            } else {
              break;
            }
            o = o.right;
          }
          this.left = left;
        }
        if (this.left !== null) {
          const right = this.left.right;
          this.right = right;
          this.left.right = this;
        } else {
          let r;
          if (this.parentSub !== null) {
            r = /** @type {AbstractType<any>} */
            this.parent._map.get(this.parentSub) || null;
            while (r !== null && r.left !== null) {
              r = r.left;
            }
          } else {
            r = /** @type {AbstractType<any>} */
            this.parent._start;
            this.parent._start = this;
          }
          this.right = r;
        }
        if (this.right !== null) {
          this.right.left = this;
        } else if (this.parentSub !== null) {
          this.parent._map.set(this.parentSub, this);
          if (this.left !== null) {
            this.left.delete(transaction);
          }
        }
        if (this.parentSub === null && this.countable && !this.deleted) {
          this.parent._length += this.length;
        }
        addStruct(transaction.doc.store, this);
        this.content.integrate(transaction, this);
        addChangedTypeToTransaction(
          transaction,
          /** @type {AbstractType<any>} */
          this.parent,
          this.parentSub
        );
        if (
          /** @type {AbstractType<any>} */
          this.parent._item !== null && /** @type {AbstractType<any>} */
          this.parent._item.deleted || this.parentSub !== null && this.right !== null
        ) {
          this.delete(transaction);
        }
      } else {
        new GC(this.id, this.length).integrate(transaction, 0);
      }
    }
    /**
     * Returns the next non-deleted item
     */
    get next() {
      let n = this.right;
      while (n !== null && n.deleted) {
        n = n.right;
      }
      return n;
    }
    /**
     * Returns the previous non-deleted item
     */
    get prev() {
      let n = this.left;
      while (n !== null && n.deleted) {
        n = n.left;
      }
      return n;
    }
    /**
     * Computes the last content address of this Item.
     */
    get lastId() {
      return this.length === 1 ? this.id : createID(this.id.client, this.id.clock + this.length - 1);
    }
    /**
     * Try to merge two items
     *
     * @param {Item} right
     * @return {boolean}
     */
    mergeWith(right) {
      if (this.constructor === right.constructor && compareIDs(right.origin, this.lastId) && this.right === right && compareIDs(this.rightOrigin, right.rightOrigin) && this.id.client === right.id.client && this.id.clock + this.length === right.id.clock && this.deleted === right.deleted && this.redone === null && right.redone === null && this.content.constructor === right.content.constructor && this.content.mergeWith(right.content)) {
        const searchMarker = (
          /** @type {AbstractType<any>} */
          this.parent._searchMarker
        );
        if (searchMarker) {
          searchMarker.forEach((marker) => {
            if (marker.p === right) {
              marker.p = this;
              if (!this.deleted && this.countable) {
                marker.index -= this.length;
              }
            }
          });
        }
        if (right.keep) {
          this.keep = true;
        }
        this.right = right.right;
        if (this.right !== null) {
          this.right.left = this;
        }
        this.length += right.length;
        return true;
      }
      return false;
    }
    /**
     * Mark this Item as deleted.
     *
     * @param {Transaction} transaction
     */
    delete(transaction) {
      if (!this.deleted) {
        const parent = (
          /** @type {AbstractType<any>} */
          this.parent
        );
        if (this.countable && this.parentSub === null) {
          parent._length -= this.length;
        }
        this.markDeleted();
        addToDeleteSet(transaction.deleteSet, this.id.client, this.id.clock, this.length);
        addChangedTypeToTransaction(transaction, parent, this.parentSub);
        this.content.delete(transaction);
      }
    }
    /**
     * @param {StructStore} store
     * @param {boolean} parentGCd
     */
    gc(store, parentGCd) {
      if (!this.deleted) {
        throw unexpectedCase();
      }
      this.content.gc(store);
      if (parentGCd) {
        replaceStruct(store, this, new GC(this.id, this.length));
      } else {
        this.content = new ContentDeleted(this.length);
      }
    }
    /**
     * Transform the properties of this type to binary and write it to an
     * BinaryEncoder.
     *
     * This is called when this Item is sent to a remote peer.
     *
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder The encoder to write data to.
     * @param {number} offset
     */
    write(encoder, offset) {
      const origin = offset > 0 ? createID(this.id.client, this.id.clock + offset - 1) : this.origin;
      const rightOrigin = this.rightOrigin;
      const parentSub = this.parentSub;
      const info = this.content.getRef() & BITS5 | (origin === null ? 0 : BIT8) | // origin is defined
      (rightOrigin === null ? 0 : BIT7) | // right origin is defined
      (parentSub === null ? 0 : BIT6);
      encoder.writeInfo(info);
      if (origin !== null) {
        encoder.writeLeftID(origin);
      }
      if (rightOrigin !== null) {
        encoder.writeRightID(rightOrigin);
      }
      if (origin === null && rightOrigin === null) {
        const parent = (
          /** @type {AbstractType<any>} */
          this.parent
        );
        if (parent._item !== void 0) {
          const parentItem = parent._item;
          if (parentItem === null) {
            const ykey = findRootTypeKey(parent);
            encoder.writeParentInfo(true);
            encoder.writeString(ykey);
          } else {
            encoder.writeParentInfo(false);
            encoder.writeLeftID(parentItem.id);
          }
        } else if (parent.constructor === String) {
          encoder.writeParentInfo(true);
          encoder.writeString(parent);
        } else if (parent.constructor === ID) {
          encoder.writeParentInfo(false);
          encoder.writeLeftID(parent);
        } else {
          unexpectedCase();
        }
        if (parentSub !== null) {
          encoder.writeString(parentSub);
        }
      }
      this.content.write(encoder, offset);
    }
  };
  var readItemContent = (decoder, info) => contentRefs[info & BITS5](decoder);
  var contentRefs = [
    () => {
      unexpectedCase();
    },
    // GC is not ItemContent
    readContentDeleted,
    // 1
    readContentJSON,
    // 2
    readContentBinary,
    // 3
    readContentString,
    // 4
    readContentEmbed,
    // 5
    readContentFormat,
    // 6
    readContentType,
    // 7
    readContentAny,
    // 8
    readContentDoc,
    // 9
    () => {
      unexpectedCase();
    }
    // 10 - Skip is not ItemContent
  ];
  var structSkipRefNumber = 10;
  var Skip = class extends AbstractStruct {
    get deleted() {
      return true;
    }
    delete() {
    }
    /**
     * @param {Skip} right
     * @return {boolean}
     */
    mergeWith(right) {
      if (this.constructor !== right.constructor) {
        return false;
      }
      this.length += right.length;
      return true;
    }
    /**
     * @param {Transaction} transaction
     * @param {number} offset
     */
    integrate(transaction, offset) {
      unexpectedCase();
    }
    /**
     * @param {UpdateEncoderV1 | UpdateEncoderV2} encoder
     * @param {number} offset
     */
    write(encoder, offset) {
      encoder.writeInfo(structSkipRefNumber);
      writeVarUint(encoder.restEncoder, this.length - offset);
    }
    /**
     * @param {Transaction} transaction
     * @param {StructStore} store
     * @return {null | number}
     */
    getMissing(transaction, store) {
      return null;
    }
  };
  var glo = (
    /** @type {any} */
    typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : typeof global !== "undefined" ? global : {}
  );
  var importIdentifier = "__ $YJS$ __";
  if (glo[importIdentifier] === true) {
    console.error("Yjs was already imported. This breaks constructor checks and will lead to issues! - https://github.com/yjs/yjs/issues/438");
  }
  glo[importIdentifier] = true;

  // src/utils/id-generation.ts
  var CROCKFORD_BASE32_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
  function generateBase32Id() {
    const bytes = new Uint8Array(17);
    crypto.getRandomValues(bytes);
    let result = "";
    let bits = 0;
    let value = 0;
    for (const byte of bytes) {
      value = value << 8 | byte;
      bits += 8;
      while (bits >= 5) {
        const index = value >>> bits - 5 & 31;
        result += CROCKFORD_BASE32_ALPHABET[index];
        bits -= 5;
      }
    }
    if (bits > 0) {
      const index = value << 5 - bits & 31;
      result += CROCKFORD_BASE32_ALPHABET[index];
    }
    return result.substring(0, 26);
  }
  function isValidBase32Id(id2) {
    if (id2.length !== 26) {
      return false;
    }
    for (const char of id2) {
      if (!CROCKFORD_BASE32_ALPHABET.includes(char)) {
        return false;
      }
    }
    return true;
  }

  // src/utils/uuid-encoding.ts
  var BASE64URL_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  var BASE64URL_LOOKUP = {};
  for (let i = 0; i < BASE64URL_CHARS.length; i++) {
    BASE64URL_LOOKUP[BASE64URL_CHARS.charAt(i)] = i;
  }
  var UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var COMPACT_REGEX = /^[A-Za-z0-9_-]{22}$/;
  function uuidToCompact(uuid) {
    if (!UUID_REGEX.test(uuid)) {
      throw new Error(`Invalid UUID format: ${uuid}`);
    }
    const hex = uuid.replace(/-/g, "").toLowerCase();
    const bytes = new Uint8Array(16);
    for (let i = 0; i < 16; i++) {
      bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return bytesToBase64url(bytes);
  }
  function isCompactUuid(str) {
    return COMPACT_REGEX.test(str);
  }
  function isFullUuid(str) {
    return UUID_REGEX.test(str);
  }
  function normalizeUuid(str) {
    if (isCompactUuid(str)) {
      return str;
    }
    if (isValidBase32Id(str)) {
      return str;
    }
    if (isFullUuid(str)) {
      return uuidToCompact(str);
    }
    throw new Error(`Invalid UUID format (neither full nor compact): ${str}`);
  }
  function generateCompactId() {
    const uuid = crypto.randomUUID();
    return uuidToCompact(uuid);
  }
  function bytesToBase64url(bytes) {
    let result = "";
    let bits = 0;
    let value = 0;
    for (const byte of bytes) {
      value = value << 8 | byte;
      bits += 8;
      while (bits >= 6) {
        bits -= 6;
        result += BASE64URL_CHARS[value >> bits & 63];
      }
    }
    if (bits > 0) {
      result += BASE64URL_CHARS[value << 6 - bits & 63];
    }
    return result;
  }

  // src/comments/types.ts
  function generateCommentId() {
    return generateCompactId();
  }

  // src/crdt/text-extractor.ts
  function extractPlainTextFromXmlText(xmlText) {
    const delta = xmlText.toDelta();
    return delta.map((op) => typeof op.insert === "string" ? op.insert : "").join("");
  }
  function extractTextFromFragment(fragment) {
    const lines = [];
    fragment.forEach((node) => {
      if (node instanceof YXmlElement) {
        const text2 = extractTextFromElement(node);
        lines.push(text2);
      } else if (node instanceof YXmlText) {
        const text2 = extractPlainTextFromXmlText(node);
        lines.push(text2);
      }
    });
    return lines.join("\n");
  }
  var ATTACHMENT_PLACEHOLDERS = {
    notecoveImage: "[image]",
    notecovePdf: "[pdf]",
    notecoveVideo: "[video]",
    oembedUnfurl: "[embed]"
  };
  var BLOCK_NODE_NAMES = /* @__PURE__ */ new Set([
    "paragraph",
    "heading",
    "codeBlock",
    "blockquote",
    "bulletList",
    "orderedList",
    "listItem",
    "taskList",
    "taskItem",
    "horizontalRule"
  ]);
  function extractTextFromElement(element2) {
    const placeholder = ATTACHMENT_PLACEHOLDERS[element2.nodeName];
    if (placeholder) {
      return placeholder;
    }
    const blocks = [];
    let inlineAccumulator = "";
    element2.forEach((child) => {
      if (child instanceof YXmlText) {
        inlineAccumulator += extractPlainTextFromXmlText(child);
      } else if (child instanceof YXmlElement) {
        const childText = extractTextFromElement(child);
        if (BLOCK_NODE_NAMES.has(child.nodeName)) {
          if (inlineAccumulator) {
            blocks.push(inlineAccumulator);
            inlineAccumulator = "";
          }
          blocks.push(childText);
        } else {
          inlineAccumulator += childText;
        }
      }
    });
    if (inlineAccumulator) {
      blocks.push(inlineAccumulator);
    }
    return blocks.join("\n");
  }
  function extractSnippet(text2, maxLength = 200, skipTitle = true) {
    const lines = text2.split("\n");
    const contentLines = skipTitle ? lines.slice(1) : lines;
    const nonEmptyLines = contentLines.filter((line) => line.trim().length > 0);
    let content = nonEmptyLines.join("\n");
    content = content.replace(
      /\[\[[^\]|]*\|([^\]]+(?:\][^\]]+)*)\]\]/gi,
      (_match, title) => title
    );
    return content.substring(0, maxLength);
  }

  // src/utils/heading-extractor.ts
  function generateHeadingId() {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
    let id2 = "h_";
    for (let i = 0; i < 8; i++) {
      id2 += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return id2;
  }
  function isValidHeadingId(id2) {
    return /^h_[A-Za-z0-9_-]{8}$/.test(id2);
  }
  function extractHeadingsFromFragment(fragment) {
    const headings = [];
    for (let i = 0; i < fragment.length; i++) {
      const node = fragment.get(i);
      if (!node || !(node instanceof YXmlElement)) {
        continue;
      }
      if (node.nodeName === "heading") {
        const levelAttr = node.getAttribute("level");
        const parsed = typeof levelAttr === "number" ? levelAttr : parseInt(String(levelAttr), 10);
        const level = isNaN(parsed) ? 1 : parsed;
        const existingId = node.getAttribute("id");
        const text2 = extractTextFromXmlElement(node);
        if (text2.trim()) {
          headings.push({
            text: text2.trim(),
            level,
            // Use existing ID if valid, otherwise generate one
            id: existingId && isValidHeadingId(existingId) ? existingId : generateHeadingId()
          });
        }
      }
    }
    return headings;
  }
  function extractTextFromXmlElement(element2) {
    let text2 = "";
    element2.forEach((child) => {
      if (child instanceof YXmlText) {
        text2 += extractPlainTextFromXmlText(child);
      } else if (child instanceof YXmlElement) {
        text2 += extractTextFromXmlElement(child);
      }
    });
    return text2;
  }

  // src/crdt/field-registry.ts
  var NOTE_METADATA_FIELDS = [
    // Core required fields (no default — must be set during init)
    { key: "id", defaultKind: "required", immutable: true },
    { key: "sdId", defaultKind: "required" },
    // Timestamp fields (fallback to Date.now() for cross-instance sync)
    { key: "created", defaultKind: "timestamp", immutable: true },
    { key: "modified", defaultKind: "timestamp" },
    // Boolean fields (default false)
    { key: "deleted", defaultKind: "value", defaultValue: false },
    { key: "pinned", defaultKind: "value", defaultValue: false },
    { key: "isTask", defaultKind: "value", defaultValue: false },
    // Nullable fields (default null)
    { key: "folderId", defaultKind: "value", defaultValue: null },
    { key: "title", defaultKind: "value", defaultValue: null },
    { key: "projectId", defaultKind: "value", defaultValue: null },
    { key: "stateId", defaultKind: "value", defaultValue: null },
    { key: "priority", defaultKind: "value", defaultValue: null },
    { key: "typeId", defaultKind: "value", defaultValue: null },
    { key: "typeIds", defaultKind: "value", defaultValue: [] },
    { key: "parentTaskId", defaultKind: "value", defaultValue: null },
    { key: "boardPositions", defaultKind: "value", defaultValue: null },
    { key: "listPosition", defaultKind: "value", defaultValue: null },
    { key: "folderListPosition", defaultKind: "value", defaultValue: null },
    { key: "assigneeId", defaultKind: "value", defaultValue: null }
  ];
  var MUTABLE_FIELD_KEYS = NOTE_METADATA_FIELDS.filter(
    (f) => !f.immutable
  ).map((f) => f.key);
  function getMetadataFromMap(map2) {
    const now = Date.now();
    const result = {};
    for (const field of NOTE_METADATA_FIELDS) {
      const raw = map2.get(field.key);
      switch (field.defaultKind) {
        case "required":
          result[field.key] = raw;
          break;
        case "timestamp":
          result[field.key] = raw ?? now;
          break;
        case "value":
          result[field.key] = raw ?? field.defaultValue;
          break;
      }
    }
    return result;
  }
  function setMetadataToMap(map2, meta) {
    for (const field of NOTE_METADATA_FIELDS) {
      map2.set(field.key, meta[field.key]);
    }
  }
  function updateMetadataInMap(map2, updates) {
    for (const field of NOTE_METADATA_FIELDS) {
      if (field.immutable) continue;
      const value = updates[field.key];
      if (value !== void 0) {
        map2.set(field.key, value);
      }
    }
  }

  // src/crdt/note-doc.ts
  var NoteDoc = class _NoteDoc {
    constructor(noteId, existingDoc) {
      __publicField(this, "doc");
      __publicField(this, "metadata");
      __publicField(this, "content");
      this.doc = existingDoc ?? new Doc({ guid: noteId });
      this.metadata = this.doc.getMap("metadata");
      this.content = this.doc.getXmlFragment("content");
    }
    /**
     * Initialize a new note with metadata and empty content structure
     */
    initializeNote(meta) {
      this.doc.transact(() => {
        setMetadataToMap(this.metadata, meta);
        if (meta.isTask) {
          const relationships = this.doc.getMap("relationships");
          if (!relationships.has("blockers")) {
            relationships.set("blockers", new YArray());
          }
          if (!relationships.has("discoveredFrom")) {
            relationships.set("discoveredFrom", new YArray());
          }
        }
        if (this.content.length === 0) {
          const paragraph = new YXmlElement("paragraph");
          this.content.insert(0, [paragraph]);
        }
      }, "user");
    }
    /**
     * Get current note metadata
     *
     * Provides defensive fallbacks for fields that may be undefined when loading
     * notes from another instance's CRDT (cross-machine sync scenario).
     * This prevents NOT NULL constraint failures in SQLite.
     *
     * Note: id and sdId do not have fallbacks as they are critical identifiers
     * that must be set during note initialization.
     */
    getMetadata() {
      return getMetadataFromMap(this.metadata);
    }
    /**
     * Check if this note has been initialized with metadata.
     * Returns false if any required metadata fields are missing.
     */
    hasMetadata() {
      return this.metadata.has("id") && this.metadata.has("sdId") && this.metadata.has("created") && this.metadata.has("modified");
    }
    /**
     * Update note metadata (e.g., move to different folder)
     * @param updates The metadata fields to update
     * @param origin Optional origin to pass to the transaction (for preventing double writes)
     */
    updateMetadata(updates, origin) {
      this.doc.transact(() => {
        updateMetadataInMap(this.metadata, updates);
      }, origin);
    }
    /**
     * Update a single board position for this task
     * @param boardId The board ID
     * @param position The column and position, or null to remove
     */
    updateBoardPosition(boardId, position) {
      const currentPositions = this.metadata.get("boardPositions") ?? {};
      const newPositions = { ...currentPositions };
      if (position === null) {
        delete newPositions[boardId];
      } else {
        newPositions[boardId] = position;
      }
      this.updateMetadata({
        boardPositions: Object.keys(newPositions).length > 0 ? newPositions : null,
        modified: Date.now()
      });
    }
    /**
     * Mark note as deleted (soft delete).
     *
     * Also clears folderId so that a concurrent move-vs-delete conflict converges
     * correctly: both CRDT documents end up with deleted=true and folderId=null,
     * rather than diverging because one has a non-null folderId from the move op.
     */
    markDeleted() {
      this.updateMetadata({
        deleted: true,
        folderId: null,
        modified: Date.now()
      });
    }
    /**
     * Mark note as restored (undelete)
     */
    markRestored() {
      this.updateMetadata({
        deleted: false,
        modified: Date.now()
      });
    }
    /**
     * Get the current state as an update
     */
    encodeStateAsUpdate() {
      return encodeStateAsUpdate(this.doc);
    }
    /**
     * Apply an update from another instance
     * @param update - The Yjs update bytes
     * @param origin - Optional origin for the transaction (defaults to 'remote')
     */
    applyUpdate(update, origin = "remote") {
      applyUpdate(this.doc, update, origin);
    }
    /**
     * Load from existing state
     */
    static fromUpdate(noteId, update) {
      const noteDoc = new _NoteDoc(noteId);
      noteDoc.applyUpdate(update);
      return noteDoc;
    }
    /**
     * Destroy the document and free resources
     */
    destroy() {
      this.doc.destroy();
    }
    /**
     * Get the content as plain text (useful for comparison)
     * Uses Y.XmlFragment's toJSON() which extracts the structure
     */
    getContentText() {
      return JSON.stringify(this.content.toJSON());
    }
    /**
     * Get all headings from the note content.
     * Returns headings with their text, level, and ID for autocomplete and link navigation.
     */
    getHeadings() {
      return extractHeadingsFromFragment(this.content);
    }
    // ============================================================================
    // COMMENTS
    // ============================================================================
    /**
     * Get the comments Y.Map (lazily initialized).
     * Structure: Map<threadId, Y.Map with thread data + replies + reactions>
     */
    get comments() {
      return this.doc.getMap("comments");
    }
    /**
     * Get all comment threads for this note.
     */
    getCommentThreads() {
      const threads = [];
      this.comments.forEach((threadMap, id2) => {
        threads.push(this.mapToThread(id2, threadMap));
      });
      return threads;
    }
    /**
     * Get a single comment thread by ID.
     */
    getCommentThread(threadId) {
      const threadMap = this.comments.get(threadId);
      if (!threadMap) return null;
      return this.mapToThread(threadId, threadMap);
    }
    /**
     * Add a new comment thread.
     * @returns The new thread ID
     */
    addCommentThread(thread) {
      const id2 = generateCommentId();
      this.doc.transact(() => {
        const threadMap = new YMap();
        threadMap.set("noteId", thread.noteId);
        threadMap.set("anchorStart", thread.anchorStart);
        threadMap.set("anchorEnd", thread.anchorEnd);
        threadMap.set("originalText", thread.originalText);
        threadMap.set("authorId", thread.authorId);
        threadMap.set("authorName", thread.authorName);
        threadMap.set("authorHandle", thread.authorHandle);
        threadMap.set("content", thread.content);
        if (thread.contentJson !== void 0) {
          threadMap.set("contentJson", thread.contentJson);
        }
        threadMap.set("created", thread.created);
        threadMap.set("modified", thread.modified);
        threadMap.set("resolved", thread.resolved);
        if (thread.resolvedBy !== void 0) {
          threadMap.set("resolvedBy", thread.resolvedBy);
        }
        if (thread.resolvedAt !== void 0) {
          threadMap.set("resolvedAt", thread.resolvedAt);
        }
        threadMap.set("replies", new YArray());
        threadMap.set("reactions", new YArray());
        this.comments.set(id2, threadMap);
      }, "user");
      return id2;
    }
    /**
     * Update a comment thread.
     */
    updateCommentThread(threadId, updates) {
      const threadMap = this.comments.get(threadId);
      if (!threadMap) {
        throw new Error(`Thread ${threadId} not found`);
      }
      this.doc.transact(() => {
        if (updates.content !== void 0) {
          threadMap.set("content", updates.content);
        }
        if (updates.contentJson !== void 0) {
          threadMap.set("contentJson", updates.contentJson);
        }
        if (updates.resolved !== void 0) {
          threadMap.set("resolved", updates.resolved);
        }
        if (updates.resolvedBy !== void 0) {
          threadMap.set("resolvedBy", updates.resolvedBy);
        }
        if (updates.resolvedAt !== void 0) {
          threadMap.set("resolvedAt", updates.resolvedAt);
        }
        threadMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Delete a comment thread.
     */
    deleteCommentThread(threadId) {
      this.comments.delete(threadId);
    }
    /**
     * Get all replies for a thread.
     */
    getReplies(threadId) {
      const threadMap = this.comments.get(threadId);
      if (!threadMap) return [];
      const repliesArray = threadMap.get("replies");
      if (!repliesArray) return [];
      return repliesArray.toArray().map((replyMap) => this.mapToReply(replyMap));
    }
    /**
     * Add a reply to a thread.
     * @returns The new reply ID
     */
    addReply(threadId, reply) {
      const threadMap = this.comments.get(threadId);
      if (!threadMap) {
        throw new Error(`Thread ${threadId} not found`);
      }
      const id2 = generateCommentId();
      this.doc.transact(() => {
        let repliesArray = threadMap.get("replies");
        if (!repliesArray) {
          repliesArray = new YArray();
          threadMap.set("replies", repliesArray);
        }
        const replyMap = new YMap();
        replyMap.set("id", id2);
        replyMap.set("threadId", reply.threadId);
        replyMap.set("authorId", reply.authorId);
        replyMap.set("authorName", reply.authorName);
        replyMap.set("authorHandle", reply.authorHandle);
        replyMap.set("content", reply.content);
        if (reply.contentJson !== void 0) {
          replyMap.set("contentJson", reply.contentJson);
        }
        replyMap.set("created", reply.created);
        replyMap.set("modified", reply.modified);
        repliesArray.push([replyMap]);
      }, "user");
      return id2;
    }
    /**
     * Update a reply.
     */
    updateReply(threadId, replyId, updates) {
      const threadMap = this.comments.get(threadId);
      if (!threadMap) return;
      const repliesArray = threadMap.get("replies");
      if (!repliesArray) return;
      this.doc.transact(() => {
        for (let i = 0; i < repliesArray.length; i++) {
          const replyMap = repliesArray.get(i);
          if (replyMap.get("id") === replyId) {
            if (updates.content !== void 0) {
              replyMap.set("content", updates.content);
            }
            if (updates.contentJson !== void 0) {
              replyMap.set("contentJson", updates.contentJson);
            }
            replyMap.set("modified", Date.now());
            break;
          }
        }
      }, "user");
    }
    /**
     * Delete a reply.
     */
    deleteReply(threadId, replyId) {
      const threadMap = this.comments.get(threadId);
      if (!threadMap) return;
      const repliesArray = threadMap.get("replies");
      if (!repliesArray) return;
      for (let i = 0; i < repliesArray.length; i++) {
        const replyMap = repliesArray.get(i);
        if (replyMap.get("id") === replyId) {
          repliesArray.delete(i, 1);
          break;
        }
      }
    }
    /**
     * Get all reactions for a thread (includes reactions on thread and its replies).
     */
    getReactions(threadId) {
      const threadMap = this.comments.get(threadId);
      if (!threadMap) return [];
      const reactionsArray = threadMap.get("reactions");
      if (!reactionsArray) return [];
      return reactionsArray.toArray().map((reactionMap) => this.mapToReaction(reactionMap));
    }
    /**
     * Add a reaction.
     * @returns The new reaction ID
     */
    addReaction(threadId, reaction) {
      const threadMap = this.comments.get(threadId);
      if (!threadMap) {
        throw new Error(`Thread ${threadId} not found`);
      }
      const id2 = generateCommentId();
      this.doc.transact(() => {
        let reactionsArray = threadMap.get("reactions");
        if (!reactionsArray) {
          reactionsArray = new YArray();
          threadMap.set("reactions", reactionsArray);
        }
        const reactionMap = new YMap();
        reactionMap.set("id", id2);
        reactionMap.set("targetType", reaction.targetType);
        reactionMap.set("targetId", reaction.targetId);
        reactionMap.set("emoji", reaction.emoji);
        reactionMap.set("authorId", reaction.authorId);
        reactionMap.set("authorName", reaction.authorName);
        reactionMap.set("created", reaction.created);
        reactionsArray.push([reactionMap]);
      }, "user");
      return id2;
    }
    /**
     * Remove a reaction.
     */
    removeReaction(threadId, reactionId) {
      const threadMap = this.comments.get(threadId);
      if (!threadMap) return;
      const reactionsArray = threadMap.get("reactions");
      if (!reactionsArray) return;
      for (let i = 0; i < reactionsArray.length; i++) {
        const reactionMap = reactionsArray.get(i);
        if (reactionMap.get("id") === reactionId) {
          reactionsArray.delete(i, 1);
          break;
        }
      }
    }
    // ============================================================================
    // PRIVATE HELPERS
    // ============================================================================
    mapToThread(id2, map2) {
      const thread = {
        id: id2,
        noteId: map2.get("noteId"),
        anchorStart: map2.get("anchorStart"),
        anchorEnd: map2.get("anchorEnd"),
        originalText: map2.get("originalText"),
        authorId: map2.get("authorId"),
        authorName: map2.get("authorName"),
        authorHandle: map2.get("authorHandle"),
        content: map2.get("content"),
        created: map2.get("created"),
        modified: map2.get("modified"),
        resolved: map2.get("resolved")
      };
      const resolvedBy = map2.get("resolvedBy");
      const resolvedAt = map2.get("resolvedAt");
      const contentJson = map2.get("contentJson");
      if (contentJson !== void 0) {
        thread.contentJson = contentJson;
      }
      if (resolvedBy !== void 0) {
        thread.resolvedBy = resolvedBy;
      }
      if (resolvedAt !== void 0) {
        thread.resolvedAt = resolvedAt;
      }
      return thread;
    }
    mapToReply(map2) {
      const reply = {
        id: map2.get("id"),
        threadId: map2.get("threadId"),
        authorId: map2.get("authorId"),
        authorName: map2.get("authorName"),
        authorHandle: map2.get("authorHandle"),
        content: map2.get("content"),
        created: map2.get("created"),
        modified: map2.get("modified")
      };
      const contentJson = map2.get("contentJson");
      if (contentJson !== void 0) {
        reply.contentJson = contentJson;
      }
      return reply;
    }
    mapToReaction(map2) {
      return {
        id: map2.get("id"),
        targetType: map2.get("targetType"),
        targetId: map2.get("targetId"),
        emoji: map2.get("emoji"),
        authorId: map2.get("authorId"),
        authorName: map2.get("authorName"),
        created: map2.get("created")
      };
    }
    // ============================================================================
    // COMMENT OBSERVERS
    // ============================================================================
    /**
     * Observe changes to comments (threads, replies, reactions).
     *
     * The callback is invoked for remote changes to the CRDT document.
     * This enables live sync of comment updates without requiring a note switch.
     *
     * @param callback - Called when comments change
     * @returns Unsubscribe function to remove all observers
     */
    observeComments(callback) {
      const cleanupFns = [];
      const isRemoteOrigin = (origin) => origin === "remote" || origin === "sync";
      const threadObservers = /* @__PURE__ */ new Map();
      const observeThread = (threadId, threadMap) => {
        const threadCleanups = [];
        const threadObserver = (events) => {
          const changedKeys = Array.from(events.keysChanged);
          const isContentChange = changedKeys.some(
            (key) => key === "content" || key === "contentJson" || key === "resolved" || key === "resolvedBy" || key === "resolvedAt"
          );
          if (isContentChange) {
            const isRemote = isRemoteOrigin(events.transaction.origin);
            callback({ type: "thread-update", threadId, isRemote });
          }
        };
        threadMap.observe(threadObserver);
        threadCleanups.push(() => threadMap.unobserve(threadObserver));
        const repliesArray = threadMap.get("replies");
        if (repliesArray) {
          const repliesObserver = (events) => {
            const isRemote = isRemoteOrigin(events.transaction.origin);
            for (const delta of events.changes.delta) {
              if ("delete" in delta && delta.delete) {
                callback({ type: "reply-delete", threadId, isRemote });
              }
              if ("insert" in delta && Array.isArray(delta.insert)) {
                for (const item of delta.insert) {
                  const replyMap = item;
                  const replyId = replyMap.get("id");
                  callback({ type: "reply-add", threadId, replyId, isRemote });
                }
              }
            }
          };
          repliesArray.observe(repliesObserver);
          threadCleanups.push(() => repliesArray.unobserve(repliesObserver));
        }
        const reactionsArray = threadMap.get("reactions");
        if (reactionsArray) {
          const reactionsObserver = (events) => {
            const isRemote = isRemoteOrigin(events.transaction.origin);
            for (const delta of events.changes.delta) {
              if ("delete" in delta && delta.delete) {
                callback({ type: "reaction-delete", threadId, isRemote });
              }
              if ("insert" in delta && Array.isArray(delta.insert)) {
                for (const item of delta.insert) {
                  const reactionMap = item;
                  const reactionId = reactionMap.get("id");
                  callback({ type: "reaction-add", threadId, reactionId, isRemote });
                }
              }
            }
          };
          reactionsArray.observe(reactionsObserver);
          threadCleanups.push(() => reactionsArray.unobserve(reactionsObserver));
        }
        threadObservers.set(threadId, threadCleanups);
      };
      const commentsObserver = (events) => {
        const isRemote = isRemoteOrigin(events.transaction.origin);
        events.changes.keys.forEach((change, key) => {
          if (change.action === "add") {
            callback({ type: "thread-add", threadId: key, isRemote });
            const threadMap = this.comments.get(key);
            if (threadMap) {
              observeThread(key, threadMap);
            }
          } else if (change.action === "delete") {
            callback({ type: "thread-delete", threadId: key, isRemote });
            const threadCleanups = threadObservers.get(key);
            if (threadCleanups) {
              threadCleanups.forEach((cleanup) => cleanup());
              threadObservers.delete(key);
            }
          }
        });
      };
      this.comments.observe(commentsObserver);
      cleanupFns.push(() => this.comments.unobserve(commentsObserver));
      this.comments.forEach((threadMap, threadId) => {
        observeThread(threadId, threadMap);
      });
      return () => {
        cleanupFns.forEach((cleanup) => cleanup());
        threadObservers.forEach((cleanups) => {
          cleanups.forEach((cleanup) => cleanup());
        });
        threadObservers.clear();
      };
    }
    // ============================================================================
    // TASK RELATIONSHIPS
    // ============================================================================
    /**
     * Get the relationships Y.Map (lazily initialized).
     * Structure: Map with 'blockers' and 'discoveredFrom' Y.Arrays
     */
    get relationships() {
      return this.doc.getMap("relationships");
    }
    /**
     * Get task relationships (blockers and discoveredFrom).
     * Returns empty arrays if not a task or relationships not initialized.
     */
    getRelationships() {
      const blockersArray = this.relationships.get("blockers");
      const discoveredFromArray = this.relationships.get("discoveredFrom");
      return {
        blockers: blockersArray ? blockersArray.toArray() : [],
        discoveredFrom: discoveredFromArray ? discoveredFromArray.toArray() : []
      };
    }
    /**
     * Add a blocker task ID to this task's blockers list.
     * @param blockerId The task ID that blocks this task
     */
    addBlocker(blockerId) {
      this.doc.transact(() => {
        let blockersArray = this.relationships.get("blockers");
        if (!blockersArray) {
          blockersArray = new YArray();
          this.relationships.set("blockers", blockersArray);
        }
        const blockers = blockersArray.toArray();
        if (!blockers.includes(blockerId)) {
          blockersArray.push([blockerId]);
        }
      }, "user");
    }
    /**
     * Remove a blocker task ID from this task's blockers list.
     * @param blockerId The task ID to remove
     */
    removeBlocker(blockerId) {
      const blockersArray = this.relationships.get("blockers");
      if (!blockersArray) return;
      const blockers = blockersArray.toArray();
      const index = blockers.indexOf(blockerId);
      if (index !== -1) {
        blockersArray.delete(index, 1);
      }
    }
    /**
     * Add a discoveredFrom task ID to this task's discoveredFrom list.
     * @param sourceTaskId The task ID where this task was discovered from
     */
    addDiscoveredFrom(sourceTaskId) {
      this.doc.transact(() => {
        let discoveredFromArray = this.relationships.get("discoveredFrom");
        if (!discoveredFromArray) {
          discoveredFromArray = new YArray();
          this.relationships.set("discoveredFrom", discoveredFromArray);
        }
        const discoveredFrom = discoveredFromArray.toArray();
        if (!discoveredFrom.includes(sourceTaskId)) {
          discoveredFromArray.push([sourceTaskId]);
        }
      }, "user");
    }
    /**
     * Remove a discoveredFrom task ID from this task's discoveredFrom list.
     * @param sourceTaskId The task ID to remove
     */
    removeDiscoveredFrom(sourceTaskId) {
      const discoveredFromArray = this.relationships.get("discoveredFrom");
      if (!discoveredFromArray) return;
      const discoveredFrom = discoveredFromArray.toArray();
      const index = discoveredFrom.indexOf(sourceTaskId);
      if (index !== -1) {
        discoveredFromArray.delete(index, 1);
      }
    }
  };

  // src/crdt/folder-tree-doc.ts
  var FolderTreeDoc = class _FolderTreeDoc {
    constructor(sdId) {
      __publicField(this, "doc");
      __publicField(this, "folders");
      __publicField(this, "_entryCountHighWaterMark", 0);
      this.doc = new Doc({ guid: `folder-tree:${sdId}` });
      this.folders = this.doc.getMap("folders");
      this._observeEntryCount();
    }
    _observeEntryCount() {
      this.folders.observe(() => {
        const current = this.folders.size;
        if (current > this._entryCountHighWaterMark) {
          this._entryCountHighWaterMark = current;
        }
      });
    }
    /**
     * Create a new folder
     * @param folder Folder data
     * @param origin Optional origin for the transaction (e.g., 'load' to prevent persistence)
     */
    createFolder(folder, origin) {
      this.doc.transact(() => {
        const folderMap = new YMap();
        folderMap.set("id", folder.id);
        folderMap.set("name", folder.name);
        folderMap.set("parentId", folder.parentId);
        folderMap.set("sdId", folder.sdId);
        folderMap.set("order", folder.order);
        folderMap.set("deleted", folder.deleted);
        this.folders.set(folder.id, folderMap);
      }, origin);
    }
    /**
     * Update an existing folder
     */
    updateFolder(folderId, updates) {
      const folder = this.folders.get(folderId);
      if (!folder) {
        throw new Error(`Folder ${folderId} not found`);
      }
      this.doc.transact(() => {
        if (updates.name !== void 0) {
          folder.set("name", updates.name);
        }
        if (updates.parentId !== void 0) {
          folder.set("parentId", updates.parentId);
        }
        if (updates.order !== void 0) {
          folder.set("order", updates.order);
        }
        if (updates.deleted !== void 0) {
          folder.set("deleted", updates.deleted);
        }
      }, "user");
    }
    /**
     * Get a folder by ID
     */
    getFolder(folderId) {
      const folderMap = this.folders.get(folderId);
      if (!folderMap) {
        return null;
      }
      return {
        id: folderMap.get("id"),
        name: folderMap.get("name"),
        parentId: folderMap.get("parentId") ?? null,
        sdId: folderMap.get("sdId"),
        order: folderMap.get("order"),
        deleted: folderMap.get("deleted")
      };
    }
    /**
     * Get all folders (including deleted)
     */
    getAllFolders() {
      const result = [];
      this.folders.forEach((folderMap) => {
        result.push({
          id: folderMap.get("id"),
          name: folderMap.get("name"),
          parentId: folderMap.get("parentId") ?? null,
          sdId: folderMap.get("sdId"),
          order: folderMap.get("order"),
          deleted: folderMap.get("deleted")
        });
      });
      return result;
    }
    /**
     * Get all non-deleted folders, sorted by order field (with name as secondary sort)
     */
    getActiveFolders() {
      return this.getAllFolders().filter((f) => !f.deleted).sort((a, b) => {
        if (a.order !== b.order) {
          return a.order - b.order;
        }
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      });
    }
    /**
     * Get root-level folders (parentId === null)
     */
    getRootFolders() {
      return this.getActiveFolders().filter((f) => f.parentId === null);
    }
    /**
     * Get child folders of a parent
     */
    getChildFolders(parentId) {
      return this.getActiveFolders().filter((f) => f.parentId === parentId);
    }
    /**
     * Get all descendant folders (children, grandchildren, etc.)
     * Returns folders in breadth-first order
     */
    getDescendants(folderId) {
      const allFolders = this.getAllFolders();
      const descendants = [];
      const queue = [folderId];
      while (queue.length > 0) {
        const currentId = queue.shift();
        const children = allFolders.filter(
          (f) => f.parentId === currentId && !f.deleted && f.id !== folderId
        );
        for (const child of children) {
          descendants.push(child);
          queue.push(child.id);
        }
      }
      return descendants;
    }
    /**
     * Check if a folder has any deleted ancestor.
     * Returns false for folders whose parent ID is set but the parent doesn't exist in the
     * CRDT (orphaned by a bug) — those are treated as root-level rather than hidden.
     * Returns true only when an ancestor is explicitly soft-deleted.
     */
    hasDeletedAncestor(folderId, folderMap) {
      const map2 = folderMap ?? new Map(this.getAllFolders().map((f) => [f.id, f]));
      const visited = /* @__PURE__ */ new Set();
      let currentId = folderId;
      while (currentId !== null) {
        if (visited.has(currentId)) {
          return true;
        }
        visited.add(currentId);
        const folder = map2.get(currentId);
        if (!folder) {
          return true;
        }
        if (folder.parentId === null) {
          return false;
        }
        const parent = map2.get(folder.parentId);
        if (!parent) {
          return false;
        }
        if (parent.deleted) {
          return true;
        }
        currentId = parent.id;
      }
      return false;
    }
    /**
     * Get all visible folders (non-deleted AND without deleted ancestors)
     * This filters out both directly deleted folders and orphaned children
     */
    getVisibleFolders() {
      const allFolders = this.getAllFolders();
      const folderMap = new Map(allFolders.map((f) => [f.id, f]));
      return allFolders.filter((f) => !f.deleted && !this.hasDeletedAncestor(f.id, folderMap)).sort((a, b) => {
        if (a.order !== b.order) {
          return a.order - b.order;
        }
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      });
    }
    /**
     * Mark folder as deleted (soft delete)
     */
    deleteFolder(folderId) {
      this.updateFolder(folderId, { deleted: true });
    }
    /**
     * Get siblings of a folder (folders with the same parentId, including itself)
     */
    getSiblings(folderId) {
      const folder = this.getFolder(folderId);
      if (!folder) {
        return [];
      }
      return this.getActiveFolders().filter((f) => f.parentId === folder.parentId);
    }
    /**
     * Reorder a folder to a new position among its siblings.
     * This renumbers all siblings to maintain consecutive order values (0, 1, 2, ...).
     *
     * @param folderId The folder to reorder
     * @param newIndex The new position (0-based) among siblings
     */
    reorderFolder(folderId, newIndex) {
      const folder = this.getFolder(folderId);
      if (!folder) {
        throw new Error(`Folder ${folderId} not found`);
      }
      const siblings = this.getSiblings(folderId).sort((a, b) => a.order - b.order);
      if (siblings.length <= 1) {
        this.updateFolder(folderId, { order: 0 });
        return;
      }
      const clampedIndex = Math.max(0, Math.min(newIndex, siblings.length - 1));
      const currentIndex = siblings.findIndex((f) => f.id === folderId);
      if (currentIndex === -1) {
        return;
      }
      const reordered = [...siblings];
      const [removed] = reordered.splice(currentIndex, 1);
      if (removed) {
        reordered.splice(clampedIndex, 0, removed);
      }
      this.doc.transact(() => {
        reordered.forEach((sibling, index) => {
          const folderMap = this.folders.get(sibling.id);
          if (folderMap && folderMap.get("order") !== index) {
            folderMap.set("order", index);
          }
        });
      }, "user");
    }
    /**
     * Get the current state as an update
     */
    encodeStateAsUpdate() {
      return encodeStateAsUpdate(this.doc);
    }
    /**
     * Apply an update from another instance
     * @param update Update bytes
     * @param origin Optional origin (e.g., 'load', 'external') to prevent re-persistence
     */
    applyUpdate(update, origin) {
      const countBefore = this.folders.size;
      applyUpdate(this.doc, update, origin);
      const countAfter = this.folders.size;
      if (countAfter < countBefore) {
        console.error(
          `[CRDT-INTEGRITY] FolderTreeDoc entry count decreased: ${countBefore} \u2192 ${countAfter} (origin: ${String(origin)}). This indicates data loss \u2014 an incomplete state may have been applied.`
        );
      }
    }
    /** Current number of entries in the Y.Map (including soft-deleted) */
    getEntryCount() {
      return this.folders.size;
    }
    /** Highest entry count ever observed for this doc instance */
    getEntryCountHighWaterMark() {
      return this._entryCountHighWaterMark;
    }
    /** Returns true if current entry count is below the high-water mark */
    hasEntryCountViolation() {
      return this.folders.size < this._entryCountHighWaterMark;
    }
    /**
     * Load from existing state
     */
    static fromUpdate(sdId, update) {
      const treeDoc = new _FolderTreeDoc(sdId);
      treeDoc.applyUpdate(update);
      return treeDoc;
    }
    /**
     * Destroy the document and free resources
     */
    destroy() {
      this.doc.destroy();
    }
  };

  // src/types/project-types.ts
  var DEFAULT_TASK_FIELD_VISIBILITY = {
    slug: true,
    typeBadge: true,
    tags: true,
    folderPath: true,
    priority: true,
    modifiedTime: true,
    relationships: true,
    discussion: true,
    assignee: false
  };
  var DEFAULT_STATES = [
    { id: "todo", name: "To Do", color: "#6B7280", isTerminal: false, order: 0 },
    { id: "doing", name: "Doing", color: "#3B82F6", isTerminal: false, order: 1 },
    { id: "done", name: "Done", color: "#22C55E", isTerminal: true, order: 2 }
  ];
  var DEFAULT_TYPES = [
    { id: "feature", name: "Feature", icon: "feature", order: 0 },
    { id: "bug", name: "Bug", icon: "bug", order: 1 },
    { id: "chore", name: "Chore", icon: "chore", order: 2 }
  ];

  // src/crdt/projects-doc.ts
  var ProjectsDoc = class _ProjectsDoc {
    constructor(_sdId, existingDoc) {
      __publicField(this, "doc");
      __publicField(this, "projects");
      __publicField(this, "_entryCountHighWaterMark", 0);
      __publicField(this, "_invariantSnapshot", null);
      this.doc = existingDoc ?? new Doc();
      this.projects = this.doc.getMap("projects");
      this._observeEntryCount();
    }
    _observeEntryCount() {
      this.projects.observe(() => {
        const current = this.projects.size;
        if (current > this._entryCountHighWaterMark) {
          this._entryCountHighWaterMark = current;
        }
      });
    }
    /**
     * Create and initialize a new project document for an SD
     */
    static create(sdId) {
      return new _ProjectsDoc(sdId);
    }
    /**
     * Create a ProjectsDoc from an existing Yjs update
     */
    static fromUpdate(sdId, update) {
      const projectsDoc = new _ProjectsDoc(sdId);
      projectsDoc.applyUpdate(update);
      return projectsDoc;
    }
    /**
     * Check if this document has any projects
     */
    hasProjects() {
      return this.projects.size > 0;
    }
    // ============================================================================
    // PROJECT CRUD
    // ============================================================================
    /**
     * Create a new project
     */
    createProject(input) {
      const projectId = generateBase32Id();
      const now = Date.now();
      const nextOrder = this._getNextOrder();
      this.doc.transact(() => {
        const projectMap = new YMap();
        const metadataMap = new YMap();
        metadataMap.set("id", projectId);
        metadataMap.set("name", input.name);
        metadataMap.set("slugPrefix", input.slugPrefix);
        metadataMap.set("sdId", input.sdId);
        metadataMap.set("description", input.description ?? null);
        metadataMap.set("defaultFolderId", input.defaultFolderId ?? null);
        metadataMap.set("deleted", false);
        metadataMap.set("purged", false);
        metadataMap.set("created", now);
        metadataMap.set("modified", now);
        metadataMap.set("order", nextOrder);
        projectMap.set("metadata", metadataMap);
        const statesArray = new YArray();
        const initialStates = input.states ?? DEFAULT_STATES;
        for (const state of initialStates) {
          const stateMap = new YMap();
          stateMap.set("id", state.id);
          stateMap.set("name", state.name);
          stateMap.set("color", state.color);
          stateMap.set("isTerminal", state.isTerminal);
          stateMap.set("order", state.order);
          statesArray.push([stateMap]);
        }
        projectMap.set("states", statesArray);
        const typesArray = new YArray();
        const initialTypes = input.types ?? DEFAULT_TYPES;
        for (const type of initialTypes) {
          const typeMap = new YMap();
          typeMap.set("id", type.id);
          typeMap.set("name", type.name);
          if (type.icon !== void 0) {
            typeMap.set("icon", type.icon);
          }
          typeMap.set("order", type.order);
          typesArray.push([typeMap]);
        }
        projectMap.set("types", typesArray);
        const boardsArray = new YArray();
        projectMap.set("boards", boardsArray);
        const fieldVisibilityMap = new YMap();
        projectMap.set("fieldVisibility", fieldVisibilityMap);
        this.projects.set(projectId, projectMap);
      }, "user");
      return this.extractProject(projectId);
    }
    /**
     * Create a project from existing data (for migration)
     */
    createProjectFromData(data) {
      this.doc.transact(() => {
        const projectMap = new YMap();
        const metadataMap = new YMap();
        metadataMap.set("id", data.id);
        metadataMap.set("name", data.name);
        metadataMap.set("slugPrefix", data.slugPrefix);
        metadataMap.set("sdId", data.sdId);
        metadataMap.set("description", data.description ?? null);
        metadataMap.set("defaultFolderId", data.defaultFolderId);
        metadataMap.set("deleted", data.deleted);
        metadataMap.set("purged", data.purged);
        metadataMap.set("created", data.created);
        metadataMap.set("modified", data.modified);
        metadataMap.set("order", data.order ?? 0);
        projectMap.set("metadata", metadataMap);
        const statesArray = new YArray();
        for (const state of data.states) {
          const stateMap = new YMap();
          stateMap.set("id", state.id);
          stateMap.set("name", state.name);
          stateMap.set("color", state.color);
          stateMap.set("isTerminal", state.isTerminal);
          stateMap.set("order", state.order);
          statesArray.push([stateMap]);
        }
        projectMap.set("states", statesArray);
        const typesArray = new YArray();
        for (const type of data.types) {
          const typeMap = new YMap();
          typeMap.set("id", type.id);
          typeMap.set("name", type.name);
          if (type.icon !== void 0) {
            typeMap.set("icon", type.icon);
          }
          typeMap.set("order", type.order);
          typesArray.push([typeMap]);
        }
        projectMap.set("types", typesArray);
        const boardsArray = new YArray();
        for (const board of data.boards) {
          const boardMap = this.createBoardMap(board);
          boardsArray.push([boardMap]);
        }
        projectMap.set("boards", boardsArray);
        const fieldVisibilityMap = new YMap();
        projectMap.set("fieldVisibility", fieldVisibilityMap);
        this.projects.set(data.id, projectMap);
      }, "user");
    }
    /**
     * Update project metadata
     */
    updateProject(projectId, updates) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const metadataMap = projectMap.get("metadata");
        if (updates.name !== void 0) {
          metadataMap.set("name", updates.name);
        }
        if (updates.description !== void 0) {
          metadataMap.set("description", updates.description);
        }
        if (updates.defaultFolderId !== void 0) {
          metadataMap.set("defaultFolderId", updates.defaultFolderId);
        }
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Delete a project (soft delete)
     */
    deleteProject(projectId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("deleted", true);
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Purge a project — marks it as permanently deleted (irreversible)
     * Sets both purged and deleted to true. Cannot be restored after this.
     */
    purgeProject(projectId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("purged", true);
        metadataMap.set("deleted", true);
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Restore a deleted project
     */
    restoreProject(projectId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      const metadataMap = projectMap.get("metadata");
      if (metadataMap.get("purged") === true) {
        throw new Error("Cannot restore a purged project");
      }
      this.doc.transact(() => {
        metadataMap.set("deleted", false);
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Extract a single project
     */
    extractProject(projectId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        return null;
      }
      const metadataMap = projectMap.get("metadata");
      if (!metadataMap) {
        console.log(`[ProjectsDoc] ERROR: No metadata map found for project ${projectId}`);
        return null;
      }
      const now = Date.now();
      const project = {
        id: metadataMap.get("id") ?? "",
        name: metadataMap.get("name") ?? "",
        slugPrefix: metadataMap.get("slugPrefix") ?? "",
        sdId: metadataMap.get("sdId") ?? "",
        description: metadataMap.get("description") ?? null,
        defaultFolderId: metadataMap.get("defaultFolderId") ?? null,
        deleted: metadataMap.get("deleted") ?? false,
        purged: metadataMap.get("purged") ?? false,
        created: metadataMap.get("created") ?? now,
        modified: metadataMap.get("modified") ?? now,
        order: metadataMap.get("order") ?? 0
      };
      return project;
    }
    /**
     * Extract all projects, sorted by order
     */
    extractAllProjects() {
      const projects = [];
      for (const [projectId] of this.projects) {
        const project = this.extractProject(projectId);
        if (project) {
          projects.push(project);
        }
      }
      return projects.sort((a, b) => a.order - b.order);
    }
    /**
     * Get the first non-terminal state for a project (used as default for new tasks)
     */
    getDefaultStateId(projectId) {
      const states = this.extractStates(projectId);
      const defaultState = states.find((s) => !s.isTerminal);
      return defaultState?.id ?? states[0]?.id ?? null;
    }
    /**
     * Reorder projects by setting order values based on the provided ID array
     */
    reorderProjects(projectIds) {
      this.doc.transact(() => {
        for (let i = 0; i < projectIds.length; i++) {
          const projectId = projectIds[i];
          if (!projectId) continue;
          const projectMap = this.projects.get(projectId);
          if (!projectMap) continue;
          const metadataMap = projectMap.get("metadata");
          metadataMap.set("order", i);
          metadataMap.set("modified", Date.now());
        }
      }, "user");
    }
    /**
     * Get the next order value for a new project (max existing + 1)
     */
    _getNextOrder() {
      let maxOrder = -1;
      for (const [, projectMap] of this.projects) {
        const metadataMap = projectMap.get("metadata");
        const order = metadataMap?.get("order") ?? 0;
        if (order > maxOrder) {
          maxOrder = order;
        }
      }
      return maxOrder + 1;
    }
    // ============================================================================
    // STATE CRUD
    // ============================================================================
    /**
     * Add a new state to a project
     */
    addState(projectId, state) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const statesArray = projectMap.get("states");
        const stateMap = new YMap();
        stateMap.set("id", state.id);
        stateMap.set("name", state.name);
        stateMap.set("color", state.color);
        stateMap.set("isTerminal", state.isTerminal);
        stateMap.set("order", state.order);
        statesArray.push([stateMap]);
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Update an existing state
     */
    updateState(projectId, stateId, updates) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const statesArray = projectMap.get("states");
        for (let i = 0; i < statesArray.length; i++) {
          const stateMap = statesArray.get(i);
          if (stateMap.get("id") === stateId) {
            if (updates.name !== void 0) {
              stateMap.set("name", updates.name);
            }
            if (updates.color !== void 0) {
              stateMap.set("color", updates.color);
            }
            if (updates.isTerminal !== void 0) {
              stateMap.set("isTerminal", updates.isTerminal);
            }
            if (updates.order !== void 0) {
              stateMap.set("order", updates.order);
            }
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Remove a state from a project
     */
    removeState(projectId, stateId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const statesArray = projectMap.get("states");
        for (let i = 0; i < statesArray.length; i++) {
          const stateMap = statesArray.get(i);
          if (stateMap.get("id") === stateId) {
            statesArray.delete(i, 1);
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Reorder states in a project
     */
    reorderStates(projectId, stateIds) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const statesArray = projectMap.get("states");
        for (let i = 0; i < statesArray.length; i++) {
          const stateMap = statesArray.get(i);
          const stateId = stateMap.get("id");
          const newOrder = stateIds.indexOf(stateId);
          if (newOrder !== -1) {
            stateMap.set("order", newOrder);
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Extract all states for a project
     */
    extractStates(projectId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        return [];
      }
      const statesArray = projectMap.get("states");
      const states = [];
      for (let i = 0; i < statesArray.length; i++) {
        const stateMap = statesArray.get(i);
        states.push(this.mapToState(stateMap));
      }
      return states.sort((a, b) => a.order - b.order);
    }
    // ============================================================================
    // TYPE CRUD
    // ============================================================================
    /**
     * Add a new type to a project
     */
    addType(projectId, type) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const typesArray = projectMap.get("types");
        const typeMap = new YMap();
        typeMap.set("id", type.id);
        typeMap.set("name", type.name);
        if (type.icon !== void 0) {
          typeMap.set("icon", type.icon);
        }
        typeMap.set("order", type.order);
        typesArray.push([typeMap]);
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Update an existing type
     */
    updateType(projectId, typeId, updates) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const typesArray = projectMap.get("types");
        for (let i = 0; i < typesArray.length; i++) {
          const typeMap = typesArray.get(i);
          if (typeMap.get("id") === typeId) {
            if (updates.name !== void 0) {
              typeMap.set("name", updates.name);
            }
            if (updates.icon !== void 0) {
              typeMap.set("icon", updates.icon);
            }
            if (updates.order !== void 0) {
              typeMap.set("order", updates.order);
            }
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Remove a type from a project
     */
    removeType(projectId, typeId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const typesArray = projectMap.get("types");
        for (let i = 0; i < typesArray.length; i++) {
          const typeMap = typesArray.get(i);
          if (typeMap.get("id") === typeId) {
            typesArray.delete(i, 1);
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Reorder types in a project
     */
    reorderTypes(projectId, typeIds) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const typesArray = projectMap.get("types");
        for (let i = 0; i < typesArray.length; i++) {
          const typeMap = typesArray.get(i);
          const typeId = typeMap.get("id");
          const newOrder = typeIds.indexOf(typeId);
          if (newOrder !== -1) {
            typeMap.set("order", newOrder);
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Extract all types for a project
     */
    extractTypes(projectId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        return [];
      }
      const typesArray = projectMap.get("types");
      const types = [];
      for (let i = 0; i < typesArray.length; i++) {
        const typeMap = typesArray.get(i);
        types.push(this.mapToType(typeMap));
      }
      return types.sort((a, b) => a.order - b.order);
    }
    // ============================================================================
    // BOARD CRUD
    // ============================================================================
    /**
     * Add a new Kanban board to a project
     */
    addBoard(projectId, board) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const boardsArray = projectMap.get("boards");
        const boardMap = this.createBoardMap(board);
        boardsArray.push([boardMap]);
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Update a Kanban board
     */
    updateBoard(projectId, boardId, updates) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const boardsArray = projectMap.get("boards");
        for (let i = 0; i < boardsArray.length; i++) {
          const boardMap = boardsArray.get(i);
          if (boardMap.get("id") === boardId) {
            if (updates.name !== void 0) {
              boardMap.set("name", updates.name);
            }
            if (updates.boardType !== void 0) {
              boardMap.set("boardType", updates.boardType);
            }
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Remove a Kanban board from a project
     */
    removeBoard(projectId, boardId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const boardsArray = projectMap.get("boards");
        for (let i = 0; i < boardsArray.length; i++) {
          const boardMap = boardsArray.get(i);
          if (boardMap.get("id") === boardId) {
            boardsArray.delete(i, 1);
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Extract all boards for a project
     */
    extractBoards(projectId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        return [];
      }
      const boardsArray = projectMap.get("boards");
      const boards = [];
      for (let i = 0; i < boardsArray.length; i++) {
        const boardMap = boardsArray.get(i);
        boards.push(this.mapToBoard(boardMap));
      }
      return boards;
    }
    // ============================================================================
    // COLUMN CRUD
    // ============================================================================
    /**
     * Add a column to a board
     */
    addColumn(projectId, boardId, column) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const boardsArray = projectMap.get("boards");
        for (let i = 0; i < boardsArray.length; i++) {
          const boardMap = boardsArray.get(i);
          if (boardMap.get("id") === boardId) {
            const columnsArray = boardMap.get("columns");
            const columnMap = new YMap();
            columnMap.set("id", column.id);
            columnMap.set("name", column.name);
            if (column.stateId !== void 0) {
              columnMap.set("stateId", column.stateId);
            }
            if (column.filter !== void 0) {
              columnMap.set("filter", column.filter);
            }
            if (column.color !== void 0) {
              columnMap.set("color", column.color);
            }
            if (column.sort !== void 0) {
              columnMap.set("sort", column.sort);
            }
            columnMap.set("order", column.order);
            columnsArray.push([columnMap]);
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Update a column in a board
     */
    updateColumn(projectId, boardId, columnId, updates) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const boardsArray = projectMap.get("boards");
        for (let i = 0; i < boardsArray.length; i++) {
          const boardMap = boardsArray.get(i);
          if (boardMap.get("id") === boardId) {
            const columnsArray = boardMap.get("columns");
            for (let j = 0; j < columnsArray.length; j++) {
              const columnMap = columnsArray.get(j);
              if (columnMap.get("id") === columnId) {
                if (updates.name !== void 0) {
                  columnMap.set("name", updates.name);
                }
                if (updates.stateId !== void 0) {
                  columnMap.set("stateId", updates.stateId);
                }
                if (updates.filter !== void 0) {
                  columnMap.set("filter", updates.filter);
                }
                if (updates.color !== void 0) {
                  columnMap.set("color", updates.color);
                }
                if (updates.sort !== void 0) {
                  if (updates.sort === "") {
                    columnMap.delete("sort");
                  } else {
                    columnMap.set("sort", updates.sort);
                  }
                }
                if (updates.order !== void 0) {
                  columnMap.set("order", updates.order);
                }
                break;
              }
            }
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Remove a column from a board
     */
    removeColumn(projectId, boardId, columnId) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const boardsArray = projectMap.get("boards");
        for (let i = 0; i < boardsArray.length; i++) {
          const boardMap = boardsArray.get(i);
          if (boardMap.get("id") === boardId) {
            const columnsArray = boardMap.get("columns");
            for (let j = 0; j < columnsArray.length; j++) {
              const columnMap = columnsArray.get(j);
              if (columnMap.get("id") === columnId) {
                columnsArray.delete(j, 1);
                break;
              }
            }
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    /**
     * Reorder columns in a board
     */
    reorderColumns(projectId, boardId, columnIds) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        const boardsArray = projectMap.get("boards");
        for (let i = 0; i < boardsArray.length; i++) {
          const boardMap = boardsArray.get(i);
          if (boardMap.get("id") === boardId) {
            const columnsArray = boardMap.get("columns");
            for (let j = 0; j < columnsArray.length; j++) {
              const columnMap = columnsArray.get(j);
              const columnId = columnMap.get("id");
              const newOrder = columnIds.indexOf(columnId);
              if (newOrder !== -1) {
                columnMap.set("order", newOrder);
              }
            }
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    // ============================================================================
    // FIELD VISIBILITY
    // ============================================================================
    /**
     * Extract the field visibility config for a project.
     * Returns defaults for any field not explicitly set, and full defaults
     * if the project does not exist or has no fieldVisibility map.
     */
    extractFieldVisibility(projectId) {
      const projectMap = this.projects.get(projectId);
      const defaults = { ...DEFAULT_TASK_FIELD_VISIBILITY };
      if (!projectMap) {
        return defaults;
      }
      const fvMap = projectMap.get("fieldVisibility");
      if (!fvMap) {
        return defaults;
      }
      const result = { ...defaults };
      for (const key of Object.keys(defaults)) {
        const stored = fvMap.get(key);
        if (stored !== void 0) {
          result[key] = stored;
        }
      }
      return result;
    }
    /**
     * Set a single field's visibility for a project.
     * Throws if the project does not exist.
     */
    setFieldVisibility(projectId, field, visible) {
      const projectMap = this.projects.get(projectId);
      if (!projectMap) {
        throw new Error(`Project not found: ${projectId}`);
      }
      this.doc.transact(() => {
        let fvMap = projectMap.get("fieldVisibility");
        if (!fvMap) {
          fvMap = new YMap();
          projectMap.set("fieldVisibility", fvMap);
        }
        fvMap.set(field, visible);
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    }
    // ============================================================================
    // SERIALIZATION
    // ============================================================================
    /**
     * Get the current state as an update
     */
    encodeStateAsUpdate() {
      return encodeStateAsUpdate(this.doc);
    }
    /**
     * Apply an update from another instance
     */
    applyUpdate(update, origin = "remote") {
      const countBefore = this.projects.size;
      applyUpdate(this.doc, update, origin);
      const countAfter = this.projects.size;
      if (countAfter < countBefore) {
        console.error(
          `[CRDT-INTEGRITY] ProjectsDoc entry count decreased: ${countBefore} \u2192 ${countAfter} (origin: ${String(origin)}). This indicates data loss \u2014 an incomplete state may have been applied.`
        );
      }
    }
    /** Current number of entries in the Y.Map (including purged) */
    getEntryCount() {
      return this.projects.size;
    }
    /** Highest entry count ever observed for this doc instance */
    getEntryCountHighWaterMark() {
      return this._entryCountHighWaterMark;
    }
    /** Returns true if current entry count is below the high-water mark */
    hasEntryCountViolation() {
      return this.projects.size < this._entryCountHighWaterMark;
    }
    // ============================================================================
    // INVARIANT ASSERTIONS
    // ============================================================================
    /**
     * Capture a snapshot of current project state for later invariant checking.
     * Call this BEFORE applying updates (e.g., before reload).
     * On initial load, call AFTER applying to establish baseline.
     */
    captureInvariantSnapshot() {
      const projectIds = /* @__PURE__ */ new Set();
      const modifiedTimestamps = /* @__PURE__ */ new Map();
      for (const [projectId] of this.projects) {
        projectIds.add(projectId);
        const projectMap = this.projects.get(projectId);
        if (projectMap) {
          const metadataMap = projectMap.get("metadata");
          if (metadataMap) {
            const modified = metadataMap.get("modified");
            if (modified !== void 0) {
              modifiedTimestamps.set(projectId, modified);
            }
          }
        }
      }
      this._invariantSnapshot = {
        projectIds,
        modifiedTimestamps,
        count: this.projects.size
      };
    }
    /**
     * Check current state against previously captured snapshot for invariant violations.
     * Returns empty array if no snapshot exists (first load) or no violations found.
     */
    checkInvariantViolations() {
      if (!this._invariantSnapshot) {
        return [];
      }
      const violations = [];
      const snapshot = this._invariantSnapshot;
      const currentCount = this.projects.size;
      if (currentCount < snapshot.count) {
        violations.push({
          type: "count-decreased",
          details: `Project count decreased from ${snapshot.count} to ${currentCount}. Projects can be soft-deleted but never removed from the Y.Map.`
        });
      }
      for (const previousId of snapshot.projectIds) {
        if (!this.projects.has(previousId)) {
          violations.push({
            type: "id-missing",
            details: `Project ID ${previousId} was present in previous load but is now missing. Projects should never be removed from the Y.Map.`
          });
        }
      }
      for (const [projectId, previousModified] of snapshot.modifiedTimestamps) {
        const projectMap = this.projects.get(projectId);
        if (projectMap) {
          const metadataMap = projectMap.get("metadata");
          if (metadataMap) {
            const currentModified = metadataMap.get("modified");
            if (currentModified !== void 0 && currentModified < previousModified) {
              violations.push({
                type: "modified-regressed",
                details: `Project ${projectId} modified timestamp regressed from ${previousModified} to ${currentModified}. Timestamps should be monotonically non-decreasing.`
              });
            }
          }
        }
      }
      return violations;
    }
    /**
     * Destroy the document and free resources
     */
    destroy() {
      this.doc.destroy();
    }
    // ============================================================================
    // PRIVATE HELPERS
    // ============================================================================
    createBoardMap(board) {
      const boardMap = new YMap();
      boardMap.set("id", board.id);
      boardMap.set("name", board.name);
      boardMap.set("boardType", board.boardType);
      const columnsArray = new YArray();
      for (const column of board.columns) {
        const columnMap = new YMap();
        columnMap.set("id", column.id);
        columnMap.set("name", column.name);
        if (column.stateId !== void 0) {
          columnMap.set("stateId", column.stateId);
        }
        if (column.filter !== void 0) {
          columnMap.set("filter", column.filter);
        }
        if (column.color !== void 0) {
          columnMap.set("color", column.color);
        }
        if (column.sort !== void 0) {
          columnMap.set("sort", column.sort);
        }
        columnMap.set("order", column.order);
        columnsArray.push([columnMap]);
      }
      boardMap.set("columns", columnsArray);
      return boardMap;
    }
    mapToState(map2) {
      return {
        id: map2.get("id"),
        name: map2.get("name"),
        color: map2.get("color"),
        isTerminal: map2.get("isTerminal") ?? false,
        order: map2.get("order") ?? 0
      };
    }
    mapToType(map2) {
      const type = {
        id: map2.get("id"),
        name: map2.get("name"),
        order: map2.get("order") ?? 0
      };
      const icon = map2.get("icon");
      if (icon !== void 0) {
        type.icon = icon;
      }
      return type;
    }
    mapToBoard(map2) {
      const columnsArray = map2.get("columns");
      const columns = [];
      if (columnsArray) {
        for (let i = 0; i < columnsArray.length; i++) {
          const columnMap = columnsArray.get(i);
          columns.push(this.mapToColumn(columnMap));
        }
      }
      return {
        id: map2.get("id"),
        name: map2.get("name"),
        boardType: map2.get("boardType"),
        columns: columns.sort((a, b) => a.order - b.order)
      };
    }
    mapToColumn(map2) {
      const column = {
        id: map2.get("id"),
        name: map2.get("name"),
        order: map2.get("order") ?? 0
      };
      const stateId = map2.get("stateId");
      const filter = map2.get("filter");
      const color = map2.get("color");
      const sort = map2.get("sort");
      if (stateId !== void 0) {
        column.stateId = stateId;
      }
      if (filter !== void 0) {
        column.filter = filter;
      }
      if (color !== void 0) {
        column.color = color;
      }
      if (sort !== void 0 && sort !== "") {
        column.sort = sort;
      }
      return column;
    }
  };

  // src/types/smart-folder-types.ts
  var DEFAULT_FILTER_CONFIG = {
    version: 1,
    itemTypes: ["note", "task"],
    folderIds: null,
    includeSubfolders: true,
    tagFilter: null,
    textSearch: null,
    createdAfter: null,
    createdBefore: null,
    modifiedAfter: null,
    modifiedBefore: null,
    combineMode: "and"
  };
  var DEFAULT_SORT_CONFIG = {
    field: "modified",
    direction: "desc"
  };

  // src/crdt/smart-folder-doc.ts
  var SmartFolderDoc = class _SmartFolderDoc {
    constructor(_sdId, existingDoc) {
      __publicField(this, "doc");
      __publicField(this, "smartFolders");
      __publicField(this, "_entryCountHighWaterMark", 0);
      this.doc = existingDoc ?? new Doc();
      this.smartFolders = this.doc.getMap("smartFolders");
      this._observeEntryCount();
    }
    _observeEntryCount() {
      this.smartFolders.observe(() => {
        const current = this.smartFolders.size;
        if (current > this._entryCountHighWaterMark) {
          this._entryCountHighWaterMark = current;
        }
      });
    }
    static create(sdId) {
      return new _SmartFolderDoc(sdId);
    }
    static fromUpdate(sdId, update) {
      const doc2 = new _SmartFolderDoc(sdId);
      doc2.applyUpdate(update);
      return doc2;
    }
    hasFolders() {
      return this.smartFolders.size > 0;
    }
    // ============================================================================
    // SMART FOLDER CRUD
    // ============================================================================
    createFolder(input) {
      const folderId = generateBase32Id();
      const now = Date.now();
      const filter = input.filter ?? DEFAULT_FILTER_CONFIG;
      const sort = input.sort ?? DEFAULT_SORT_CONFIG;
      const nextOrder = this._getNextOrder();
      this.doc.transact(() => {
        const folderMap = new YMap();
        folderMap.set("id", folderId);
        folderMap.set("name", input.name);
        folderMap.set("icon", input.icon);
        folderMap.set("filter", JSON.stringify(filter));
        folderMap.set("sort", JSON.stringify(sort));
        folderMap.set("sdId", input.sdId);
        folderMap.set("created", now);
        folderMap.set("modified", now);
        folderMap.set("deleted", false);
        folderMap.set("order", nextOrder);
        folderMap.set("itemPositions", new YMap());
        this.smartFolders.set(folderId, folderMap);
      }, "user");
      return this.getFolder(folderId);
    }
    updateFolder(folderId, updates) {
      const folderMap = this.smartFolders.get(folderId);
      if (!folderMap) {
        throw new Error(`Smart folder not found: ${folderId}`);
      }
      this.doc.transact(() => {
        if (updates.name !== void 0) {
          folderMap.set("name", updates.name);
        }
        if (updates.icon !== void 0) {
          folderMap.set("icon", updates.icon);
        }
        if (updates.filter !== void 0) {
          folderMap.set("filter", JSON.stringify(updates.filter));
        }
        if (updates.sort !== void 0) {
          folderMap.set("sort", JSON.stringify(updates.sort));
        }
        folderMap.set("modified", Date.now());
      }, "user");
    }
    deleteFolder(folderId) {
      const folderMap = this.smartFolders.get(folderId);
      if (!folderMap) {
        throw new Error(`Smart folder not found: ${folderId}`);
      }
      this.doc.transact(() => {
        folderMap.set("deleted", true);
        folderMap.set("modified", Date.now());
      }, "user");
    }
    getFolder(folderId) {
      const folderMap = this.smartFolders.get(folderId);
      if (!folderMap) {
        return null;
      }
      return this.extractFolder(folderMap);
    }
    getAllFolders() {
      const folders = [];
      for (const [, folderMap] of this.smartFolders) {
        const folder = this.extractFolder(folderMap);
        if (folder) {
          folders.push(folder);
        }
      }
      return folders;
    }
    // ============================================================================
    // ITEM POSITIONS
    // ============================================================================
    updateItemPosition(folderId, itemId, position) {
      const folderMap = this.smartFolders.get(folderId);
      if (!folderMap) {
        throw new Error(`Smart folder not found: ${folderId}`);
      }
      this.doc.transact(() => {
        const positionsMap = folderMap.get("itemPositions");
        positionsMap.set(itemId, position);
      }, "user");
    }
    removeItemPosition(folderId, itemId) {
      const folderMap = this.smartFolders.get(folderId);
      if (!folderMap) {
        throw new Error(`Smart folder not found: ${folderId}`);
      }
      this.doc.transact(() => {
        const positionsMap = folderMap.get("itemPositions");
        positionsMap.delete(itemId);
      }, "user");
    }
    getItemPositions(folderId) {
      const folderMap = this.smartFolders.get(folderId);
      if (!folderMap) {
        throw new Error(`Smart folder not found: ${folderId}`);
      }
      const positionsMap = folderMap.get("itemPositions");
      const result = {};
      for (const [key, value] of positionsMap) {
        result[key] = value;
      }
      return result;
    }
    // ============================================================================
    // CHANGE LISTENER
    // ============================================================================
    onChange(listener) {
      const handler = () => listener();
      this.smartFolders.observeDeep(handler);
      return () => this.smartFolders.unobserveDeep(handler);
    }
    // ============================================================================
    // SERIALIZATION
    // ============================================================================
    encodeStateAsUpdate() {
      return encodeStateAsUpdate(this.doc);
    }
    applyUpdate(update, origin = "remote") {
      const countBefore = this.smartFolders.size;
      applyUpdate(this.doc, update, origin);
      const countAfter = this.smartFolders.size;
      if (countAfter < countBefore) {
        console.error(
          `[CRDT-INTEGRITY] SmartFolderDoc entry count decreased: ${countBefore} \u2192 ${countAfter} (origin: ${String(origin)}). This indicates data loss \u2014 an incomplete state may have been applied.`
        );
      }
    }
    /** Current number of entries in the Y.Map (including soft-deleted) */
    getEntryCount() {
      return this.smartFolders.size;
    }
    /** Highest entry count ever observed for this doc instance */
    getEntryCountHighWaterMark() {
      return this._entryCountHighWaterMark;
    }
    /** Returns true if current entry count is below the high-water mark */
    hasEntryCountViolation() {
      return this.smartFolders.size < this._entryCountHighWaterMark;
    }
    destroy() {
      this.doc.destroy();
    }
    // ============================================================================
    // REORDERING
    // ============================================================================
    reorderSmartFolders(folderIds) {
      this.doc.transact(() => {
        for (let i = 0; i < folderIds.length; i++) {
          const folderId = folderIds[i];
          if (!folderId) continue;
          const folderMap = this.smartFolders.get(folderId);
          if (!folderMap) continue;
          folderMap.set("order", i);
          folderMap.set("modified", Date.now());
        }
      }, "user");
    }
    // ============================================================================
    // PRIVATE HELPERS
    // ============================================================================
    _getNextOrder() {
      let maxOrder = -1;
      for (const [, folderMap] of this.smartFolders) {
        const order = folderMap.get("order") ?? 0;
        if (order > maxOrder) {
          maxOrder = order;
        }
      }
      return maxOrder + 1;
    }
    extractFolder(folderMap) {
      const id2 = folderMap.get("id");
      if (!id2) {
        return null;
      }
      const now = Date.now();
      const filterJson = folderMap.get("filter");
      const sortJson = folderMap.get("sort");
      return {
        id: id2,
        name: folderMap.get("name") ?? "",
        icon: folderMap.get("icon") ?? "folder",
        filter: filterJson ? { ...DEFAULT_FILTER_CONFIG, ...JSON.parse(filterJson) } : DEFAULT_FILTER_CONFIG,
        sort: sortJson ? JSON.parse(sortJson) : DEFAULT_SORT_CONFIG,
        sdId: folderMap.get("sdId") ?? "",
        created: folderMap.get("created") ?? now,
        modified: folderMap.get("modified") ?? now,
        deleted: folderMap.get("deleted") ?? false,
        order: folderMap.get("order") ?? 0
      };
    }
  };

  // src/crdt/gc-config.ts
  var DEFAULT_GC_CONFIG = {
    snapshotRetentionCount: 3,
    minimumHistoryDuration: 24 * 60 * 60 * 1e3,
    // 24 hours
    gcInterval: 30 * 60 * 1e3
    // 30 minutes
  };

  // src/crdt/title-extractor.ts
  function extractTitleFromFragment(fragment) {
    for (let i = 0; i < fragment.length; i++) {
      const node = fragment.get(i);
      if (!node) {
        continue;
      }
      if (node instanceof YXmlElement) {
        const text2 = extractTextFromElement2(node);
        if (text2.trim().length > 0) {
          return text2.trim();
        }
      } else if (node instanceof YXmlText) {
        const text2 = extractPlainTextFromXmlText2(node);
        if (text2.trim().length > 0) {
          return text2.trim();
        }
      }
    }
    return "Untitled";
  }
  function extractPlainTextFromXmlText2(xmlText) {
    const delta = xmlText.toDelta();
    return delta.map((op) => typeof op.insert === "string" ? op.insert : "").join("");
  }
  function extractTextFromElement2(element2) {
    let text2 = "";
    element2.forEach((child) => {
      if (child instanceof YXmlText) {
        text2 += extractPlainTextFromXmlText2(child);
      } else if (child instanceof YXmlElement) {
        text2 += extractTextFromElement2(child);
      }
    });
    return text2;
  }

  // src/storage/binary-format.ts
  var LOG_MAGIC = 1313033287;
  var LOG_VERSION = 1;
  var LOG_HEADER_SIZE = 5;
  var SNAPSHOT_MAGIC = 1313035091;
  var SNAPSHOT_VERSION = 1;
  var SNAPSHOT_HEADER_SIZE = 6;
  var SNAPSHOT_STATUS_INCOMPLETE = 0;
  var SNAPSHOT_STATUS_COMPLETE = 1;
  function encodeVarint(value) {
    if (value < 0) {
      throw new Error("Cannot encode negative numbers as unsigned varint");
    }
    if (value < 128) {
      return new Uint8Array([value]);
    }
    const bytes = [];
    let remaining = value;
    while (remaining >= 128) {
      bytes.push(remaining & 127 | 128);
      remaining = Math.floor(remaining / 128);
    }
    bytes.push(remaining);
    return new Uint8Array(bytes);
  }
  function decodeVarint(buffer, offset) {
    let value = 0;
    let shift = 0;
    let bytesRead = 0;
    for (; ; ) {
      if (offset + bytesRead >= buffer.length) {
        throw new Error("Incomplete varint: buffer ends mid-encoding");
      }
      const byte = buffer[offset + bytesRead];
      bytesRead++;
      value += (byte & 127) * Math.pow(2, shift);
      shift += 7;
      if ((byte & 128) === 0) {
        break;
      }
      if (shift > 56) {
        throw new Error("Varint too large for safe JavaScript integer");
      }
    }
    return { value, bytesRead };
  }
  function writeLogHeader() {
    const header = new Uint8Array(LOG_HEADER_SIZE);
    header[0] = 78;
    header[1] = 67;
    header[2] = 76;
    header[3] = 71;
    header[4] = LOG_VERSION;
    return header;
  }
  function readLogHeader(buffer) {
    if (buffer.length < LOG_HEADER_SIZE) {
      return {
        valid: false,
        version: 0,
        error: "Truncated header: expected at least 5 bytes"
      };
    }
    const magic = buffer[0] << 24 | buffer[1] << 16 | buffer[2] << 8 | buffer[3];
    if (magic !== LOG_MAGIC) {
      return {
        valid: false,
        version: 0,
        error: `Invalid magic number: expected 0x${LOG_MAGIC.toString(16)}, got 0x${magic.toString(16)}`
      };
    }
    const version = buffer[4];
    if (version !== LOG_VERSION) {
      return {
        valid: false,
        version,
        error: `Unsupported version: expected ${LOG_VERSION}, got ${version}`
      };
    }
    return { valid: true, version };
  }
  function writeSnapshotHeader(complete = false) {
    const header = new Uint8Array(SNAPSHOT_HEADER_SIZE);
    header[0] = 78;
    header[1] = 67;
    header[2] = 83;
    header[3] = 83;
    header[4] = SNAPSHOT_VERSION;
    header[5] = complete ? SNAPSHOT_STATUS_COMPLETE : SNAPSHOT_STATUS_INCOMPLETE;
    return header;
  }
  function readSnapshotHeader(buffer) {
    if (buffer.length < SNAPSHOT_HEADER_SIZE) {
      return {
        valid: false,
        version: 0,
        complete: false,
        error: "Truncated header: expected at least 6 bytes"
      };
    }
    const magic = buffer[0] << 24 | buffer[1] << 16 | buffer[2] << 8 | buffer[3];
    if (magic !== SNAPSHOT_MAGIC) {
      return {
        valid: false,
        version: 0,
        complete: false,
        error: `Invalid magic number: expected 0x${SNAPSHOT_MAGIC.toString(16)}, got 0x${magic.toString(16)}`
      };
    }
    const version = buffer[4];
    if (version !== SNAPSHOT_VERSION) {
      return {
        valid: false,
        version,
        complete: false,
        error: `Unsupported version: expected ${SNAPSHOT_VERSION}, got ${version}`
      };
    }
    const status = buffer[5];
    if (status !== SNAPSHOT_STATUS_INCOMPLETE && status !== SNAPSHOT_STATUS_COMPLETE) {
      return {
        valid: false,
        version,
        complete: false,
        error: `Invalid status byte: expected 0x00 or 0x01, got 0x${status.toString(16)}`
      };
    }
    return {
      valid: true,
      version,
      complete: status === SNAPSHOT_STATUS_COMPLETE
    };
  }
  function encodeTimestamp(timestamp) {
    const buffer = new Uint8Array(8);
    const high = Math.floor(timestamp / 4294967296);
    const low = timestamp >>> 0;
    buffer[0] = high >>> 24 & 255;
    buffer[1] = high >>> 16 & 255;
    buffer[2] = high >>> 8 & 255;
    buffer[3] = high & 255;
    buffer[4] = low >>> 24 & 255;
    buffer[5] = low >>> 16 & 255;
    buffer[6] = low >>> 8 & 255;
    buffer[7] = low & 255;
    return buffer;
  }
  function decodeTimestamp(buffer, offset) {
    if (buffer.length < offset + 8) {
      throw new Error("Buffer too short to read timestamp");
    }
    const high = buffer[offset] << 24 | buffer[offset + 1] << 16 | buffer[offset + 2] << 8 | buffer[offset + 3];
    const low = buffer[offset + 4] << 24 | buffer[offset + 5] << 16 | buffer[offset + 6] << 8 | buffer[offset + 7];
    return (high >>> 0) * 4294967296 + (low >>> 0);
  }
  function writeLogRecord(timestamp, sequence, data) {
    const timestampBytes = encodeTimestamp(timestamp);
    const sequenceBytes = encodeVarint(sequence);
    const payloadLength = timestampBytes.length + sequenceBytes.length + data.length;
    const lengthBytes = encodeVarint(payloadLength);
    const record = new Uint8Array(lengthBytes.length + payloadLength);
    let offset = 0;
    record.set(lengthBytes, offset);
    offset += lengthBytes.length;
    record.set(timestampBytes, offset);
    offset += timestampBytes.length;
    record.set(sequenceBytes, offset);
    offset += sequenceBytes.length;
    record.set(data, offset);
    return record;
  }
  function writeTerminationSentinel() {
    return new Uint8Array([0]);
  }
  function readLogRecord(buffer, offset) {
    const lengthResult = decodeVarint(buffer, offset);
    const payloadLength = lengthResult.value;
    let pos = offset + lengthResult.bytesRead;
    if (payloadLength === 0) {
      return {
        timestamp: 0,
        sequence: 0,
        data: new Uint8Array(0),
        bytesRead: lengthResult.bytesRead,
        terminated: true
      };
    }
    if (buffer.length < pos + payloadLength) {
      throw new Error(
        `Truncated record: expected ${payloadLength} bytes, have ${buffer.length - pos}`
      );
    }
    const timestamp = decodeTimestamp(buffer, pos);
    pos += 8;
    const sequenceResult = decodeVarint(buffer, pos);
    const sequence = sequenceResult.value;
    pos += sequenceResult.bytesRead;
    const dataLength = payloadLength - 8 - sequenceResult.bytesRead;
    const data = buffer.slice(pos, pos + dataLength);
    return {
      timestamp,
      sequence,
      data,
      bytesRead: lengthResult.bytesRead + payloadLength,
      terminated: false
    };
  }
  var textEncoder = new TextEncoder();
  var textDecoder = new TextDecoder("utf-8");
  function writeVectorClock(entries) {
    const parts = [];
    parts.push(encodeVarint(entries.length));
    for (const entry of entries) {
      const instanceIdBytes = textEncoder.encode(entry.instanceId);
      parts.push(encodeVarint(instanceIdBytes.length));
      parts.push(instanceIdBytes);
      parts.push(encodeVarint(entry.sequence));
      parts.push(encodeVarint(entry.offset));
      const filenameBytes = textEncoder.encode(entry.filename);
      parts.push(encodeVarint(filenameBytes.length));
      parts.push(filenameBytes);
    }
    const totalSize = parts.reduce((sum, part) => sum + part.length, 0);
    const result = new Uint8Array(totalSize);
    let offset = 0;
    for (const part of parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  }
  function readVectorClock(buffer, offset) {
    let pos = offset;
    const countResult = decodeVarint(buffer, pos);
    const entryCount = countResult.value;
    pos += countResult.bytesRead;
    const entries = [];
    for (let i = 0; i < entryCount; i++) {
      const idLenResult = decodeVarint(buffer, pos);
      pos += idLenResult.bytesRead;
      const instanceId = textDecoder.decode(buffer.slice(pos, pos + idLenResult.value));
      pos += idLenResult.value;
      const seqResult = decodeVarint(buffer, pos);
      pos += seqResult.bytesRead;
      const offsetResult = decodeVarint(buffer, pos);
      pos += offsetResult.bytesRead;
      const filenameLenResult = decodeVarint(buffer, pos);
      pos += filenameLenResult.bytesRead;
      const filename = textDecoder.decode(buffer.slice(pos, pos + filenameLenResult.value));
      pos += filenameLenResult.value;
      entries.push({
        instanceId,
        sequence: seqResult.value,
        offset: offsetResult.value,
        filename
      });
    }
    return {
      entries,
      bytesRead: pos - offset
    };
  }
  function createLogFile(records, terminated = false) {
    const parts = [];
    parts.push(writeLogHeader());
    for (const record of records) {
      parts.push(writeLogRecord(record.timestamp, record.sequence, record.data));
    }
    if (terminated) {
      parts.push(writeTerminationSentinel());
    }
    const totalSize = parts.reduce((sum, part) => sum + part.length, 0);
    const result = new Uint8Array(totalSize);
    let offset = 0;
    for (const part of parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  }
  function parseLogFile(buffer) {
    const header = readLogHeader(buffer);
    if (!header.valid) {
      throw new Error(`Invalid log file header: ${header.error}`);
    }
    const records = [];
    let offset = LOG_HEADER_SIZE;
    let terminated = false;
    while (offset < buffer.length) {
      const record = readLogRecord(buffer, offset);
      if (record.terminated) {
        terminated = true;
        break;
      }
      records.push({
        timestamp: record.timestamp,
        sequence: record.sequence,
        data: record.data
      });
      offset += record.bytesRead;
    }
    return {
      version: header.version,
      records,
      terminated
    };
  }
  function createSnapshotFile(vectorClock, documentState, complete) {
    const parts = [];
    parts.push(writeSnapshotHeader(complete));
    parts.push(writeVectorClock(vectorClock));
    parts.push(documentState);
    const totalSize = parts.reduce((sum, part) => sum + part.length, 0);
    const result = new Uint8Array(totalSize);
    let offset = 0;
    for (const part of parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  }
  function parseSnapshotFile(buffer) {
    const header = readSnapshotHeader(buffer);
    if (!header.valid) {
      throw new Error(`Invalid snapshot header: ${header.error}`);
    }
    const vectorClockResult = readVectorClock(buffer, SNAPSHOT_HEADER_SIZE);
    const documentStateOffset = SNAPSHOT_HEADER_SIZE + vectorClockResult.bytesRead;
    const documentState = buffer.slice(documentStateOffset);
    return {
      version: header.version,
      complete: header.complete,
      vectorClock: vectorClockResult.entries,
      documentState
    };
  }

  // src/ios-bridge/utils.ts
  function base64ToUint8Array(base64) {
    if (!base64) {
      console.log("[ios-bridge] base64ToUint8Array: received empty string");
      return new Uint8Array(0);
    }
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  }
  function uint8ArrayToBase64(bytes) {
    if (!bytes) {
      console.log("[ios-bridge] uint8ArrayToBase64: received null/undefined");
      return "";
    }
    let binaryString = "";
    for (let i = 0; i < bytes.length; i++) {
      binaryString += String.fromCharCode(bytes[i]);
    }
    return btoa(binaryString);
  }
  function decodeVarintAt(buffer, offset) {
    let value = 0;
    let shift = 0;
    let bytesRead = 0;
    for (; ; ) {
      if (offset + bytesRead >= buffer.length) {
        throw new Error("Incomplete varint: buffer ends mid-encoding");
      }
      const byte = buffer[offset + bytesRead];
      bytesRead++;
      value += (byte & 127) * Math.pow(2, shift);
      shift += 7;
      if ((byte & 128) === 0) {
        break;
      }
      if (shift > 56) {
        throw new Error("Varint too large for safe JavaScript integer");
      }
    }
    return { value, bytesRead };
  }

  // src/ios-bridge/file-utils.ts
  function parseLogFilenameHelper(filename) {
    const baseName = filename.endsWith(".zst") ? filename.slice(0, -4) : filename;
    const dotMatch = baseName.match(/^(.+)\.([^.]+)\.(\d+)\.crdtlog$/);
    if (dotMatch && dotMatch[1] && dotMatch[2] && dotMatch[3]) {
      return {
        profileId: dotMatch[1],
        instanceId: dotMatch[2],
        timestamp: parseInt(dotMatch[3], 10)
      };
    }
    const underscoreMatch = baseName.match(/^(.+)_(\d+)\.crdtlog$/);
    if (underscoreMatch && underscoreMatch[1] && underscoreMatch[2]) {
      const prefix = underscoreMatch[1];
      const timestamp = parseInt(underscoreMatch[2], 10);
      const lastUnderscore = prefix.lastIndexOf("_");
      if (lastUnderscore > 0) {
        return {
          profileId: prefix.substring(0, lastUnderscore),
          instanceId: prefix.substring(lastUnderscore + 1),
          timestamp
        };
      }
      return {
        profileId: null,
        instanceId: prefix,
        timestamp
      };
    }
    return null;
  }

  // src/storage/polling-group.ts
  var DEFAULT_POLLING_GROUP_SETTINGS = {
    pollRatePerMinute: 120,
    hitRateMultiplier: 0.25,
    maxBurstPerSecond: 10,
    normalPriorityReserve: 0.2,
    recentEditWindowMs: 5 * 60 * 1e3,
    // 5 minutes
    fullRepollIntervalMs: 30 * 60 * 1e3,
    // 30 minutes
    fastPathMaxDelayMs: 60 * 1e3
    // 60 seconds
  };
  function mergePollingSettings(base, override) {
    return {
      ...DEFAULT_POLLING_GROUP_SETTINGS,
      ...base,
      ...override
    };
  }
  function entryKey(itemId, itemType, sdId) {
    return `${sdId}:${itemType}:${itemId}`;
  }
  function priorityForReason(reason) {
    switch (reason) {
      case "open-item":
      case "items-list":
      case "recent-edit":
        return "high";
      case "fast-path-handoff":
      case "full-repoll":
      case "startup-verification":
        return "normal";
    }
  }
  var PollingGroup = class {
    // entry keys
    constructor(settings) {
      __publicField(this, "entries", /* @__PURE__ */ new Map());
      __publicField(this, "settings");
      // Track open items per SD and type (union of all windows)
      // Structure: sdId -> itemType -> Set<itemId>
      __publicField(this, "openItems", /* @__PURE__ */ new Map());
      __publicField(this, "itemsInLists", /* @__PURE__ */ new Map());
      // Track open items per window for multi-window support
      // Structure: windowId -> sdId -> itemType -> Set<itemId>
      __publicField(this, "openItemsPerWindow", /* @__PURE__ */ new Map());
      __publicField(this, "itemsInListsPerWindow", /* @__PURE__ */ new Map());
      // Rate limiting state
      __publicField(this, "recentPolls", []);
      __publicField(this, "RATE_WINDOW_MS", 6e4);
      // 1 minute window for rate calculation
      // FIFO queue for ordering within priority levels
      __publicField(this, "highPriorityQueue", []);
      // entry keys
      __publicField(this, "normalPriorityQueue", []);
      this.settings = settings;
    }
    /**
     * Update settings (e.g., when user changes preferences)
     */
    updateSettings(settings) {
      this.settings = { ...this.settings, ...settings };
    }
    /**
     * Get current settings
     */
    getSettings() {
      return this.settings;
    }
    /**
     * Add an item to the polling group
     */
    add(input) {
      const key = entryKey(input.itemId, input.itemType, input.sdId);
      const existing = this.entries.get(key);
      if (existing) {
        for (const [instanceId, seq] of input.expectedSequences) {
          const existingSeq = existing.expectedSequences.get(instanceId) ?? 0;
          if (seq > existingSeq) {
            existing.expectedSequences.set(instanceId, seq);
          }
        }
        if (priorityForReason(input.reason) === "high" && existing.priority === "normal") {
          existing.reason = input.reason;
          existing.priority = "high";
          this.normalPriorityQueue = this.normalPriorityQueue.filter((k) => k !== key);
          if (!this.highPriorityQueue.includes(key)) {
            this.highPriorityQueue.push(key);
          }
        }
        return;
      }
      const now = Date.now();
      const priority = this.calculatePriority(input.itemId, input.itemType, input.sdId, input.reason);
      const entry = {
        itemId: input.itemId,
        itemType: input.itemType,
        sdId: input.sdId,
        expectedSequences: new Map(input.expectedSequences),
        caughtUpSequences: /* @__PURE__ */ new Set(),
        addedAt: now,
        lastPolledAt: 0,
        reason: input.reason,
        priority,
        hasBeenPolled: false
      };
      this.entries.set(key, entry);
      if (priority === "high") {
        this.highPriorityQueue.push(key);
      } else {
        this.normalPriorityQueue.push(key);
      }
    }
    /**
     * Remove an item from the polling group
     */
    remove(itemId, itemType, sdId) {
      const key = entryKey(itemId, itemType, sdId);
      this.entries.delete(key);
      this.highPriorityQueue = this.highPriorityQueue.filter((k) => k !== key);
      this.normalPriorityQueue = this.normalPriorityQueue.filter((k) => k !== key);
    }
    /**
     * Remove all entries belonging to a specific SD.
     * Called when an SD is deleted to stop polling its items.
     */
    removeBySd(sdId) {
      const prefix = `${sdId}:`;
      for (const key of this.entries.keys()) {
        if (key.startsWith(prefix)) {
          this.entries.delete(key);
        }
      }
      this.highPriorityQueue = this.highPriorityQueue.filter((k) => !k.startsWith(prefix));
      this.normalPriorityQueue = this.normalPriorityQueue.filter((k) => !k.startsWith(prefix));
      this.openItems.delete(sdId);
      this.itemsInLists.delete(sdId);
      for (const windowMap of this.openItemsPerWindow.values()) {
        windowMap.delete(sdId);
      }
      for (const windowMap of this.itemsInListsPerWindow.values()) {
        windowMap.delete(sdId);
      }
    }
    /**
     * Get an entry by itemId, itemType, and sdId
     */
    getEntry(itemId, itemType, sdId) {
      return this.entries.get(entryKey(itemId, itemType, sdId));
    }
    /**
     * Calculate priority based on reason and current state
     */
    calculatePriority(itemId, itemType, sdId, reason) {
      const openItemsForSd = this.openItems.get(sdId)?.get(itemType);
      if (openItemsForSd?.has(itemId)) {
        return "high";
      }
      const itemsInListsForSd = this.itemsInLists.get(sdId)?.get(itemType);
      if (itemsInListsForSd?.has(itemId)) {
        return "high";
      }
      return priorityForReason(reason);
    }
    /**
     * Get the next batch of notes to poll, respecting rate limits and priorities
     */
    getNextBatch(maxCount) {
      const availableCapacity = this.calculateAvailableCapacity();
      const batchSize = Math.min(maxCount, availableCapacity);
      if (batchSize <= 0) {
        return [];
      }
      const result = [];
      const highAvailable = this.highPriorityQueue.length;
      const normalAvailable = this.normalPriorityQueue.length;
      let highCapacity;
      if (normalAvailable === 0) {
        highCapacity = batchSize;
      } else if (highAvailable === 0) {
        highCapacity = 0;
      } else {
        const reserveRatio = this.settings.normalPriorityReserve;
        const maxHighCapacity = Math.ceil(batchSize * (1 - reserveRatio));
        if (highAvailable >= maxHighCapacity) {
          highCapacity = maxHighCapacity;
        } else {
          highCapacity = Math.min(highAvailable, batchSize);
        }
      }
      let highCount = 0;
      const highToRemove = [];
      for (let i = 0; i < this.highPriorityQueue.length && highCount < highCapacity; i++) {
        const key = this.highPriorityQueue[i];
        const entry = key ? this.entries.get(key) : void 0;
        if (entry) {
          result.push(entry);
          highCount++;
          highToRemove.push(i);
        }
      }
      for (let i = highToRemove.length - 1; i >= 0; i--) {
        const idx = highToRemove[i];
        if (idx !== void 0) {
          const [removed] = this.highPriorityQueue.splice(idx, 1);
          if (removed) {
            this.highPriorityQueue.push(removed);
          }
        }
      }
      const normalCapacity = batchSize - result.length;
      let normalCount = 0;
      const normalToRemove = [];
      for (let i = 0; i < this.normalPriorityQueue.length && normalCount < normalCapacity; i++) {
        const key = this.normalPriorityQueue[i];
        const entry = key ? this.entries.get(key) : void 0;
        if (entry) {
          result.push(entry);
          normalCount++;
          normalToRemove.push(i);
        }
      }
      for (let i = normalToRemove.length - 1; i >= 0; i--) {
        const idx = normalToRemove[i];
        if (idx !== void 0) {
          const [removed] = this.normalPriorityQueue.splice(idx, 1);
          if (removed) {
            this.normalPriorityQueue.push(removed);
          }
        }
      }
      return result;
    }
    /**
     * Calculate available polling capacity based on rate limit and recent hits
     */
    calculateAvailableCapacity() {
      const now = Date.now();
      this.recentPolls = this.recentPolls.filter((p) => now - p.timestamp < this.RATE_WINDOW_MS);
      let effectivePolls = 0;
      for (const poll of this.recentPolls) {
        if (poll.wasHit) {
          effectivePolls += this.settings.hitRateMultiplier;
        } else {
          effectivePolls += 1;
        }
      }
      const remaining = this.settings.pollRatePerMinute - effectivePolls;
      return Math.min(Math.max(0, Math.floor(remaining)), this.settings.maxBurstPerSecond);
    }
    /**
     * Mark an item as polled
     */
    markPolled(itemId, itemType, sdId, wasHit) {
      const key = entryKey(itemId, itemType, sdId);
      const entry = this.entries.get(key);
      if (entry) {
        entry.lastPolledAt = Date.now();
        entry.hasBeenPolled = true;
      }
      this.recentPolls.push({
        timestamp: Date.now(),
        wasHit
      });
    }
    /**
     * Update the actual sequence we received for an instance.
     * If the actual sequence >= expected, marks the instance as caught up.
     *
     * @param itemId Item ID
     * @param itemType Item type
     * @param sdId Storage directory ID
     * @param instanceId Source instance ID
     * @param actualSequence The sequence we actually received from CRDT log
     */
    updateSequence(itemId, itemType, sdId, instanceId, actualSequence) {
      const entry = this.entries.get(entryKey(itemId, itemType, sdId));
      if (entry) {
        const expectedSeq = entry.expectedSequences.get(instanceId);
        if (expectedSeq !== void 0 && actualSequence >= expectedSeq) {
          if (!entry.caughtUpSequences) {
            entry.caughtUpSequences = /* @__PURE__ */ new Set();
          }
          entry.caughtUpSequences.add(instanceId);
        }
      }
    }
    /**
     * Add or update expected sequence for an instance
     */
    addExpectedSequence(itemId, itemType, sdId, instanceId, sequence) {
      const entry = this.entries.get(entryKey(itemId, itemType, sdId));
      if (entry) {
        const existing = entry.expectedSequences.get(instanceId) ?? 0;
        if (sequence > existing) {
          entry.expectedSequences.set(instanceId, sequence);
        }
      }
    }
    /**
     * Mark a sequence as caught up (CRDT log has expected sequence)
     */
    markSequenceCaughtUp(itemId, itemType, sdId, instanceId) {
      const entry = this.entries.get(entryKey(itemId, itemType, sdId));
      if (entry) {
        if (!entry.caughtUpSequences) {
          entry.caughtUpSequences = /* @__PURE__ */ new Set();
        }
        entry.caughtUpSequences.add(instanceId);
      }
    }
    /**
     * Check if an item should exit the polling group based on its reason
     */
    checkExitCriteria(itemId, itemType, sdId) {
      const entry = this.entries.get(entryKey(itemId, itemType, sdId));
      if (!entry) {
        return true;
      }
      switch (entry.reason) {
        case "fast-path-handoff": {
          if (entry.expectedSequences.size === 0) {
            return true;
          }
          for (const instanceId of entry.expectedSequences.keys()) {
            if (!entry.caughtUpSequences?.has(instanceId)) {
              return false;
            }
          }
          return true;
        }
        case "full-repoll": {
          return entry.hasBeenPolled;
        }
        case "open-item": {
          const openItemsForSd = this.openItems.get(sdId)?.get(itemType);
          return !openItemsForSd?.has(itemId);
        }
        case "items-list": {
          const itemsInListsForSd = this.itemsInLists.get(sdId)?.get(itemType);
          return !itemsInListsForSd?.has(itemId);
        }
        case "recent-edit": {
          const elapsed = Date.now() - entry.addedAt;
          return elapsed > this.settings.recentEditWindowMs;
        }
        case "startup-verification": {
          if (entry.expectedSequences.size === 0) {
            return true;
          }
          for (const instanceId of entry.expectedSequences.keys()) {
            if (!entry.caughtUpSequences?.has(instanceId)) {
              return false;
            }
          }
          return true;
        }
      }
    }
    /**
     * Set open items for an SD and item type (union of all windows)
     */
    setOpenItems(sdId, itemType, itemIds) {
      if (!this.openItems.has(sdId)) {
        this.openItems.set(sdId, /* @__PURE__ */ new Map());
      }
      this.openItems.get(sdId).set(itemType, itemIds);
      this.updatePriorities(sdId, itemType);
    }
    /**
     * Set items in lists for an SD and item type (union of all windows)
     */
    setItemsInLists(sdId, itemType, itemIds) {
      if (!this.itemsInLists.has(sdId)) {
        this.itemsInLists.set(sdId, /* @__PURE__ */ new Map());
      }
      this.itemsInLists.get(sdId).set(itemType, itemIds);
      this.updatePriorities(sdId, itemType);
    }
    /**
     * Set open items for a specific window
     */
    setOpenItemsForWindow(windowId, sdId, itemType, itemIds) {
      if (!this.openItemsPerWindow.has(windowId)) {
        this.openItemsPerWindow.set(windowId, /* @__PURE__ */ new Map());
      }
      const windowMap = this.openItemsPerWindow.get(windowId);
      if (!windowMap.has(sdId)) {
        windowMap.set(sdId, /* @__PURE__ */ new Map());
      }
      windowMap.get(sdId).set(itemType, itemIds);
      this.rebuildOpenItemsUnion(sdId, itemType);
    }
    /**
     * Set items in lists for a specific window
     */
    setItemsInListsForWindow(windowId, sdId, itemType, itemIds) {
      if (!this.itemsInListsPerWindow.has(windowId)) {
        this.itemsInListsPerWindow.set(windowId, /* @__PURE__ */ new Map());
      }
      const windowMap = this.itemsInListsPerWindow.get(windowId);
      if (!windowMap.has(sdId)) {
        windowMap.set(sdId, /* @__PURE__ */ new Map());
      }
      windowMap.get(sdId).set(itemType, itemIds);
      this.rebuildItemsInListsUnion(sdId, itemType);
    }
    /**
     * Remove a window (when it closes)
     */
    removeWindow(windowId) {
      const openItemsForWindow = this.openItemsPerWindow.get(windowId);
      const itemsInListsForWindow = this.itemsInListsPerWindow.get(windowId);
      const affectedCombinations = /* @__PURE__ */ new Map();
      if (openItemsForWindow) {
        for (const [sdId, typeMap] of openItemsForWindow.entries()) {
          if (!affectedCombinations.has(sdId)) {
            affectedCombinations.set(sdId, /* @__PURE__ */ new Set());
          }
          for (const itemType of typeMap.keys()) {
            affectedCombinations.get(sdId).add(itemType);
          }
        }
      }
      if (itemsInListsForWindow) {
        for (const [sdId, typeMap] of itemsInListsForWindow.entries()) {
          if (!affectedCombinations.has(sdId)) {
            affectedCombinations.set(sdId, /* @__PURE__ */ new Set());
          }
          for (const itemType of typeMap.keys()) {
            affectedCombinations.get(sdId).add(itemType);
          }
        }
      }
      this.openItemsPerWindow.delete(windowId);
      this.itemsInListsPerWindow.delete(windowId);
      for (const [sdId, itemTypes] of affectedCombinations.entries()) {
        for (const itemType of itemTypes) {
          this.rebuildOpenItemsUnion(sdId, itemType);
          this.rebuildItemsInListsUnion(sdId, itemType);
        }
      }
    }
    /**
     * Rebuild the open items union for an SD and item type from all windows
     */
    rebuildOpenItemsUnion(sdId, itemType) {
      const union = /* @__PURE__ */ new Set();
      for (const windowItems of this.openItemsPerWindow.values()) {
        const itemsForSd = windowItems.get(sdId)?.get(itemType);
        if (itemsForSd) {
          for (const itemId of itemsForSd) {
            union.add(itemId);
          }
        }
      }
      if (!this.openItems.has(sdId)) {
        this.openItems.set(sdId, /* @__PURE__ */ new Map());
      }
      this.openItems.get(sdId).set(itemType, union);
      this.updatePriorities(sdId, itemType);
    }
    /**
     * Rebuild the items-in-lists union for an SD and item type from all windows
     */
    rebuildItemsInListsUnion(sdId, itemType) {
      const union = /* @__PURE__ */ new Set();
      for (const windowItems of this.itemsInListsPerWindow.values()) {
        const itemsForSd = windowItems.get(sdId)?.get(itemType);
        if (itemsForSd) {
          for (const itemId of itemsForSd) {
            union.add(itemId);
          }
        }
      }
      if (!this.itemsInLists.has(sdId)) {
        this.itemsInLists.set(sdId, /* @__PURE__ */ new Map());
      }
      this.itemsInLists.get(sdId).set(itemType, union);
      this.updatePriorities(sdId, itemType);
    }
    /**
     * Update priorities for entries in an SD and item type based on open items / items-in-lists
     */
    updatePriorities(sdId, itemType) {
      const openItemsForSd = this.openItems.get(sdId)?.get(itemType) ?? /* @__PURE__ */ new Set();
      const itemsInListsForSd = this.itemsInLists.get(sdId)?.get(itemType) ?? /* @__PURE__ */ new Set();
      for (const [key, entry] of this.entries) {
        if (entry.sdId !== sdId || entry.itemType !== itemType) continue;
        const shouldBeHigh = openItemsForSd.has(entry.itemId) || itemsInListsForSd.has(entry.itemId);
        if (shouldBeHigh && entry.priority === "normal") {
          entry.priority = "high";
          this.normalPriorityQueue = this.normalPriorityQueue.filter((k) => k !== key);
          if (!this.highPriorityQueue.includes(key)) {
            this.highPriorityQueue.push(key);
          }
        } else if (!shouldBeHigh && entry.priority === "high") {
          const reasonPriority = priorityForReason(entry.reason);
          if (reasonPriority === "normal") {
            entry.priority = "normal";
            this.highPriorityQueue = this.highPriorityQueue.filter((k) => k !== key);
            if (!this.normalPriorityQueue.includes(key)) {
              this.normalPriorityQueue.push(key);
            }
          }
        }
      }
    }
    /**
     * Get status for UI display (with serializable entries for IPC transport)
     */
    getStatus(nextFullRepollIn = null) {
      const entries = Array.from(this.entries.values());
      const highPriorityCount = entries.filter((e) => e.priority === "high").length;
      const normalPriorityCount = entries.filter((e) => e.priority === "normal").length;
      const now = Date.now();
      const recentPollsInWindow = this.recentPolls.filter(
        (p) => now - p.timestamp < this.RATE_WINDOW_MS
      );
      const recentHits = recentPollsInWindow.filter((p) => p.wasHit).length;
      const recentMisses = recentPollsInWindow.filter((p) => !p.wasHit).length;
      let effectivePolls = 0;
      for (const poll of recentPollsInWindow) {
        effectivePolls += poll.wasHit ? this.settings.hitRateMultiplier : 1;
      }
      const serializedEntries = entries.map((entry) => ({
        itemId: entry.itemId,
        itemType: entry.itemType,
        sdId: entry.sdId,
        expectedSequences: Object.fromEntries(entry.expectedSequences),
        caughtUpSequences: entry.caughtUpSequences ? Array.from(entry.caughtUpSequences) : [],
        addedAt: entry.addedAt,
        lastPolledAt: entry.lastPolledAt,
        reason: entry.reason,
        priority: entry.priority,
        hasBeenPolled: entry.hasBeenPolled
      }));
      return {
        totalEntries: entries.length,
        highPriorityCount,
        normalPriorityCount,
        entries: serializedEntries,
        currentRatePerMinute: effectivePolls,
        recentHits,
        recentMisses,
        nextFullRepollIn
      };
    }
    /**
     * Clear all entries (for testing or reset)
     */
    clear() {
      this.entries.clear();
      this.highPriorityQueue = [];
      this.normalPriorityQueue = [];
      this.recentPolls = [];
      this.openItems.clear();
      this.itemsInLists.clear();
      this.openItemsPerWindow.clear();
      this.itemsInListsPerWindow.clear();
    }
  };

  // src/ios-bridge/state.ts
  var openNotes = /* @__PURE__ */ new Map();
  var openFolderTrees = /* @__PURE__ */ new Map();
  var openProjectsDocs = /* @__PURE__ */ new Map();
  var activityWatermarks = /* @__PURE__ */ new Map();
  var noteRefCounts = /* @__PURE__ */ new Map();
  var noteVectorClocks = /* @__PURE__ */ new Map();
  var folderVectorClocks = /* @__PURE__ */ new Map();
  var projectsVectorClocks = /* @__PURE__ */ new Map();
  var openSmartFolderDocs = /* @__PURE__ */ new Map();
  var smartFolderVectorClocks = /* @__PURE__ */ new Map();
  var pollingGroup = new PollingGroup(
    mergePollingSettings({
      pollRatePerMinute: 40,
      maxBurstPerSecond: 5
    })
  );

  // src/ios-bridge/note-operations.ts
  function initializeNote(noteId, opts) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    noteDoc.initializeNote({
      id: opts.id,
      sdId: opts.sdId,
      isTask: false,
      projectId: null,
      folderId: opts.folderId,
      created: opts.created,
      modified: opts.modified,
      deleted: false,
      pinned: false,
      title: null,
      stateId: null,
      priority: null,
      typeId: null,
      parentTaskId: null,
      boardPositions: null,
      listPosition: null,
      folderListPosition: null,
      assigneeId: null
    });
    const update = encodeStateAsUpdate(noteDoc.doc);
    return { updateBase64: uint8ArrayToBase64(update) };
  }
  function createNote(noteId) {
    if (openNotes.has(noteId)) {
      const count = noteRefCounts.get(noteId) ?? 1;
      noteRefCounts.set(noteId, count + 1);
      return;
    }
    const noteDoc = new NoteDoc(noteId);
    openNotes.set(noteId, noteDoc);
    noteRefCounts.set(noteId, 1);
  }
  function applyUpdate2(noteId, updateBase64) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const updateBytes = base64ToUint8Array(updateBase64);
    applyUpdate(noteDoc.doc, updateBytes);
  }
  function applyLogFile(noteId, logFileBase64) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const fileBytes = base64ToUint8Array(logFileBase64);
    const parsed = parseLogFile(fileBytes);
    let applied = 0;
    for (const record of parsed.records) {
      applyUpdate(noteDoc.doc, record.data);
      applied++;
    }
    return applied;
  }
  function applyLogFileWithTracking(noteId, logFileBase64, filename) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const parsedFilename = parseLogFilenameHelper(filename);
    if (!parsedFilename) {
      const fileBytes2 = base64ToUint8Array(logFileBase64);
      const parsed2 = parseLogFile(fileBytes2);
      for (const record of parsed2.records) {
        applyUpdate(noteDoc.doc, record.data);
      }
      return parsed2.records.length;
    }
    const { instanceId } = parsedFilename;
    let clock = noteVectorClocks.get(noteId);
    if (!clock) {
      clock = {};
      noteVectorClocks.set(noteId, clock);
    }
    const existingEntry = clock[instanceId];
    let startSequence = 0;
    if (existingEntry && existingEntry.file === filename) {
      startSequence = existingEntry.sequence;
    } else if (existingEntry) {
      if (isLogFileCoveredByClock(filename, existingEntry.file)) {
        return 0;
      }
      startSequence = 0;
    }
    const fileBytes = base64ToUint8Array(logFileBase64);
    const parsed = parseLogFile(fileBytes);
    let applied = 0;
    let maxSequence = startSequence;
    const lastOffset = fileBytes.length;
    for (const record of parsed.records) {
      if (record.sequence <= startSequence) {
        continue;
      }
      applyUpdate(noteDoc.doc, record.data);
      applied++;
      if (record.sequence > maxSequence) {
        maxSequence = record.sequence;
      }
    }
    if (maxSequence > startSequence) {
      clock[instanceId] = {
        sequence: maxSequence,
        offset: lastOffset,
        file: filename
      };
    }
    return applied;
  }
  function applyMultipleLogFiles(noteId, logFiles, useTracking) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    let totalApplied = 0;
    for (const logFile of logFiles) {
      try {
        const filename = logFile.path.split("/").pop() || logFile.path;
        if (useTracking) {
          const applied = applyLogFileWithTracking(noteId, logFile.base64, filename);
          totalApplied += applied;
        } else {
          const applied = applyLogFile(noteId, logFile.base64);
          totalApplied += applied;
        }
      } catch (error) {
        console.warn(`[ios-bridge] Error applying log file ${logFile.path}: ${String(error)}`);
      }
    }
    return totalApplied;
  }
  function getNoteStateVector(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) throw new Error(`Note ${noteId} is not open`);
    const sv = encodeStateVector(noteDoc.doc);
    return uint8ArrayToBase64(sv);
  }
  function getMissingNoteUpdates(noteId, remoteStateVectorBase64) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) throw new Error(`Note ${noteId} is not open`);
    const remoteStateVector = remoteStateVectorBase64 ? base64ToUint8Array(remoteStateVectorBase64) : void 0;
    const missing = encodeStateAsUpdate(noteDoc.doc, remoteStateVector);
    return uint8ArrayToBase64(missing);
  }
  function getDocumentState(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const commentsSize = noteDoc.comments.size;
    console.log(
      "[ios-bridge] getDocumentState: note",
      noteId,
      "has",
      commentsSize,
      "comments in Y.Map"
    );
    const stateBytes = encodeStateAsUpdate(noteDoc.doc);
    return uint8ArrayToBase64(stateBytes);
  }
  function extractTitle(stateBase64) {
    const stateBytes = base64ToUint8Array(stateBase64);
    const tempDoc = new Doc();
    applyUpdate(tempDoc, stateBytes);
    const fragment = tempDoc.getXmlFragment("content");
    const title = extractTitleFromFragment(fragment);
    tempDoc.destroy();
    return title;
  }
  function insertParagraph(noteId, text2) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      const paragraph = new YXmlElement("paragraph");
      const textNode = new YXmlText();
      textNode.insert(0, text2);
      paragraph.insert(0, [textNode]);
      noteDoc.content.insert(0, [paragraph]);
    });
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function extractContentAsHTML(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const content = noteDoc.content;
    const convertToHTML = (elem) => {
      if (elem instanceof YXmlText) {
        let text2 = String(elem.toString());
        const attrs2 = elem.getAttributes();
        if (attrs2.bold) text2 = `<strong>${text2}</strong>`;
        if (attrs2.italic) text2 = `<em>${text2}</em>`;
        if (attrs2.underline) text2 = `<u>${text2}</u>`;
        if (attrs2.strike) text2 = `<s>${text2}</s>`;
        if (attrs2.code) text2 = `<code>${text2}</code>`;
        return text2;
      }
      const tagName = elem.nodeName;
      const attrs = elem.getAttributes();
      let html2 = "";
      switch (tagName) {
        case "paragraph":
          html2 = "<p>";
          elem.forEach((child) => {
            if (child instanceof YXmlText || child instanceof YXmlElement) {
              html2 += convertToHTML(child);
            }
          });
          html2 += "</p>";
          break;
        case "heading": {
          const level = attrs.level || 1;
          html2 = `<h${level}>`;
          elem.forEach((child) => {
            if (child instanceof YXmlText || child instanceof YXmlElement) {
              html2 += convertToHTML(child);
            }
          });
          html2 += `</h${level}>`;
          break;
        }
        case "bulletList":
          html2 = "<ul>";
          elem.forEach((child) => {
            if (child instanceof YXmlElement) html2 += convertToHTML(child);
          });
          html2 += "</ul>";
          break;
        case "orderedList":
          html2 = "<ol>";
          elem.forEach((child) => {
            if (child instanceof YXmlElement) html2 += convertToHTML(child);
          });
          html2 += "</ol>";
          break;
        case "listItem":
          html2 = "<li>";
          elem.forEach((child) => {
            if (child instanceof YXmlText || child instanceof YXmlElement) {
              html2 += convertToHTML(child);
            }
          });
          html2 += "</li>";
          break;
        case "taskList":
          html2 = '<div class="task-list">';
          elem.forEach((child) => {
            if (child instanceof YXmlElement) html2 += convertToHTML(child);
          });
          html2 += "</div>";
          break;
        case "taskItem": {
          const checked = attrs.checked;
          let state = "unchecked";
          if (checked === "checked" || checked === "true" || checked === true) {
            state = "checked";
          } else if (checked === "nope") {
            state = "nope";
          }
          const isCompleted = state === "checked" || state === "nope";
          html2 = `<div class="task-item" data-checked="${state}">`;
          html2 += `<span class="task-checkbox task-checkbox-${state}"></span>`;
          html2 += `<span class="${isCompleted ? "task-content completed" : "task-content"}">`;
          elem.forEach((child) => {
            if (child instanceof YXmlText || child instanceof YXmlElement) {
              html2 += convertToHTML(child);
            }
          });
          html2 += "</span></div>";
          break;
        }
        case "blockquote":
          html2 = "<blockquote>";
          elem.forEach((child) => {
            if (child instanceof YXmlText || child instanceof YXmlElement) {
              html2 += convertToHTML(child);
            }
          });
          html2 += "</blockquote>";
          break;
        case "codeBlock": {
          const lang = attrs.language || "";
          html2 = `<pre><code class="language-${lang}">`;
          elem.forEach((child) => {
            if (child instanceof YXmlText) {
              html2 += String(child.toString()).replace(/</g, "&lt;").replace(/>/g, "&gt;");
            }
          });
          html2 += "</code></pre>";
          break;
        }
        case "horizontalRule":
          html2 = "<hr>";
          break;
        case "image": {
          const src = attrs.src || "";
          const alt = attrs.alt || "";
          const title = attrs.title || "";
          html2 = `<img src="${src}" alt="${alt}" title="${title}" class="note-image">`;
          break;
        }
        case "notecoveImage": {
          const imageId = attrs.imageId || "";
          const sdId = attrs.sdId || "";
          const imgAlt = attrs.alt || "";
          const caption = attrs.caption || "";
          const width = attrs.width || "";
          let imgHtml = `<figure class="notecove-image" data-image-id="${imageId}" data-sd-id="${sdId}">`;
          imgHtml += `<img src="notecove://image/${sdId}/${imageId}" alt="${imgAlt}"`;
          if (width) imgHtml += ` style="width: ${width}"`;
          imgHtml += ` class="notecove-image-element">`;
          if (caption) imgHtml += `<figcaption>${caption}</figcaption>`;
          imgHtml += "</figure>";
          html2 = imgHtml;
          break;
        }
        case "table":
          html2 = "<table>";
          elem.forEach((child) => {
            if (child instanceof YXmlElement) html2 += convertToHTML(child);
          });
          html2 += "</table>";
          break;
        case "tableRow":
          html2 = "<tr>";
          elem.forEach((child) => {
            if (child instanceof YXmlElement) html2 += convertToHTML(child);
          });
          html2 += "</tr>";
          break;
        case "tableHeader":
          html2 = "<th>";
          elem.forEach((child) => {
            if (child instanceof YXmlText || child instanceof YXmlElement) {
              html2 += convertToHTML(child);
            }
          });
          html2 += "</th>";
          break;
        case "tableCell":
          html2 = "<td>";
          elem.forEach((child) => {
            if (child instanceof YXmlText || child instanceof YXmlElement) {
              html2 += convertToHTML(child);
            }
          });
          html2 += "</td>";
          break;
        case "hardBreak":
          html2 = "<br>";
          break;
        default:
          html2 = `<div class="${tagName}">`;
          elem.forEach((child) => {
            if (child instanceof YXmlText || child instanceof YXmlElement) {
              html2 += convertToHTML(child);
            }
          });
          html2 += "</div>";
      }
      return html2;
    };
    let html = "";
    content.forEach((item) => {
      if (item instanceof YXmlText || item instanceof YXmlElement) {
        html += convertToHTML(item);
      }
    });
    return html;
  }
  function extractContent(stateBase64) {
    const stateBytes = base64ToUint8Array(stateBase64);
    const tempDoc = new Doc();
    applyUpdate(tempDoc, stateBytes);
    const fragment = tempDoc.getXmlFragment("content");
    const contentText = extractTextFromFragment(fragment);
    tempDoc.destroy();
    return contentText;
  }
  function extractNoteMetadata(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const metadata = noteDoc.metadata;
    const content = noteDoc.content;
    if (!noteDoc.hasMetadata()) {
      const now2 = Date.now();
      return {
        id: noteId,
        title: "Untitled",
        preview: "",
        folderId: null,
        created: now2,
        modified: now2,
        deleted: true,
        pinned: metadata.get("pinned") ?? false
      };
    }
    const isTask = metadata.get("isTask") ?? false;
    if (isTask) {
      console.log(`[ios-bridge] Extracting metadata for task: ${noteId}`);
      console.log(`[ios-bridge] Content fragment length: ${content.length}`);
      console.log(`[ios-bridge] Content structure:`);
      content.forEach((item, index) => {
        if (item instanceof YXmlElement) {
          console.log(`  [${index}] XmlElement nodeName="${item.nodeName}"`);
          let itemText = "";
          item.forEach((child) => {
            if (child instanceof YXmlText) {
              itemText += String(child.toString());
            }
          });
          console.log(
            `      Text content: "${itemText.substring(0, 100)}${itemText.length > 100 ? "..." : ""}"`
          );
        } else if (item instanceof YXmlText) {
          const text2 = String(item.toString());
          console.log(
            `  [${index}] XmlText: "${text2.substring(0, 100)}${text2.length > 100 ? "..." : ""}"`
          );
        }
      });
    }
    const title = extractTitleFromFragment(content);
    const fullText = extractTextFromFragment(content);
    const preview = extractSnippet(fullText, 200, !isTask);
    if (isTask) {
      console.log(`[ios-bridge] Extracted title: "${title}"`);
      console.log(
        `[ios-bridge] Extracted preview: "${preview.substring(0, 100)}${preview.length > 100 ? "..." : ""}"`
      );
    }
    const now = Date.now();
    return {
      id: metadata.get("id") ?? noteId,
      title,
      preview,
      folderId: metadata.get("folderId") ?? null,
      created: metadata.get("created") ?? now,
      modified: metadata.get("modified") ?? now,
      deleted: metadata.get("deleted") ?? false,
      pinned: metadata.get("pinned") ?? false
    };
  }
  function extractHeadings(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    return extractHeadingsFromFragment(noteDoc.content);
  }
  function extractImageReferences(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const content = noteDoc.content;
    const images = [];
    const findImages = (elem) => {
      elem.forEach((child) => {
        if (child instanceof YXmlElement) {
          if (child.nodeName === "notecoveImage") {
            const attrs = child.getAttributes();
            if (attrs.imageId && attrs.sdId) {
              images.push({
                imageId: attrs.imageId,
                sdId: attrs.sdId,
                alt: attrs.alt || ""
              });
            }
          }
          findImages(child);
        }
      });
    };
    findImages(content);
    return images;
  }
  function closeNote(noteId) {
    const count = noteRefCounts.get(noteId) ?? 1;
    if (count > 1) {
      noteRefCounts.set(noteId, count - 1);
      return;
    }
    noteRefCounts.delete(noteId);
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      return;
    }
    noteDoc.doc.destroy();
    openNotes.delete(noteId);
    noteVectorClocks.delete(noteId);
  }
  function isNoteOpen(noteId) {
    return openNotes.has(noteId);
  }
  function getVectorClock(noteId) {
    const clock = noteVectorClocks.get(noteId);
    if (!clock) {
      return "{}";
    }
    return JSON.stringify(clock);
  }
  function moveNoteToFolder(noteId, folderId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.metadata.set("folderId", folderId);
    noteDoc.metadata.set("modified", Date.now());
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function setPinned(noteId, pinned) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.metadata.set("pinned", pinned);
    noteDoc.metadata.set("modified", Date.now());
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function markNoteDeleted(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.metadata.set("deleted", true);
    noteDoc.metadata.set("modified", Date.now());
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function markNoteRestored(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.metadata.set("deleted", false);
    noteDoc.metadata.set("modified", Date.now());
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function loadNoteFromCache(noteId, cachedStateBase64, vectorClockJson) {
    try {
      if (openNotes.has(noteId)) {
        const count = noteRefCounts.get(noteId) ?? 1;
        noteRefCounts.set(noteId, count + 1);
      } else {
        const noteDoc2 = new NoteDoc(noteId);
        openNotes.set(noteId, noteDoc2);
        noteRefCounts.set(noteId, 1);
      }
      const noteDoc = openNotes.get(noteId);
      const stateBytes = base64ToUint8Array(cachedStateBase64);
      applyUpdate(noteDoc.doc, stateBytes);
      console.log(
        "[ios-bridge] loadNoteFromCache: loaded note",
        noteId,
        "with",
        noteDoc.comments.size,
        "comments in cache"
      );
      const vectorClock = JSON.parse(vectorClockJson);
      noteVectorClocks.set(noteId, vectorClock);
      return true;
    } catch (error) {
      console.log(`[ios-bridge] Failed to load note from cache: ${String(error)}`);
      return false;
    }
  }
  function shouldApplyLogFile(vectorClockJson, filename, instanceId) {
    try {
      const vectorClock = JSON.parse(vectorClockJson);
      const existingEntry = vectorClock[instanceId];
      if (!existingEntry) {
        return { shouldApply: true, startSequence: 0 };
      }
      if (existingEntry.file === filename) {
        return { shouldApply: true, startSequence: existingEntry.sequence };
      }
      if (isLogFileCoveredByClock(filename, existingEntry.file)) {
        return { shouldApply: false, startSequence: 0 };
      }
      return { shouldApply: true, startSequence: 0 };
    } catch {
      return { shouldApply: true, startSequence: 0 };
    }
  }

  // src/ios-bridge/folder-operations.ts
  function createFolderTree(sdId) {
    if (openFolderTrees.has(sdId)) {
      return;
    }
    const folderTree = new FolderTreeDoc(sdId);
    openFolderTrees.set(sdId, folderTree);
  }
  function loadFolderTree(sdId, stateBase64) {
    if (openFolderTrees.has(sdId)) {
      throw new Error(`Folder tree for SD ${sdId} is already open`);
    }
    const folderTree = new FolderTreeDoc(sdId);
    const stateBytes = base64ToUint8Array(stateBase64);
    folderTree.applyUpdate(stateBytes);
    openFolderTrees.set(sdId, folderTree);
  }
  function applyFolderTreeUpdate(sdId, updateBase64) {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }
    const updateBytes = base64ToUint8Array(updateBase64);
    folderTree.applyUpdate(updateBytes);
  }
  function applyFolderTreeLogFile(sdId, logFileBase64, filename) {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }
    const fileBytes = base64ToUint8Array(logFileBase64);
    const parsed = parseLogFile(fileBytes);
    if (!filename) {
      let applied2 = 0;
      for (const record of parsed.records) {
        folderTree.applyUpdate(record.data);
        applied2++;
      }
      return applied2;
    }
    const parsedFilename = parseLogFilenameHelper(filename);
    if (!parsedFilename) {
      let applied2 = 0;
      for (const record of parsed.records) {
        folderTree.applyUpdate(record.data);
        applied2++;
      }
      return applied2;
    }
    const { instanceId } = parsedFilename;
    let clock = folderVectorClocks.get(sdId);
    if (!clock) {
      clock = {};
      folderVectorClocks.set(sdId, clock);
    }
    const existingEntry = clock[instanceId];
    let startSequence = 0;
    if (existingEntry && existingEntry.file === filename) {
      startSequence = existingEntry.sequence;
    } else if (existingEntry) {
      if (isLogFileCoveredByClock(filename, existingEntry.file)) {
        return 0;
      }
      startSequence = 0;
    }
    let applied = 0;
    let maxSequence = startSequence;
    for (const record of parsed.records) {
      if (record.sequence <= startSequence) {
        continue;
      }
      folderTree.applyUpdate(record.data);
      applied++;
      if (record.sequence > maxSequence) {
        maxSequence = record.sequence;
      }
    }
    if (maxSequence > startSequence) {
      clock[instanceId] = {
        sequence: maxSequence,
        offset: fileBytes.length,
        file: filename
      };
    }
    return applied;
  }
  function getFolderVectorClock(sdId) {
    const clock = folderVectorClocks.get(sdId);
    if (!clock) {
      return "{}";
    }
    return JSON.stringify(clock);
  }
  function getFolderTreeState(sdId) {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }
    const stateBytes = folderTree.encodeStateAsUpdate();
    return uint8ArrayToBase64(stateBytes);
  }
  function closeFolderTree(sdId) {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      return;
    }
    folderTree.destroy();
    openFolderTrees.delete(sdId);
    folderVectorClocks.delete(sdId);
  }
  function extractFolders(sdId) {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }
    const folders = folderTree.getAllFolders();
    return folders.map((f) => ({
      id: f.id,
      name: f.name,
      parentId: f.parentId,
      sdId: f.sdId,
      order: f.order,
      deleted: f.deleted
    }));
  }
  function createFolder(sdId, parentId, name) {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }
    const folderId = generateBase32Id();
    const siblings = parentId ? folderTree.getChildFolders(parentId) : folderTree.getRootFolders();
    const maxOrder = siblings.length > 0 ? Math.max(...siblings.map((f) => f.order)) : -1;
    const order = maxOrder + 1;
    let updateBytes = null;
    const updateHandler = (update) => {
      updateBytes = update;
    };
    folderTree.doc.on("update", updateHandler);
    try {
      folderTree.createFolder({
        id: folderId,
        name,
        parentId,
        sdId,
        order,
        deleted: false
      });
    } finally {
      folderTree.doc.off("update", updateHandler);
    }
    if (!updateBytes) {
      throw new Error("No update generated from createFolder");
    }
    if (folderTree.hasEntryCountViolation()) {
      throw new Error(
        `[CRDT-INTEGRITY] FolderTreeDoc entry count violation after createFolder (${folderTree.getEntryCount()} < ${folderTree.getEntryCountHighWaterMark()}). Refusing to persist to prevent data loss.`
      );
    }
    return {
      folderId,
      updateBase64: uint8ArrayToBase64(updateBytes)
    };
  }
  function renameFolder(sdId, folderId, newName) {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }
    let updateBytes = null;
    const updateHandler = (update) => {
      updateBytes = update;
    };
    folderTree.doc.on("update", updateHandler);
    try {
      folderTree.updateFolder(folderId, { name: newName });
    } finally {
      folderTree.doc.off("update", updateHandler);
    }
    if (!updateBytes) {
      throw new Error("No update generated from renameFolder");
    }
    if (folderTree.hasEntryCountViolation()) {
      throw new Error(
        `[CRDT-INTEGRITY] FolderTreeDoc entry count violation after renameFolder (${folderTree.getEntryCount()} < ${folderTree.getEntryCountHighWaterMark()}). Refusing to persist to prevent data loss.`
      );
    }
    return uint8ArrayToBase64(updateBytes);
  }
  function deleteFolder(sdId, folderId) {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }
    const folder = folderTree.getFolder(folderId);
    const parentId = folder?.parentId ?? null;
    let updateBytes = null;
    const updateHandler = (update) => {
      updateBytes = update;
    };
    folderTree.doc.on("update", updateHandler);
    try {
      folderTree.deleteFolder(folderId);
    } finally {
      folderTree.doc.off("update", updateHandler);
    }
    if (!updateBytes) {
      throw new Error("No update generated from deleteFolder");
    }
    if (folderTree.hasEntryCountViolation()) {
      throw new Error(
        `[CRDT-INTEGRITY] FolderTreeDoc entry count violation after deleteFolder (${folderTree.getEntryCount()} < ${folderTree.getEntryCountHighWaterMark()}). Refusing to persist to prevent data loss.`
      );
    }
    return {
      updateBase64: uint8ArrayToBase64(updateBytes),
      parentId
    };
  }
  function moveFolder(sdId, folderId, newParentId) {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }
    const newSiblings = newParentId ? folderTree.getChildFolders(newParentId) : folderTree.getRootFolders();
    const maxOrder = newSiblings.length > 0 ? Math.max(...newSiblings.map((f) => f.order)) : -1;
    let updateBytes = null;
    const updateHandler = (update) => {
      updateBytes = update;
    };
    folderTree.doc.on("update", updateHandler);
    try {
      folderTree.updateFolder(folderId, {
        parentId: newParentId,
        order: maxOrder + 1
      });
    } finally {
      folderTree.doc.off("update", updateHandler);
    }
    if (!updateBytes) {
      throw new Error("No update generated from moveFolder");
    }
    if (folderTree.hasEntryCountViolation()) {
      throw new Error(
        `[CRDT-INTEGRITY] FolderTreeDoc entry count violation after moveFolder (${folderTree.getEntryCount()} < ${folderTree.getEntryCountHighWaterMark()}). Refusing to persist to prevent data loss.`
      );
    }
    return uint8ArrayToBase64(updateBytes);
  }
  function reorderFolder(sdId, folderId, newIndex) {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }
    let updateBytes = null;
    const updateHandler = (update) => {
      updateBytes = update;
    };
    folderTree.doc.on("update", updateHandler);
    try {
      folderTree.reorderFolder(folderId, newIndex);
    } finally {
      folderTree.doc.off("update", updateHandler);
    }
    if (!updateBytes) {
      throw new Error("No update generated from reorderFolder");
    }
    if (folderTree.hasEntryCountViolation()) {
      throw new Error(
        `[CRDT-INTEGRITY] FolderTreeDoc entry count violation after reorderFolder (${folderTree.getEntryCount()} < ${folderTree.getEntryCountHighWaterMark()}). Refusing to persist to prevent data loss.`
      );
    }
    return uint8ArrayToBase64(updateBytes);
  }
  function generateFolderId() {
    return generateBase32Id();
  }

  // ../../node_modules/.pnpm/lib0@0.2.118/node_modules/lib0/binary.js
  var BIT72 = 64;
  var BIT82 = 128;
  var BIT182 = 1 << 17;
  var BIT192 = 1 << 18;
  var BIT202 = 1 << 19;
  var BIT212 = 1 << 20;
  var BIT222 = 1 << 21;
  var BIT232 = 1 << 22;
  var BIT242 = 1 << 23;
  var BIT252 = 1 << 24;
  var BIT262 = 1 << 25;
  var BIT272 = 1 << 26;
  var BIT282 = 1 << 27;
  var BIT292 = 1 << 28;
  var BIT302 = 1 << 29;
  var BIT312 = 1 << 30;
  var BIT322 = 1 << 31;
  var BITS62 = 63;
  var BITS72 = 127;
  var BITS172 = BIT182 - 1;
  var BITS182 = BIT192 - 1;
  var BITS192 = BIT202 - 1;
  var BITS202 = BIT212 - 1;
  var BITS212 = BIT222 - 1;
  var BITS222 = BIT232 - 1;
  var BITS232 = BIT242 - 1;
  var BITS242 = BIT252 - 1;
  var BITS252 = BIT262 - 1;
  var BITS262 = BIT272 - 1;
  var BITS272 = BIT282 - 1;
  var BITS282 = BIT292 - 1;
  var BITS292 = BIT302 - 1;
  var BITS302 = BIT312 - 1;

  // ../../node_modules/.pnpm/lib0@0.2.118/node_modules/lib0/string.js
  var fromCharCode2 = String.fromCharCode;
  var fromCodePoint2 = String.fromCodePoint;
  var MAX_UTF16_CHARACTER2 = fromCharCode2(65535);
  var _encodeUtf8Polyfill2 = (str) => {
    const encodedString = unescape(encodeURIComponent(str));
    const len = encodedString.length;
    const buf = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      buf[i] = /** @type {number} */
      encodedString.codePointAt(i);
    }
    return buf;
  };
  var utf8TextEncoder2 = (
    /** @type {TextEncoder} */
    typeof TextEncoder !== "undefined" ? new TextEncoder() : null
  );
  var _encodeUtf8Native2 = (str) => utf8TextEncoder2.encode(str);
  var encodeUtf82 = utf8TextEncoder2 ? _encodeUtf8Native2 : _encodeUtf8Polyfill2;
  var _decodeUtf8Polyfill = (buf) => {
    let remainingLen = buf.length;
    let encodedString = "";
    let bufPos = 0;
    while (remainingLen > 0) {
      const nextLen = remainingLen < 1e4 ? remainingLen : 1e4;
      const bytes = buf.subarray(bufPos, bufPos + nextLen);
      bufPos += nextLen;
      encodedString += String.fromCodePoint.apply(
        null,
        /** @type {any} */
        bytes
      );
      remainingLen -= nextLen;
    }
    return decodeURIComponent(escape(encodedString));
  };
  var utf8TextDecoder2 = typeof TextDecoder === "undefined" ? null : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  if (utf8TextDecoder2 && utf8TextDecoder2.decode(new Uint8Array()).length === 1) {
    utf8TextDecoder2 = null;
  }
  var _decodeUtf8Native = (buf) => (
    /** @type {TextDecoder} */
    utf8TextDecoder2.decode(buf)
  );
  var decodeUtf82 = utf8TextDecoder2 ? _decodeUtf8Native : _decodeUtf8Polyfill;

  // ../../node_modules/.pnpm/lib0@0.2.118/node_modules/lib0/math.js
  var floor2 = Math.floor;
  var min2 = (a, b) => a < b ? a : b;
  var max2 = (a, b) => a > b ? a : b;
  var isNaN4 = Number.isNaN;
  var isNegativeZero2 = (n) => n !== 0 ? n < 0 : 1 / n < 0;

  // ../../node_modules/.pnpm/lib0@0.2.118/node_modules/lib0/number.js
  var MAX_SAFE_INTEGER2 = Number.MAX_SAFE_INTEGER;
  var MIN_SAFE_INTEGER2 = Number.MIN_SAFE_INTEGER;
  var LOWEST_INT322 = 1 << 31;
  var isInteger2 = Number.isInteger || ((num) => typeof num === "number" && isFinite(num) && floor2(num) === num);
  var isNaN5 = Number.isNaN;
  var parseInt3 = Number.parseInt;

  // ../../node_modules/.pnpm/lib0@0.2.118/node_modules/lib0/encoding.js
  var Encoder2 = class {
    constructor() {
      this.cpos = 0;
      this.cbuf = new Uint8Array(100);
      this.bufs = [];
    }
  };
  var createEncoder2 = () => new Encoder2();
  var length2 = (encoder) => {
    let len = encoder.cpos;
    for (let i = 0; i < encoder.bufs.length; i++) {
      len += encoder.bufs[i].length;
    }
    return len;
  };
  var toUint8Array2 = (encoder) => {
    const uint8arr = new Uint8Array(length2(encoder));
    let curPos = 0;
    for (let i = 0; i < encoder.bufs.length; i++) {
      const d = encoder.bufs[i];
      uint8arr.set(d, curPos);
      curPos += d.length;
    }
    uint8arr.set(new Uint8Array(encoder.cbuf.buffer, 0, encoder.cpos), curPos);
    return uint8arr;
  };
  var write2 = (encoder, num) => {
    const bufferLen = encoder.cbuf.length;
    if (encoder.cpos === bufferLen) {
      encoder.bufs.push(encoder.cbuf);
      encoder.cbuf = new Uint8Array(bufferLen * 2);
      encoder.cpos = 0;
    }
    encoder.cbuf[encoder.cpos++] = num;
  };
  var writeVarUint2 = (encoder, num) => {
    while (num > BITS72) {
      write2(encoder, BIT82 | BITS72 & num);
      num = floor2(num / 128);
    }
    write2(encoder, BITS72 & num);
  };
  var _strBuffer2 = new Uint8Array(3e4);
  var _maxStrBSize2 = _strBuffer2.length / 3;
  var _writeVarStringNative2 = (encoder, str) => {
    if (str.length < _maxStrBSize2) {
      const written = utf8TextEncoder2.encodeInto(str, _strBuffer2).written || 0;
      writeVarUint2(encoder, written);
      for (let i = 0; i < written; i++) {
        write2(encoder, _strBuffer2[i]);
      }
    } else {
      writeVarUint8Array2(encoder, encodeUtf82(str));
    }
  };
  var _writeVarStringPolyfill2 = (encoder, str) => {
    const encodedString = unescape(encodeURIComponent(str));
    const len = encodedString.length;
    writeVarUint2(encoder, len);
    for (let i = 0; i < len; i++) {
      write2(
        encoder,
        /** @type {number} */
        encodedString.codePointAt(i)
      );
    }
  };
  var writeVarString2 = utf8TextEncoder2 && /** @type {any} */
  utf8TextEncoder2.encodeInto ? _writeVarStringNative2 : _writeVarStringPolyfill2;
  var writeUint8Array2 = (encoder, uint8Array) => {
    const bufferLen = encoder.cbuf.length;
    const cpos = encoder.cpos;
    const leftCopyLen = min2(bufferLen - cpos, uint8Array.length);
    const rightCopyLen = uint8Array.length - leftCopyLen;
    encoder.cbuf.set(uint8Array.subarray(0, leftCopyLen), cpos);
    encoder.cpos += leftCopyLen;
    if (rightCopyLen > 0) {
      encoder.bufs.push(encoder.cbuf);
      encoder.cbuf = new Uint8Array(max2(bufferLen * 2, rightCopyLen));
      encoder.cbuf.set(uint8Array.subarray(leftCopyLen));
      encoder.cpos = rightCopyLen;
    }
  };
  var writeVarUint8Array2 = (encoder, uint8Array) => {
    writeVarUint2(encoder, uint8Array.byteLength);
    writeUint8Array2(encoder, uint8Array);
  };
  var floatTestBed2 = new DataView(new ArrayBuffer(4));

  // ../../node_modules/.pnpm/lib0@0.2.118/node_modules/lib0/decoding.js
  var decoding_exports2 = {};
  __export(decoding_exports2, {
    Decoder: () => Decoder2,
    IncUintOptRleDecoder: () => IncUintOptRleDecoder,
    IntDiffDecoder: () => IntDiffDecoder,
    IntDiffOptRleDecoder: () => IntDiffOptRleDecoder2,
    RleDecoder: () => RleDecoder2,
    RleIntDiffDecoder: () => RleIntDiffDecoder,
    StringDecoder: () => StringDecoder2,
    UintOptRleDecoder: () => UintOptRleDecoder2,
    _readVarStringNative: () => _readVarStringNative2,
    _readVarStringPolyfill: () => _readVarStringPolyfill2,
    clone: () => clone,
    createDecoder: () => createDecoder2,
    hasContent: () => hasContent2,
    peekUint16: () => peekUint16,
    peekUint32: () => peekUint32,
    peekUint8: () => peekUint8,
    peekVarInt: () => peekVarInt,
    peekVarString: () => peekVarString,
    peekVarUint: () => peekVarUint,
    readAny: () => readAny2,
    readBigInt64: () => readBigInt642,
    readBigUint64: () => readBigUint64,
    readFloat32: () => readFloat322,
    readFloat64: () => readFloat642,
    readFromDataView: () => readFromDataView2,
    readTailAsUint8Array: () => readTailAsUint8Array,
    readTerminatedString: () => readTerminatedString,
    readTerminatedUint8Array: () => readTerminatedUint8Array,
    readUint16: () => readUint16,
    readUint32: () => readUint32,
    readUint32BigEndian: () => readUint32BigEndian,
    readUint8: () => readUint82,
    readUint8Array: () => readUint8Array2,
    readVarInt: () => readVarInt2,
    readVarString: () => readVarString2,
    readVarUint: () => readVarUint2,
    readVarUint8Array: () => readVarUint8Array2,
    skip8: () => skip8
  });

  // ../../node_modules/.pnpm/lib0@0.2.118/node_modules/lib0/error.js
  var create7 = (s) => new Error(s);

  // ../../node_modules/.pnpm/lib0@0.2.118/node_modules/lib0/decoding.js
  var errorUnexpectedEndOfArray2 = create7("Unexpected end of array");
  var errorIntegerOutOfRange2 = create7("Integer out of Range");
  var Decoder2 = class {
    /**
     * @param {Uint8Array<Buf>} uint8Array Binary data to decode
     */
    constructor(uint8Array) {
      this.arr = uint8Array;
      this.pos = 0;
    }
  };
  var createDecoder2 = (uint8Array) => new Decoder2(uint8Array);
  var hasContent2 = (decoder) => decoder.pos !== decoder.arr.length;
  var clone = (decoder, newPos = decoder.pos) => {
    const _decoder = createDecoder2(decoder.arr);
    _decoder.pos = newPos;
    return _decoder;
  };
  var readUint8Array2 = (decoder, len) => {
    if (len < 0 || len > decoder.arr.length - decoder.pos) {
      throw errorUnexpectedEndOfArray2;
    }
    const view = new Uint8Array(decoder.arr.buffer, decoder.pos + decoder.arr.byteOffset, len);
    decoder.pos += len;
    return view;
  };
  var readVarUint8Array2 = (decoder) => readUint8Array2(decoder, readVarUint2(decoder));
  var readTailAsUint8Array = (decoder) => readUint8Array2(decoder, decoder.arr.length - decoder.pos);
  var skip8 = (decoder) => decoder.pos++;
  var readUint82 = (decoder) => decoder.arr[decoder.pos++];
  var readUint16 = (decoder) => {
    const uint = decoder.arr[decoder.pos] + (decoder.arr[decoder.pos + 1] << 8);
    decoder.pos += 2;
    return uint;
  };
  var readUint32 = (decoder) => {
    const uint = decoder.arr[decoder.pos] + (decoder.arr[decoder.pos + 1] << 8) + (decoder.arr[decoder.pos + 2] << 16) + (decoder.arr[decoder.pos + 3] << 24) >>> 0;
    decoder.pos += 4;
    return uint;
  };
  var readUint32BigEndian = (decoder) => {
    const uint = decoder.arr[decoder.pos + 3] + (decoder.arr[decoder.pos + 2] << 8) + (decoder.arr[decoder.pos + 1] << 16) + (decoder.arr[decoder.pos] << 24) >>> 0;
    decoder.pos += 4;
    return uint;
  };
  var peekUint8 = (decoder) => decoder.arr[decoder.pos];
  var peekUint16 = (decoder) => decoder.arr[decoder.pos] + (decoder.arr[decoder.pos + 1] << 8);
  var peekUint32 = (decoder) => decoder.arr[decoder.pos] + (decoder.arr[decoder.pos + 1] << 8) + (decoder.arr[decoder.pos + 2] << 16) + (decoder.arr[decoder.pos + 3] << 24) >>> 0;
  var readVarUint2 = (decoder) => {
    let num = 0;
    let mult = 1;
    const len = decoder.arr.length;
    while (decoder.pos < len) {
      const r = decoder.arr[decoder.pos++];
      num = num + (r & BITS72) * mult;
      mult *= 128;
      if (r < BIT82) {
        return num;
      }
      if (num > MAX_SAFE_INTEGER2) {
        throw errorIntegerOutOfRange2;
      }
    }
    throw errorUnexpectedEndOfArray2;
  };
  var readVarInt2 = (decoder) => {
    let r = decoder.arr[decoder.pos++];
    let num = r & BITS62;
    let mult = 64;
    const sign = (r & BIT72) > 0 ? -1 : 1;
    if ((r & BIT82) === 0) {
      return sign * num;
    }
    const len = decoder.arr.length;
    while (decoder.pos < len) {
      r = decoder.arr[decoder.pos++];
      num = num + (r & BITS72) * mult;
      mult *= 128;
      if (r < BIT82) {
        return sign * num;
      }
      if (num > MAX_SAFE_INTEGER2) {
        throw errorIntegerOutOfRange2;
      }
    }
    throw errorUnexpectedEndOfArray2;
  };
  var peekVarUint = (decoder) => {
    const pos = decoder.pos;
    const s = readVarUint2(decoder);
    decoder.pos = pos;
    return s;
  };
  var peekVarInt = (decoder) => {
    const pos = decoder.pos;
    const s = readVarInt2(decoder);
    decoder.pos = pos;
    return s;
  };
  var _readVarStringPolyfill2 = (decoder) => {
    let remainingLen = readVarUint2(decoder);
    if (remainingLen === 0) {
      return "";
    } else {
      let encodedString = String.fromCodePoint(readUint82(decoder));
      if (--remainingLen < 100) {
        while (remainingLen--) {
          encodedString += String.fromCodePoint(readUint82(decoder));
        }
      } else {
        while (remainingLen > 0) {
          const nextLen = remainingLen < 1e4 ? remainingLen : 1e4;
          const bytes = decoder.arr.subarray(decoder.pos, decoder.pos + nextLen);
          decoder.pos += nextLen;
          encodedString += String.fromCodePoint.apply(
            null,
            /** @type {any} */
            bytes
          );
          remainingLen -= nextLen;
        }
      }
      return decodeURIComponent(escape(encodedString));
    }
  };
  var _readVarStringNative2 = (decoder) => (
    /** @type any */
    utf8TextDecoder2.decode(readVarUint8Array2(decoder))
  );
  var readVarString2 = utf8TextDecoder2 ? _readVarStringNative2 : _readVarStringPolyfill2;
  var readTerminatedUint8Array = (decoder) => {
    const encoder = createEncoder2();
    let b;
    while (true) {
      b = readUint82(decoder);
      if (b === 0) {
        return toUint8Array2(encoder);
      }
      if (b === 1) {
        b = readUint82(decoder);
      }
      write2(encoder, b);
    }
  };
  var readTerminatedString = (decoder) => decodeUtf82(readTerminatedUint8Array(decoder));
  var peekVarString = (decoder) => {
    const pos = decoder.pos;
    const s = readVarString2(decoder);
    decoder.pos = pos;
    return s;
  };
  var readFromDataView2 = (decoder, len) => {
    const dv = new DataView(decoder.arr.buffer, decoder.arr.byteOffset + decoder.pos, len);
    decoder.pos += len;
    return dv;
  };
  var readFloat322 = (decoder) => readFromDataView2(decoder, 4).getFloat32(0, false);
  var readFloat642 = (decoder) => readFromDataView2(decoder, 8).getFloat64(0, false);
  var readBigInt642 = (decoder) => (
    /** @type {any} */
    readFromDataView2(decoder, 8).getBigInt64(0, false)
  );
  var readBigUint64 = (decoder) => (
    /** @type {any} */
    readFromDataView2(decoder, 8).getBigUint64(0, false)
  );
  var readAnyLookupTable2 = [
    (decoder) => void 0,
    // CASE 127: undefined
    (decoder) => null,
    // CASE 126: null
    readVarInt2,
    // CASE 125: integer
    readFloat322,
    // CASE 124: float32
    readFloat642,
    // CASE 123: float64
    readBigInt642,
    // CASE 122: bigint
    (decoder) => false,
    // CASE 121: boolean (false)
    (decoder) => true,
    // CASE 120: boolean (true)
    readVarString2,
    // CASE 119: string
    (decoder) => {
      const len = readVarUint2(decoder);
      const obj = {};
      for (let i = 0; i < len; i++) {
        const key = readVarString2(decoder);
        obj[key] = readAny2(decoder);
      }
      return obj;
    },
    (decoder) => {
      const len = readVarUint2(decoder);
      const arr = [];
      for (let i = 0; i < len; i++) {
        arr.push(readAny2(decoder));
      }
      return arr;
    },
    readVarUint8Array2
    // CASE 116: Uint8Array
  ];
  var readAny2 = (decoder) => readAnyLookupTable2[127 - readUint82(decoder)](decoder);
  var RleDecoder2 = class extends Decoder2 {
    /**
     * @param {Uint8Array} uint8Array
     * @param {function(Decoder):T} reader
     */
    constructor(uint8Array, reader) {
      super(uint8Array);
      this.reader = reader;
      this.s = null;
      this.count = 0;
    }
    read() {
      if (this.count === 0) {
        this.s = this.reader(this);
        if (hasContent2(this)) {
          this.count = readVarUint2(this) + 1;
        } else {
          this.count = -1;
        }
      }
      this.count--;
      return (
        /** @type {T} */
        this.s
      );
    }
  };
  var IntDiffDecoder = class extends Decoder2 {
    /**
     * @param {Uint8Array} uint8Array
     * @param {number} start
     */
    constructor(uint8Array, start) {
      super(uint8Array);
      this.s = start;
    }
    /**
     * @return {number}
     */
    read() {
      this.s += readVarInt2(this);
      return this.s;
    }
  };
  var RleIntDiffDecoder = class extends Decoder2 {
    /**
     * @param {Uint8Array} uint8Array
     * @param {number} start
     */
    constructor(uint8Array, start) {
      super(uint8Array);
      this.s = start;
      this.count = 0;
    }
    /**
     * @return {number}
     */
    read() {
      if (this.count === 0) {
        this.s += readVarInt2(this);
        if (hasContent2(this)) {
          this.count = readVarUint2(this) + 1;
        } else {
          this.count = -1;
        }
      }
      this.count--;
      return (
        /** @type {number} */
        this.s
      );
    }
  };
  var UintOptRleDecoder2 = class extends Decoder2 {
    /**
     * @param {Uint8Array} uint8Array
     */
    constructor(uint8Array) {
      super(uint8Array);
      this.s = 0;
      this.count = 0;
    }
    read() {
      if (this.count === 0) {
        this.s = readVarInt2(this);
        const isNegative = isNegativeZero2(this.s);
        this.count = 1;
        if (isNegative) {
          this.s = -this.s;
          this.count = readVarUint2(this) + 2;
        }
      }
      this.count--;
      return (
        /** @type {number} */
        this.s
      );
    }
  };
  var IncUintOptRleDecoder = class extends Decoder2 {
    /**
     * @param {Uint8Array} uint8Array
     */
    constructor(uint8Array) {
      super(uint8Array);
      this.s = 0;
      this.count = 0;
    }
    read() {
      if (this.count === 0) {
        this.s = readVarInt2(this);
        const isNegative = isNegativeZero2(this.s);
        this.count = 1;
        if (isNegative) {
          this.s = -this.s;
          this.count = readVarUint2(this) + 2;
        }
      }
      this.count--;
      return (
        /** @type {number} */
        this.s++
      );
    }
  };
  var IntDiffOptRleDecoder2 = class extends Decoder2 {
    /**
     * @param {Uint8Array} uint8Array
     */
    constructor(uint8Array) {
      super(uint8Array);
      this.s = 0;
      this.count = 0;
      this.diff = 0;
    }
    /**
     * @return {number}
     */
    read() {
      if (this.count === 0) {
        const diff = readVarInt2(this);
        const hasCount = diff & 1;
        this.diff = floor2(diff / 2);
        this.count = 1;
        if (hasCount) {
          this.count = readVarUint2(this) + 2;
        }
      }
      this.s += this.diff;
      this.count--;
      return this.s;
    }
  };
  var StringDecoder2 = class {
    /**
     * @param {Uint8Array} uint8Array
     */
    constructor(uint8Array) {
      this.decoder = new UintOptRleDecoder2(uint8Array);
      this.str = readVarString2(this.decoder);
      this.spos = 0;
    }
    /**
     * @return {string}
     */
    read() {
      const end = this.spos + this.decoder.read();
      const res = this.str.slice(this.spos, end);
      this.spos = end;
      return res;
    }
  };

  // src/ios-bridge/project-operations.ts
  function assertNoEntryCountViolation(projectsDoc, operation) {
    if (projectsDoc.hasEntryCountViolation()) {
      throw new Error(
        `[CRDT-INTEGRITY] ProjectsDoc entry count violation after ${operation} (${projectsDoc.getEntryCount()} < ${projectsDoc.getEntryCountHighWaterMark()}). Refusing to persist to prevent data loss.`
      );
    }
  }
  function captureAndEncodeUpdate(projectsDoc, operation, mutate) {
    const sv = encodeStateVector(projectsDoc.doc);
    mutate();
    assertNoEntryCountViolation(projectsDoc, operation);
    const update = encodeStateAsUpdate(projectsDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function createProjectsDoc(sdId) {
    console.log(`[createProjectsDoc] Called with sdId: ${sdId}`);
    try {
      if (openProjectsDocs.has(sdId)) {
        console.log(`[createProjectsDoc] ProjectsDoc already open for sdId: ${sdId}`);
        return;
      }
      console.log(`[createProjectsDoc] Creating new ProjectsDoc for sdId: ${sdId}`);
      const projectsDoc = ProjectsDoc.create(sdId);
      console.log(`[createProjectsDoc] ProjectsDoc.create returned:`, projectsDoc);
      openProjectsDocs.set(sdId, projectsDoc);
      console.log(
        `[createProjectsDoc] ProjectsDoc created and added to map. Total docs: ${openProjectsDocs.size}`
      );
      console.log(`[createProjectsDoc] Verification - has(sdId): ${openProjectsDocs.has(sdId)}`);
    } catch (error) {
      console.error(`[createProjectsDoc] ERROR:`, error);
      throw error;
    }
  }
  function createProjectsDocWithGuid(sdId, guid) {
    if (openProjectsDocs.has(sdId)) {
      return;
    }
    console.log(`[ios-bridge] Creating ProjectsDoc with requested GUID: ${guid}`);
    const doc2 = new Doc({ guid });
    console.log(`[ios-bridge] Doc created, actual doc.guid: ${doc2.guid}`);
    const projectsDoc = new ProjectsDoc(sdId, doc2);
    openProjectsDocs.set(sdId, projectsDoc);
  }
  function loadProjectsDoc(sdId, stateBase64) {
    if (openProjectsDocs.has(sdId)) {
      throw new Error(`ProjectsDoc for SD ${sdId} is already open`);
    }
    const stateBytes = base64ToUint8Array(stateBase64);
    const projectsDoc = ProjectsDoc.fromUpdate(sdId, stateBytes);
    openProjectsDocs.set(sdId, projectsDoc);
  }
  function applyProjectsLogFile(sdId, logFileBase64, filename) {
    console.log(`[ios-bridge] applyProjectsLogFile called for SD: ${sdId}`);
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const logFileBytes = base64ToUint8Array(logFileBase64);
    console.log(`[ios-bridge] Parsing log file with ${logFileBytes.length} bytes`);
    if (logFileBytes.length < 5) {
      throw new Error("Log file too short (need at least 5 bytes for header)");
    }
    const magic = logFileBytes[0] << 24 | logFileBytes[1] << 16 | logFileBytes[2] << 8 | logFileBytes[3];
    const version = logFileBytes[4];
    console.log(`[ios-bridge] Log file magic: 0x${magic.toString(16)}, version: ${version}`);
    if (magic !== 1313033287) {
      throw new Error(`Invalid log file magic: 0x${magic.toString(16)}`);
    }
    if (version !== 1) {
      throw new Error(`Unsupported log file version: ${version}`);
    }
    let instanceId = null;
    let startSequence = 0;
    let clock;
    if (filename) {
      const parsedFilename = parseLogFilenameHelper(filename);
      if (parsedFilename) {
        instanceId = parsedFilename.instanceId;
        clock = projectsVectorClocks.get(sdId);
        if (!clock) {
          clock = {};
          projectsVectorClocks.set(sdId, clock);
        }
        const existingEntry = clock[instanceId];
        if (existingEntry && existingEntry.file === filename) {
          startSequence = existingEntry.sequence;
        } else if (existingEntry && isLogFileCoveredByClock(filename, existingEntry.file)) {
          return 0;
        }
      }
    }
    let offset = 5;
    let recordCount = 0;
    let maxSequence = startSequence;
    while (offset < logFileBytes.length) {
      try {
        const lengthResult = decodeVarintAt(logFileBytes, offset);
        const payloadLength = lengthResult.value;
        offset += lengthResult.bytesRead;
        if (payloadLength === 0) {
          console.log(`[ios-bridge] Found termination sentinel at offset ${offset}`);
          break;
        }
        if (offset + payloadLength > logFileBytes.length) {
          throw new Error(
            `Truncated record: need ${payloadLength} bytes, have ${logFileBytes.length - offset}`
          );
        }
        offset += 8;
        const sequenceResult = decodeVarintAt(logFileBytes, offset);
        const sequence = sequenceResult.value;
        offset += sequenceResult.bytesRead;
        const dataLength = payloadLength - 8 - sequenceResult.bytesRead;
        const updateData = logFileBytes.slice(offset, offset + dataLength);
        offset += dataLength;
        if (instanceId && sequence <= startSequence) {
          continue;
        }
        console.log(`[ios-bridge] Record ${recordCount + 1}: seq=${sequence}, dataLen=${dataLength}`);
        projectsDoc.applyUpdate(updateData);
        recordCount++;
        if (sequence > maxSequence) {
          maxSequence = sequence;
        }
      } catch (error) {
        console.log("[ios-bridge] End of log file or error:", error);
        break;
      }
    }
    if (instanceId && clock && maxSequence > startSequence) {
      clock[instanceId] = {
        sequence: maxSequence,
        offset: logFileBytes.length,
        file: filename
      };
    }
    console.log(`[ios-bridge] Applied ${recordCount} records from log file`);
    return recordCount;
  }
  function getProjectsVectorClock(sdId) {
    const clock = projectsVectorClocks.get(sdId);
    if (!clock) {
      return "{}";
    }
    return JSON.stringify(clock);
  }
  function applyProjectsUpdate(sdId, updateBase64) {
    console.log(`[ios-bridge] applyProjectsUpdate called for SD: ${sdId}`);
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    console.log(`[ios-bridge] Current doc.guid: ${projectsDoc.doc.guid}`);
    const updateBytes = base64ToUint8Array(updateBase64);
    console.log(`[ios-bridge] Applying update with ${updateBytes.length} bytes`);
    try {
      const decoder = new decoding_exports2.Decoder(updateBytes);
      const messageType = decoding_exports2.readVarUint(decoder);
      console.log(`[ios-bridge] Update message type: ${messageType}`);
      if (messageType === 0) {
        const syncMessageType = decoding_exports2.readVarUint(decoder);
        console.log(`[ios-bridge] Sync message type: ${syncMessageType}`);
      }
    } catch (e) {
      console.log("[ios-bridge] Could not decode update metadata:", e);
    }
    try {
      projectsDoc.applyUpdate(updateBytes);
      console.log(`[ios-bridge] Update applied successfully`);
      console.log(`[ios-bridge] Doc.guid after apply: ${projectsDoc.doc.guid}`);
    } catch (error) {
      console.log("[ios-bridge] ERROR applying update:", error);
      throw error;
    }
    const projectsMap = projectsDoc.doc.getMap("projects");
    console.log(`[ios-bridge] After update, projects map has ${projectsMap.size} entries`);
    if (projectsMap.size > 0) {
      for (const [key] of projectsMap) {
        const projectData = projectsMap.get(key);
        console.log(`[ios-bridge]   Project key: ${key}, type: ${typeof projectData}`);
      }
    } else {
      console.log(`[ios-bridge]   WARNING: Projects map is empty!`);
      const allMaps = projectsDoc.doc.share;
      console.log(`[ios-bridge]   Document has ${allMaps.size} top-level maps:`);
      for (const [mapName] of allMaps) {
        const item = allMaps.get(mapName);
        if (item instanceof YMap) {
          console.log(`[ios-bridge]     - ${mapName} (YMap, size: ${item.size})`);
        } else {
          console.log(`[ios-bridge]     - ${mapName} (type: ${item?.constructor.name})`);
        }
      }
    }
  }
  function getProjectsState(sdId) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const stateBytes = projectsDoc.encodeStateAsUpdate();
    return uint8ArrayToBase64(stateBytes);
  }
  function extractProjects(sdId) {
    console.log(`[ios-bridge] extractProjects called for SD: ${sdId}`);
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    console.log(`[ios-bridge] ProjectsDoc found for SD: ${sdId}`);
    const allProjects = projectsDoc.extractAllProjects();
    console.log(`[ios-bridge] extractAllProjects returned ${allProjects.length} projects`);
    const projects = allProjects.map((project) => {
      const states = projectsDoc.extractStates(project.id);
      const types = projectsDoc.extractTypes(project.id);
      const boards = projectsDoc.extractBoards(project.id);
      return {
        id: project.id,
        name: project.name,
        slugPrefix: project.slugPrefix,
        sdId: project.sdId,
        description: project.description,
        defaultFolderId: project.defaultFolderId,
        deleted: project.deleted,
        purged: project.purged,
        created: project.created,
        modified: project.modified,
        states: states.map((s) => ({
          id: s.id,
          name: s.name,
          color: s.color,
          isTerminal: s.isTerminal,
          order: s.order
        })),
        types: types.map((t) => ({
          id: t.id,
          name: t.name,
          icon: t.icon,
          order: t.order
        })),
        boards: boards.map((b) => ({
          id: b.id,
          name: b.name,
          boardType: b.boardType,
          columns: b.columns.map((c) => ({
            id: c.id,
            name: c.name,
            stateId: c.stateId,
            filter: c.filter,
            color: c.color,
            sort: c.sort,
            order: c.order
          }))
        }))
      };
    });
    return { projects };
  }
  function createProject(sdId, projectId, name, slugPrefix, description, defaultFolderId, states, types, boards) {
    try {
      console.log(`[createProject] Called with sdId: ${sdId}, projectId: ${projectId}`);
      console.log(`[createProject] openProjectsDocs.size: ${openProjectsDocs.size}`);
      console.log(`[createProject] openProjectsDocs.has(sdId): ${openProjectsDocs.has(sdId)}`);
      console.log(
        `[createProject] All keys in openProjectsDocs:`,
        Array.from(openProjectsDocs.keys())
      );
      const projectsDoc = openProjectsDocs.get(sdId);
      if (!projectsDoc) {
        const errorMsg = `ProjectsDoc for SD ${sdId} is not open. Available: ${Array.from(openProjectsDocs.keys()).join(", ")}`;
        console.error(`[createProject] ERROR: ${errorMsg}`);
        return `ERROR:${errorMsg}`;
      }
      console.log(`[createProject] Found ProjectsDoc for sdId: ${sdId}`);
      const now = Date.now();
      const projectData = {
        id: projectId,
        name,
        slugPrefix,
        sdId,
        description,
        defaultFolderId,
        deleted: false,
        purged: false,
        created: now,
        modified: now,
        states,
        types,
        boards
      };
      return captureAndEncodeUpdate(projectsDoc, "createProject", () => {
        projectsDoc.createProjectFromData(projectData);
      });
    } catch (error) {
      console.error(`[createProject] Caught error:`, error);
      return `ERROR:${error instanceof Error ? error.message : String(error)}`;
    }
  }
  function updateProject(sdId, projectId, name, slugPrefix, description, defaultFolderId) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const projectsMap = projectsDoc.doc.getMap("projects");
    const projectMap = projectsMap.get(projectId);
    if (!projectMap) {
      throw new Error(`Project ${projectId} not found`);
    }
    const metadataMap = projectMap.get("metadata");
    if (!metadataMap) {
      throw new Error(`Project ${projectId} has no metadata`);
    }
    return captureAndEncodeUpdate(projectsDoc, "updateProject", () => {
      projectsDoc.doc.transact(() => {
        if (name != null) {
          metadataMap.set("name", name);
        }
        if (slugPrefix != null) {
          metadataMap.set("slugPrefix", slugPrefix);
        }
        if (description != null) {
          metadataMap.set("description", description || null);
        }
        if (defaultFolderId !== void 0) {
          metadataMap.set("defaultFolderId", defaultFolderId);
        }
        metadataMap.set("modified", Date.now());
      }, "user");
    });
  }
  function addProjectState(sdId, projectId, stateId, name, color, isTerminal, order) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const projectsMap = projectsDoc.doc.getMap("projects");
    const projectMap = projectsMap.get(projectId);
    if (!projectMap) {
      throw new Error(`Project ${projectId} not found`);
    }
    const statesArray = projectMap.get("states");
    if (!statesArray) {
      throw new Error(`Project ${projectId} has no states array`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.doc.transact(() => {
        const stateMap = new YMap();
        stateMap.set("id", stateId);
        stateMap.set("name", name);
        stateMap.set("color", color);
        stateMap.set("isTerminal", isTerminal);
        stateMap.set("order", order);
        statesArray.push([stateMap]);
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    });
  }
  function addProjectType(sdId, projectId, typeId, name, icon, order) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const projectsMap = projectsDoc.doc.getMap("projects");
    const projectMap = projectsMap.get(projectId);
    if (!projectMap) {
      throw new Error(`Project ${projectId} not found`);
    }
    const typesArray = projectMap.get("types");
    if (!typesArray) {
      throw new Error(`Project ${projectId} has no types array`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.doc.transact(() => {
        const typeMap = new YMap();
        typeMap.set("id", typeId);
        typeMap.set("name", name);
        if (icon !== null) {
          typeMap.set("icon", icon);
        }
        typeMap.set("order", order);
        typesArray.push([typeMap]);
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    });
  }
  function deleteProject(sdId, projectId) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const projectsMap = projectsDoc.doc.getMap("projects");
    const projectMap = projectsMap.get(projectId);
    if (!projectMap) {
      throw new Error(`Project ${projectId} not found`);
    }
    const metadataMap = projectMap.get("metadata");
    if (!metadataMap) {
      throw new Error(`Project ${projectId} has no metadata`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.doc.transact(() => {
        metadataMap.set("deleted", true);
        metadataMap.set("modified", Date.now());
      }, "user");
    });
  }
  function updateProjectState(sdId, projectId, stateId, name, color, isTerminal, order) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const projectsMap = projectsDoc.doc.getMap("projects");
    const projectMap = projectsMap.get(projectId);
    if (!projectMap) {
      throw new Error(`Project ${projectId} not found`);
    }
    const statesArray = projectMap.get("states");
    if (!statesArray) {
      throw new Error(`Project ${projectId} has no states array`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.doc.transact(() => {
        for (let i = 0; i < statesArray.length; i++) {
          const stateMap = statesArray.get(i);
          if (stateMap.get("id") === stateId) {
            if (name !== void 0) stateMap.set("name", name);
            if (color !== void 0) stateMap.set("color", color);
            if (isTerminal !== void 0) stateMap.set("isTerminal", isTerminal);
            if (order !== void 0) stateMap.set("order", order);
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    });
  }
  function removeProjectState(sdId, projectId, stateId) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const projectsMap = projectsDoc.doc.getMap("projects");
    const projectMap = projectsMap.get(projectId);
    if (!projectMap) {
      throw new Error(`Project ${projectId} not found`);
    }
    const statesArray = projectMap.get("states");
    if (!statesArray) {
      throw new Error(`Project ${projectId} has no states array`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.doc.transact(() => {
        for (let i = 0; i < statesArray.length; i++) {
          const stateMap = statesArray.get(i);
          if (stateMap.get("id") === stateId) {
            statesArray.delete(i, 1);
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    });
  }
  function updateProjectType(sdId, projectId, typeId, name, icon, order) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const projectsMap = projectsDoc.doc.getMap("projects");
    const projectMap = projectsMap.get(projectId);
    if (!projectMap) {
      throw new Error(`Project ${projectId} not found`);
    }
    const typesArray = projectMap.get("types");
    if (!typesArray) {
      throw new Error(`Project ${projectId} has no types array`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.doc.transact(() => {
        for (let i = 0; i < typesArray.length; i++) {
          const typeMap = typesArray.get(i);
          if (typeMap.get("id") === typeId) {
            if (name !== void 0) typeMap.set("name", name);
            if (icon !== void 0) {
              if (icon === null) {
                typeMap.delete("icon");
              } else {
                typeMap.set("icon", icon);
              }
            }
            if (order !== void 0) typeMap.set("order", order);
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    });
  }
  function removeProjectType(sdId, projectId, typeId) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const projectsMap = projectsDoc.doc.getMap("projects");
    const projectMap = projectsMap.get(projectId);
    if (!projectMap) {
      throw new Error(`Project ${projectId} not found`);
    }
    const typesArray = projectMap.get("types");
    if (!typesArray) {
      throw new Error(`Project ${projectId} has no types array`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.doc.transact(() => {
        for (let i = 0; i < typesArray.length; i++) {
          const typeMap = typesArray.get(i);
          if (typeMap.get("id") === typeId) {
            typesArray.delete(i, 1);
            break;
          }
        }
        const metadataMap = projectMap.get("metadata");
        metadataMap.set("modified", Date.now());
      }, "user");
    });
  }
  function restoreProject(sdId, projectId) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    const projectsMap = projectsDoc.doc.getMap("projects");
    const projectMap = projectsMap.get(projectId);
    if (!projectMap) {
      throw new Error(`Project ${projectId} not found`);
    }
    const metadataMap = projectMap.get("metadata");
    if (!metadataMap) {
      throw new Error(`Project ${projectId} has no metadata`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.doc.transact(() => {
        metadataMap.set("deleted", false);
        metadataMap.set("modified", Date.now());
      }, "user");
    });
  }
  function purgeProject(sdId, projectId) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.purgeProject(projectId);
    });
  }
  function addBoard(sdId, projectId, board) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.addBoard(projectId, board);
    });
  }
  function updateBoard(sdId, projectId, boardId, updates) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.updateBoard(projectId, boardId, updates);
    });
  }
  function removeBoard(sdId, projectId, boardId) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.removeBoard(projectId, boardId);
    });
  }
  function addBoardColumn(sdId, projectId, boardId, column) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.addColumn(projectId, boardId, column);
    });
  }
  function updateBoardColumn(sdId, projectId, boardId, columnId, updates) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.updateColumn(projectId, boardId, columnId, updates);
    });
  }
  function removeBoardColumn(sdId, projectId, boardId, columnId) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.removeColumn(projectId, boardId, columnId);
    });
  }
  function reorderBoardColumns(sdId, projectId, boardId, columnIds) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }
    return captureAndEncodeUpdate(projectsDoc, "projectMutation", () => {
      projectsDoc.reorderColumns(projectId, boardId, columnIds);
    });
  }
  function closeProjectsDoc(sdId) {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      return;
    }
    projectsDoc.destroy();
    openProjectsDocs.delete(sdId);
    projectsVectorClocks.delete(sdId);
  }

  // src/utils/web-link-utils.ts
  var APP_LINK_SCHEMES = ["shortcuts"];
  var _appSchemeAlts = APP_LINK_SCHEMES.map((s) => `${s}://`).join("|");
  var MARKDOWN_LINK_PATTERN = new RegExp(
    `\\[([^\\[\\]]+)\\]\\(((?:https?://|${_appSchemeAlts})[^\\s<>]*)\\)`
  );

  // src/utils/link-extractor.ts
  var ID_PATTERN = "(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22})";
  var HEADING_PATTERN = "h_[A-Za-z0-9_-]{8}";
  var TITLE_PATTERN = "[^\\]]+(?:\\][^\\]])*";
  var LINK_PATTERN = new RegExp(
    `\\[\\[(?<![Tt]:)(${ID_PATTERN})\\|(${TITLE_PATTERN})\\]\\]`,
    "gi"
  );
  var LINK_WITH_HEADING_PATTERN = new RegExp(
    `\\[\\[(?:(${ID_PATTERN}))?(?:#(${HEADING_PATTERN}))?\\|(${TITLE_PATTERN})\\]\\]`,
    "gi"
  );
  var NOTE_LINK_PATTERN = new RegExp(
    `\\[\\[[Nn]:(${ID_PATTERN})\\|(${TITLE_PATTERN})\\]\\]`,
    "gi"
  );
  var NEAR_MISS_ID_PATTERN_NO_DASH = "([A-Za-z0-9_]{1,21}|[A-Za-z0-9_]{23,25}|[A-Za-z0-9_]{27,})";
  var NEAR_MISS_ID_PATTERN_WITH_DASH = "([A-Za-z0-9_-]{1,21}|[A-Za-z0-9_-]{23,25}|[A-Za-z0-9_-]{27,})";
  var LINK_NEAR_MISS_PATTERN = new RegExp(
    `\\[\\[(?<![TtNn]:)${NEAR_MISS_ID_PATTERN_NO_DASH}\\|(${TITLE_PATTERN})\\]\\]`,
    "gi"
  );
  var NOTE_LINK_NEAR_MISS_PATTERN = new RegExp(
    `\\[\\[[Nn]:${NEAR_MISS_ID_PATTERN_WITH_DASH}\\|(${TITLE_PATTERN})\\]\\]`,
    "gi"
  );

  // src/utils/task-slug.ts
  var MIN_UNIQUE_PREFIX_LENGTH = 3;
  var FULL_ENCODED_LENGTH = 26;
  function calculatePerTaskPrefixLengths(encodedIds) {
    const result = /* @__PURE__ */ new Map();
    if (encodedIds.length === 0) {
      return result;
    }
    if (encodedIds.length === 1) {
      const only = encodedIds[0];
      if (only) result.set(only, MIN_UNIQUE_PREFIX_LENGTH);
      return result;
    }
    const sorted = [...encodedIds].sort();
    for (let i = 0; i < sorted.length; i++) {
      const current = sorted[i];
      if (!current) continue;
      let maxCommon = 0;
      if (i > 0) {
        const prev = sorted[i - 1];
        if (prev) {
          let commonLen = 0;
          const minLen = Math.min(current.length, prev.length);
          while (commonLen < minLen && current[commonLen] === prev[commonLen]) {
            commonLen++;
          }
          if (commonLen > maxCommon) {
            maxCommon = commonLen;
          }
        }
      }
      if (i < sorted.length - 1) {
        const next = sorted[i + 1];
        if (next) {
          let commonLen = 0;
          const minLen = Math.min(current.length, next.length);
          while (commonLen < minLen && current[commonLen] === next[commonLen]) {
            commonLen++;
          }
          if (commonLen > maxCommon) {
            maxCommon = commonLen;
          }
        }
      }
      const needed = Math.max(MIN_UNIQUE_PREFIX_LENGTH, maxCommon + 1);
      result.set(current, Math.min(needed, FULL_ENCODED_LENGTH));
    }
    return result;
  }

  // src/utils/table-to-markdown.ts
  var CONTAINER_TYPES = /* @__PURE__ */ new Set([
    "bulletList",
    "orderedList",
    "taskList",
    "listItem",
    "taskItem",
    "blockquote"
  ]);
  var TEXT_BLOCK_TYPES = /* @__PURE__ */ new Set(["paragraph", "heading", "codeBlock"]);
  function taskPrefix(item) {
    const checked = item.attrs?.["checked"];
    if (checked === true || checked === "checked") return "[x] ";
    if (checked === "nope") return "[-] ";
    return "[ ] ";
  }
  function collectLeafBlocks(node, out, prefix = "") {
    if (CONTAINER_TYPES.has(node.type)) {
      let childPrefix = node.type === "taskItem" ? taskPrefix(node) : prefix;
      for (const child of node.content ?? []) {
        const before = out.length;
        collectLeafBlocks(child, out, childPrefix);
        if (out.length > before) childPrefix = "";
      }
    } else {
      out.push({ node, prefix });
    }
  }
  function splitAtHardBreaks(inline) {
    const lines = [[]];
    for (const n of inline) {
      if (n.type === "hardBreak") {
        lines.push([]);
      } else {
        lines[lines.length - 1]?.push(n);
      }
    }
    return lines;
  }
  function escapeCell(text2) {
    return text2.replace(/\n/g, " ").replace(/(\\*)\|/g, (_m, backslashes) => `${backslashes}${backslashes}\\|`);
  }
  function renderCell(cell, renderInline, renderBlock) {
    const blocks = [];
    for (const child of cell.content ?? []) collectLeafBlocks(child, blocks);
    const lines = [];
    for (const { node, prefix } of blocks) {
      const rendered = TEXT_BLOCK_TYPES.has(node.type) ? splitAtHardBreaks(node.content ?? []).map((line) => renderInline(line)) : [renderBlock(node) ?? ""];
      rendered.forEach((text2, i) => {
        const escaped = escapeCell(text2);
        if (escaped !== "") lines.push(i === 0 ? prefix + escaped : escaped);
        else if (i === 0 && prefix !== "") lines.push(prefix.trimEnd());
      });
    }
    return lines.join("<br>");
  }
  function alignmentOf(cell) {
    const align = cell.attrs?.["textAlign"];
    return align === "center" || align === "right" ? align : "left";
  }
  function spanOf(raw) {
    return typeof raw === "number" && raw > 1 ? raw : 1;
  }
  function separatorFor(align) {
    if (align === "center") return ":---:";
    if (align === "right") return "---:";
    return "---";
  }
  function convertTableNode(node, renderInline, renderBlock) {
    const rowNodes = node.content ?? [];
    if (rowNodes.length === 0) return "";
    const rows = [];
    const alignments = [];
    const covered = [];
    rowNodes.forEach((rowNode, rowIdx) => {
      const cells = [];
      const fillCovered = () => {
        while ((covered[cells.length] ?? 0) > 0) {
          covered[cells.length] = (covered[cells.length] ?? 0) - 1;
          cells.push("");
        }
      };
      for (const cell of rowNode.content ?? []) {
        fillCovered();
        const colspan = spanOf(cell.attrs?.["colspan"]);
        const rowspan = spanOf(cell.attrs?.["rowspan"]);
        const start = cells.length;
        cells.push(renderCell(cell, renderInline, renderBlock));
        for (let i = 1; i < colspan; i++) cells.push("");
        for (let i = 0; i < colspan; i++) covered[start + i] = rowspan - 1;
        if (rowIdx === 0) {
          const align = alignmentOf(cell);
          for (let i = 0; i < colspan; i++) alignments.push(align);
        }
      }
      while (covered.slice(cells.length).some((n) => n > 0)) {
        if ((covered[cells.length] ?? 0) > 0)
          covered[cells.length] = (covered[cells.length] ?? 0) - 1;
        cells.push("");
      }
      rows.push(cells);
    });
    const width = Math.max(...rows.map((r) => r.length), 1);
    const pad = (cells) => [
      ...cells,
      ...Array(width - cells.length).fill("")
    ];
    const line = (cells) => `| ${pad(cells).join(" | ")} |`;
    const firstRowCells = rowNodes[0]?.content ?? [];
    const hasHeader = firstRowCells.length > 0 && firstRowCells.every((c) => c.type === "tableHeader");
    const separator = pad(alignments.map(separatorFor)).map((s) => s || "---");
    const lines = [];
    if (hasHeader) {
      lines.push(line(rows[0] ?? []));
    } else {
      lines.push(line([]));
    }
    lines.push(`| ${separator.join(" | ")} |`);
    for (const r of hasHeader ? rows.slice(1) : rows) lines.push(line(r));
    return lines.join("\n");
  }

  // src/utils/prosemirror-to-markdown.ts
  function extractAttachmentId(imageId) {
    const parts = imageId.split("_");
    if (parts.length >= 3 && parts[0] === "notes") {
      return parts.slice(2).join("_");
    }
    return imageId;
  }
  function prosemirrorToMarkdown(content) {
    if (!content.content || content.content.length === 0) {
      return "";
    }
    const lines = [];
    for (const node of content.content) {
      const line = convertNode(node, 0);
      if (line !== null) {
        lines.push(line);
      }
    }
    return lines.join("\n\n");
  }
  function convertNode(node, listDepth) {
    switch (node.type) {
      case "paragraph":
        return convertParagraph(node);
      case "heading":
        return convertHeading(node);
      case "bulletList":
        return convertBulletList(node, listDepth);
      case "orderedList":
        return convertOrderedList(node, listDepth);
      case "listItem":
        return convertListItem(node, listDepth);
      case "taskItem":
        return convertTaskItem(node, listDepth);
      case "taskList":
        return convertTaskList(node, listDepth);
      case "blockquote":
        return convertBlockquote(node);
      case "codeBlock":
        return convertCodeBlock(node);
      case "table":
        return convertTableNode(
          node,
          (inline) => inline.map((n) => convertNode(n, 0)).filter((s) => s !== null).join(""),
          (block) => convertNode(block, 0)
        );
      case "horizontalRule":
        return "---";
      case "text":
        return convertTextNode(node);
      case "hardBreak":
        return "\n";
      case "notecoveImage":
        return convertNotecoveImage(node);
      case "notecovePdf":
        return convertNotecoveAttachment(node, "pdf");
      case "notecoveVideo":
        return convertNotecoveAttachment(node, "video");
      case "notecoveFile":
        return convertNotecoveAttachment(node, "file");
      default:
        if (node.content) {
          return node.content.map((n) => convertNode(n, listDepth)).filter((s) => s !== null).join("");
        }
        return null;
    }
  }
  function convertParagraph(node) {
    if (!node.content || node.content.length === 0) {
      return "";
    }
    return node.content.map((n) => convertNode(n, 0)).filter((s) => s !== null).join("");
  }
  function convertHeading(node) {
    const level = node.attrs?.["level"] ?? 1;
    const prefix = "#".repeat(level) + " ";
    if (!node.content || node.content.length === 0) {
      return prefix;
    }
    const text2 = node.content.map((n) => convertNode(n, 0)).filter((s) => s !== null).join("");
    return prefix + text2;
  }
  function convertBulletList(node, listDepth) {
    if (!node.content) return "";
    return node.content.map((item) => {
      const indent = "  ".repeat(listDepth);
      if (item.type === "taskItem") {
        const taskPrefix2 = getTaskPrefix(item);
        const itemContent2 = convertTaskItem(item, listDepth + 1);
        return `${indent}- ${taskPrefix2} ${itemContent2}`;
      }
      const itemContent = convertListItem(item, listDepth + 1);
      return `${indent}- ${itemContent}`;
    }).join("\n");
  }
  function convertOrderedList(node, listDepth) {
    if (!node.content) return "";
    return node.content.map((item, index) => {
      const indent = "  ".repeat(listDepth);
      if (item.type === "taskItem") {
        const taskPrefix2 = getTaskPrefix(item);
        const itemContent2 = convertTaskItem(item, listDepth + 1);
        return `${indent}${index + 1}. ${taskPrefix2} ${itemContent2}`;
      }
      const itemContent = convertListItem(item, listDepth + 1);
      return `${indent}${index + 1}. ${itemContent}`;
    }).join("\n");
  }
  function convertTaskList(node, listDepth) {
    if (!node.content) return "";
    return node.content.map((item) => {
      const indent = "  ".repeat(listDepth);
      const taskPrefix2 = getTaskPrefix(item);
      const itemContent = convertTaskItem(item, listDepth + 1);
      return `${indent}- ${taskPrefix2} ${itemContent}`;
    }).join("\n");
  }
  function convertListItem(node, listDepth) {
    if (!node.content) return "";
    const parts = [];
    for (const child of node.content) {
      if (child.type === "paragraph") {
        const text2 = convertParagraph(child);
        parts.push(text2);
      } else if (child.type === "bulletList" || child.type === "orderedList") {
        const nestedList = convertNode(child, listDepth);
        if (nestedList) {
          parts.push("\n" + nestedList);
        }
      } else {
        const text2 = convertNode(child, listDepth);
        if (text2 !== null) {
          parts.push(text2);
        }
      }
    }
    return parts.join("");
  }
  function getTaskPrefix(node) {
    const checked = node.attrs?.["checked"];
    if (checked === true || checked === "checked") {
      return "[x]";
    } else if (checked === "nope") {
      return "[-]";
    }
    return "[ ]";
  }
  function convertTaskItem(node, listDepth) {
    if (!node.content) return "";
    const parts = [];
    for (const child of node.content) {
      if (child.type === "paragraph") {
        const text2 = convertParagraph(child);
        parts.push(text2);
      } else if (child.type === "bulletList" || child.type === "orderedList" || child.type === "taskList") {
        const nestedList = convertNode(child, listDepth);
        if (nestedList) {
          parts.push("\n" + nestedList);
        }
      } else {
        const text2 = convertNode(child, listDepth);
        if (text2 !== null) {
          parts.push(text2);
        }
      }
    }
    return parts.join("");
  }
  function convertBlockquote(node) {
    if (!node.content) return ">";
    const content = node.content.map((n) => convertNode(n, 0)).filter((s) => s !== null).join("\n");
    return content.split("\n").map((line) => "> " + line).join("\n");
  }
  function convertCodeBlock(node) {
    const language = node.attrs?.["language"] ?? "";
    const code = node.content?.map((n) => n.text ?? "").join("") ?? "";
    return "```" + language + "\n" + code + "\n```";
  }
  function convertTextNode(node) {
    let text2 = node.text ?? "";
    if (node.marks && node.marks.length > 0) {
      for (const mark of node.marks) {
        text2 = applyMark(text2, mark);
      }
    }
    return text2;
  }
  function convertNotecoveImage(node) {
    const imageId = node.attrs?.["imageId"] ?? "";
    const alt = node.attrs?.["alt"] ?? "";
    const caption = node.attrs?.["caption"] ?? "";
    const attachmentId = extractAttachmentId(imageId);
    if (caption) {
      return `![${alt}](${attachmentId} "${caption}")`;
    }
    return `![${alt}](${attachmentId})`;
  }
  function convertNotecoveAttachment(node, _type) {
    const attachmentId = node.attrs?.["attachmentId"] ?? "";
    const filename = node.attrs?.["filename"] ?? null;
    const label = filename || "attachment";
    return `[${label}](${attachmentId})`;
  }
  function applyMark(text2, mark) {
    switch (mark.type) {
      case "bold":
        return `**${text2}**`;
      case "italic":
        return `*${text2}*`;
      case "underline":
        return `<u>${text2}</u>`;
      case "strike":
        return `~~${text2}~~`;
      case "code":
        return `\`${text2}\``;
      case "link": {
        const href = mark.attrs?.["href"];
        if (!href) return text2;
        return `[${text2}](${href})`;
      }
      default:
        return text2;
    }
  }

  // src/ios-bridge/task-operations.ts
  function initializeTask(noteId, opts) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    noteDoc.initializeNote({
      id: opts.id,
      sdId: opts.sdId,
      isTask: true,
      projectId: opts.projectId,
      folderId: opts.folderId,
      created: opts.created,
      modified: opts.modified,
      deleted: false,
      pinned: false,
      title: null,
      stateId: null,
      priority: 3,
      typeId: null,
      parentTaskId: null,
      boardPositions: null,
      listPosition: null,
      folderListPosition: null,
      assigneeId: null
    });
    const update = encodeStateAsUpdate(noteDoc.doc);
    return { updateBase64: uint8ArrayToBase64(update) };
  }
  function extractTaskInfo(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const metadata = noteDoc.metadata;
    const isTask = metadata.get("isTask");
    if (isTask === false) {
      throw new Error(`Note is not a task`);
    }
    const id2 = metadata.get("id") ?? noteId;
    const title = metadata.get("title") || "";
    const folderId = metadata.get("folderId");
    const content = noteDoc.content;
    let previewText = "";
    try {
      const extractText = (elem) => {
        let text2 = "";
        try {
          elem.forEach((child) => {
            if (child instanceof YXmlText) {
              text2 += String(child.toString());
            } else if (child instanceof YXmlElement) {
              text2 += extractText(child);
            }
          });
        } catch (e) {
          console.warn("[extractTaskInfo] Error extracting text from element:", e);
        }
        return text2;
      };
      if (content && typeof content.forEach === "function") {
        content.forEach((item) => {
          if (item instanceof YXmlText) {
            previewText += String(item.toString()) + " ";
          } else if (item instanceof YXmlElement) {
            previewText += extractText(item) + " ";
          }
        });
      }
    } catch (e) {
      console.warn("[extractTaskInfo] Error extracting preview:", e);
    }
    const preview = previewText.trim().slice(0, 200);
    const created = metadata.get("created") ?? 0;
    const modified = metadata.get("modified") ?? 0;
    const deleted = metadata.get("deleted") ?? false;
    const pinned = metadata.get("pinned") ?? false;
    const projectId = metadata.get("projectId");
    const stateId = metadata.get("stateId");
    const typeId = metadata.get("typeId");
    const typeIdsRaw = metadata.get("typeIds");
    const typeIds = typeIdsRaw && typeIdsRaw.length > 0 ? typeIdsRaw : typeId ? [typeId] : [];
    const priority = metadata.get("priority");
    const parentTaskId = metadata.get("parentTaskId");
    const assigneeId = metadata.get("assigneeId") ?? null;
    const relationships = noteDoc.doc.getMap("relationships");
    const blockers = relationships.get("blockers");
    const discoveredFrom = relationships.get("discoveredFrom");
    const blockerCount = blockers ? blockers.length : 0;
    const discoveredFromCount = discoveredFrom ? discoveredFrom.length : 0;
    const childCount = 0;
    let slugPrefix = "unknown";
    if (projectId) {
      for (const [, projectsDoc] of openProjectsDocs) {
        const projects = projectsDoc.extractAllProjects();
        const project = projects.find((p) => p.id === projectId);
        if (project) {
          slugPrefix = project.slugPrefix;
          break;
        }
      }
      if (slugPrefix === "unknown") {
        console.log(`[extractTaskInfo] WARNING: Could not find project ${projectId} in any SD`);
      }
    }
    const encodedId = normalizeUuid(id2);
    const uniquePrefix = encodedId.substring(0, MIN_UNIQUE_PREFIX_LENGTH);
    const rest = encodedId.substring(MIN_UNIQUE_PREFIX_LENGTH);
    const slug = {
      prefix: slugPrefix,
      number: 0,
      // Not used in current format
      short: `${slugPrefix}-${uniquePrefix}`,
      full: `${slugPrefix}-${uniquePrefix}:${rest}`
    };
    return {
      id: id2,
      title,
      preview,
      folderId,
      created,
      modified,
      deleted,
      pinned,
      isTask: true,
      projectId,
      stateId,
      typeId,
      typeIds,
      priority,
      parentTaskId,
      assigneeId,
      slug,
      childCount,
      blockerCount,
      totalBlockerCount: blockerCount,
      // CRDT supplies raw total; iOS DB recompute separates uncompleted
      discoveredFromCount
    };
  }
  function updateTaskTitle(noteId, title) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      noteDoc.metadata.set("title", title);
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function updateTaskState(noteId, stateId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      noteDoc.metadata.set("stateId", stateId);
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function updateTaskPriority(noteId, priority) {
    if (priority < 1 || priority > 5) {
      throw new Error("Priority must be between 1 and 5");
    }
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      noteDoc.metadata.set("priority", priority);
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function updateTaskType(noteId, typeId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      noteDoc.metadata.set("typeId", typeId);
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function updateTaskTypes(noteId, typeIds) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      noteDoc.metadata.set("typeIds", typeIds);
      noteDoc.metadata.set("typeId", typeIds.length > 0 ? typeIds[0] ?? null : null);
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function setTaskParent(noteId, parentTaskId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      noteDoc.metadata.set("parentTaskId", parentTaskId);
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function addBlockingTask(noteId, blockerTaskId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      const relationships = noteDoc.doc.getMap("relationships");
      let blockers = relationships.get("blockers");
      if (!blockers) {
        blockers = new YArray();
        relationships.set("blockers", blockers);
      }
      if (!blockers.toArray().includes(blockerTaskId)) {
        blockers.push([blockerTaskId]);
      }
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function removeBlockingTask(noteId, blockerTaskId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      const relationships = noteDoc.doc.getMap("relationships");
      const blockers = relationships.get("blockers");
      if (blockers) {
        const arr = blockers.toArray();
        const index = arr.indexOf(blockerTaskId);
        if (index !== -1) {
          blockers.delete(index, 1);
        }
      }
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function addDiscoveredFromTask(noteId, sourceTaskId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      const relationships = noteDoc.doc.getMap("relationships");
      let discoveredFrom = relationships.get("discoveredFrom");
      if (!discoveredFrom) {
        discoveredFrom = new YArray();
        relationships.set("discoveredFrom", discoveredFrom);
      }
      if (!discoveredFrom.toArray().includes(sourceTaskId)) {
        discoveredFrom.push([sourceTaskId]);
      }
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function removeDiscoveredFromTask(noteId, sourceTaskId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      const relationships = noteDoc.doc.getMap("relationships");
      const discoveredFrom = relationships.get("discoveredFrom");
      if (discoveredFrom) {
        const arr = discoveredFrom.toArray();
        const index = arr.indexOf(sourceTaskId);
        if (index !== -1) {
          discoveredFrom.delete(index, 1);
        }
      }
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function getTaskRelationships(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const relationships = noteDoc.doc.getMap("relationships");
    const blockers = relationships.get("blockers");
    const discoveredFrom = relationships.get("discoveredFrom");
    return {
      blockerIds: blockers ? blockers.toArray() : [],
      discoveredFromIds: discoveredFrom ? discoveredFrom.toArray() : []
    };
  }
  function updateTaskBoardPosition(noteId, boardId, columnId, position) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.updateBoardPosition(boardId, { columnId, position });
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function removeTaskBoardPosition(noteId, boardId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.updateBoardPosition(boardId, null);
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }
  function extractTaskBoardPositions(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const meta = noteDoc.getMetadata();
    return meta.boardPositions ?? {};
  }
  function computeTaskSlug(taskId, slugPrefix, allProjectTaskIds = []) {
    const encoded = normalizeUuid(taskId);
    const encodedAll = allProjectTaskIds.length > 0 ? allProjectTaskIds.map((id2) => normalizeUuid(id2)) : [encoded];
    const prefixLengths = calculatePerTaskPrefixLengths(encodedAll);
    const prefixLen = prefixLengths.get(encoded) ?? MIN_UNIQUE_PREFIX_LENGTH;
    const uniquePrefix = encoded.substring(0, prefixLen);
    const rest = encoded.substring(prefixLen);
    return {
      short: `${slugPrefix}-${uniquePrefix}`,
      full: `${slugPrefix}-${uniquePrefix}:${rest}`
    };
  }
  function moveTaskToProject(noteId, projectId, stateId, typeId, folderId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      noteDoc.metadata.set("projectId", projectId);
      noteDoc.metadata.set("stateId", stateId);
      noteDoc.metadata.set("typeId", typeId);
      noteDoc.metadata.set("parentTaskId", null);
      noteDoc.metadata.set("folderId", folderId);
      noteDoc.metadata.set("boardPositions", null);
      noteDoc.metadata.set("listPosition", null);
      noteDoc.metadata.set("modified", Date.now());
    }, "user");
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { updateBase64 };
  }

  // src/ios-bridge/comment-serialization.ts
  function serializeCommentThread(thread) {
    console.log("[ios-bridge] serializeCommentThread:", {
      id: thread.id,
      noteId: thread.noteId,
      hasAnchorStart: !!thread.anchorStart,
      hasAnchorEnd: !!thread.anchorEnd
    });
    return {
      id: thread.id,
      noteId: thread.noteId,
      anchorStartBase64: uint8ArrayToBase64(thread.anchorStart),
      anchorEndBase64: uint8ArrayToBase64(thread.anchorEnd),
      originalText: thread.originalText,
      authorId: thread.authorId,
      authorName: thread.authorName,
      authorHandle: thread.authorHandle,
      content: thread.content,
      ...thread.contentJson !== void 0 && { contentJson: thread.contentJson },
      created: thread.created,
      modified: thread.modified,
      resolved: thread.resolved,
      resolvedBy: thread.resolvedBy,
      resolvedAt: thread.resolvedAt
    };
  }
  function deserializeCommentThread(serialized) {
    return {
      noteId: serialized.noteId,
      anchorStart: base64ToUint8Array(serialized.anchorStartBase64),
      anchorEnd: base64ToUint8Array(serialized.anchorEndBase64),
      originalText: serialized.originalText,
      authorId: serialized.authorId,
      authorName: serialized.authorName,
      authorHandle: serialized.authorHandle,
      content: serialized.content,
      ...serialized.contentJson !== void 0 && { contentJson: serialized.contentJson },
      created: serialized.created,
      modified: serialized.modified,
      resolved: serialized.resolved,
      resolvedBy: serialized.resolvedBy,
      resolvedAt: serialized.resolvedAt
    };
  }
  function serializeCommentReply(reply) {
    return {
      id: reply.id,
      threadId: reply.threadId,
      authorId: reply.authorId,
      authorName: reply.authorName,
      authorHandle: reply.authorHandle,
      content: reply.content,
      ...reply.contentJson !== void 0 && { contentJson: reply.contentJson },
      created: reply.created,
      modified: reply.modified
    };
  }
  function serializeCommentReaction(reaction) {
    return {
      id: reaction.id,
      targetType: reaction.targetType,
      targetId: reaction.targetId,
      emoji: reaction.emoji,
      authorId: reaction.authorId,
      authorName: reaction.authorName,
      created: reaction.created
    };
  }

  // src/ios-bridge/comment-operations.ts
  function getCommentThreads(noteId) {
    console.log("[ios-bridge] getCommentThreads called for note:", noteId);
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      console.log("[ios-bridge] getCommentThreads: note not open");
      throw new Error(`Note ${noteId} is not open`);
    }
    console.log("[ios-bridge] getCommentThreads: comments Y.Map size:", noteDoc.comments.size);
    const threads = noteDoc.getCommentThreads();
    console.log("[ios-bridge] getCommentThreads: found", threads.length, "threads");
    if (threads.length > 0) {
      console.log(
        "[ios-bridge] getCommentThreads: first thread id:",
        threads[0].id,
        "noteId:",
        threads[0].noteId
      );
    }
    return threads.map(serializeCommentThread);
  }
  function getCommentReplies(noteId, threadId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const replies = noteDoc.getReplies(threadId);
    return replies.map(serializeCommentReply);
  }
  function getCommentReactions(noteId, threadId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const reactions = noteDoc.getReactions(threadId);
    return reactions.map(serializeCommentReaction);
  }
  function addCommentThread(noteId, thread) {
    console.log("[ios-bridge] addCommentThread: noteId=", noteId);
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      console.log("[ios-bridge] addCommentThread: note not open");
      throw new Error(`Note ${noteId} is not open`);
    }
    console.log("[ios-bridge] addCommentThread: note is open, deserializing thread");
    const sv = encodeStateVector(noteDoc.doc);
    const deserialized = deserializeCommentThread(thread);
    console.log("[ios-bridge] addCommentThread: adding thread to NoteDoc");
    const threadId = noteDoc.addCommentThread(deserialized);
    console.log("[ios-bridge] addCommentThread: created threadId=", threadId);
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { threadId, updateBase64 };
  }
  function updateCommentThread(noteId, threadId, updates) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.updateCommentThread(threadId, updates);
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function deleteCommentThread(noteId, threadId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.deleteCommentThread(threadId);
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function addCommentReply(noteId, threadId, reply) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    const replyId = noteDoc.addReply(threadId, {
      threadId,
      ...reply
    });
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { replyId, updateBase64 };
  }
  function updateCommentReply(noteId, threadId, replyId, content, contentJson) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.updateReply(threadId, replyId, {
      content,
      ...contentJson !== void 0 && { contentJson }
    });
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function deleteCommentReply(noteId, threadId, replyId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.deleteReply(threadId, replyId);
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function addCommentReaction(noteId, reaction) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    const threadId = reaction.targetId;
    const reactionId = noteDoc.addReaction(threadId, reaction);
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    const updateBase64 = uint8ArrayToBase64(update);
    return { reactionId, updateBase64 };
  }
  function removeCommentReaction(noteId, threadId, reactionId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.removeReaction(threadId, reactionId);
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return uint8ArrayToBase64(update);
  }
  function generateCommentId2() {
    return generateCompactId();
  }

  // src/storage/activity-sync.ts
  function parseActivityFilename(filename) {
    if (!filename.endsWith(".log")) return null;
    const baseName = filename.slice(0, -4);
    const isValidIdLength = (s) => s.length >= 10;
    const isTimestamp = (s) => /^\d{13}$/.test(s);
    const dotParts = baseName.split(".");
    if (dotParts.length >= 3) {
      const lastPart = dotParts[dotParts.length - 1];
      const secondLastPart = dotParts[dotParts.length - 2];
      if (lastPart && secondLastPart && isTimestamp(lastPart)) {
        const timestamp = parseInt(lastPart, 10);
        const instanceId = secondLastPart;
        const profileId = dotParts.slice(0, -2).join(".");
        if (isValidIdLength(profileId) && isValidIdLength(instanceId)) {
          return {
            filename,
            profileId,
            instanceId,
            timestamp
          };
        }
      }
    }
    const dotIndex = baseName.lastIndexOf(".");
    if (dotIndex !== -1) {
      const firstPart = baseName.slice(0, dotIndex);
      const secondPart = baseName.slice(dotIndex + 1);
      if (isValidIdLength(firstPart) && isValidIdLength(secondPart)) {
        return {
          filename,
          profileId: firstPart,
          instanceId: secondPart,
          timestamp: null
        };
      }
    }
    const underscoreIndex = baseName.lastIndexOf("_");
    if (underscoreIndex !== -1) {
      const firstPart = baseName.slice(0, underscoreIndex);
      const secondPart = baseName.slice(underscoreIndex + 1);
      if (isValidIdLength(firstPart) && isValidIdLength(secondPart)) {
        return {
          filename,
          profileId: firstPart,
          instanceId: secondPart,
          timestamp: null
        };
      }
    }
    return {
      filename,
      profileId: null,
      instanceId: baseName,
      timestamp: null
    };
  }

  // src/storage/activity-logger.ts
  var DEFAULT_COMPACTION_MAX_ENTRIES = 1e4;
  var KNOWN_ITEM_TYPES = /* @__PURE__ */ new Set([
    "note",
    "task",
    "folder",
    "project",
    "virtual-folder",
    "media-note",
    "media-task",
    "reference"
  ]);
  function compactActivityLogContent(content, maxEntries = DEFAULT_COMPACTION_MAX_ENTRIES) {
    const lines = content.split("\n").filter((l) => l.length > 0);
    if (lines.length <= maxEntries) {
      return null;
    }
    const items = /* @__PURE__ */ new Map();
    for (let lineNo = 0; lineNo < lines.length; lineNo++) {
      const line = lines[lineNo];
      if (!line) continue;
      const parts = line.split("|");
      let key;
      if (parts.length === 3) {
        const possibleItemType = parts[0];
        if (possibleItemType && KNOWN_ITEM_TYPES.has(possibleItemType)) {
          key = `${parts[0]}|${parts[1]}`;
        } else {
          key = `note|${parts[0]}`;
        }
      } else {
        continue;
      }
      items.set(key, { lineNo, line });
    }
    const deduplicatedEntries = Array.from(items.values());
    deduplicatedEntries.sort((a, b) => a.lineNo - b.lineNo);
    const trimmed = deduplicatedEntries.slice(-maxEntries);
    const compactedLines = trimmed.map((entry) => entry.line);
    const compacted = compactedLines.join("\n") + "\n";
    return { compacted, lineCount: trimmed.length };
  }

  // src/ios-bridge/activity-operations.ts
  function processActivityFile(filename, content, ownProfileId, ownInstanceId) {
    const parsed = parseActivityFilename(filename);
    if (!parsed) {
      return [];
    }
    const isOwnFile = parsed.instanceId === ownInstanceId && (parsed.profileId === null || parsed.profileId === ownProfileId);
    if (isOwnFile) {
      return [];
    }
    const otherInstanceId = parsed.instanceId;
    const allLines = content.split("\n");
    const hasTrailingNewline = content.endsWith("\n");
    const lines = hasTrailingNewline ? allLines.filter((l) => l.length > 0) : allLines.slice(0, -1).filter((l) => l.length > 0);
    if (lines.length === 0) {
      return [];
    }
    let lastSeenCount = activityWatermarks.get(filename) ?? 0;
    if (lines.length < lastSeenCount && lastSeenCount > 0) {
      console.log(
        `[ActivitySync] File compaction detected for ${filename} (${lines.length} < ${lastSeenCount}), processing from beginning`
      );
      lastSeenCount = 0;
    }
    const newLines = lines.slice(lastSeenCount);
    const results = [];
    for (const line of newLines) {
      const parts = line.split("|");
      if (parts.length < 2) continue;
      let noteId;
      let sequence;
      let profileId;
      let itemType = null;
      if (parts.length >= 3) {
        const firstPart = parts[0];
        if (firstPart === "note" || firstPart === "task" || firstPart === "folder" || firstPart === "project" || firstPart === "virtual-folder" || firstPart === "media-note" || firstPart === "media-task") {
          itemType = firstPart;
          noteId = parts[1] ?? "";
          const thirdField = parts[2] ?? "0";
          const parsed2 = parseInt(thirdField);
          const isMedia = firstPart === "media-note" || firstPart === "media-task";
          sequence = isNaN(parsed2) && isMedia ? 0 : parsed2;
          profileId = otherInstanceId;
        } else {
          noteId = firstPart ?? "";
          profileId = parts[1] ?? "";
          sequence = parseInt(parts[2] ?? "0");
        }
      } else {
        noteId = parts[0] ?? "";
        if (!noteId) continue;
        const profileSeq = parts[1] ?? "";
        const seqParts = profileSeq.split("_");
        sequence = parseInt(seqParts[seqParts.length - 1] ?? "0");
        profileId = seqParts.slice(0, -1).join("_");
      }
      if (!noteId) continue;
      const effectiveItemType = itemType ?? "note";
      results.push({
        itemType: effectiveItemType,
        itemId: noteId,
        noteId,
        // backward compat alias
        profileId,
        sequence,
        instanceId: otherInstanceId
      });
    }
    if (lines.length > lastSeenCount) {
      activityWatermarks.set(filename, lines.length);
    }
    return results;
  }
  function resetActivityWatermarks() {
    activityWatermarks.clear();
  }
  function getActivityWatermark(filenameOrInstanceId) {
    return activityWatermarks.get(filenameOrInstanceId) ?? 0;
  }
  function compactActivityLog(content, maxEntries) {
    return compactActivityLogContent(content, maxEntries);
  }
  function parseActivityFilename2(filename) {
    const parsed = parseActivityFilename(filename);
    if (!parsed) return null;
    return {
      profileId: parsed.profileId,
      instanceId: parsed.instanceId
    };
  }

  // src/storage/snapshot-cleanup.ts
  var DEFAULT_POLICY = {
    weeklyForWeeks: 4,
    monthlyForMonths: 12
  };
  var MS_PER_DAY = 24 * 60 * 60 * 1e3;
  var MS_PER_WEEK = 7 * MS_PER_DAY;
  function getWeekBoundary(timestamp) {
    const date = new Date(timestamp);
    const dayOfWeek = date.getUTCDay();
    const daysFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - daysFromMonday);
    return date.getTime();
  }
  function getMonthBoundary(timestamp) {
    const date = new Date(timestamp);
    date.setUTCDate(1);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }
  function getYearBoundary(timestamp) {
    const date = new Date(timestamp);
    date.setUTCMonth(0, 1);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }
  function getInstanceKey(snapshot) {
    return snapshot.profileId ? `${snapshot.profileId}|${snapshot.instanceId}` : snapshot.instanceId;
  }
  function selectSnapshotsForRetention(snapshots, now, policy = DEFAULT_POLICY) {
    if (snapshots.length === 0) {
      return /* @__PURE__ */ new Set();
    }
    const retained = /* @__PURE__ */ new Set();
    const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
    const weeklyBoundary = now - policy.weeklyForWeeks * MS_PER_WEEK;
    const monthlyBoundary = getMonthBoundary(
      new Date(now).setUTCMonth(new Date(now).getUTCMonth() - policy.monthlyForMonths)
    );
    const weeklyBuckets = /* @__PURE__ */ new Map();
    const monthlyBuckets = /* @__PURE__ */ new Map();
    const yearlyBuckets = /* @__PURE__ */ new Map();
    const mostRecentPerInstance = /* @__PURE__ */ new Map();
    for (const snapshot of sorted) {
      const instanceKey = getInstanceKey(snapshot);
      mostRecentPerInstance.set(instanceKey, snapshot);
      const ts = snapshot.timestamp;
      if (ts >= weeklyBoundary) {
        const weekBucket = getWeekBoundary(ts);
        if (!weeklyBuckets.has(weekBucket)) {
          weeklyBuckets.set(weekBucket, snapshot.filename);
        }
      } else if (ts >= monthlyBoundary) {
        const monthBucket = getMonthBoundary(ts);
        if (!monthlyBuckets.has(monthBucket)) {
          monthlyBuckets.set(monthBucket, snapshot.filename);
        }
      } else {
        const yearBucket = getYearBoundary(ts);
        if (!yearlyBuckets.has(yearBucket)) {
          yearlyBuckets.set(yearBucket, snapshot.filename);
        }
      }
    }
    for (const snapshot of mostRecentPerInstance.values()) {
      retained.add(snapshot.filename);
    }
    for (const filename of weeklyBuckets.values()) {
      retained.add(filename);
    }
    for (const filename of monthlyBuckets.values()) {
      retained.add(filename);
    }
    for (const filename of yearlyBuckets.values()) {
      retained.add(filename);
    }
    return retained;
  }

  // src/ios-bridge/snapshot-operations.ts
  function createSnapshotForFilesystem(noteId, profileId, instanceId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      console.log(`[ios-bridge] createSnapshotForFilesystem: note ${noteId} not open`);
      return null;
    }
    const documentState = encodeStateAsUpdate(noteDoc.doc);
    const vectorClock = noteVectorClocks.get(noteId) || {};
    const vectorClockEntries = Object.entries(vectorClock).map(
      ([instId, entry]) => ({
        instanceId: instId,
        sequence: entry.sequence,
        offset: entry.offset,
        filename: entry.file
      })
    );
    const snapshotBinary = createSnapshotFile(vectorClockEntries, documentState, true);
    const timestamp = Date.now();
    const filename = `${profileId}.${instanceId}.${timestamp}.snapshot.zst`;
    const data = uint8ArrayToBase64(snapshotBinary);
    console.log(
      `[ios-bridge] createSnapshotForFilesystem: created snapshot for ${noteId}, size=${snapshotBinary.length} bytes, vectorClock entries=${vectorClockEntries.length}`
    );
    return { filename, data };
  }
  function parseSnapshotFromFilesystem(base64Data) {
    try {
      const data = base64ToUint8Array(base64Data);
      const parsed = parseSnapshotFile(data);
      const vectorClock = {};
      for (const entry of parsed.vectorClock) {
        vectorClock[entry.instanceId] = {
          sequence: entry.sequence,
          offset: entry.offset,
          file: entry.filename
        };
      }
      return {
        vectorClock: JSON.stringify(vectorClock),
        documentState: uint8ArrayToBase64(parsed.documentState),
        complete: parsed.complete
      };
    } catch (error) {
      console.log(`[ios-bridge] parseSnapshotFromFilesystem: failed to parse: ${String(error)}`);
      return null;
    }
  }
  function listSnapshotFiles(files) {
    const results = [];
    for (const filename of files) {
      if (filename.endsWith(".snapshot.zst")) {
        const match2 = filename.match(/^(.+)\.(.+)\.(\d+)\.snapshot\.zst$/);
        if (match2 && match2[1] && match2[2] && match2[3]) {
          results.push({
            filename,
            profileId: match2[1],
            instanceId: match2[2],
            timestamp: parseInt(match2[3], 10)
          });
          continue;
        }
      }
      if (filename.endsWith(".snapshot")) {
        const match2 = filename.match(/^(.+)_(\d+)\.snapshot$/);
        if (match2 && match2[1] && match2[2]) {
          results.push({
            filename,
            profileId: null,
            instanceId: match2[1],
            timestamp: parseInt(match2[2], 10)
          });
        }
      }
    }
    results.sort((a, b) => b.timestamp - a.timestamp);
    return results;
  }
  function generateSnapshotFilename(profileId, instanceId, timestamp) {
    return `${profileId}.${instanceId}.${timestamp}.snapshot.zst`;
  }
  function selectSnapshotsForRetention2(files, nowMs, policy) {
    const snapshots = [];
    for (const filename of files) {
      if (filename.endsWith(".snapshot.zst")) {
        const match2 = filename.match(/^(.+)\.(.+)\.(\d+)\.snapshot\.zst$/);
        if (match2 && match2[1] && match2[2] && match2[3]) {
          snapshots.push({
            filename,
            path: filename,
            // Not used for selection, just required by interface
            profileId: match2[1],
            instanceId: match2[2],
            timestamp: parseInt(match2[3], 10),
            size: 0
            // Not used for selection
          });
          continue;
        }
      }
      if (filename.endsWith(".snapshot")) {
        const match2 = filename.match(/^(.+)_(\d+)\.snapshot$/);
        if (match2 && match2[1] && match2[2]) {
          snapshots.push({
            filename,
            path: filename,
            profileId: null,
            instanceId: match2[1],
            timestamp: parseInt(match2[2], 10),
            size: 0
          });
        }
      }
    }
    const retentionPolicy = policy ? { weeklyForWeeks: policy.weeklyForWeeks, monthlyForMonths: policy.monthlyForMonths } : void 0;
    const retainedSet = selectSnapshotsForRetention(snapshots, nowMs, retentionPolicy);
    return Array.from(retainedSet);
  }
  function parseLogFilename(filename) {
    return parseLogFilenameHelper(filename);
  }

  // src/database/types.ts
  var RECENTLY_DELETED_FOLDER_ID = "recently-deleted";
  var RECENTLY_DELETED_FOLDER_PREFIX = "recently-deleted:";
  function getRecentlyDeletedFolderId(sdId) {
    return sdId ? `${RECENTLY_DELETED_FOLDER_PREFIX}${sdId}` : RECENTLY_DELETED_FOLDER_ID;
  }
  function isRecentlyDeletedFolder(folderId) {
    if (!folderId) return false;
    return folderId === RECENTLY_DELETED_FOLDER_ID || folderId.startsWith(RECENTLY_DELETED_FOLDER_PREFIX);
  }

  // src/ios-bridge/utility-operations.ts
  function _extractTags(text2) {
    const tagRegex = /#([a-zA-Z0-9_-]+)/g;
    const tags = [];
    let match2;
    while ((match2 = tagRegex.exec(text2)) !== null) {
      if (match2[1]) {
        tags.push(match2[1]);
      }
    }
    return tags;
  }
  function _buildFolderPath(folderId, folders) {
    const pathParts = [];
    let currentId = folderId;
    while (currentId) {
      const folder = folders.find((f) => f.id === currentId);
      if (!folder) break;
      pathParts.unshift(folder.name);
      currentId = folder.parentId;
    }
    return pathParts.join(" / ");
  }
  function _getFolderPathForNote(folderId, sdName, folders) {
    const parts = [];
    if (sdName) {
      parts.push(sdName);
    }
    if (folderId) {
      const folderPath = _buildFolderPath(folderId, folders);
      if (folderPath) {
        parts.push(folderPath);
      }
    }
    return parts.length > 0 ? parts.join(" / ") : null;
  }
  function getLogHeaderSize() {
    return LOG_HEADER_SIZE;
  }
  function generateLogFilename(profileId, instanceId, timestamp) {
    return `${profileId}.${instanceId}.${timestamp}.crdtlog`;
  }
  function generateNoteId() {
    return generateBase32Id();
  }
  function clearDocumentCache() {
    for (const doc2 of openNotes.values()) {
      doc2.destroy();
    }
    openNotes.clear();
    noteRefCounts.clear();
    noteVectorClocks.clear();
    for (const folderTree of openFolderTrees.values()) {
      folderTree.destroy();
    }
    openFolderTrees.clear();
    for (const projectsDoc of openProjectsDocs.values()) {
      projectsDoc.destroy();
    }
    openProjectsDocs.clear();
  }
  function getOpenDocumentCount() {
    return openNotes.size + openFolderTrees.size + openProjectsDocs.size;
  }
  function extractTags(text2) {
    return _extractTags(text2);
  }
  function buildFolderPath(folderId, folders) {
    return _buildFolderPath(folderId, folders);
  }
  function getFolderPathForNote(folderId, sdName, folders) {
    return _getFolderPathForNote(folderId, sdName, folders);
  }
  function getRecentlyDeletedFolderId2(sdId) {
    console.log("[ios-bridge] getRecentlyDeletedFolderId called with sdId:", sdId);
    const result = getRecentlyDeletedFolderId(sdId);
    console.log("[ios-bridge] getRecentlyDeletedFolderId returning:", result);
    return result;
  }
  function isRecentlyDeletedFolder2(folderId) {
    return isRecentlyDeletedFolder(folderId);
  }

  // ../../node_modules/.pnpm/fzstd@0.1.1/node_modules/fzstd/esm/index.mjs
  var ab = ArrayBuffer;
  var u8 = Uint8Array;
  var u16 = Uint16Array;
  var i16 = Int16Array;
  var i32 = Int32Array;
  var slc = function(v, s, e) {
    if (u8.prototype.slice)
      return u8.prototype.slice.call(v, s, e);
    if (s == null || s < 0)
      s = 0;
    if (e == null || e > v.length)
      e = v.length;
    var n = new u8(e - s);
    n.set(v.subarray(s, e));
    return n;
  };
  var fill = function(v, n, s, e) {
    if (u8.prototype.fill)
      return u8.prototype.fill.call(v, n, s, e);
    if (s == null || s < 0)
      s = 0;
    if (e == null || e > v.length)
      e = v.length;
    for (; s < e; ++s)
      v[s] = n;
    return v;
  };
  var cpw = function(v, t, s, e) {
    if (u8.prototype.copyWithin)
      return u8.prototype.copyWithin.call(v, t, s, e);
    if (s == null || s < 0)
      s = 0;
    if (e == null || e > v.length)
      e = v.length;
    while (s < e) {
      v[t++] = v[s++];
    }
  };
  var ec = [
    "invalid zstd data",
    "window size too large (>2046MB)",
    "invalid block type",
    "FSE accuracy too high",
    "match distance too far back",
    "unexpected EOF"
  ];
  var err = function(ind, msg, nt) {
    var e = new Error(msg || ec[ind]);
    e.code = ind;
    if (Error.captureStackTrace)
      Error.captureStackTrace(e, err);
    if (!nt)
      throw e;
    return e;
  };
  var rb = function(d, b, n) {
    var i = 0, o = 0;
    for (; i < n; ++i)
      o |= d[b++] << (i << 3);
    return o;
  };
  var b4 = function(d, b) {
    return (d[b] | d[b + 1] << 8 | d[b + 2] << 16 | d[b + 3] << 24) >>> 0;
  };
  var rzfh = function(dat, w) {
    var n3 = dat[0] | dat[1] << 8 | dat[2] << 16;
    if (n3 == 3126568 && dat[3] == 253) {
      var flg = dat[4];
      var ss = flg >> 5 & 1, cc = flg >> 2 & 1, df = flg & 3, fcf = flg >> 6;
      if (flg & 8)
        err(0);
      var bt = 6 - ss;
      var db = df == 3 ? 4 : df;
      var di = rb(dat, bt, db);
      bt += db;
      var fsb = fcf ? 1 << fcf : ss;
      var fss = rb(dat, bt, fsb) + (fcf == 1 && 256);
      var ws = fss;
      if (!ss) {
        var wb = 1 << 10 + (dat[5] >> 3);
        ws = wb + (wb >> 3) * (dat[5] & 7);
      }
      if (ws > 2145386496)
        err(1);
      var buf = new u8((w == 1 ? fss || ws : w ? 0 : ws) + 12);
      buf[0] = 1, buf[4] = 4, buf[8] = 8;
      return {
        b: bt + fsb,
        y: 0,
        l: 0,
        d: di,
        w: w && w != 1 ? w : buf.subarray(12),
        e: ws,
        o: new i32(buf.buffer, 0, 3),
        u: fss,
        c: cc,
        m: Math.min(131072, ws)
      };
    } else if ((n3 >> 4 | dat[3] << 20) == 25481893) {
      return b4(dat, 4) + 8;
    }
    err(0);
  };
  var msb = function(val) {
    var bits = 0;
    for (; 1 << bits <= val; ++bits)
      ;
    return bits - 1;
  };
  var rfse = function(dat, bt, mal) {
    var tpos = (bt << 3) + 4;
    var al = (dat[bt] & 15) + 5;
    if (al > mal)
      err(3);
    var sz = 1 << al;
    var probs = sz, sym = -1, re = -1, i = -1, ht = sz;
    var buf = new ab(512 + (sz << 2));
    var freq = new i16(buf, 0, 256);
    var dstate = new u16(buf, 0, 256);
    var nstate = new u16(buf, 512, sz);
    var bb1 = 512 + (sz << 1);
    var syms = new u8(buf, bb1, sz);
    var nbits = new u8(buf, bb1 + sz);
    while (sym < 255 && probs > 0) {
      var bits = msb(probs + 1);
      var cbt = tpos >> 3;
      var msk = (1 << bits + 1) - 1;
      var val = (dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (tpos & 7) & msk;
      var msk1fb = (1 << bits) - 1;
      var msv = msk - probs - 1;
      var sval = val & msk1fb;
      if (sval < msv)
        tpos += bits, val = sval;
      else {
        tpos += bits + 1;
        if (val > msk1fb)
          val -= msv;
      }
      freq[++sym] = --val;
      if (val == -1) {
        probs += val;
        syms[--ht] = sym;
      } else
        probs -= val;
      if (!val) {
        do {
          var rbt = tpos >> 3;
          re = (dat[rbt] | dat[rbt + 1] << 8) >> (tpos & 7) & 3;
          tpos += 2;
          sym += re;
        } while (re == 3);
      }
    }
    if (sym > 255 || probs)
      err(0);
    var sympos = 0;
    var sstep = (sz >> 1) + (sz >> 3) + 3;
    var smask = sz - 1;
    for (var s = 0; s <= sym; ++s) {
      var sf = freq[s];
      if (sf < 1) {
        dstate[s] = -sf;
        continue;
      }
      for (i = 0; i < sf; ++i) {
        syms[sympos] = s;
        do {
          sympos = sympos + sstep & smask;
        } while (sympos >= ht);
      }
    }
    if (sympos)
      err(0);
    for (i = 0; i < sz; ++i) {
      var ns = dstate[syms[i]]++;
      var nb = nbits[i] = al - msb(ns);
      nstate[i] = (ns << nb) - sz;
    }
    return [tpos + 7 >> 3, {
      b: al,
      s: syms,
      n: nbits,
      t: nstate
    }];
  };
  var rhu = function(dat, bt) {
    var i = 0, wc = -1;
    var buf = new u8(292), hb = dat[bt];
    var hw = buf.subarray(0, 256);
    var rc = buf.subarray(256, 268);
    var ri = new u16(buf.buffer, 268);
    if (hb < 128) {
      var _a = rfse(dat, bt + 1, 6), ebt = _a[0], fdt = _a[1];
      bt += hb;
      var epos = ebt << 3;
      var lb = dat[bt];
      if (!lb)
        err(0);
      var st1 = 0, st2 = 0, btr1 = fdt.b, btr2 = btr1;
      var fpos = (++bt << 3) - 8 + msb(lb);
      for (; ; ) {
        fpos -= btr1;
        if (fpos < epos)
          break;
        var cbt = fpos >> 3;
        st1 += (dat[cbt] | dat[cbt + 1] << 8) >> (fpos & 7) & (1 << btr1) - 1;
        hw[++wc] = fdt.s[st1];
        fpos -= btr2;
        if (fpos < epos)
          break;
        cbt = fpos >> 3;
        st2 += (dat[cbt] | dat[cbt + 1] << 8) >> (fpos & 7) & (1 << btr2) - 1;
        hw[++wc] = fdt.s[st2];
        btr1 = fdt.n[st1];
        st1 = fdt.t[st1];
        btr2 = fdt.n[st2];
        st2 = fdt.t[st2];
      }
      if (++wc > 255)
        err(0);
    } else {
      wc = hb - 127;
      for (; i < wc; i += 2) {
        var byte = dat[++bt];
        hw[i] = byte >> 4;
        hw[i + 1] = byte & 15;
      }
      ++bt;
    }
    var wes = 0;
    for (i = 0; i < wc; ++i) {
      var wt = hw[i];
      if (wt > 11)
        err(0);
      wes += wt && 1 << wt - 1;
    }
    var mb = msb(wes) + 1;
    var ts = 1 << mb;
    var rem = ts - wes;
    if (rem & rem - 1)
      err(0);
    hw[wc++] = msb(rem) + 1;
    for (i = 0; i < wc; ++i) {
      var wt = hw[i];
      ++rc[hw[i] = wt && mb + 1 - wt];
    }
    var hbuf = new u8(ts << 1);
    var syms = hbuf.subarray(0, ts), nb = hbuf.subarray(ts);
    ri[mb] = 0;
    for (i = mb; i > 0; --i) {
      var pv = ri[i];
      fill(nb, i, pv, ri[i - 1] = pv + rc[i] * (1 << mb - i));
    }
    if (ri[0] != ts)
      err(0);
    for (i = 0; i < wc; ++i) {
      var bits = hw[i];
      if (bits) {
        var code = ri[bits];
        fill(syms, i, code, ri[bits] = code + (1 << mb - bits));
      }
    }
    return [bt, {
      n: nb,
      b: mb,
      s: syms
    }];
  };
  var dllt = rfse(/* @__PURE__ */ new u8([
    81,
    16,
    99,
    140,
    49,
    198,
    24,
    99,
    12,
    33,
    196,
    24,
    99,
    102,
    102,
    134,
    70,
    146,
    4
  ]), 0, 6)[1];
  var dmlt = rfse(/* @__PURE__ */ new u8([
    33,
    20,
    196,
    24,
    99,
    140,
    33,
    132,
    16,
    66,
    8,
    33,
    132,
    16,
    66,
    8,
    33,
    68,
    68,
    68,
    68,
    68,
    68,
    68,
    68,
    36,
    9
  ]), 0, 6)[1];
  var doct = rfse(/* @__PURE__ */ new u8([
    32,
    132,
    16,
    66,
    102,
    70,
    68,
    68,
    68,
    68,
    36,
    73,
    2
  ]), 0, 5)[1];
  var b2bl = function(b, s) {
    var len = b.length, bl = new i32(len);
    for (var i = 0; i < len; ++i) {
      bl[i] = s;
      s += 1 << b[i];
    }
    return bl;
  };
  var llb = /* @__PURE__ */ new u8((/* @__PURE__ */ new i32([
    0,
    0,
    0,
    0,
    16843009,
    50528770,
    134678020,
    202050057,
    269422093
  ])).buffer, 0, 36);
  var llbl = /* @__PURE__ */ b2bl(llb, 0);
  var mlb = /* @__PURE__ */ new u8((/* @__PURE__ */ new i32([
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    16843009,
    50528770,
    117769220,
    185207048,
    252579084,
    16
  ])).buffer, 0, 53);
  var mlbl = /* @__PURE__ */ b2bl(mlb, 3);
  var dhu = function(dat, out, hu) {
    var len = dat.length, ss = out.length, lb = dat[len - 1], msk = (1 << hu.b) - 1, eb = -hu.b;
    if (!lb)
      err(0);
    var st = 0, btr = hu.b, pos = (len << 3) - 8 + msb(lb) - btr, i = -1;
    for (; pos > eb && i < ss; ) {
      var cbt = pos >> 3;
      var val = (dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (pos & 7);
      st = (st << btr | val) & msk;
      out[++i] = hu.s[st];
      pos -= btr = hu.n[st];
    }
    if (pos != eb || i + 1 != ss)
      err(0);
  };
  var dhu4 = function(dat, out, hu) {
    var bt = 6;
    var ss = out.length, sz1 = ss + 3 >> 2, sz2 = sz1 << 1, sz3 = sz1 + sz2;
    dhu(dat.subarray(bt, bt += dat[0] | dat[1] << 8), out.subarray(0, sz1), hu);
    dhu(dat.subarray(bt, bt += dat[2] | dat[3] << 8), out.subarray(sz1, sz2), hu);
    dhu(dat.subarray(bt, bt += dat[4] | dat[5] << 8), out.subarray(sz2, sz3), hu);
    dhu(dat.subarray(bt), out.subarray(sz3), hu);
  };
  var rzb = function(dat, st, out) {
    var _a;
    var bt = st.b;
    var b0 = dat[bt], btype = b0 >> 1 & 3;
    st.l = b0 & 1;
    var sz = b0 >> 3 | dat[bt + 1] << 5 | dat[bt + 2] << 13;
    var ebt = (bt += 3) + sz;
    if (btype == 1) {
      if (bt >= dat.length)
        return;
      st.b = bt + 1;
      if (out) {
        fill(out, dat[bt], st.y, st.y += sz);
        return out;
      }
      return fill(new u8(sz), dat[bt]);
    }
    if (ebt > dat.length)
      return;
    if (btype == 0) {
      st.b = ebt;
      if (out) {
        out.set(dat.subarray(bt, ebt), st.y);
        st.y += sz;
        return out;
      }
      return slc(dat, bt, ebt);
    }
    if (btype == 2) {
      var b3 = dat[bt], lbt = b3 & 3, sf = b3 >> 2 & 3;
      var lss = b3 >> 4, lcs = 0, s4 = 0;
      if (lbt < 2) {
        if (sf & 1)
          lss |= dat[++bt] << 4 | (sf & 2 && dat[++bt] << 12);
        else
          lss = b3 >> 3;
      } else {
        s4 = sf;
        if (sf < 2)
          lss |= (dat[++bt] & 63) << 4, lcs = dat[bt] >> 6 | dat[++bt] << 2;
        else if (sf == 2)
          lss |= dat[++bt] << 4 | (dat[++bt] & 3) << 12, lcs = dat[bt] >> 2 | dat[++bt] << 6;
        else
          lss |= dat[++bt] << 4 | (dat[++bt] & 63) << 12, lcs = dat[bt] >> 6 | dat[++bt] << 2 | dat[++bt] << 10;
      }
      ++bt;
      var buf = out ? out.subarray(st.y, st.y + st.m) : new u8(st.m);
      var spl = buf.length - lss;
      if (lbt == 0)
        buf.set(dat.subarray(bt, bt += lss), spl);
      else if (lbt == 1)
        fill(buf, dat[bt++], spl);
      else {
        var hu = st.h;
        if (lbt == 2) {
          var hud = rhu(dat, bt);
          lcs += bt - (bt = hud[0]);
          st.h = hu = hud[1];
        } else if (!hu)
          err(0);
        (s4 ? dhu4 : dhu)(dat.subarray(bt, bt += lcs), buf.subarray(spl), hu);
      }
      var ns = dat[bt++];
      if (ns) {
        if (ns == 255)
          ns = (dat[bt++] | dat[bt++] << 8) + 32512;
        else if (ns > 127)
          ns = ns - 128 << 8 | dat[bt++];
        var scm = dat[bt++];
        if (scm & 3)
          err(0);
        var dts = [dmlt, doct, dllt];
        for (var i = 2; i > -1; --i) {
          var md = scm >> (i << 1) + 2 & 3;
          if (md == 1) {
            var rbuf = new u8([0, 0, dat[bt++]]);
            dts[i] = {
              s: rbuf.subarray(2, 3),
              n: rbuf.subarray(0, 1),
              t: new u16(rbuf.buffer, 0, 1),
              b: 0
            };
          } else if (md == 2) {
            _a = rfse(dat, bt, 9 - (i & 1)), bt = _a[0], dts[i] = _a[1];
          } else if (md == 3) {
            if (!st.t)
              err(0);
            dts[i] = st.t[i];
          }
        }
        var _b = st.t = dts, mlt = _b[0], oct = _b[1], llt = _b[2];
        var lb = dat[ebt - 1];
        if (!lb)
          err(0);
        var spos = (ebt << 3) - 8 + msb(lb) - llt.b, cbt = spos >> 3, oubt = 0;
        var lst = (dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << llt.b) - 1;
        cbt = (spos -= oct.b) >> 3;
        var ost = (dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << oct.b) - 1;
        cbt = (spos -= mlt.b) >> 3;
        var mst = (dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << mlt.b) - 1;
        for (++ns; --ns; ) {
          var llc = llt.s[lst];
          var lbtr = llt.n[lst];
          var mlc = mlt.s[mst];
          var mbtr = mlt.n[mst];
          var ofc = oct.s[ost];
          var obtr = oct.n[ost];
          cbt = (spos -= ofc) >> 3;
          var ofp = 1 << ofc;
          var off = ofp + ((dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16 | dat[cbt + 3] << 24) >>> (spos & 7) & ofp - 1);
          cbt = (spos -= mlb[mlc]) >> 3;
          var ml = mlbl[mlc] + ((dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (spos & 7) & (1 << mlb[mlc]) - 1);
          cbt = (spos -= llb[llc]) >> 3;
          var ll = llbl[llc] + ((dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (spos & 7) & (1 << llb[llc]) - 1);
          cbt = (spos -= lbtr) >> 3;
          lst = llt.t[lst] + ((dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << lbtr) - 1);
          cbt = (spos -= mbtr) >> 3;
          mst = mlt.t[mst] + ((dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << mbtr) - 1);
          cbt = (spos -= obtr) >> 3;
          ost = oct.t[ost] + ((dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << obtr) - 1);
          if (off > 3) {
            st.o[2] = st.o[1];
            st.o[1] = st.o[0];
            st.o[0] = off -= 3;
          } else {
            var idx = off - (ll != 0);
            if (idx) {
              off = idx == 3 ? st.o[0] - 1 : st.o[idx];
              if (idx > 1)
                st.o[2] = st.o[1];
              st.o[1] = st.o[0];
              st.o[0] = off;
            } else
              off = st.o[0];
          }
          for (var i = 0; i < ll; ++i) {
            buf[oubt + i] = buf[spl + i];
          }
          oubt += ll, spl += ll;
          var stin = oubt - off;
          if (stin < 0) {
            var len = -stin;
            var bs = st.e + stin;
            if (len > ml)
              len = ml;
            for (var i = 0; i < len; ++i) {
              buf[oubt + i] = st.w[bs + i];
            }
            oubt += len, ml -= len, stin = 0;
          }
          for (var i = 0; i < ml; ++i) {
            buf[oubt + i] = buf[stin + i];
          }
          oubt += ml;
        }
        if (oubt != spl) {
          while (spl < buf.length) {
            buf[oubt++] = buf[spl++];
          }
        } else
          oubt = buf.length;
        if (out)
          st.y += oubt;
        else
          buf = slc(buf, 0, oubt);
      } else if (out) {
        st.y += lss;
        if (spl) {
          for (var i = 0; i < lss; ++i) {
            buf[i] = buf[spl + i];
          }
        }
      } else if (spl)
        buf = slc(buf, spl);
      st.b = ebt;
      return buf;
    }
    err(2);
  };
  var cct = function(bufs, ol) {
    if (bufs.length == 1)
      return bufs[0];
    var buf = new u8(ol);
    for (var i = 0, b = 0; i < bufs.length; ++i) {
      var chk = bufs[i];
      buf.set(chk, b);
      b += chk.length;
    }
    return buf;
  };
  function decompress(dat, buf) {
    var bufs = [], nb = +!buf;
    var bt = 0, ol = 0;
    for (; dat.length; ) {
      var st = rzfh(dat, nb || buf);
      if (typeof st == "object") {
        if (nb) {
          buf = null;
          if (st.w.length == st.u) {
            bufs.push(buf = st.w);
            ol += st.u;
          }
        } else {
          bufs.push(buf);
          st.e = 0;
        }
        for (; !st.l; ) {
          var blk = rzb(dat, st, buf);
          if (!blk)
            err(5);
          if (buf)
            st.e = st.y;
          else {
            bufs.push(blk);
            ol += blk.length;
            cpw(st.w, 0, blk.length);
            st.w.set(blk, st.w.length - blk.length);
          }
        }
        bt = st.b + st.c * 4;
      } else
        bt = st;
      dat = dat.subarray(bt);
    }
    return cct(bufs, ol);
  }

  // src/ios-bridge/zstd-operations.ts
  function decompressZstd(base64Data) {
    const data = base64ToUint8Array(base64Data);
    const decompressed = decompress(data);
    return uint8ArrayToBase64(decompressed);
  }
  function isZstdCompressed(base64Data) {
    const data = base64ToUint8Array(base64Data);
    if (data.length < 4) return false;
    return data[0] === 40 && data[1] === 181 && data[2] === 47 && data[3] === 253;
  }

  // src/ios-bridge/polling-operations.ts
  function pollingGroupAdd(inputJson) {
    const parsed = JSON.parse(inputJson);
    const input = {
      itemId: parsed.itemId,
      itemType: parsed.itemType,
      sdId: parsed.sdId,
      expectedSequences: new Map(
        Object.entries(parsed.expectedSequences ?? {}).map(([k, v]) => [k, v])
      ),
      reason: parsed.reason
    };
    pollingGroup.add(input);
  }
  function pollingGroupRemove(itemId, itemType, sdId) {
    pollingGroup.remove(itemId, itemType, sdId);
  }
  function pollingGroupGetNextBatch(maxCount) {
    const batch = pollingGroup.getNextBatch(maxCount);
    const serialized = batch.map((entry) => ({
      itemId: entry.itemId,
      itemType: entry.itemType,
      sdId: entry.sdId,
      expectedSequences: Object.fromEntries(entry.expectedSequences),
      caughtUpSequences: entry.caughtUpSequences ? Array.from(entry.caughtUpSequences) : [],
      addedAt: entry.addedAt,
      lastPolledAt: entry.lastPolledAt,
      reason: entry.reason,
      priority: entry.priority,
      hasBeenPolled: entry.hasBeenPolled
    }));
    return JSON.stringify(serialized);
  }
  function pollingGroupMarkPolled(itemId, itemType, sdId, wasHit) {
    pollingGroup.markPolled(itemId, itemType, sdId, wasHit);
  }
  function pollingGroupCheckExitCriteria(itemId, itemType, sdId) {
    const shouldExit = pollingGroup.checkExitCriteria(itemId, itemType, sdId);
    if (shouldExit) {
      pollingGroup.remove(itemId, itemType, sdId);
    }
    return shouldExit;
  }
  function pollingGroupSetOpenItems(sdId, itemType, itemIdsJson) {
    const itemIds = JSON.parse(itemIdsJson);
    pollingGroup.setOpenItems(sdId, itemType, new Set(itemIds));
  }
  function pollingGroupSetItemsInLists(sdId, itemType, itemIdsJson) {
    const itemIds = JSON.parse(itemIdsJson);
    pollingGroup.setItemsInLists(sdId, itemType, new Set(itemIds));
  }
  function pollingGroupGetStatus() {
    return JSON.stringify(pollingGroup.getStatus());
  }
  function pollingGroupClear() {
    pollingGroup.clear();
  }
  function pollingGroupRunFullRepoll(itemsJson) {
    const items = JSON.parse(itemsJson);
    for (const item of items) {
      pollingGroup.add({
        itemId: item.itemId,
        itemType: item.itemType,
        sdId: item.sdId,
        expectedSequences: /* @__PURE__ */ new Map(),
        reason: "full-repoll"
      });
    }
  }

  // src/ios-bridge/log-format-operations.ts
  function createLogFileFromUpdate(updateBase64, timestamp, sequence) {
    const updateData = base64ToUint8Array(updateBase64);
    const logFile = createLogFile([{ timestamp, sequence, data: updateData }]);
    return uint8ArrayToBase64(logFile);
  }
  function createLogRecordFromUpdate(updateBase64, timestamp, sequence) {
    const updateData = base64ToUint8Array(updateBase64);
    const record = writeLogRecord(timestamp, sequence, updateData);
    return uint8ArrayToBase64(record);
  }

  // src/filters/sql-filter-builder.ts
  function buildFilterSQL(config, noteIdColumn = "n.id") {
    const mandatoryClauses = [];
    const mandatoryParams = [];
    const userClauses = [];
    const userParams = [];
    let joins = "";
    let cte = "";
    mandatoryClauses.push("n.deleted = 0");
    if (config.noteIdAllowList && config.noteIdAllowList.length > 0) {
      const placeholders = config.noteIdAllowList.map(() => "?").join(", ");
      mandatoryClauses.push(`${noteIdColumn} IN (${placeholders})`);
      mandatoryParams.push(...config.noteIdAllowList);
    } else if (config.noteIdAllowList?.length === 0) {
      mandatoryClauses.push("0 = 1");
    }
    buildFolderFilter(config, mandatoryClauses, mandatoryParams, (c) => {
      cte = c;
    });
    buildTagFilter(config, noteIdColumn, userClauses, userParams);
    const ftsJoin = buildTextSearchFilter(config, noteIdColumn, userClauses, userParams);
    if (ftsJoin) {
      joins = ftsJoin;
    }
    buildDateFilters(config, userClauses, userParams);
    if (config.itemTypes.includes("task") && config.task) {
      buildTaskFilters(config.task, userClauses, userParams);
    }
    let userWhere = "";
    if (userClauses.length > 0) {
      const combiner = config.combineMode === "or" ? " OR " : " AND ";
      userWhere = userClauses.join(combiner);
    }
    let where = mandatoryClauses.join(" AND ");
    if (userWhere) {
      if (config.combineMode === "or" && userClauses.length > 1) {
        where += ` AND (${userWhere})`;
      } else {
        where += ` AND ${userWhere}`;
      }
    }
    return {
      where,
      params: [...mandatoryParams, ...userParams],
      joins,
      cte,
      itemTypes: [...config.itemTypes],
      ftsRequired: joins !== ""
    };
  }
  function buildFolderFilter(config, clauses, params2, setCte) {
    const folderIds = config.folderIds;
    if (!folderIds || folderIds.length === 0) {
      return;
    }
    if (config.includeSubfolders) {
      const placeholders = folderIds.map(() => "?").join(", ");
      setCte(
        `WITH RECURSIVE folder_tree AS (SELECT id FROM folders WHERE id IN (${placeholders}) UNION ALL SELECT f.id FROM folders f JOIN folder_tree ft ON f.parent_id = ft.id WHERE f.deleted = 0)`
      );
      params2.push(...folderIds);
      clauses.push("n.folder_id IN (SELECT id FROM folder_tree)");
    } else {
      const placeholders = folderIds.map(() => "?").join(", ");
      clauses.push(`n.folder_id IN (${placeholders})`);
      params2.push(...folderIds);
    }
  }
  function buildTagFilter(config, noteIdColumn, clauses, params2) {
    if (!config.tagFilter) {
      return;
    }
    const includeNames = config.tagFilter.includeTagNames?.filter((n) => n.length > 0) ?? [];
    const excludeNames = config.tagFilter.excludeTagNames?.filter((n) => n.length > 0) ?? [];
    const includeIds = includeNames.length === 0 ? config.tagFilter.includeTagIds?.filter((id2) => id2.length > 0) ?? [] : [];
    const excludeIds = excludeNames.length === 0 ? config.tagFilter.excludeTagIds?.filter((id2) => id2.length > 0) ?? [] : [];
    if (includeNames.length === 0 && excludeNames.length === 0 && includeIds.length === 0 && excludeIds.length === 0) {
      return;
    }
    if (includeNames.length > 0) {
      const placeholders = includeNames.map(() => "?").join(", ");
      clauses.push(
        `${noteIdColumn} IN (SELECT nt.note_id FROM note_tags nt INNER JOIN tags t ON nt.tag_id = t.id WHERE t.name IN (${placeholders}) GROUP BY nt.note_id HAVING COUNT(DISTINCT nt.tag_id) = ?)`
      );
      params2.push(...includeNames, includeNames.length);
    }
    if (excludeNames.length > 0) {
      const placeholders = excludeNames.map(() => "?").join(", ");
      clauses.push(
        `${noteIdColumn} NOT IN (SELECT nt.note_id FROM note_tags nt INNER JOIN tags t ON nt.tag_id = t.id WHERE t.name IN (${placeholders}))`
      );
      params2.push(...excludeNames);
    }
    if (includeIds.length > 0) {
      const placeholders = includeIds.map(() => "?").join(", ");
      clauses.push(
        `${noteIdColumn} IN (SELECT note_id FROM note_tags WHERE tag_id IN (${placeholders}) GROUP BY note_id HAVING COUNT(DISTINCT tag_id) = ?)`
      );
      params2.push(...includeIds, includeIds.length);
    }
    if (excludeIds.length > 0) {
      const placeholders = excludeIds.map(() => "?").join(", ");
      clauses.push(
        `${noteIdColumn} NOT IN (SELECT note_id FROM note_tags WHERE tag_id IN (${placeholders}))`
      );
      params2.push(...excludeIds);
    }
  }
  function buildTextSearchFilter(config, noteIdColumn, clauses, params2) {
    if (!config.textSearch || config.textSearch.trim().length === 0) {
      return null;
    }
    let searchTerm = config.textSearch.trim();
    searchTerm = searchTerm.replace(/#(\w+)/g, "__hashtag__$1");
    searchTerm = searchTerm.replace(/\/(\w+)/g, "__slash__$1");
    const fts5SpecialChars = /[/@:.^$(){}[\]\\|!&~<>'\-,;%?=`+]/;
    searchTerm = searchTerm.split(/\s+/).filter((word2) => word2.length > 0).map((word2) => {
      if (word2.startsWith('"') && word2.endsWith('"')) return word2;
      if (word2.includes("*")) return word2;
      if (fts5SpecialChars.test(word2)) {
        const escaped = word2.replace(/"/g, '""');
        return word2.length >= 3 ? `"${escaped}"*` : `"${escaped}"`;
      }
      return word2.length >= 3 ? `${word2}*` : word2;
    }).join(" ");
    if (!searchTerm) return null;
    clauses.push(`notes_fts MATCH ?`);
    params2.push(searchTerm);
    return `INNER JOIN notes_fts ON notes_fts.note_id = ${noteIdColumn}`;
  }
  function buildDateFilters(config, clauses, params2) {
    if (config.createdAfter !== null) {
      clauses.push("n.created >= ?");
      params2.push(config.createdAfter);
    }
    if (config.createdBefore !== null) {
      clauses.push("n.created <= ?");
      params2.push(config.createdBefore);
    }
    if (config.modifiedAfter !== null) {
      clauses.push("n.modified >= ?");
      params2.push(config.modifiedAfter);
    }
    if (config.modifiedBefore !== null) {
      clauses.push("n.modified <= ?");
      params2.push(config.modifiedBefore);
    }
  }
  function buildTaskFilters(task, clauses, params2) {
    if (task.statesByProject && Object.keys(task.statesByProject).length > 0) {
      const orParts = [];
      for (const [projectId, stateIds] of Object.entries(task.statesByProject)) {
        if (stateIds.length === 0) {
          orParts.push(`t.project_id = ?`);
          params2.push(projectId);
        } else {
          const placeholders = stateIds.map(() => "?").join(", ");
          orParts.push(`(t.project_id = ? AND t.state_id IN (${placeholders}))`);
          params2.push(projectId, ...stateIds);
        }
      }
      clauses.push(`(${orParts.join(" OR ")})`);
    } else {
      if (task.projectIds && task.projectIds.length > 0) {
        const placeholders = task.projectIds.map(() => "?").join(", ");
        clauses.push(`t.project_id IN (${placeholders})`);
        params2.push(...task.projectIds);
      }
      if (task.stateIds && task.stateIds.length > 0) {
        const placeholders = task.stateIds.map(() => "?").join(", ");
        clauses.push(`t.state_id IN (${placeholders})`);
        params2.push(...task.stateIds);
      }
    }
    if (task.isTerminal != null) {
      clauses.push(
        `EXISTS (SELECT 1 FROM project_states ps WHERE ps.id = t.state_id AND ps.project_id = t.project_id AND ps.is_terminal = ?)`
      );
      params2.push(task.isTerminal ? 1 : 0);
    }
    if (task.typesByProject && Object.keys(task.typesByProject).length > 0) {
      const orParts = [];
      for (const [projectId, typeIds] of Object.entries(task.typesByProject)) {
        if (typeIds.length > 0) {
          const placeholders = typeIds.map(() => "?").join(", ");
          orParts.push(`(t.project_id = ? AND t.type_id IN (${placeholders}))`);
          params2.push(projectId, ...typeIds);
        }
      }
      if (orParts.length > 0) {
        clauses.push(`(${orParts.join(" OR ")})`);
      }
    } else if (task.typeIds && task.typeIds.length > 0) {
      const placeholders = task.typeIds.map(() => "?").join(", ");
      clauses.push(`t.type_id IN (${placeholders})`);
      params2.push(...task.typeIds);
    }
    if (task.minPriority != null) {
      clauses.push("t.priority >= ?");
      params2.push(task.minPriority);
    }
    if (task.maxPriority != null) {
      clauses.push("t.priority <= ?");
      params2.push(task.maxPriority);
    }
    if (task.hasParent != null) {
      clauses.push(task.hasParent ? "t.parent_task_id IS NOT NULL" : "t.parent_task_id IS NULL");
    }
    if (task.hasChildren != null) {
      if (task.hasChildren) {
        clauses.push("EXISTS (SELECT 1 FROM tasks child WHERE child.parent_task_id = t.note_id)");
      } else {
        clauses.push("NOT EXISTS (SELECT 1 FROM tasks child WHERE child.parent_task_id = t.note_id)");
      }
    }
    if (task.hasBlockers != null) {
      if (task.hasBlockers) {
        clauses.push(
          `EXISTS (SELECT 1 FROM task_relationships tr WHERE tr.task_id = t.note_id AND tr.relationship_type = 'blocks')`
        );
      } else {
        clauses.push(
          `NOT EXISTS (SELECT 1 FROM task_relationships tr WHERE tr.task_id = t.note_id AND tr.relationship_type = 'blocks')`
        );
      }
    }
    if (task.hasUncompletedBlockers != null) {
      if (task.hasUncompletedBlockers) {
        clauses.push(
          `EXISTS (SELECT 1 FROM task_relationships tr JOIN tasks bt ON tr.related_task_id = bt.note_id JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id WHERE tr.task_id = t.note_id AND tr.relationship_type = 'blocks' AND bps.is_terminal = 0)`
        );
      } else {
        clauses.push(
          `NOT EXISTS (SELECT 1 FROM task_relationships tr JOIN tasks bt ON tr.related_task_id = bt.note_id JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id WHERE tr.task_id = t.note_id AND tr.relationship_type = 'blocks' AND bps.is_terminal = 0)`
        );
      }
    }
  }

  // src/filters/sql-sort-builder.ts
  function buildSortSQL(config, context) {
    const orderParts = [];
    let joins = "";
    const params2 = [];
    orderParts.push("n.pinned DESC");
    const primary = buildSortExpression(config.field, config.direction, context);
    orderParts.push(primary.expression);
    if (primary.join) {
      joins = primary.join;
    }
    params2.push(...primary.params);
    if (config.secondaryField) {
      const secondaryDir = config.secondaryDirection ?? "asc";
      const secondary = buildSortExpression(config.secondaryField, secondaryDir, context);
      orderParts.push(secondary.expression);
      if (secondary.join && !joins) {
        joins = secondary.join;
      }
      params2.push(...secondary.params);
    }
    return {
      orderBy: orderParts.join(", "),
      joins,
      params: params2
    };
  }
  function buildSortExpression(field, direction, context) {
    const dir = direction.toUpperCase();
    switch (field) {
      case "title":
        return { expression: `n.title COLLATE NOCASE ${dir}`, params: [] };
      case "created":
        return { expression: `n.created ${dir}`, params: [] };
      case "modified":
        return { expression: `n.modified ${dir}`, params: [] };
      case "state":
        return { expression: `t.state_id ${dir}`, params: [] };
      case "priority":
        return { expression: `t.priority ${dir}`, params: [] };
      case "type":
        return { expression: `t.type_id ${dir}`, params: [] };
      case "project":
        return { expression: `t.project_id ${dir}`, params: [] };
      case "manual":
        return buildManualSort(dir, context);
      default:
        return { expression: `n.modified ${dir}`, params: [] };
    }
  }
  function buildManualSort(direction, context) {
    if (context?.type === "smart-folder") {
      return {
        expression: `sfip.position ${direction} NULLS LAST`,
        join: `LEFT JOIN smart_folder_item_positions sfip ON sfip.item_id = n.id AND sfip.smart_folder_id = ?`,
        params: [context.smartFolderId]
      };
    }
    return {
      expression: `n.list_position ${direction} NULLS LAST`,
      params: []
    };
  }

  // src/ios-bridge/smart-folder-operations.ts
  function createSmartFoldersDoc(sdId) {
    if (openSmartFolderDocs.has(sdId)) {
      return;
    }
    const doc2 = SmartFolderDoc.create(sdId);
    openSmartFolderDocs.set(sdId, doc2);
  }
  function loadSmartFoldersDoc(sdId, stateBase64) {
    if (openSmartFolderDocs.has(sdId)) {
      throw new Error(`SmartFolderDoc for SD ${sdId} is already open`);
    }
    const stateBytes = base64ToUint8Array(stateBase64);
    const doc2 = SmartFolderDoc.fromUpdate(sdId, stateBytes);
    openSmartFolderDocs.set(sdId, doc2);
  }
  function applySmartFoldersLogFile(sdId, logFileBase64, filename) {
    let doc2 = openSmartFolderDocs.get(sdId);
    if (!doc2) {
      doc2 = SmartFolderDoc.create(sdId);
      openSmartFolderDocs.set(sdId, doc2);
    }
    const logFileBytes = base64ToUint8Array(logFileBase64);
    if (logFileBytes.length < 5) {
      return 0;
    }
    const magic = logFileBytes[0] << 24 | logFileBytes[1] << 16 | logFileBytes[2] << 8 | logFileBytes[3];
    const version = logFileBytes[4];
    if (magic !== 1313033287 || version !== 1) {
      return 0;
    }
    let instanceId = null;
    let startSequence = 0;
    let clock;
    if (filename) {
      const parsed = parseLogFilenameHelper(filename);
      if (parsed) {
        instanceId = parsed.instanceId;
        clock = smartFolderVectorClocks.get(sdId);
        if (!clock) {
          clock = {};
          smartFolderVectorClocks.set(sdId, clock);
        }
        const existingEntry = clock[instanceId];
        if (existingEntry && existingEntry.file === filename) {
          startSequence = existingEntry.sequence;
        } else if (existingEntry && isLogFileCoveredByClock(filename, existingEntry.file)) {
          return 0;
        }
      }
    }
    let offset = 5;
    let appliedCount = 0;
    let maxSequence = startSequence;
    while (offset < logFileBytes.length) {
      try {
        const lengthResult = decodeVarintAt(logFileBytes, offset);
        const payloadLength = lengthResult.value;
        offset += lengthResult.bytesRead;
        if (payloadLength === 0) break;
        if (offset + payloadLength > logFileBytes.length) break;
        offset += 8;
        const sequenceResult = decodeVarintAt(logFileBytes, offset);
        const sequence = sequenceResult.value;
        offset += sequenceResult.bytesRead;
        const dataLength = payloadLength - 8 - sequenceResult.bytesRead;
        const updateData = logFileBytes.slice(offset, offset + dataLength);
        offset += dataLength;
        if (instanceId && sequence <= startSequence) {
          continue;
        }
        applyUpdate(doc2.doc, updateData, "remote");
        appliedCount++;
        if (sequence > maxSequence) {
          maxSequence = sequence;
        }
      } catch {
        break;
      }
    }
    if (instanceId && clock && maxSequence > startSequence) {
      clock[instanceId] = {
        sequence: maxSequence,
        offset: logFileBytes.length,
        file: filename
      };
    }
    return appliedCount;
  }
  function applySmartFoldersUpdate(sdId, updateBase64) {
    const doc2 = openSmartFolderDocs.get(sdId);
    if (!doc2) {
      throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
    }
    const updateBytes = base64ToUint8Array(updateBase64);
    applyUpdate(doc2.doc, updateBytes, "remote");
  }
  function getSmartFoldersState(sdId) {
    const doc2 = openSmartFolderDocs.get(sdId);
    if (!doc2) {
      throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
    }
    const state = encodeStateAsUpdate(doc2.doc);
    return uint8ArrayToBase64(state);
  }
  function extractSmartFolders(sdId) {
    const doc2 = openSmartFolderDocs.get(sdId);
    if (!doc2) {
      throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
    }
    const folders = doc2.getAllFolders();
    return folders.map((f) => ({
      id: f.id,
      name: f.name,
      icon: f.icon,
      filterJson: JSON.stringify(f.filter),
      sortJson: JSON.stringify(f.sort),
      sdId: f.sdId,
      created: f.created,
      modified: f.modified,
      deleted: f.deleted
    }));
  }
  function closeSmartFoldersDoc(sdId) {
    const doc2 = openSmartFolderDocs.get(sdId);
    if (doc2) {
      doc2.destroy();
      openSmartFolderDocs.delete(sdId);
      smartFolderVectorClocks.delete(sdId);
    }
  }
  function getSmartFoldersVectorClock(sdId) {
    const vc = smartFolderVectorClocks.get(sdId);
    if (!vc || Object.keys(vc).length === 0) return null;
    return JSON.stringify(vc);
  }
  function getSmartFoldersStateBase64(sdId) {
    const doc2 = openSmartFolderDocs.get(sdId);
    if (!doc2) return null;
    const state = encodeStateAsUpdate(doc2.doc);
    return uint8ArrayToBase64(state);
  }
  function createSmartFolder(sdId, name, icon, filterJson, sortJson) {
    const doc2 = openSmartFolderDocs.get(sdId);
    if (!doc2) {
      throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
    }
    let updateBytes = null;
    const updateHandler = (update) => {
      updateBytes = update;
    };
    doc2.doc.on("update", updateHandler);
    try {
      const folder = doc2.createFolder({
        name,
        icon,
        sdId,
        filter: JSON.parse(filterJson),
        sort: JSON.parse(sortJson)
      });
      if (!updateBytes) {
        throw new Error("No update captured from createFolder");
      }
      if (doc2.hasEntryCountViolation()) {
        throw new Error(
          `[CRDT-INTEGRITY] SmartFolderDoc entry count violation after createFolder (${doc2.getEntryCount()} < ${doc2.getEntryCountHighWaterMark()}). Refusing to persist to prevent data loss.`
        );
      }
      return {
        folderId: folder.id,
        updateBase64: uint8ArrayToBase64(updateBytes)
      };
    } finally {
      doc2.doc.off("update", updateHandler);
    }
  }
  function updateSmartFolder(sdId, folderId, name, icon, filterJson, sortJson) {
    const doc2 = openSmartFolderDocs.get(sdId);
    if (!doc2) {
      throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
    }
    let updateBytes = null;
    const updateHandler = (update) => {
      updateBytes = update;
    };
    doc2.doc.on("update", updateHandler);
    try {
      const updates = {};
      if (name !== null) updates.name = name;
      if (icon !== null)
        updates.icon = icon;
      if (filterJson !== null) updates.filter = JSON.parse(filterJson);
      if (sortJson !== null) updates.sort = JSON.parse(sortJson);
      doc2.updateFolder(folderId, updates);
      if (!updateBytes) {
        throw new Error("No update captured from updateFolder");
      }
      if (doc2.hasEntryCountViolation()) {
        throw new Error(
          `[CRDT-INTEGRITY] SmartFolderDoc entry count violation after updateFolder (${doc2.getEntryCount()} < ${doc2.getEntryCountHighWaterMark()}). Refusing to persist to prevent data loss.`
        );
      }
      return uint8ArrayToBase64(updateBytes);
    } finally {
      doc2.doc.off("update", updateHandler);
    }
  }
  function deleteSmartFolder(sdId, folderId) {
    const doc2 = openSmartFolderDocs.get(sdId);
    if (!doc2) {
      throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
    }
    let updateBytes = null;
    const updateHandler = (update) => {
      updateBytes = update;
    };
    doc2.doc.on("update", updateHandler);
    try {
      doc2.deleteFolder(folderId);
      if (!updateBytes) {
        throw new Error("No update captured from deleteFolder");
      }
      if (doc2.hasEntryCountViolation()) {
        throw new Error(
          `[CRDT-INTEGRITY] SmartFolderDoc entry count violation after deleteFolder (${doc2.getEntryCount()} < ${doc2.getEntryCountHighWaterMark()}). Refusing to persist to prevent data loss.`
        );
      }
      return uint8ArrayToBase64(updateBytes);
    } finally {
      doc2.doc.off("update", updateHandler);
    }
  }
  var IOS_NOTE_COLUMNS = "n.id, n.title, n.sd_id, n.folder_id, n.created, n.modified, n.deleted, n.pinned, n.content_preview, n.content_text";
  function getCteParamsIOS(filter) {
    if (!filter.cte) return [];
    const placeholderCount = (filter.cte.match(/\?/g) || []).length;
    return filter.params.slice(0, placeholderCount);
  }
  function getNonCteParamsIOS(filter) {
    if (!filter.cte) return [...filter.params];
    const placeholderCount = (filter.cte.match(/\?/g) || []).length;
    return filter.params.slice(placeholderCount);
  }
  function buildSmartFolderQueryForIOS(filterJson, sortJson, sdId) {
    const filter = JSON.parse(filterJson);
    const sort = JSON.parse(sortJson);
    const filterResult = buildFilterSQL(filter);
    const sortResult = buildSortSQL(sort);
    const hasNotes = filter.itemTypes.includes("note");
    const hasTasks = filter.itemTypes.includes("task");
    const parts = [];
    const params2 = [];
    if (filterResult.cte) {
      parts.push(filterResult.cte);
      params2.push(...getCteParamsIOS(filterResult));
    }
    parts.push(`SELECT ${IOS_NOTE_COLUMNS}`);
    if (filterResult.ftsRequired) {
      parts.push("FROM notes_fts");
      parts.push("INNER JOIN notes n ON notes_fts.note_id = n.id");
    } else {
      parts.push("FROM notes n");
      if (filterResult.joins) {
        parts.push(filterResult.joins);
      }
    }
    const whereParts = [`n.sd_id = ?`];
    params2.push(sdId);
    if (hasNotes && !hasTasks) {
      whereParts.push("NOT EXISTS (SELECT 1 FROM tasks _t WHERE _t.note_id = n.id)");
    } else if (hasTasks && !hasNotes) {
      whereParts.push("EXISTS (SELECT 1 FROM tasks _t WHERE _t.note_id = n.id)");
    }
    whereParts.push(filterResult.where);
    params2.push(...getNonCteParamsIOS(filterResult));
    parts.push(`WHERE ${whereParts.join(" AND ")}`);
    parts.push(`ORDER BY ${sortResult.orderBy}`);
    const sql = parts.join(" ");
    return JSON.stringify({ sql, params: params2 });
  }

  // src/markdown/prosemirror-to-yjs.ts
  function prosemirrorJsonToYXmlFragment(json, fragment) {
    const doc2 = fragment.doc;
    if (!doc2) {
      throw new Error("Y.XmlFragment must be part of a Y.Doc");
    }
    doc2.transact(() => {
      while (fragment.length > 0) {
        fragment.delete(0, 1);
      }
      if (json.content) {
        insertNodesIntoParent(fragment, json.content);
      }
    }, "user");
  }
  function appendProsemirrorJsonToYXmlFragment(json, fragment) {
    const doc2 = fragment.doc;
    if (!doc2) {
      throw new Error("Y.XmlFragment must be part of a Y.Doc");
    }
    doc2.transact(() => {
      if (json.content) {
        insertNodesIntoParent(fragment, json.content);
      }
    }, "user");
  }
  function insertNodesIntoParent(parent, nodes) {
    let textBuffer = [];
    const typesToInsert = [];
    const flushTextBuffer = () => {
      if (textBuffer.length > 0) {
        const xmlText = createPopulatedXmlText(textBuffer);
        typesToInsert.push(xmlText);
        textBuffer = [];
      }
    };
    for (const node of nodes) {
      if (node.type === "text") {
        textBuffer.push(node);
      } else {
        flushTextBuffer();
        const element2 = createPopulatedXmlElement(node);
        typesToInsert.push(element2);
      }
    }
    flushTextBuffer();
    if (typesToInsert.length > 0) {
      parent.insert(parent.length, typesToInsert);
    }
  }
  function createPopulatedXmlElement(node) {
    const element2 = new YXmlElement(node.type);
    if (node.attrs) {
      for (const [key, value] of Object.entries(node.attrs)) {
        if (value !== void 0 && value !== null) {
          element2.setAttribute(key, value);
        }
      }
    }
    if (node.content && node.content.length > 0) {
      const children = createChildTypes(node.content);
      if (children.length > 0) {
        element2.insert(0, children);
      }
    }
    return element2;
  }
  function createChildTypes(nodes) {
    const types = [];
    let textBuffer = [];
    const flushTextBuffer = () => {
      if (textBuffer.length > 0) {
        types.push(createPopulatedXmlText(textBuffer));
        textBuffer = [];
      }
    };
    for (const node of nodes) {
      if (node.type === "text") {
        textBuffer.push(node);
      } else {
        flushTextBuffer();
        types.push(createPopulatedXmlElement(node));
      }
    }
    flushTextBuffer();
    return types;
  }
  function createPopulatedXmlText(textNodes) {
    const xmlText = new YXmlText();
    const delta = [];
    for (const node of textNodes) {
      if (!node.text) continue;
      const nodeAttributes = marksToAttributes(node.marks || []);
      if (Object.keys(nodeAttributes).length > 0) {
        delta.push({ insert: node.text, attributes: nodeAttributes });
      } else {
        delta.push({ insert: node.text });
      }
    }
    if (delta.length > 0) {
      xmlText.applyDelta(delta);
    }
    return xmlText;
  }
  function marksToAttributes(marks) {
    const attributes = {};
    for (const mark of marks) {
      attributes[mark.type] = mark.attrs && Object.keys(mark.attrs).length > 0 ? mark.attrs : {};
    }
    return attributes;
  }

  // src/ios-bridge/simple-markdown-to-prosemirror.ts
  function tokenizeInline(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      if (src[i] === "`") {
        const end = src.indexOf("`", i + 1);
        if (end !== -1) {
          tokens.push({ kind: "code", text: src.slice(i + 1, end) });
          i = end + 1;
          continue;
        }
      }
      if (src.startsWith("**", i)) {
        const end = src.indexOf("**", i + 2);
        if (end !== -1) {
          tokens.push({ kind: "bold", text: src.slice(i + 2, end) });
          i = end + 2;
          continue;
        }
      }
      if (src[i] === "*" && src[i + 1] !== "*") {
        const end = src.indexOf("*", i + 1);
        if (end !== -1 && src[end + 1] !== "*") {
          tokens.push({ kind: "italic", text: src.slice(i + 1, end) });
          i = end + 1;
          continue;
        }
      }
      if (src.startsWith("~~", i)) {
        const end = src.indexOf("~~", i + 2);
        if (end !== -1) {
          tokens.push({ kind: "strike", text: src.slice(i + 2, end) });
          i = end + 2;
          continue;
        }
      }
      if (src[i] === "[") {
        const closeBracket = src.indexOf("]", i + 1);
        if (closeBracket !== -1 && src[closeBracket + 1] === "(") {
          const closeParen = src.indexOf(")", closeBracket + 2);
          if (closeParen !== -1) {
            tokens.push({
              kind: "link",
              text: src.slice(i + 1, closeBracket),
              href: src.slice(closeBracket + 2, closeParen)
            });
            i = closeParen + 1;
            continue;
          }
        }
      }
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === "`" || src[j] === "*" || src[j] === "~" || src[j] === "[") break;
        if (src.startsWith("**", j) || src.startsWith("~~", j)) break;
        j++;
      }
      tokens.push({ kind: "text", text: src.slice(i, j) });
      i = j;
    }
    return tokens;
  }
  function inlineTokensToPmNodes(tokens) {
    return tokens.filter((t) => t.text !== "").map((t) => {
      const marks = [];
      if (t.kind === "bold") marks.push({ type: "bold" });
      if (t.kind === "italic") marks.push({ type: "italic" });
      if (t.kind === "strike") marks.push({ type: "strike" });
      if (t.kind === "code") marks.push({ type: "code" });
      if (t.kind === "link") marks.push({ type: "link", attrs: { href: t.href } });
      return {
        type: "text",
        text: t.text,
        marks: marks.length > 0 ? marks : void 0
      };
    });
  }
  function parseInline(text2) {
    if (!text2) return [];
    const tokens = tokenizeInline(text2);
    return inlineTokensToPmNodes(tokens);
  }
  function isBlockStart(line) {
    return /^#{1,6}\s/.test(line) || line.startsWith("```") || line.startsWith("> ") || /^[-*+]\s/.test(line) || /^\d+\.\s/.test(line) || line.startsWith("---") || line.trim() === "";
  }
  function simpleMarkdownToProsemirror(markdown) {
    const lines = markdown.split("\n");
    const content = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (line.trim() === "") {
        i++;
        continue;
      }
      if (/^---+$/.test(line.trim())) {
        content.push({ type: "horizontalRule" });
        i++;
        continue;
      }
      const headingMatch = line.match(/^(#{1,6})\s+(.*)/);
      if (headingMatch) {
        content.push({
          type: "heading",
          attrs: { level: headingMatch[1].length },
          content: parseInline(headingMatch[2].trim())
        });
        i++;
        continue;
      }
      if (line.startsWith("```")) {
        const language = line.slice(3).trim() || null;
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].startsWith("```")) {
          codeLines.push(lines[i]);
          i++;
        }
        i++;
        content.push({
          type: "codeBlock",
          attrs: { language },
          content: codeLines.length > 0 ? [{ type: "text", text: codeLines.join("\n") }] : []
        });
        continue;
      }
      if (line.startsWith("> ")) {
        const quoteText = line.slice(2);
        content.push({
          type: "blockquote",
          content: [{ type: "paragraph", content: parseInline(quoteText) }]
        });
        i++;
        continue;
      }
      if (/^[-*+]\s/.test(line)) {
        const items = [];
        while (i < lines.length && /^[-*+]\s/.test(lines[i])) {
          const text2 = lines[i].replace(/^[-*+]\s/, "");
          items.push({
            type: "listItem",
            content: [{ type: "paragraph", content: parseInline(text2) }]
          });
          i++;
        }
        content.push({ type: "bulletList", content: items });
        continue;
      }
      if (/^\d+\.\s/.test(line)) {
        const items = [];
        const startNum = parseInt(line.match(/^(\d+)\./)[1], 10);
        while (i < lines.length && /^\d+\.\s/.test(lines[i])) {
          const text2 = lines[i].replace(/^\d+\.\s/, "");
          items.push({
            type: "listItem",
            content: [{ type: "paragraph", content: parseInline(text2) }]
          });
          i++;
        }
        content.push({ type: "orderedList", attrs: { start: startNum }, content: items });
        continue;
      }
      const paraLines = [];
      while (i < lines.length && lines[i].trim() !== "" && !isBlockStart(lines[i])) {
        paraLines.push(lines[i]);
        i++;
      }
      if (paraLines.length > 0) {
        const text2 = paraLines.join(" ");
        const inline = parseInline(text2);
        content.push({ type: "paragraph", content: inline.length > 0 ? inline : void 0 });
      }
    }
    if (content.length === 0) {
      content.push({ type: "paragraph" });
    }
    return { type: "doc", content };
  }

  // src/ios-bridge/markdown-bridge-operations.ts
  function yjsFragmentToProsemirrorJson(fragment) {
    const children = [];
    fragment.forEach((child) => {
      if (child instanceof YXmlElement) {
        const node = xmlElementToJsonContent(child);
        if (node !== null) children.push(node);
      }
    });
    return { type: "doc", content: children };
  }
  function xmlElementToJsonContent(elem) {
    const tagName = elem.nodeName;
    const attrs = elem.getAttributes();
    const children = [];
    elem.forEach((child) => {
      if (child instanceof YXmlText) {
        const node = xmlTextToJsonContent(child);
        if (node !== null) children.push(node);
      } else if (child instanceof YXmlElement) {
        const node = xmlElementToJsonContent(child);
        if (node !== null) children.push(node);
      }
    });
    switch (tagName) {
      case "paragraph":
        return { type: "paragraph", content: children.length > 0 ? children : void 0 };
      case "heading":
        return { type: "heading", attrs: { level: attrs["level"] ?? 1 }, content: children };
      case "bulletList":
        return { type: "bulletList", content: children };
      case "orderedList":
        return { type: "orderedList", attrs: { start: attrs["start"] ?? 1 }, content: children };
      case "taskList":
        return { type: "taskList", content: children };
      case "listItem":
        return { type: "listItem", content: children };
      case "taskItem":
        return { type: "taskItem", attrs: { checked: attrs["checked"] ?? false }, content: children };
      case "codeBlock":
        return {
          type: "codeBlock",
          attrs: { language: attrs["language"] ?? null },
          content: children
        };
      case "blockquote":
        return { type: "blockquote", content: children };
      case "horizontalRule":
        return { type: "horizontalRule" };
      case "hardBreak":
        return { type: "hardBreak" };
      default:
        return null;
    }
  }
  function xmlTextToJsonContent(xmlText) {
    const text2 = xmlText.toString();
    if (text2 === null || text2 === void 0) return null;
    const rawAttrs = xmlText.getAttributes();
    const marks = [];
    if (rawAttrs["bold"]) marks.push({ type: "bold" });
    if (rawAttrs["italic"]) marks.push({ type: "italic" });
    if (rawAttrs["underline"]) marks.push({ type: "underline" });
    if (rawAttrs["strike"]) marks.push({ type: "strike" });
    if (rawAttrs["code"]) marks.push({ type: "code" });
    if (rawAttrs["link"] && rawAttrs["href"]) {
      marks.push({ type: "link", attrs: { href: rawAttrs["href"] } });
    }
    return {
      type: "text",
      text: text2,
      marks: marks.length > 0 ? marks : void 0
    };
  }
  function replaceNoteContentWithMarkdown(noteId, markdownText) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const pmJson = simpleMarkdownToProsemirror(markdownText);
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      prosemirrorJsonToYXmlFragment(pmJson, noteDoc.content);
    });
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return { updateBase64: uint8ArrayToBase64(update) };
  }
  function appendMarkdownToNote(noteId, markdownText) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const pmJson = simpleMarkdownToProsemirror(markdownText);
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      appendProsemirrorJsonToYXmlFragment(pmJson, noteDoc.content);
    });
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return { updateBase64: uint8ArrayToBase64(update) };
  }
  function getNoteContentAsMarkdown(noteId) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const pmJson = yjsFragmentToProsemirrorJson(noteDoc.content);
    return prosemirrorToMarkdown(pmJson);
  }

  // src/ios-bridge/plaintext-bridge-operations.ts
  function textToProsemirrorJson(text2) {
    const paragraphs = text2.split(/\n\n+/).map((block) => block.trim()).filter((block) => block.length > 0);
    const content = paragraphs.length > 0 ? paragraphs.map((block) => ({
      type: "paragraph",
      content: [{ type: "text", text: block }]
    })) : [{ type: "paragraph" }];
    return { type: "doc", content };
  }
  function replaceNoteContentWithText(noteId, text2) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const pmJson = textToProsemirrorJson(text2);
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      prosemirrorJsonToYXmlFragment(pmJson, noteDoc.content);
    });
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return { updateBase64: uint8ArrayToBase64(update) };
  }
  function appendTextToNote(noteId, text2) {
    const noteDoc = openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const pmJson = textToProsemirrorJson(text2);
    const sv = encodeStateVector(noteDoc.doc);
    noteDoc.doc.transact(() => {
      appendProsemirrorJsonToYXmlFragment(pmJson, noteDoc.content);
    });
    const update = encodeStateAsUpdate(noteDoc.doc, sv);
    return { updateBase64: uint8ArrayToBase64(update) };
  }

  // src/ios-bridge/index.ts
  var bridge = {
    // ==================== Markdown Bridge Operations ====================
    replaceNoteContentWithMarkdown,
    appendMarkdownToNote,
    getNoteContentAsMarkdown,
    // ==================== Plain-text Bridge Operations ====================
    replaceNoteContentWithText,
    appendTextToNote,
    // ==================== Note Operations ====================
    createNote,
    initializeNote,
    applyUpdate: applyUpdate2,
    applyLogFile,
    applyLogFileWithTracking,
    applyMultipleLogFiles,
    getDocumentState,
    getNoteStateVector,
    getMissingNoteUpdates,
    extractTitle,
    extractContent,
    extractContentAsHTML,
    insertParagraph,
    extractNoteMetadata,
    extractHeadings,
    extractImageReferences,
    closeNote,
    isNoteOpen,
    getVectorClock,
    moveNoteToFolder,
    setPinned,
    markNoteDeleted,
    markNoteRestored,
    loadNoteFromCache,
    shouldApplyLogFile,
    // ==================== Folder Operations ====================
    createFolderTree,
    loadFolderTree,
    applyFolderTreeUpdate,
    applyFolderTreeLogFile,
    getFolderTreeState,
    closeFolderTree,
    extractFolders,
    createFolder,
    renameFolder,
    deleteFolder,
    moveFolder,
    reorderFolder,
    generateFolderId,
    getFolderVectorClock,
    // ==================== Project Operations ====================
    createProjectsDoc,
    createProjectsDocWithGuid,
    loadProjectsDoc,
    applyProjectsLogFile,
    applyProjectsUpdate,
    getProjectsState,
    extractProjects,
    createProject,
    updateProject,
    addProjectState,
    updateProjectState,
    removeProjectState,
    addProjectType,
    updateProjectType,
    removeProjectType,
    deleteProject,
    restoreProject,
    purgeProject,
    closeProjectsDoc,
    getProjectsVectorClock,
    // Board CRUD
    addBoard,
    updateBoard,
    removeBoard,
    // Column CRUD
    addBoardColumn,
    updateBoardColumn,
    removeBoardColumn,
    reorderBoardColumns,
    // ==================== Task Operations ====================
    initializeTask,
    extractTaskInfo,
    computeTaskSlug,
    updateTaskTitle,
    updateTaskState,
    updateTaskPriority,
    updateTaskType,
    updateTaskTypes,
    setTaskParent,
    addBlockingTask,
    removeBlockingTask,
    addDiscoveredFromTask,
    removeDiscoveredFromTask,
    getTaskRelationships,
    // Task Board Position Operations
    updateTaskBoardPosition,
    removeTaskBoardPosition,
    extractTaskBoardPositions,
    // Task Move Operations
    moveTaskToProject,
    // ==================== Comment Operations ====================
    getCommentThreads,
    getCommentReplies,
    getCommentReactions,
    addCommentThread,
    updateCommentThread,
    deleteCommentThread,
    addCommentReply,
    updateCommentReply,
    deleteCommentReply,
    addCommentReaction,
    removeCommentReaction,
    generateCommentId: generateCommentId2,
    // ==================== Activity Sync Operations ====================
    processActivityFile,
    resetActivityWatermarks,
    getActivityWatermark,
    compactActivityLog,
    parseActivityFilename: parseActivityFilename2,
    // ==================== Snapshot Operations ====================
    createSnapshotForFilesystem,
    parseSnapshotFromFilesystem,
    listSnapshotFiles,
    generateSnapshotFilename,
    selectSnapshotsForRetention: selectSnapshotsForRetention2,
    parseLogFilename,
    // ==================== Utility Operations ====================
    getLogHeaderSize,
    generateLogFilename,
    generateNoteId,
    clearDocumentCache,
    getOpenDocumentCount,
    extractTags,
    buildFolderPath,
    getFolderPathForNote,
    getRecentlyDeletedFolderId: getRecentlyDeletedFolderId2,
    isRecentlyDeletedFolder: isRecentlyDeletedFolder2,
    // ==================== Log Format Operations ====================
    createLogFileFromUpdate,
    createLogRecordFromUpdate,
    // ==================== Zstd Operations ====================
    decompressZstd,
    isZstdCompressed,
    // ==================== Smart Folder Operations ====================
    createSmartFoldersDoc,
    loadSmartFoldersDoc,
    applySmartFoldersLogFile,
    applySmartFoldersUpdate,
    getSmartFoldersState,
    extractSmartFolders,
    closeSmartFoldersDoc,
    getSmartFoldersVectorClock,
    getSmartFoldersStateBase64,
    createSmartFolder,
    updateSmartFolder,
    deleteSmartFolder,
    buildSmartFolderQueryForIOS,
    // ==================== Polling Operations ====================
    pollingGroupAdd,
    pollingGroupRemove,
    pollingGroupGetNextBatch,
    pollingGroupMarkPolled,
    pollingGroupCheckExitCriteria,
    pollingGroupSetOpenItems,
    pollingGroupSetItemsInLists,
    pollingGroupGetStatus,
    pollingGroupClear,
    pollingGroupRunFullRepoll,
    // ==================== Internal State (for debugging) ====================
    _openNotes: openNotes,
    _openFolderTrees: openFolderTrees,
    _openProjectsDocs: openProjectsDocs,
    _openSmartFolderDocs: openSmartFolderDocs,
    _activityWatermarks: activityWatermarks,
    _noteVectorClocks: noteVectorClocks
  };
  globalThis.NoteCoveBridge = bridge;
  var index_default = bridge;
  return __toCommonJS(index_exports);
})();
