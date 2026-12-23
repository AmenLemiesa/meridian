(function() {
  "use strict";
  function getDataView(data, byteOffset, byteLength) {
    return new DataView(data, byteOffset, byteLength);
  }
  function getDataViewFromBytes(data) {
    if (isArrayBufferViewLike(data)) {
      return new DataView(data.buffer, data.byteOffset, data.byteLength);
    }
    try {
      return new DataView(data);
    } catch (error) {
      throw new TypeError("Passed data type is unsupported. Pass an ArrayBuffer, SharedArrayBuffer, DataView, a typed array such as a Uint8Array or Node Buffer, or a File.");
    }
  }
  function isArrayBufferViewLike(data) {
    return !!data && !!data.buffer && typeof data.byteOffset === "number" && typeof data.byteLength === "number";
  }
  function getStringFromDataView(dataView, offset, length) {
    const chars = [];
    for (let i = 0; i < length && offset + i < dataView.byteLength; i++) {
      chars.push(dataView.getUint8(offset + i));
    }
    return getStringValueFromArray(chars);
  }
  function getNullTerminatedStringFromDataView(dataView, offset, end = dataView.byteLength) {
    const readEnd = Math.min(end, dataView.byteLength);
    const chars = [];
    let i = 0;
    while (offset + i < readEnd) {
      const char = dataView.getUint8(offset + i);
      if (char === 0) {
        break;
      }
      chars.push(char);
      i++;
    }
    return getStringValueFromArray(chars);
  }
  function getUnicodeStringFromDataView(dataView, offset, length) {
    const chars = [];
    for (let i = 0; i + 2 <= length && offset + i + 2 <= dataView.byteLength; i += 2) {
      chars.push(dataView.getUint16(offset + i));
    }
    if (chars[chars.length - 1] === 0) {
      chars.pop();
    }
    return getStringValueFromArray(chars);
  }
  function getPascalStringFromDataView(dataView, offset) {
    const size = dataView.getUint8(offset);
    const string = getStringFromDataView(dataView, offset + 1, size);
    return [size, string];
  }
  const MAX_CHARS_PER_CALL = 8192;
  function getStringValueFromArray(charArray) {
    if (!Array.isArray(charArray)) {
      throw new TypeError("Expected an array.");
    }
    const chunks = [];
    const charCodes = [];
    let count = 0;
    for (let i = 0; i < charArray.length; i++) {
      if (i in charArray) {
        charCodes[count++] = charArray[i];
        if (count === MAX_CHARS_PER_CALL) {
          chunks.push(String.fromCharCode.apply(null, charCodes));
          count = 0;
        }
      }
    }
    charCodes.length = count;
    chunks.push(String.fromCharCode.apply(null, charCodes));
    return chunks.join("");
  }
  function getByteString(bytes, start = 0, end = bytes.length, charCodes = []) {
    if (end - start <= MAX_CHARS_PER_CALL) {
      return getChunkString(bytes, start, end, charCodes);
    }
    const chunks = [];
    for (let chunkStart = start; chunkStart < end; chunkStart += MAX_CHARS_PER_CALL) {
      chunks.push(getChunkString(bytes, chunkStart, Math.min(chunkStart + MAX_CHARS_PER_CALL, end), charCodes));
    }
    return chunks.join("");
  }
  function getChunkString(bytes, start, end, charCodes) {
    for (let i = start; i < end; i++) {
      charCodes[i - start] = bytes[i];
    }
    charCodes.length = end - start;
    return String.fromCharCode.apply(null, charCodes);
  }
  const JOIN_CHUNK_SIZE = 65536;
  function joinMapped(values, getText, separator) {
    if (!Array.isArray(values)) {
      throw new TypeError("Expected an array.");
    }
    const texts = [];
    const chunks = [];
    for (let chunkStart = 0; chunkStart < values.length; chunkStart += JOIN_CHUNK_SIZE) {
      chunks.push(getJoinedChunk(values, chunkStart, Math.min(chunkStart + JOIN_CHUNK_SIZE, values.length), getText, separator, texts));
    }
    return chunks.join(separator);
  }
  function getJoinedChunk(values, start, end, getText, separator, texts) {
    for (let i = start; i < end; i++) {
      texts[i - start] = getText(values[i]);
    }
    texts.length = end - start;
    return texts.join(separator);
  }
  function decodeUtf8ByteString(byteString) {
    const decoded = tryDecodeUtf8ByteString(byteString);
    if (decoded === void 0) {
      return byteString;
    }
    return decoded;
  }
  function tryDecodeUtf8ByteString(byteString) {
    let isAscii = true;
    for (let index = 0; index < byteString.length; ) {
      const sequenceLength = getWellFormedUtf8SequenceLength(byteString, index);
      if (sequenceLength === 0) {
        return void 0;
      }
      if (sequenceLength > 1) {
        isAscii = false;
      }
      index += sequenceLength;
    }
    if (isAscii) {
      return byteString;
    }
    return decodeURIComponent(escape(byteString));
  }
  function getWellFormedUtf8SequenceLength(byteString, index) {
    const lead = byteString.charCodeAt(index);
    if (lead < 128) {
      return 1;
    }
    let length;
    let secondMin = 128;
    let secondMax = 191;
    if (lead >= 194 && lead <= 223) {
      length = 2;
    } else if (lead >= 224 && lead <= 239) {
      length = 3;
      if (lead === 224) {
        secondMin = 160;
      } else if (lead === 237) {
        secondMax = 159;
      }
    } else if (lead >= 240 && lead <= 244) {
      length = 4;
      if (lead === 240) {
        secondMin = 144;
      } else if (lead === 244) {
        secondMax = 143;
      }
    } else {
      return 0;
    }
    if (index + length > byteString.length) {
      return 0;
    }
    const second = byteString.charCodeAt(index + 1);
    if (!(second >= secondMin && second <= secondMax)) {
      return 0;
    }
    for (let offset = 2; offset < length; offset++) {
      const continuation = byteString.charCodeAt(index + offset);
      if (!(continuation >= 128 && continuation <= 191)) {
        return 0;
      }
    }
    return length;
  }
  const MAX_METADATA_BLOCKS = 4096;
  function addBlock(blocks, block) {
    blocks.push(block);
    return block;
  }
  function pushRange(ranges, block, start, end) {
    if (!ranges || !block) {
      return;
    }
    if (ranges.length < MAX_METADATA_BLOCKS) {
      ranges.push({ block, start, end });
    } else {
      const lastRange = ranges[ranges.length - 1];
      lastRange.start = Math.min(lastRange.start, start);
      lastRange.end = Math.max(lastRange.end, end);
    }
  }
  function assertPromiseSupport() {
    if (typeof Promise === "undefined") {
      throw new Error("Promise is required when async mode is enabled.");
    }
  }
  function objectAssign() {
    for (let i = 1; i < arguments.length; i++) {
      for (const property in arguments[i]) {
        setProperty(arguments[0], property, arguments[i][property]);
      }
    }
    return arguments[0];
  }
  function setProperty(object, key, value) {
    if (key === "__proto__") {
      Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });
      return;
    }
    object[key] = value;
  }
  function getTagKey(name) {
    if (name !== "__proto__" && Object.prototype.hasOwnProperty.call(Object.prototype, name)) {
      return name + "_";
    }
    return name;
  }
  function deferInit(object, key, initializer) {
    let initialized = false;
    Object.defineProperty(object, key, {
      get() {
        if (!initialized) {
          initialized = true;
          Object.defineProperty(object, key, {
            configurable: true,
            enumerable: true,
            value: initializer.apply(object),
            writable: true
          });
        }
        return object[key];
      },
      configurable: true,
      enumerable: true
    });
  }
  function getHexDigitValue(charCode) {
    if (charCode >= 48 && charCode <= 57) {
      return charCode - 48;
    }
    if (charCode >= 65 && charCode <= 70) {
      return charCode - 65 + 10;
    }
    if (charCode >= 97 && charCode <= 102) {
      return charCode - 97 + 10;
    }
    return -1;
  }
  function padStart(string, length, character) {
    const padding = strRepeat(character, Math.max(0, length - string.length));
    return padding + string;
  }
  function parseFloatRadix(string, radix) {
    return parseInt(string.replace(".", ""), radix) / Math.pow(radix, (string.split(".")[1] || "").length);
  }
  function strRepeat(string, num2) {
    return new Array(num2 + 1).join(string);
  }
  const COMPRESSION_METHOD_NONE = void 0;
  const COMPRESSION_METHOD_DEFLATE$1 = 0;
  const COMPRESSION_METHOD_BROTLI = "brotli";
  const DEFAULT_MAX_DECOMPRESSED_SIZE = 128 * 1024 * 1024;
  const MAX_CUSTOM_OUTPUT_LENGTH = 1024 * 1024 * 1024 - 1;
  function withDecompressBudget(decompressConfig) {
    const config = {
      brotli: decompressConfig ? decompressConfig.brotli : void 0,
      deflate: decompressConfig ? decompressConfig.deflate : void 0,
      maxDecompressedSize: decompressConfig ? decompressConfig.maxDecompressedSize : void 0
    };
    config.budget = { remaining: getMaxDecompressedSize(config), warned: false, failed: false, pending: void 0 };
    return config;
  }
  function getCompressionMethod(compression) {
    if (compression === "deflate") {
      return COMPRESSION_METHOD_DEFLATE$1;
    }
    if (compression === "brotli") {
      return COMPRESSION_METHOD_BROTLI;
    }
    return compression;
  }
  function decompress(dataView, compressionMethod, encoding, returnType = "string", decompressConfig) {
    const maxDecompressedSize = getMaxDecompressedSize(decompressConfig);
    const budget = getDecompressBudget(decompressConfig, maxDecompressedSize);
    if (compressionMethod !== COMPRESSION_METHOD_NONE && isBudgetExhausted(budget)) {
      return rejectExceedsMax(budget, maxDecompressedSize);
    }
    const decompressType = getDecompressType(compressionMethod);
    if (decompressConfig && decompressType) {
      const customFn = decompressConfig[decompressType];
      if (typeof customFn === "function") {
        return decompressWithCustomFunctionInTurn(customFn, dataView, returnType, encoding, budget, maxDecompressedSize);
      }
    }
    if (compressionMethod === COMPRESSION_METHOD_DEFLATE$1) {
      if (typeof DecompressionStream === "function") {
        return readBoundedDecompressedStream(dataView, "deflate", budget, maxDecompressedSize).then((arrayBuffer) => decodeBuffer(arrayBuffer, returnType, encoding));
      }
    }
    if (compressionMethod === COMPRESSION_METHOD_BROTLI) {
      if (typeof DecompressionStream === "function") {
        try {
          return readBoundedDecompressedStream(dataView, "brotli", budget, maxDecompressedSize).then((arrayBuffer) => decodeBuffer(arrayBuffer, returnType, encoding));
        } catch (_error) {
        }
      }
      return Promise.reject("Brotli decompression is not supported in this environment. Pass in a brotli decompression function via the decompress option.");
    }
    if (compressionMethod !== void 0) {
      return Promise.reject(`Unknown compression method ${compressionMethod}.`);
    }
    if (returnType === "string") {
      try {
        return new TextDecoder(encoding).decode(dataView);
      } catch (error) {
        return dataView ? getByteString(getUint8View(dataView)) : "";
      }
    }
    return dataView;
  }
  function getDecompressType(compressionMethod) {
    if (compressionMethod === COMPRESSION_METHOD_DEFLATE$1) {
      return "deflate";
    }
    if (compressionMethod === COMPRESSION_METHOD_BROTLI) {
      return "brotli";
    }
    return void 0;
  }
  function getMaxDecompressedSize(decompressConfig) {
    const maxDecompressedSize = decompressConfig ? decompressConfig.maxDecompressedSize : void 0;
    if (typeof maxDecompressedSize === "number" && !isNaN(maxDecompressedSize)) {
      return maxDecompressedSize;
    }
    return DEFAULT_MAX_DECOMPRESSED_SIZE;
  }
  function getDecompressBudget(decompressConfig, maxDecompressedSize) {
    if (decompressConfig && decompressConfig.budget) {
      return decompressConfig.budget;
    }
    return { remaining: maxDecompressedSize, warned: false, failed: false, pending: void 0 };
  }
  function isBudgetExhausted(budget) {
    return !(budget.remaining >= 0);
  }
  function decompressWithCustomFunctionInTurn(customFn, dataView, returnType, encoding, budget, maxDecompressedSize) {
    return new Promise((resolve) => {
      if (budget.pending) {
        resolve(queueCustomFunctionCall(customFn, dataView, returnType, encoding, budget, maxDecompressedSize));
      } else {
        resolve(decompressWithCustomFunction(customFn, dataView, returnType, encoding, budget, maxDecompressedSize));
      }
    });
  }
  function queueCustomFunctionCall(customFn, dataView, returnType, encoding, budget, maxDecompressedSize) {
    const previousCall = budget.pending;
    const inputCopy = new DataView(dataView.buffer.slice(dataView.byteOffset, dataView.byteOffset + dataView.byteLength));
    return holdTurn(budget, previousCall.then(() => {
      if (isBudgetExhausted(budget)) {
        return rejectExceedsMax(budget, maxDecompressedSize);
      }
      return decompressWithCustomFunction(customFn, inputCopy, returnType, encoding, budget, maxDecompressedSize);
    }));
  }
  function holdTurn(budget, call) {
    const settled = call.then(() => void 0, () => void 0);
    budget.pending = settled;
    settled.then(() => {
      if (budget.pending === settled) {
        budget.pending = void 0;
      }
    });
    return call;
  }
  function decompressWithCustomFunction(customFn, dataView, returnType, encoding, budget, maxDecompressedSize) {
    const maxOutputLength = Math.min(budget.remaining + 1, MAX_CUSTOM_OUTPUT_LENGTH);
    let result;
    try {
      result = customFn(getUint8View(dataView), { maxOutputLength });
    } catch (error) {
      return rejectCustomFunctionError(error, budget, maxDecompressedSize, maxOutputLength);
    }
    if (isThenable(result)) {
      const charged = Promise.resolve(result).then(
        (resolvedResult) => chargeCustomResult(resolvedResult, returnType, encoding, budget, maxDecompressedSize),
        (error) => rejectCustomFunctionError(error, budget, maxDecompressedSize, maxOutputLength)
      );
      return budget.pending ? charged : holdTurn(budget, charged);
    }
    return chargeCustomResult(result, returnType, encoding, budget, maxDecompressedSize);
  }
  function rejectCustomFunctionError(error, budget, maxDecompressedSize, maxOutputLength) {
    if (error && error.code === "ERR_BUFFER_TOO_LARGE") {
      budget.remaining = -1;
      return rejectExceedsMax(budget, maxDecompressedSize);
    }
    chargeFailedCall(budget, maxOutputLength);
    return Promise.reject(error);
  }
  function chargeFailedCall(budget, maxOutputLength) {
    if (budget.failed) {
      budget.remaining -= maxOutputLength;
    } else {
      budget.failed = true;
    }
  }
  function isThenable(value) {
    return !!value && typeof value.then === "function";
  }
  function chargeCustomResult(result, returnType, encoding, budget, maxDecompressedSize) {
    budget.remaining -= getResultByteLength(result);
    if (isBudgetExhausted(budget)) {
      return rejectExceedsMax(budget, maxDecompressedSize);
    }
    return convertCustomResult(result, returnType, encoding);
  }
  function convertCustomResult(result, returnType, encoding) {
    if (returnType === "dataview") {
      if (result instanceof ArrayBuffer) {
        return new DataView(result);
      }
      if (result.byteOffset === 0 && result.byteLength === result.buffer.byteLength) {
        return new DataView(result.buffer);
      }
      return new DataView(result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength));
    }
    return new TextDecoder(encoding).decode(result);
  }
  function getUint8View(dataView) {
    return new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength);
  }
  function readBoundedDecompressedStream(dataView, format, budget, maxDecompressedSize) {
    const decompressionStream = new DecompressionStream(format);
    const decompressedStream = new Blob([dataView]).stream().pipeThrough(decompressionStream);
    const reader = decompressedStream.getReader();
    const chunks = [];
    let total = 0;
    return pump();
    function pump() {
      return reader.read().then(({ done, value }) => {
        if (done) {
          return concatChunks(chunks, total);
        }
        total += value.byteLength;
        budget.remaining -= value.byteLength;
        if (isBudgetExhausted(budget)) {
          return reader.cancel().then(() => rejectExceedsMax(budget, maxDecompressedSize));
        }
        chunks.push(value);
        return pump();
      });
    }
  }
  function concatChunks(chunks, total) {
    const out = new Uint8Array(total);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], offset);
      offset += chunks[i].byteLength;
    }
    return out.buffer;
  }
  function decodeBuffer(arrayBuffer, returnType, encoding) {
    if (returnType === "dataview") {
      return new DataView(arrayBuffer);
    }
    return new TextDecoder(encoding).decode(arrayBuffer);
  }
  function getResultByteLength(result) {
    const byteLength = result ? result.byteLength : void 0;
    if (typeof byteLength !== "number") {
      return 0;
    }
    return byteLength >= 0 ? byteLength : Infinity;
  }
  function rejectExceedsMax(budget, maxDecompressedSize) {
    if (!budget.warned && typeof console !== "undefined" && typeof console.warn === "function") {
      budget.warned = true;
      console.warn(`ExifReader: the total decompressed metadata size for this call would exceed the maximum of ${maxDecompressedSize} bytes, so this and any later compressed metadata blocks are skipped.`);
    }
    return Promise.reject(`Decompressed metadata exceeded the maximum allowed total size of ${maxDecompressedSize} bytes.`);
  }
  var NodeRequire = {
    builtin,
    optionalPackage
  };
  function builtin(name) {
    return firstLoaded(name, [webpackRequire, getBuiltinModule, mainModuleRequire]);
  }
  function optionalPackage(name) {
    return firstLoaded(name, [webpackRequire]);
  }
  function firstLoaded(name, loaders) {
    for (let i = 0; i < loaders.length; i++) {
      try {
        const loaded = loaders[i](name);
        if (!isEmptyStub(loaded)) {
          return loaded;
        }
      } catch (error) {
      }
    }
    return void 0;
  }
  function isEmptyStub(loaded) {
    if (Object(loaded) !== loaded) {
      return false;
    }
    const prototype = Object.getPrototypeOf(loaded);
    return (prototype === Object.prototype || prototype === null) && Object.keys(loaded).length === 0;
  }
  function webpackRequire(name) {
    switch (name) {
      case "fs":
        try {
          return __non_webpack_require__("fs");
        } catch (error) {
          throw error;
        }
      case "http":
        return __non_webpack_require__("http");
      case "https":
        return __non_webpack_require__("https");
      case "@xmldom/xmldom":
        try {
          return __non_webpack_require__("@xmldom/xmldom");
        } catch (error) {
          throw error;
        }
      case "@xmldom/xmldom/package.json":
        try {
          return __non_webpack_require__("@xmldom/xmldom/package.json");
        } catch (error) {
          throw error;
        }
      default:
        throw new Error(`No webpack require for ${name}.`);
    }
  }
  function getBuiltinModule(name) {
    return globalThis.process.getBuiltinModule(name);
  }
  function mainModuleRequire(name) {
    return globalThis.process.mainModule.require(name);
  }
  const BASE64_MEDIA_TYPE = /; *base64 *$/i;
  function isDataUri(string) {
    return /^data:[^,#]*,/i.test(trimC0ControlOrSpace(string));
  }
  function decodeDataUri(dataUri, decodeBase64WithoutAtob) {
    const trimmedUri = trimC0ControlOrSpace(dataUri);
    const fragmentIndex = trimmedUri.indexOf("#");
    const dataUrl = fragmentIndex === -1 ? trimmedUri : trimmedUri.substring(0, fragmentIndex);
    const commaIndex = dataUrl.indexOf(",");
    const header = dataUrl.substring(0, commaIndex);
    const data = dataUrl.substring(commaIndex + 1);
    if (BASE64_MEDIA_TYPE.test(header)) {
      const base64 = percentDecodeBase64Payload(data);
      if (typeof atob !== "undefined") {
        return binaryStringToArrayBuffer(atob(base64));
      }
      return decodeBase64WithoutAtob(base64);
    }
    return percentDecodeToBytes(data).buffer;
  }
  function trimC0ControlOrSpace(string) {
    let start = 0;
    let end = string.length;
    while (start < end && string.charCodeAt(start) <= 32) {
      start++;
    }
    while (end > start && string.charCodeAt(end - 1) <= 32) {
      end--;
    }
    return string.substring(start, end);
  }
  function percentDecodeBase64Payload(data) {
    if (data.indexOf("%") === -1 || /[\u0080-\uffff]/.test(data)) {
      return data;
    }
    return getByteString(percentDecodeToBytes(data));
  }
  function binaryStringToArrayBuffer(string) {
    const bytes = new Uint8Array(string.length);
    for (let i = 0; i < string.length; i++) {
      bytes[i] = string.charCodeAt(i);
    }
    return bytes.buffer;
  }
  function percentDecodeToBytes(string) {
    const byteString = /[\u0080-\uffff]/.test(string) ? unescape(encodeURIComponent(string)) : string;
    const bytes = new Uint8Array(byteString.length - 2 * countPercentEscapes(byteString));
    let byteIndex = 0;
    for (let i = 0; i < byteString.length; i++) {
      if (isPercentEscape(byteString, i)) {
        bytes[byteIndex++] = getHexDigitValue(byteString.charCodeAt(i + 1)) * 16 + getHexDigitValue(byteString.charCodeAt(i + 2));
        i += 2;
      } else {
        bytes[byteIndex++] = byteString.charCodeAt(i);
      }
    }
    return bytes;
  }
  function countPercentEscapes(byteString) {
    let count = 0;
    for (let i = 0; i < byteString.length; i++) {
      if (isPercentEscape(byteString, i)) {
        count++;
        i += 2;
      }
    }
    return count;
  }
  function isPercentEscape(byteString, index) {
    return byteString.charCodeAt(index) === 37 && index + 2 < byteString.length && getHexDigitValue(byteString.charCodeAt(index + 1)) !== -1 && getHexDigitValue(byteString.charCodeAt(index + 2)) !== -1;
  }
  const HTTP_STATUS_OK = 200;
  const HTTP_STATUS_SUCCESS_MAX = 299;
  const HTTP_STATUS_RANGE_NOT_SATISFIABLE = 416;
  function legacyRange(options) {
    const length = options ? options.length : void 0;
    if (length === void 0 || length === null) {
      return { start: 0 };
    }
    if (Number.isFinite(length) && length >= 0) {
      const end = Math.floor(length);
      return { start: 0, end, maxBytes: end };
    }
    return void 0;
  }
  function rejectInvalidLength() {
    return Promise.reject(new Error('The length option must be a finite non-negative number or "auto".'));
  }
  function fetchRange$1(fetchFunction, url, { start = 0, end, maxBytes } = {}) {
    if (isEmptyRange(start, end)) {
      return Promise.resolve({ buffer: new ArrayBuffer(0), totalSize: void 0, status: void 0 });
    }
    const options = { method: "GET" };
    if (start > 0 || end !== void 0 && end !== Infinity) {
      options.headers = { range: buildRangeHeader(start, end) };
    }
    return fetchFunction(url, options).then((response) => {
      const status = response && typeof response.status === "number" ? response.status : void 0;
      if (status !== void 0 && !isAcceptableFetchStatus(status)) {
        cancelQuietly(response.body);
        const statusText = response.statusText || "";
        return Promise.reject(new Error(`Could not fetch file: ${status} ${statusText}`.trim()));
      }
      const totalSize = totalSizeFromFetchResponse(response);
      if (status === HTTP_STATUS_RANGE_NOT_SATISFIABLE) {
        cancelQuietly(response.body);
        return { buffer: new ArrayBuffer(0), totalSize, status };
      }
      return readFetchBody(response, maxBytes).then((buffer) => ({ buffer, totalSize, status }));
    });
  }
  function readFetchBody(response, maxBytes) {
    if (!isByteLimit(maxBytes)) {
      return Promise.resolve(response.arrayBuffer());
    }
    if (response.body && typeof response.body.getReader === "function") {
      return readStreamUpTo(response.body.getReader(), maxBytes);
    }
    return Promise.resolve(response.arrayBuffer()).then((buffer) => buffer.slice(0, maxBytes));
  }
  function isByteLimit(maxBytes) {
    return Number.isInteger(maxBytes) && maxBytes >= 0;
  }
  function readStreamUpTo(reader, maxBytes) {
    return new Promise((resolve, reject) => {
      const collector = createByteCollector(maxBytes);
      readNextChunk();
      function readNextChunk() {
        if (collector.isFull()) {
          resolve(collector.toArrayBuffer());
          cancelQuietly(reader);
          return;
        }
        reader.read().then(onChunk).then(void 0, onFailure);
      }
      function onChunk(result) {
        if (result.done) {
          resolve(collector.toArrayBuffer());
          return;
        }
        collector.add(result.value);
        readNextChunk();
      }
      function onFailure(error) {
        reject(error);
        cancelQuietly(reader);
      }
    });
  }
  function cancelQuietly(cancellable) {
    Promise.resolve().then(() => cancellable.cancel()).then(void 0, () => void 0);
  }
  function createByteCollector(maxBytes) {
    let bytes = new Uint8Array(0);
    let count = 0;
    return {
      add(chunk) {
        const size = Math.min(chunk.byteLength, maxBytes - count);
        if (count + size > bytes.length) {
          grow(count + size);
        }
        bytes.set(chunk.subarray(0, size), count);
        count += size;
      },
      isFull() {
        return count >= maxBytes;
      },
      toArrayBuffer() {
        if (bytes.length === count) {
          return bytes.buffer;
        }
        const exact = new Uint8Array(count);
        exact.set(bytes.subarray(0, count));
        return exact.buffer;
      }
    };
    function grow(needed) {
      const larger = new Uint8Array(Math.min(maxBytes, Math.max(needed, 2 * bytes.length)));
      larger.set(bytes.subarray(0, count));
      bytes = larger;
    }
  }
  function isEmptyRange(start, end) {
    return end !== void 0 && end !== Infinity && end <= start;
  }
  function buildRangeHeader(start, end) {
    if (end === void 0 || end === Infinity) {
      return `bytes=${start}-`;
    }
    return `bytes=${start}-${end - 1}`;
  }
  function totalSizeFromFetchResponse(response) {
    if (!response || !response.headers || typeof response.headers.get !== "function") {
      return void 0;
    }
    return totalSizeFromRangeHeaders(
      response.status,
      response.headers.get("Content-Range"),
      response.headers.get("Content-Length")
    );
  }
  function isAcceptableFetchStatus(status) {
    if (status >= HTTP_STATUS_OK && status <= HTTP_STATUS_SUCCESS_MAX) {
      return true;
    }
    return status === HTTP_STATUS_RANGE_NOT_SATISFIABLE;
  }
  function totalSizeFromRangeHeaders(status, contentRange, contentLength) {
    if (contentRange) {
      const match = /\/(\d+|\*)$/.exec(contentRange);
      if (match && match[1] !== "*") {
        const total = parseInt(match[1], 10);
        if (Number.isFinite(total)) {
          return total;
        }
      }
    }
    if (status === HTTP_STATUS_OK && contentLength) {
      const n = parseInt(contentLength, 10);
      if (Number.isFinite(n)) {
        return n;
      }
    }
    return void 0;
  }
  function isFilePathOrURL(data) {
    return typeof data === "string";
  }
  function isBrowserFileObject(data) {
    return typeof File !== "undefined" && data instanceof File;
  }
  function loadFile(filename, options) {
    const range = legacyRange(options);
    if (!range) {
      return rejectInvalidLength();
    }
    if (/^\w+:\/\//.test(filename)) {
      if (typeof fetch !== "undefined") {
        return fetchRange(filename, range).then((r) => r.buffer);
      }
      return nodeGetRange(filename, range).then((r) => r.buffer);
    }
    if (isDataUri(filename)) {
      return Promise.resolve().then(() => dataUriToBuffer(filename));
    }
    return readLocalFileRange(filename, range).then((r) => r.buffer);
  }
  function dataUriToBuffer(dataUri) {
    return decodeDataUri(dataUri, decodeBase64WithBuffer);
  }
  function decodeBase64WithBuffer(base64) {
    if (typeof Buffer === "undefined") {
      return void 0;
    }
    if (typeof Buffer.from !== "undefined") {
      return Buffer.from(base64, "base64");
    }
    return new Buffer(base64, "base64");
  }
  function loadFileObject(file2, options) {
    const range = legacyRange(options);
    if (!range) {
      return rejectInvalidLength();
    }
    return readFileObjectRange(file2, range).then((r) => r.buffer);
  }
  function fetchRange(url, range) {
    return fetchRange$1(fetch, url, range);
  }
  function nodeGetRange(url, { start = 0, end, maxBytes } = {}) {
    if (isEmptyRange(start, end)) {
      return Promise.resolve({ buffer: Buffer.alloc(0), totalSize: void 0, status: void 0 });
    }
    return new Promise((resolve, reject) => {
      const options = {};
      if (start > 0 || end !== void 0 && end !== Infinity) {
        options.headers = { range: buildRangeHeader(start, end) };
      }
      const get2 = requireNodeGet(url);
      if (!get2) {
        return reject(new Error("Node http support is not available."));
      }
      get2(url, options, (response) => {
        if (response.statusCode >= HTTP_STATUS_OK && response.statusCode <= HTTP_STATUS_SUCCESS_MAX) {
          const totalSize = totalSizeFromNodeResponse(response);
          if (isByteLimit(maxBytes)) {
            readNodeResponseUpTo(response, maxBytes, (buffer) => resolve({
              buffer,
              totalSize,
              status: response.statusCode
            }), reject);
          } else {
            const data = [];
            response.on("data", (chunk) => data.push(Buffer.from(chunk)));
            response.on("error", (error) => reject(error));
            response.on("end", () => resolve({
              buffer: Buffer.concat(data),
              totalSize,
              status: response.statusCode
            }));
          }
        } else if (response.statusCode === HTTP_STATUS_RANGE_NOT_SATISFIABLE) {
          const totalSize = totalSizeFromNodeResponse(response);
          response.destroy();
          resolve({ buffer: Buffer.alloc(0), totalSize, status: response.statusCode });
        } else {
          reject(new Error(`Could not fetch file: ${response.statusCode} ${response.statusMessage}`));
          response.destroy();
        }
      }).on("error", (error) => reject(error));
    });
  }
  function readNodeResponseUpTo(response, maxBytes, onBuffer, onError) {
    const collector = createByteCollector(maxBytes);
    let finished = false;
    response.on("error", onError);
    if (collector.isFull()) {
      finish();
      response.destroy();
    } else {
      response.on("data", onData);
      response.on("end", finish);
    }
    function onData(chunk) {
      if (finished) {
        return;
      }
      collector.add(chunk);
      if (collector.isFull()) {
        finish();
        response.destroy();
      }
    }
    function finish() {
      finished = true;
      onBuffer(Buffer.from(collector.toArrayBuffer()));
    }
  }
  function totalSizeFromNodeResponse(response) {
    if (!response || !response.headers) {
      return void 0;
    }
    return totalSizeFromRangeHeaders(
      response.statusCode,
      response.headers["content-range"],
      response.headers["content-length"]
    );
  }
  function requireNodeGet(url) {
    const http = NodeRequire.builtin(/^https:\/\//.test(url) ? "https" : "http");
    return http && http.get;
  }
  function readLocalFileRange(filename, { start = 0, end, totalSize } = {}) {
    return new Promise((resolve, reject) => {
      const fs = NodeRequire.builtin("fs");
      if (!fs) {
        return reject(new Error("Node file system support is not available."));
      }
      fs.open(filename, (openErr, fd) => {
        if (openErr) {
          return reject(openErr);
        }
        resolveTotalSize(fs, filename, totalSize, (statErr, total) => {
          if (statErr) {
            return fs.close(fd, () => reject(statErr));
          }
          const effectiveEnd = end === void 0 || end === Infinity || end > total ? total : end;
          const effectiveStart = Math.min(Math.max(0, start), effectiveEnd);
          const size = effectiveEnd - effectiveStart;
          const buffer = Buffer.alloc(size);
          if (size === 0) {
            return fs.close(fd, (closeErr) => finishLocalRead(filename, closeErr, buffer, total, resolve));
          }
          fs.read(fd, { buffer, length: size, position: effectiveStart }, (readErr) => {
            if (readErr) {
              return fs.close(fd, () => reject(readErr));
            }
            fs.close(fd, (closeErr) => finishLocalRead(filename, closeErr, buffer, total, resolve));
          });
        });
      });
    });
  }
  function resolveTotalSize(fs, filename, totalSize, cb) {
    if (totalSize !== void 0) {
      return cb(null, totalSize);
    }
    fs.stat(filename, (err, stat) => cb(err, err ? void 0 : stat.size));
  }
  function finishLocalRead(filename, closeErr, buffer, total, resolve) {
    if (closeErr) {
      console.warn(`Could not close file ${filename}:`, closeErr);
    }
    resolve({ buffer, totalSize: total });
  }
  function readFileObjectRange(file2, { start = 0, end } = {}) {
    return new Promise((resolve) => {
      const totalSize = typeof file2.size === "number" ? file2.size : void 0;
      const blob = sliceFileObject(file2, start, end, totalSize);
      resolve(readBlob(blob).then((buffer) => ({ buffer, totalSize })));
    });
  }
  function sliceFileObject(file2, start, end, totalSize) {
    const hasSlice = file2 && typeof file2.slice === "function";
    if (hasSlice && (start > 0 || end !== void 0 && end !== Infinity)) {
      const sliceEnd = end === void 0 || end === Infinity ? totalSize : end;
      return file2.slice(start, sliceEnd);
    }
    return file2;
  }
  function readBlob(blob) {
    if (typeof blob.arrayBuffer === "function") {
      return Promise.resolve(blob.arrayBuffer());
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (readerEvent) => resolve(readerEvent.target.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
  }
  function concatBuffers(a, b) {
    if (!a) {
      return b;
    }
    if (!b) {
      return a;
    }
    if (typeof Buffer !== "undefined" && Buffer.isBuffer(a) && Buffer.isBuffer(b)) {
      return Buffer.concat([a, b]);
    }
    const aBytes = bufferToBytes(a);
    const bBytes = bufferToBytes(b);
    const out = new Uint8Array(aBytes.byteLength + bBytes.byteLength);
    out.set(aBytes, 0);
    out.set(bBytes, aBytes.byteLength);
    return out.buffer;
  }
  function bufferToBytes(b) {
    if (b instanceof ArrayBuffer) {
      return new Uint8Array(b);
    }
    if (typeof Buffer !== "undefined" && Buffer.isBuffer(b)) {
      return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    }
    if (isArrayBufferViewLike(b)) {
      return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    }
    return new Uint8Array(b);
  }
  const AUTO_INITIAL_LENGTH = 128 * 1024;
  const AUTO_MAX_ITERATIONS = 4;
  const AUTO_UNSUPPORTED_ERROR = 'length: "auto" could not locate metadata in this file (no metadata blocks found after reading the file — e.g. plain TIFF, bare JPEG XL codestream, or a file with no recognizable metadata).';
  const TIFF_LITTLE_ENDIAN_SIGNATURE = 1229531648;
  const TIFF_BIG_ENDIAN_SIGNATURE = 1296891946;
  const JXL_CODESTREAM_SIGNATURE$1 = 65290;
  function adaptiveLoop({ readRange, parse: parse2, concat, sliceToEnd }) {
    return runAdaptiveIteration({
      buffer: null,
      fetched: 0,
      requests: 0,
      totalSize: void 0,
      need: AUTO_INITIAL_LENGTH,
      iter: 0,
      hadRange: false
    });
    function runAdaptiveIteration(state) {
      if (state.iter >= AUTO_MAX_ITERATIONS) {
        return runAdaptiveFallback(state);
      }
      if (state.totalSize !== void 0) {
        state.need = Math.min(state.need, state.totalSize);
      }
      if (state.need <= state.fetched) {
        return runAdaptiveFallback(state);
      }
      return readRange(state.fetched, state.need, { totalSize: state.totalSize }).then((chunk) => {
        state.requests++;
        if (isAnswerPastEndOfFile(state, chunk)) {
          if (state.need === Infinity) {
            state.totalSize = state.fetched;
            return parseAndDecide(state);
          }
          return confirmEndOfFile(state).then(() => parseAndDecide(state));
        }
        if (chunk.status === HTTP_STATUS_RANGE_NOT_SATISFIABLE) {
          return handleAdaptive416(state);
        }
        mergeAdaptiveChunk(state, chunk, state.need);
        return parseAndDecide(state);
      });
    }
    function confirmEndOfFile(state) {
      return readRange(state.fetched, Infinity, { totalSize: state.totalSize }).then((chunk) => {
        state.requests++;
        if (isAnswerPastEndOfFile(state, chunk)) {
          state.totalSize = state.fetched;
          return;
        }
        mergeAdaptiveChunk(state, chunk, Infinity);
        if (chunk.totalSize === void 0) {
          state.totalSize = state.fetched;
        }
      });
    }
    function parseAndDecide(state) {
      return Promise.resolve(parse2(state.buffer)).then((tags) => decideAdaptiveNext(state, tags));
    }
    function decideAdaptiveNext(state, tags) {
      const range = tags && tags.metadataRange;
      if (range && range.complete) {
        return attachAdaptiveFields(tags, state.buffer, state.fetched, state.requests);
      }
      const reachedEnd = state.totalSize !== void 0 && state.fetched >= state.totalSize;
      if (!range && (reachedEnd || startsWithoutMetadataContainer(state.buffer))) {
        throw new Error(AUTO_UNSUPPORTED_ERROR);
      }
      state.hadRange = state.hadRange || Boolean(range);
      const nextNeed = pickNextNeed({ range, totalSize: state.totalSize, fetched: state.fetched, hadRange: state.hadRange });
      if (nextNeed <= state.fetched) {
        if (range) {
          return attachAdaptiveFields(tags, state.buffer, state.fetched, state.requests);
        }
        throw new Error(AUTO_UNSUPPORTED_ERROR);
      }
      state.need = nextNeed;
      state.iter++;
      return runAdaptiveIteration(state);
    }
    function handleAdaptive416(state) {
      return readRange(0, Infinity, { totalSize: void 0 }).then((full) => {
        state.requests++;
        state.buffer = full.buffer;
        state.fetched = bufferByteLength(state.buffer);
        if (full.totalSize !== void 0) {
          state.totalSize = full.totalSize;
        }
        return Promise.resolve(parse2(state.buffer));
      }).then((tags) => {
        if (!tags || !tags.metadataRange) {
          throw new Error(AUTO_UNSUPPORTED_ERROR);
        }
        return attachAdaptiveFields(tags, state.buffer, state.fetched, state.requests);
      });
    }
    function runAdaptiveFallback(state) {
      console.warn(
        // eslint-disable-line no-console
        `ExifReader: length:"auto" did not converge in ${AUTO_MAX_ITERATIONS} iterations; falling back to full read.`
      );
      let chunkPromise;
      if (state.totalSize !== void 0 && state.fetched < state.totalSize) {
        chunkPromise = readFallbackChunk(state, state.totalSize);
      } else if (state.totalSize === void 0) {
        chunkPromise = readFallbackChunk(state, Infinity);
      } else {
        chunkPromise = Promise.resolve();
      }
      return chunkPromise.then(() => Promise.resolve(parse2(state.buffer))).then((tags) => {
        if (!tags || !tags.metadataRange) {
          throw new Error(AUTO_UNSUPPORTED_ERROR);
        }
        return attachAdaptiveFields(tags, state.buffer, state.fetched, state.requests);
      });
    }
    function readFallbackChunk(state, end) {
      return readRange(state.fetched, end, { totalSize: state.totalSize }).then((chunk) => {
        state.requests++;
        if (!isAnswerPastEndOfFile(state, chunk)) {
          mergeAdaptiveChunk(state, chunk, end);
        }
      });
    }
    function mergeAdaptiveChunk(state, chunk, requestedEnd) {
      if (chunk.status === HTTP_STATUS_OK && state.fetched > 0) {
        state.buffer = chunk.buffer;
        state.fetched = bufferByteLength(state.buffer);
        if (chunk.totalSize !== void 0) {
          state.totalSize = chunk.totalSize;
        }
      } else {
        if (chunk.totalSize !== void 0 && state.totalSize === void 0) {
          state.totalSize = chunk.totalSize;
        }
        state.buffer = concat(state.buffer, chunk.buffer);
        state.fetched = bufferByteLength(state.buffer);
      }
      if (isWholeBodyWithNoSize(chunk, requestedEnd)) {
        state.totalSize = state.fetched;
      }
    }
    function attachAdaptiveFields(tags, buffer, fetched, requests) {
      const end = tags.metadataRange.end;
      tags.metadataRange.buffer = sliceToEnd(buffer, end);
      tags.metadataRange.fetched = fetched;
      tags.metadataRange.requests = requests;
      return tags;
    }
  }
  function isWholeBodyWithNoSize(chunk, requestedEnd) {
    return chunk.status === HTTP_STATUS_OK && chunk.totalSize === void 0 && bufferByteLength(chunk.buffer) < requestedEnd;
  }
  function isAnswerPastEndOfFile(state, chunk) {
    if (state.fetched === 0) {
      return false;
    }
    return chunk.status === HTTP_STATUS_RANGE_NOT_SATISFIABLE || bufferByteLength(chunk.buffer) === 0;
  }
  function startsWithoutMetadataContainer(buffer) {
    const length = bufferByteLength(buffer);
    if (length < 2) {
      return false;
    }
    const dataView = getDataViewFromBytes(buffer);
    if (dataView.getUint16(0) === JXL_CODESTREAM_SIGNATURE$1) {
      return true;
    }
    if (length < 4) {
      return false;
    }
    const signature = dataView.getUint32(0);
    return signature === TIFF_LITTLE_ENDIAN_SIGNATURE || signature === TIFF_BIG_ENDIAN_SIGNATURE;
  }
  function pickNextNeed({ range, totalSize, fetched, hadRange }) {
    if (range) {
      return Math.min(
        Math.max(range.end, fetched * 2),
        totalSize !== void 0 ? totalSize : Infinity
      );
    }
    if (totalSize !== void 0) {
      return totalSize;
    }
    return hadRange ? Infinity : fetched * 2;
  }
  function bufferByteLength(buffer) {
    if (!buffer) {
      return 0;
    }
    if (typeof buffer.byteLength === "number") {
      return buffer.byteLength;
    }
    if (typeof buffer.length === "number") {
      return buffer.length;
    }
    return 0;
  }
  const AUTO_MEMORY_UNSUPPORTED_ERROR = 'length: "auto" is not supported for this file type (no leading metadata container — e.g. plain TIFF or bare JPEG XL codestream).';
  function validateAutoOptions(options) {
    if (options.expanded !== true || options.includeOffsets !== true) {
      throw new Error('length: "auto" requires both expanded: true and includeOffsets: true.');
    }
  }
  function makeLoadAuto(loadFromData2) {
    return function loadAuto(data, options) {
      assertPromiseSupport();
      const asyncOptions = objectAssign({}, options, { async: true });
      if (isFilePathOrURL(data)) {
        return loadAdaptiveFromFilenameOrUrl(data, asyncOptions);
      }
      if (isBrowserFileObject(data)) {
        return loadAdaptiveFromFileObject(data, asyncOptions);
      }
      return loadAdaptiveFromMemory(data, asyncOptions);
    };
    function loadAdaptiveFromFilenameOrUrl(filename, options) {
      if (/^\w+:\/\//.test(filename)) {
        if (typeof fetch !== "undefined") {
          return adaptiveLoop$1({
            readRange: (start, end) => fetchRange(filename, { start, end, maxBytes: end }),
            options
          });
        }
        return adaptiveLoop$1({
          readRange: (start, end) => nodeGetRange(filename, { start, end, maxBytes: end }),
          options
        });
      }
      if (isDataUri(filename)) {
        return Promise.resolve().then(() => dataUriToBuffer(filename)).then((buffer) => loadAdaptiveFromMemory(buffer, options));
      }
      return adaptiveLoop$1({
        readRange: (start, end, ctx) => readLocalFileRange(filename, {
          start,
          end,
          totalSize: ctx ? ctx.totalSize : void 0
        }),
        options
      });
    }
    function loadAdaptiveFromFileObject(file2, options) {
      return adaptiveLoop$1({
        readRange: (start, end) => readFileObjectRange(file2, { start, end }),
        options
      });
    }
    function loadAdaptiveFromMemory(data, options) {
      return Promise.resolve().then(() => loadFromData2(data, options)).then((tags) => {
        if (!tags || !tags.metadataRange) {
          throw new Error(AUTO_MEMORY_UNSUPPORTED_ERROR);
        }
        const end = tags.metadataRange.end;
        tags.metadataRange.buffer = sliceInputBuffer(data, end);
        tags.metadataRange.fetched = bufferByteLength(tags.metadataRange.buffer);
        tags.metadataRange.requests = 0;
        return tags;
      });
    }
    function adaptiveLoop$1({ readRange, options }) {
      return adaptiveLoop({
        readRange,
        parse: (buffer) => loadFromData2(buffer, options),
        concat: concatBuffers,
        sliceToEnd: sliceBufferToEnd
      });
    }
  }
  function sliceBufferToEnd(buffer, end) {
    if (!buffer || typeof end !== "number" || end < 0) {
      return buffer;
    }
    if (typeof Buffer !== "undefined" && Buffer.isBuffer(buffer)) {
      return Buffer.from(buffer.subarray(0, Math.min(end, buffer.length)));
    }
    if (buffer instanceof ArrayBuffer) {
      return buffer.slice(0, Math.min(end, buffer.byteLength));
    }
    if (typeof SharedArrayBuffer !== "undefined" && buffer instanceof SharedArrayBuffer) {
      return buffer.slice(0, Math.min(end, buffer.byteLength));
    }
    return buffer;
  }
  function sliceInputBuffer(data, end) {
    if (typeof Buffer !== "undefined" && Buffer.isBuffer(data)) {
      return Buffer.from(data.subarray(0, end));
    }
    if (data instanceof ArrayBuffer) {
      return data.slice(0, end);
    }
    if (typeof SharedArrayBuffer !== "undefined" && data instanceof SharedArrayBuffer) {
      return data.slice(0, end);
    }
    if (isArrayBufferViewLike(data)) {
      const viewEnd = Math.max(0, Math.min(end, data.byteLength));
      return data.buffer.slice(data.byteOffset, data.byteOffset + viewEnd);
    }
    if (isArrayBufferLike(data)) {
      return data.slice(0, end);
    }
    return data;
  }
  function isArrayBufferLike(data) {
    return !!data && !data.buffer && typeof data.slice === "function" && typeof data.byteLength === "number";
  }
  function getBase64Image(image) {
    if (typeof image === "string" && typeof btoa !== "undefined") {
      return btoa(image);
    }
    if (hasBufferFrom()) {
      return Buffer.from(image).toString("base64");
    }
    if (typeof btoa !== "undefined") {
      return btoa(getByteString(new Uint8Array(image)));
    }
    if (typeof Buffer === "undefined") {
      return void 0;
    }
    return new Buffer(image).toString("base64");
  }
  function hasBufferFrom() {
    return typeof Buffer !== "undefined" && typeof Buffer.from !== "undefined" && Buffer.from !== Uint8Array.from;
  }
  const MIN_XMLDOM_VERSION = [0, 9, 12];
  const NO_PARSER_WARNING = "Warning: DOMParser is not available. It is needed to be able to parse XMP tags.";
  const XMLDOM_REMEDY = "ExifReader needs 0.9.12 or later, or a parser passed in the domParser option.";
  const UNREADABLE_VERSION_WARNING = "Warning: XMP tags are skipped because the version of the @xmldom/xmldom that was found could not be read. " + XMLDOM_REMEDY;
  var DOMParser$1 = {
    get: get$3
  };
  function get$3(domParser) {
    if (domParser) {
      return { parser: domParser };
    }
    if (typeof DOMParser !== "undefined") {
      return { parser: new DOMParser() };
    }
    return getXmldomParser();
  }
  function getXmldomParser() {
    try {
      const { DOMParser: DOMParser2, onErrorStopParsing } = NodeRequire.optionalPackage("@xmldom/xmldom");
      const warning = getXmldomVersionWarning(readXmldomVersion());
      if (warning) {
        return { parser: void 0, warning };
      }
      return { parser: new DOMParser2({ onError: onErrorStopParsing }) };
    } catch (error) {
      return { parser: void 0, warning: NO_PARSER_WARNING };
    }
  }
  function readXmldomVersion() {
    const packageJson = NodeRequire.optionalPackage("@xmldom/xmldom/package.json");
    return packageJson ? packageJson.version : void 0;
  }
  function getXmldomVersionWarning(version) {
    const match = typeof version === "string" ? /^(\d+)\.(\d+)\.(\d+)(-?)/.exec(version) : null;
    if (!match) {
      return UNREADABLE_VERSION_WARNING;
    }
    if (isOlderThanMinimum(match.slice(1, 4).map(Number), match[4] === "-")) {
      return `Warning: XMP tags are skipped because the @xmldom/xmldom that was found is version ${version}. ${XMLDOM_REMEDY}`;
    }
    return void 0;
  }
  function isOlderThanMinimum(parts, isPrerelease) {
    for (let i = 0; i < MIN_XMLDOM_VERSION.length; i++) {
      if (parts[i] !== MIN_XMLDOM_VERSION[i]) {
        return parts[i] < MIN_XMLDOM_VERSION[i];
      }
    }
    return isPrerelease;
  }
  function UnsupportedFormatError(message) {
    this.name = "UnsupportedFormatError";
    this.message = message;
    Object.defineProperty(this, "stack", { value: new Error(message).stack, writable: true, configurable: true });
  }
  UnsupportedFormatError.prototype = Object.create(Error.prototype, {
    constructor: { value: UnsupportedFormatError, writable: true, configurable: true }
  });
  function MetadataMissingError(message) {
    this.name = "MetadataMissingError";
    this.message = message || "No Exif data";
    Object.defineProperty(this, "stack", { value: new Error().stack, writable: true, configurable: true });
  }
  MetadataMissingError.prototype = Object.create(Error.prototype, {
    constructor: { value: MetadataMissingError, writable: true, configurable: true }
  });
  var exifErrors = {
    MetadataMissingError,
    UnsupportedFormatError
  };
  const ID_CAPABLE_GROUPS = {
    exif: true,
    iptc: true,
    photoshop: true,
    mpf: true,
    makerNotes: true
  };
  const FILTER_GROUPS = {
    exif: true,
    iptc: true,
    xmp: true,
    icc: true,
    photoshop: true,
    makerNotes: true,
    mpf: true,
    file: true,
    jfif: true,
    png: true,
    riff: true,
    gif: true,
    gps: true,
    composite: true,
    thumbnail: true
  };
  const EXIF_POINTER_TAGS = {
    exifIfdPointer: "Exif IFD Pointer",
    gpsInfoIfdPointer: "GPS Info IFD Pointer",
    interoperabilityIfdPointer: "Interoperability IFD Pointer"
  };
  const GPS_IFD_TAG_IDS = /* @__PURE__ */ getIdLookup([[0, 31]]);
  const INTEROPERABILITY_IFD_TAG_IDS = /* @__PURE__ */ getIdLookup([[1, 2], [4096, 4098]]);
  function getIdLookup(idRanges) {
    const lookup = /* @__PURE__ */ Object.create(null);
    for (let i = 0; i < idRanges.length; i++) {
      for (let id = idRanges[i][0]; id <= idRanges[i][1]; id++) {
        lookup[id] = true;
      }
    }
    return lookup;
  }
  const EXIF_DEPENDENCY_TAGS = {
    thumbnail: [
      "JPEGInterchangeFormat",
      "JPEGInterchangeFormatLength"
    ],
    iptc: ["IPTC-NAA"],
    xmp: ["ApplicationNotes"],
    icc: ["ICC_Profile"],
    photoshop: ["ImageSourceData", "PhotoshopSettings"],
    makerNotes: ["MakerNote", "Make", "Model"],
    gps: [
      "GPSLatitude",
      "GPSLatitudeRef",
      "GPSLongitude",
      "GPSLongitudeRef",
      "GPSAltitude",
      "GPSAltitudeRef"
    ]
  };
  const COMPOSITE_DEPENDENCY_TAGS = {
    file: ["Image Width", "Image Height"],
    exif: [
      "FocalLength",
      "FocalPlaneXResolution",
      "FocalPlaneYResolution",
      "FocalPlaneResolutionUnit",
      "FocalLengthIn35mmFilm",
      "PixelXDimension",
      "PixelYDimension"
    ]
  };
  function getExifTagDependenciesForInclude(includeTags) {
    const requiredTags = /* @__PURE__ */ Object.create(null);
    if (!includeTags) {
      return requiredTags;
    }
    if (Array.isArray(includeTags.exif) && includeTags.exif.length > 0) {
      requiredTags[EXIF_POINTER_TAGS.exifIfdPointer] = true;
      addPointerDependenciesFromExifTagSelectors(requiredTags, includeTags.exif);
    }
    for (const groupKey in EXIF_DEPENDENCY_TAGS) {
      if (isRequestedIncludeValue(includeTags[groupKey])) {
        const dependencyTags = EXIF_DEPENDENCY_TAGS[groupKey];
        for (let i = 0; i < dependencyTags.length; i++) {
          requiredTags[dependencyTags[i]] = true;
        }
        requiredTags[EXIF_POINTER_TAGS.exifIfdPointer] = true;
      }
    }
    if (isRequestedIncludeValue(includeTags.gps)) {
      requiredTags[EXIF_POINTER_TAGS.gpsInfoIfdPointer] = true;
      requiredTags[EXIF_POINTER_TAGS.exifIfdPointer] = true;
    }
    return requiredTags;
    function addPointerDependenciesFromExifTagSelectors(pointerSet, selectors) {
      for (let i = 0; i < selectors.length; i++) {
        const selector = selectors[i];
        if (typeof selector === "number") {
          if (GPS_IFD_TAG_IDS[selector]) {
            pointerSet[EXIF_POINTER_TAGS.gpsInfoIfdPointer] = true;
          }
          if (INTEROPERABILITY_IFD_TAG_IDS[selector]) {
            pointerSet[EXIF_POINTER_TAGS.interoperabilityIfdPointer] = true;
          }
        }
        if (typeof selector === "string") {
          addExifTagNamePointers(pointerSet, selector);
        }
      }
    }
  }
  function addExifTagNamePointers(pointerSet, name) {
    const nameLower = name.toLowerCase();
    if (nameLower.indexOf("gps") === 0) {
      pointerSet[EXIF_POINTER_TAGS.gpsInfoIfdPointer] = true;
    }
    if (nameLower.indexOf("interoperability") === 0 || nameLower.indexOf("relatedimage") === 0) {
      pointerSet[EXIF_POINTER_TAGS.interoperabilityIfdPointer] = true;
    }
  }
  function isRequestedIncludeValue(includeValue) {
    if (includeValue === true) {
      return true;
    }
    return Array.isArray(includeValue) && includeValue.length > 0;
  }
  function createTagFilter({ includeTags, excludeTags, includeTagsIsLimit } = {}) {
    const hasIncludeTags = Boolean(includeTags);
    const hasExcludeTags = Boolean(excludeTags);
    const isActive = hasIncludeTags || hasExcludeTags;
    const shouldReturn = /* @__PURE__ */ Object.create(null);
    const returnSelections = /* @__PURE__ */ Object.create(null);
    const parseSelections = /* @__PURE__ */ Object.create(null);
    if (!isActive) {
      return createNoopFilter();
    }
    const shouldParseExif = hasIncludeTags && (isGroupRequested(includeTags, "iptc") || isGroupRequested(includeTags, "xmp") || isGroupRequested(includeTags, "icc") || isGroupRequested(includeTags, "photoshop") || isGroupRequested(includeTags, "makerNotes") || isGroupRequested(includeTags, "thumbnail") || isGroupRequested(includeTags, "gps") || isGroupRequested(includeTags, "composite"));
    const shouldParseFile = hasIncludeTags && isGroupRequested(includeTags, "composite");
    let exifIncludeDependencies = /* @__PURE__ */ Object.create(null);
    if (hasIncludeTags) {
      exifIncludeDependencies = getExifIncludeDependencies(includeTags);
    }
    let fileIncludeDependencies = /* @__PURE__ */ Object.create(null);
    if (hasIncludeTags && shouldParseFile) {
      fileIncludeDependencies = buildLowercasedNameMap(
        COMPOSITE_DEPENDENCY_TAGS.file
      );
    }
    for (const groupKey in FILTER_GROUPS) {
      const hasIncludeEntry = hasIncludeTags && Object.prototype.hasOwnProperty.call(includeTags, groupKey) && !!includeTags[groupKey];
      const hasExcludeEntry = hasExcludeTags && Object.prototype.hasOwnProperty.call(excludeTags, groupKey);
      let excludeValue = void 0;
      if (hasExcludeEntry && (!hasIncludeEntry || includeTagsIsLimit)) {
        excludeValue = excludeTags[groupKey];
      }
      const returnSelection = buildSelection({
        groupKey,
        includeValue: hasIncludeEntry ? includeTags[groupKey] : void 0,
        excludeValue,
        extraIncludeNames: /* @__PURE__ */ Object.create(null)
      });
      shouldReturn[groupKey] = hasIncludeTags ? hasIncludeEntry : true;
      if (hasIncludeEntry && isEmptyArray(includeTags[groupKey])) {
        shouldReturn[groupKey] = false;
      }
      if (returnSelection.excludeAll) {
        shouldReturn[groupKey] = false;
      }
      returnSelections[groupKey] = returnSelection;
      const parseSelection = buildSelection({
        groupKey,
        includeValue: getParseIncludeValue({
          groupKey,
          hasIncludeTags,
          hasIncludeEntry,
          includeTags,
          shouldParseExif,
          shouldParseFile
        }),
        excludeValue,
        extraIncludeNames: getExtraParseIncludeNames({
          groupKey,
          hasIncludeTags,
          hasIncludeEntry,
          shouldParseExif,
          shouldParseFile,
          exifIncludeDependencies,
          fileIncludeDependencies
        })
      });
      parseSelections[groupKey] = parseSelection;
    }
    return {
      isActive,
      shouldReturnGroup,
      shouldParseGroup,
      shouldReturnTag,
      shouldParseTag
    };
    function shouldReturnGroup(groupKey) {
      if (!FILTER_GROUPS[groupKey]) {
        return true;
      }
      return !!shouldReturn[groupKey];
    }
    function shouldParseGroup(groupKey) {
      if (!FILTER_GROUPS[groupKey]) {
        return true;
      }
      if (shouldReturnGroup(groupKey)) {
        return true;
      }
      if (groupKey === "exif") {
        return shouldParseExif;
      }
      if (groupKey === "file") {
        return shouldParseFile;
      }
      return false;
    }
    function shouldReturnTag(groupKey, tagName, tagId) {
      if (!FILTER_GROUPS[groupKey]) {
        return true;
      }
      if (!shouldReturnGroup(groupKey)) {
        return false;
      }
      return matchesSelection(returnSelections[groupKey], tagName, tagId);
    }
    function shouldParseTag(groupKey, tagName, tagId) {
      if (!FILTER_GROUPS[groupKey]) {
        return true;
      }
      if (!shouldParseGroup(groupKey)) {
        return false;
      }
      return matchesSelection(parseSelections[groupKey], tagName, tagId);
    }
  }
  function createNoopFilter() {
    return {
      isActive: false,
      shouldReturnGroup: alwaysTrue,
      shouldParseGroup: alwaysTrue,
      shouldReturnTag: alwaysTrue,
      shouldParseTag: alwaysTrue
    };
    function alwaysTrue() {
      return true;
    }
  }
  const NOOP_TAG_FILTER = createNoopFilter();
  function getExifIncludeDependencies(includeTags) {
    const requiredTags = getExifTagDependenciesForInclude(includeTags);
    if (isGroupRequested(includeTags, "composite")) {
      addRequiredTags(requiredTags, COMPOSITE_DEPENDENCY_TAGS.exif);
      requiredTags[EXIF_POINTER_TAGS.exifIfdPointer] = true;
    }
    return requiredTags;
  }
  function getParseIncludeValue({
    groupKey,
    hasIncludeTags,
    hasIncludeEntry,
    includeTags,
    shouldParseExif,
    shouldParseFile
  }) {
    if (!hasIncludeTags) {
      return true;
    }
    if (hasIncludeEntry) {
      if (groupKey === "thumbnail" && Array.isArray(includeTags[groupKey])) {
        return true;
      }
      return includeTags[groupKey];
    }
    if (groupKey === "exif" && shouldParseExif) {
      return [];
    }
    if (groupKey === "file" && shouldParseFile) {
      return [];
    }
    return void 0;
  }
  function getExtraParseIncludeNames({
    groupKey,
    hasIncludeTags,
    hasIncludeEntry,
    shouldParseExif,
    shouldParseFile,
    exifIncludeDependencies,
    fileIncludeDependencies
  }) {
    if (!hasIncludeTags) {
      return /* @__PURE__ */ Object.create(null);
    }
    if (groupKey === "exif") {
      if (shouldParseExif || hasIncludeEntry && Object.keys(exifIncludeDependencies).length > 0) {
        return exifIncludeDependencies;
      }
    }
    if (groupKey === "file" && shouldParseFile) {
      return fileIncludeDependencies;
    }
    return /* @__PURE__ */ Object.create(null);
  }
  function isGroupRequested(includeTags, groupKey) {
    if (!includeTags || !Object.prototype.hasOwnProperty.call(includeTags, groupKey)) {
      return false;
    }
    const includeValue = includeTags[groupKey];
    if (includeValue === true) {
      return true;
    }
    return Array.isArray(includeValue) && includeValue.length > 0;
  }
  function isEmptyArray(value) {
    return Array.isArray(value) && value.length === 0;
  }
  function buildSelection({ groupKey, includeValue, excludeValue, extraIncludeNames }) {
    const isIdCapable = !!ID_CAPABLE_GROUPS[groupKey];
    const selection = {
      includeAll: false,
      includeNames: void 0,
      includeIds: void 0,
      excludeAll: false,
      excludeNames: void 0,
      excludeIds: void 0
    };
    if (includeValue === true) {
      selection.includeAll = true;
    } else if (Array.isArray(includeValue)) {
      selection.includeNames = /* @__PURE__ */ Object.create(null);
      if (isIdCapable) {
        selection.includeIds = /* @__PURE__ */ Object.create(null);
      }
      for (let i = 0; i < includeValue.length; i++) {
        addSelector(selection, includeValue[i]);
      }
      for (const extraName in extraIncludeNames) {
        selection.includeNames[extraName.toLowerCase()] = true;
      }
    } else if (extraIncludeNames && Object.keys(extraIncludeNames).length > 0) {
      selection.includeNames = /* @__PURE__ */ Object.create(null);
      for (const extraName in extraIncludeNames) {
        selection.includeNames[extraName.toLowerCase()] = true;
      }
    }
    if (excludeValue === true) {
      selection.excludeAll = true;
      return selection;
    }
    if (Array.isArray(excludeValue)) {
      selection.excludeNames = /* @__PURE__ */ Object.create(null);
      if (isIdCapable) {
        selection.excludeIds = /* @__PURE__ */ Object.create(null);
      }
      for (let i = 0; i < excludeValue.length; i++) {
        addExcludeSelector(selection, excludeValue[i]);
      }
    }
    return selection;
    function addSelector(targetSelection, selector) {
      if (typeof selector === "number" && targetSelection.includeIds) {
        targetSelection.includeIds[String(selector)] = true;
        return;
      }
      if (typeof selector === "string") {
        targetSelection.includeNames[selector.toLowerCase()] = true;
      }
    }
    function addExcludeSelector(targetSelection, selector) {
      if (typeof selector === "number" && targetSelection.excludeIds) {
        targetSelection.excludeIds[String(selector)] = true;
        return;
      }
      if (typeof selector === "string") {
        targetSelection.excludeNames[selector.toLowerCase()] = true;
      }
    }
  }
  function matchesSelection(selection, tagName, tagId) {
    if (selection.excludeAll) {
      return false;
    }
    if (selection.includeAll) {
      return !isExcluded(selection, tagName, tagId);
    }
    if (!selection.includeNames && !selection.includeIds) {
      return !isExcluded(selection, tagName, tagId);
    }
    if (isIncluded(selection, tagName, tagId)) {
      return !isExcluded(selection, tagName, tagId);
    }
    return false;
  }
  function isIncluded(selection, tagName, tagId) {
    if (tagId !== void 0 && selection.includeIds) {
      if (selection.includeIds[String(tagId)]) {
        return true;
      }
    }
    if (tagName && selection.includeNames) {
      if (selection.includeNames[String(tagName).toLowerCase()]) {
        return true;
      }
    }
    return false;
  }
  function isExcluded(selection, tagName, tagId) {
    if (tagId !== void 0 && selection.excludeIds) {
      if (selection.excludeIds[String(tagId)]) {
        return true;
      }
    }
    if (tagName && selection.excludeNames) {
      if (selection.excludeNames[String(tagName).toLowerCase()]) {
        return true;
      }
    }
    return false;
  }
  function buildLowercasedNameMap(names) {
    const map = /* @__PURE__ */ Object.create(null);
    for (let i = 0; i < names.length; i++) {
      map[names[i].toLowerCase()] = true;
    }
    return map;
  }
  function addRequiredTags(requiredTags, tags) {
    for (let i = 0; i < tags.length; i++) {
      requiredTags[tags[i]] = true;
    }
  }
  function filterTagsForParse(groupKey, readTags2, tagFilter) {
    if (!tagFilter.isActive) {
      return readTags2;
    }
    return filterTags(groupKey, readTags2, tagFilter.shouldParseTag);
  }
  function filterTagsForReturn(groupKey, readTags2, tagFilter) {
    if (!tagFilter.isActive) {
      return readTags2;
    }
    return filterTags(groupKey, readTags2, tagFilter.shouldReturnTag);
  }
  function filterTags(groupKey, readTags2, matchesTag) {
    if (!readTags2) {
      return readTags2;
    }
    const filteredTags = {};
    for (const tagName in readTags2) {
      const tagValue = readTags2[tagName];
      const tagId = getTagId(tagValue);
      if (matchesTag(groupKey, tagName, tagId)) {
        setProperty(filteredTags, tagName, tagValue);
      }
    }
    return filteredTags;
    function getTagId(tagValue) {
      if (!tagValue) {
        return void 0;
      }
      if (Array.isArray(tagValue)) {
        if (tagValue.length === 0) {
          return void 0;
        }
        return tagValue[0].id;
      }
      return tagValue.id;
    }
  }
  const DECODER_ORDER = ["canon", "pentax"];
  function parsedTags(groupKey, readTags2, ctx) {
    return { tags: filterTagsForParse(groupKey, readTags2, ctx.tagFilter) };
  }
  function getBlockDataView(block, ctx) {
    if (block.getDataView) {
      return block.getDataView();
    }
    return block.dataView || ctx.dataView;
  }
  function getBrobDataView(dataView, brobBlock) {
    const length = Math.max(0, Math.min(brobBlock.length, dataView.byteLength - brobBlock.dataOffset));
    return new DataView(dataView.buffer, dataView.byteOffset + brobBlock.dataOffset, length);
  }
  function getInputSizeBound(dataView, perInputSize, allowance) {
    const byteLength = dataView !== void 0 && typeof dataView.byteLength === "number" ? dataView.byteLength : 0;
    return perInputSize * byteLength + allowance;
  }
  function getEmbeddableMergeDescriptor(block, slot, carriedSlot) {
    if (block.carried !== void 0) {
      return { slot: carriedSlot, mode: block.carried === "main" ? "assign" : "merge" };
    }
    return { slot, mode: block.origin !== void 0 ? "merge" : "assign" };
  }
  function isPngTextChunkBlock(block) {
    return block.text !== void 0;
  }
  function mergeMakerNoteGroups(groups) {
    const makerNoteGroups = groups.filter(consumesMakerNote);
    if (makerNoteGroups.length < 2) {
      return groups;
    }
    let listedDecoders = [];
    for (let i = 0; i < makerNoteGroups.length; i++) {
      listedDecoders = listedDecoders.concat(makerNoteGroups[i].decoders);
    }
    const decoders = getDecodersInPrecedence(
      listedDecoders.filter((decoder, index) => listedDecoders.indexOf(decoder) === index)
    );
    const merged = {
      key: makerNoteGroups[0].key,
      consumes: ["makerNote"],
      emits: [],
      decoders,
      read: (block, ctx) => readMakerNoteWithDecoders(block, ctx, decoders),
      merge: makerNoteGroups[0].merge,
      fromExif: getMakerNoteBlockFromExif
    };
    return groups.filter((group) => !consumesMakerNote(group)).concat([merged]);
  }
  function consumesMakerNote(group) {
    return group.consumes.indexOf("makerNote") !== -1;
  }
  function getDecodersInPrecedence(decoders) {
    let ordered = decoders.filter((decoder) => DECODER_ORDER.indexOf(decoder.name) === -1);
    for (let i = 0; i < DECODER_ORDER.length; i++) {
      ordered = ordered.concat(decoders.filter((decoder) => decoder.name === DECODER_ORDER[i]));
    }
    return ordered;
  }
  function readMakerNoteWithDecoders(block, ctx, decoders) {
    for (let i = 0; i < decoders.length; i++) {
      if (decoders[i].matches({ make: block.make, model: block.model, bytes: block.bytes }) === true) {
        return readWithDecoder(decoders[i], block, ctx);
      }
    }
    return void 0;
  }
  function readWithDecoder(decoder, block, ctx) {
    const tags = decoder.read({
      tiffView: block.tiffView,
      tiffHeaderOffset: block.tiffHeaderOffset,
      makerNoteOffset: block.makerNoteOffset,
      byteOrder: block.byteOrder,
      context: { includeUnknown: ctx.options.includeUnknown, computed: ctx.options.computed, engineContext: ctx }
    });
    if (isThenable(tags)) {
      return Promise.resolve(tags).then((resolvedTags) => ({ tags: resolvedTags }));
    }
    return { tags };
  }
  function getMakerNoteBlockFromExif(parsed, exif2) {
    return parsed["MakerNote"] && exif2.makerNoteOffset !== void 0 && {
      kind: "makerNote",
      tiffView: exif2.view,
      tiffHeaderOffset: exif2.tiffHeaderOffset,
      makerNoteOffset: exif2.makerNoteOffset,
      byteOrder: exif2.byteOrder,
      make: getFirstString(parsed["Make"]),
      model: getFirstString(parsed["Model"]),
      bytes: parsed["MakerNote"].value,
      carried: exif2.carried
    };
  }
  function getFirstString(tag) {
    return tag && Array.isArray(tag.value) && typeof tag.value[0] === "string" ? tag.value[0] : void 0;
  }
  const DETECTION_ORDER = ["tiff", "jpeg", "png", "heic", "avif", "jxl", "webp", "gif", "xml"];
  const DISPATCH_ORDER = [
    "file",
    "jfif",
    "exif",
    "iptc",
    "xmp",
    "icc",
    "mpf",
    "pngFile",
    "pngText",
    "pngChunk",
    "riff",
    "gif",
    "jxlFile",
    "isoBmffFile",
    "photoshop",
    "makerNote",
    "thumbnail"
  ];
  const DERIVED_ORDER = ["gps", "composite"];
  var Composition = {
    createComposition
  };
  function createComposition({ formats, groups }) {
    const engineGroups = getEngineGroups(formats, groups);
    const derived = sortByOrder(unique(groups.filter(isDerivedGroup)), DERIVED_ORDER, (group) => group.key);
    return {
      groups: engineGroups,
      dispatchKind,
      rank,
      suppressions: getSuppressions(engineGroups),
      formats: sortByOrder(unique(formats), DETECTION_ORDER, (format) => format.header.fileType.value),
      derived,
      composed: {
        formats: getFlags(formats, (format) => [format.header.fileType.value]),
        groups: getFlags(groups, (group) => [group.key]),
        kinds: getFlags(engineGroups, (group) => group.consumes),
        fromExif: getFromExif(engineGroups)
      },
      decompression: getDecompression(formats),
      mergeModes: getMergeModes(engineGroups.concat(derived)),
      prepareMergeBlocks: getSteps(engineGroups, "prepareMergeBlocks"),
      finishTags: getSteps(engineGroups, "finishTags")
    };
  }
  function getEngineGroups(formats, groups) {
    let candidates = [];
    for (let i = 0; i < formats.length; i++) {
      candidates = candidates.concat(formats[i].readers);
    }
    candidates = candidates.concat(groups.filter((group) => !isDerivedGroup(group)));
    const readers = unique(candidates.filter((group) => group !== void 0));
    return sortByOrder(combineGroups(readers), DISPATCH_ORDER, (group) => group.consumes[0]);
  }
  function isDerivedGroup(group) {
    return group.read === void 0;
  }
  function combineGroups(groups) {
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].combine !== void 0) {
        return groups[i].combine(groups);
      }
    }
    return groups;
  }
  function unique(items) {
    return items.filter((item, index) => items.indexOf(item) === index);
  }
  function sortByOrder(items, order, getName2) {
    return items.map((item, index) => ({ item, index, position: order.indexOf(getName2(item)) })).sort((a, b) => a.position - b.position || a.index - b.index).map((entry) => entry.item);
  }
  function dispatchKind(block) {
    return isPngTextChunkBlock(block) ? "pngText" : block.kind;
  }
  function rank(block) {
    return block.kind === "exif" && block.compression !== void 0 && !isPngTextChunkBlock(block) ? 0 : 1;
  }
  function getSuppressions(groups) {
    let suppressions = [];
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].suppressions !== void 0) {
        suppressions = suppressions.concat(groups[i].suppressions);
      }
    }
    return suppressions;
  }
  function getFlags(items, getNames) {
    const flags = /* @__PURE__ */ Object.create(null);
    for (let i = 0; i < items.length; i++) {
      const names = getNames(items[i]);
      for (let j = 0; j < names.length; j++) {
        flags[names[j]] = true;
      }
    }
    return flags;
  }
  function getFromExif(groups) {
    const fromExif = /* @__PURE__ */ Object.create(null);
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].fromExif !== void 0) {
        fromExif[groups[i].consumes[0]] = groups[i].fromExif;
      }
    }
    return fromExif;
  }
  function getDecompression(formats) {
    for (let i = 0; i < formats.length; i++) {
      if (formats[i].header.decompression !== void 0) {
        return formats[i].header.decompression;
      }
    }
    return void 0;
  }
  function getMergeModes(groups) {
    const modes = /* @__PURE__ */ Object.create(null);
    for (let i = 0; i < groups.length; i++) {
      objectAssign(modes, groups[i].mergeModes);
    }
    return modes;
  }
  function getSteps(groups, name) {
    const steps = [];
    for (let i = 0; i < groups.length; i++) {
      if (groups[i][name] !== void 0) {
        steps.push(groups[i][name]);
      }
    }
    return steps;
  }
  function createIsHiddenInSyncMode(formats) {
    const formatRules = [];
    for (let i = 0; i < formats.length; i++) {
      if (formats[i].header.isHiddenInSyncMode !== void 0) {
        formatRules.push(formats[i].header.isHiddenInSyncMode);
      }
    }
    return function isHiddenInSyncMode(block) {
      return block.kind === "icc" && block.compression !== void 0 || formatRules.some((isHidden) => isHidden(block));
    };
  }
  var ImageHeader = {
    parseAppMarkers
  };
  function parseAppMarkers(dataView, includeRanges, formats) {
    const ranges = includeRanges ? [] : void 0;
    for (let i = 0; i < formats.length; i++) {
      const header = formats[i].header;
      if (header.detect(dataView)) {
        return finalize(header.find(dataView, ranges), header.fileType.value, header.fileType.description, ranges);
      }
    }
    throw new UnsupportedFormatError("Invalid image format");
  }
  function finalize(blocks, fileType, fileTypeDescription, ranges) {
    const result = { fileType: { value: fileType, description: fileTypeDescription }, blocks };
    if (ranges !== void 0) {
      result.ranges = ranges;
      result.truncated = !!ranges.truncated;
      if (ranges.resumeEnd) {
        result.resumeEnd = ranges.resumeEnd;
      }
    }
    return result;
  }
  const MERGE_ORDER = {
    expanded: [
      "file",
      "jfif",
      "carriedIptc",
      "carriedXmp",
      "carriedPhotoshop",
      "carriedIcc",
      "carriedMakerNotes",
      "exif",
      "iptc",
      "xmp",
      "brobExif",
      "brobXmp",
      "icc",
      "mpf",
      "pngFile",
      "pngText",
      "deferredPngText",
      "pngChunk",
      "riff",
      "gif",
      "jxlFile",
      "isoBmffFile",
      "gps",
      "composite",
      "thumbnail",
      "fileType",
      "metadataRange"
    ],
    flat: [
      "file",
      "jfif",
      "carriedIptc",
      "carriedPhotoshop",
      "carriedIcc",
      "carriedMakerNotes",
      "exif",
      "carriedXmp",
      "iptc",
      "xmp",
      "brobExif",
      "brobXmp",
      "icc",
      "mpf",
      "pngFile",
      "pngText",
      "deferredPngText",
      "pngChunk",
      "riff",
      "gif",
      "jxlFile",
      "isoBmffFile",
      "gps",
      "composite",
      "thumbnail",
      "fileType",
      "metadataRange"
    ]
  };
  const CORE_MERGE_MODES = {
    assign: assignGroupTags,
    merge: mergeGroupTags,
    nested: mergeNestedBlocks,
    thumbnail: removeThumbnailTag,
    fileType: addFileType,
    metadataRange: addMetadataRange
  };
  function buildTagsFromMergeBlocks({
    mergeBlocks,
    parsedGroups,
    expanded,
    tagFilter,
    tagFilterIsReadCap,
    dataView,
    fileType,
    modes = {},
    deps
  }) {
    const context = {
      parsedGroups,
      expanded,
      tagFilter,
      compositeInput: tagFilterIsReadCap && !expanded && tagFilter.shouldReturnGroup("composite") ? {} : void 0,
      dataView,
      fileType,
      thumbnails: [],
      modes,
      deps,
      merge: createInPlaceMerge(deps)
    };
    const orderedBlocks = getBlocksInMergeOrder(mergeBlocks, expanded);
    let tags = {};
    for (let i = 0; i < orderedBlocks.length; i++) {
      tags = applyMergeMode(tags, orderedBlocks[i], context);
    }
    return tags;
  }
  function getBlocksInMergeOrder(blocks, expanded) {
    const order = expanded ? MERGE_ORDER.expanded : MERGE_ORDER.flat;
    return blocks.map((block, index) => ({ block, index, position: order.indexOf(block.slot) })).sort((a, b) => a.position - b.position || a.index - b.index).map((entry) => entry.block);
  }
  function applyMergeMode(tags, block, context) {
    const mode = context.modes[block.mode] || CORE_MERGE_MODES[block.mode];
    return mode(tags, block, context);
  }
  function assignGroupTags(tags, block, context) {
    context.parsedGroups[block.group] = block.tags;
    addToCompositeInput(block.tags, context);
    if (!context.tagFilter.shouldReturnGroup(block.group)) {
      return tags;
    }
    const returnedTags = context.deps.filterTagsForReturn(block.group, block.tags, context.tagFilter);
    return mergeAssignGroup(tags, block.group, returnedTags, context.expanded, context.deps);
  }
  function addToCompositeInput(blockTags, context) {
    if (context.compositeInput) {
      context.deps.objectAssign(context.compositeInput, blockTags);
    }
  }
  function mergeAssignGroup(tags, groupKey, returnedTags, expanded, deps) {
    if (expanded) {
      tags[groupKey] = returnedTags;
      return tags;
    }
    return deps.objectAssign({}, tags, getTagsForFlat(groupKey, returnedTags, deps));
  }
  function getTagsForFlat(groupKey, returnedTags, deps) {
    if (groupKey !== "xmp") {
      return returnedTags;
    }
    const xmpTagsWithoutRaw = deps.objectAssign({}, returnedTags);
    delete xmpTagsWithoutRaw._raw;
    return xmpTagsWithoutRaw;
  }
  function mergeGroupTags(tags, block, context) {
    context.merge.group(context.parsedGroups, block.group, block.tags);
    addToCompositeInput(block.tags, context);
    if (!context.tagFilter.shouldReturnGroup(block.group)) {
      return tags;
    }
    const returnedTags = context.deps.filterTagsForReturn(block.group, block.tags, context.tagFilter);
    if (context.expanded) {
      context.merge.group(tags, block.group, returnedTags);
      return tags;
    }
    return context.merge.topLevel(tags, getTagsForFlat(block.group, returnedTags, context.deps));
  }
  function mergeNestedBlocks(tags, block, context) {
    return mergeEmbeddedBlocks(tags, block.blocks, context);
  }
  function mergeEmbeddedBlocks(tags, blocks, context) {
    const orderedBlocks = getBlocksInMergeOrder(blocks, context.expanded);
    for (let i = 0; i < orderedBlocks.length; i++) {
      tags = applyMergeMode(tags, orderedBlocks[i], context);
    }
    return tags;
  }
  function removeThumbnailTag(tags) {
    delete tags.Thumbnail;
    return tags;
  }
  function addFileType(tags, block, context) {
    delete tags.FileType;
    if (context.fileType && context.tagFilter.shouldReturnGroup("file") && context.tagFilter.shouldReturnTag("file", "FileType")) {
      if (context.expanded) {
        if (!tags.file) {
          tags.file = {};
        }
        tags.file.FileType = context.fileType;
      } else {
        tags.FileType = context.fileType;
      }
    }
    return tags;
  }
  function addMetadataRange(tags, block, context) {
    if (!context.expanded) {
      return tags;
    }
    const metadataRange = buildMetadataRange(
      block.metadataBlocks,
      block.metadataTruncated,
      block.metadataResumeEnd,
      context.dataView,
      context.parsedGroups
    );
    if (metadataRange) {
      tags.metadataRange = metadataRange;
    }
    return tags;
  }
  function createInPlaceMerge(deps) {
    const ownedContainers = [];
    return {
      group(holder, key, source) {
        holder[key] = own(holder[key]);
        deps.objectAssign(holder[key], source);
      },
      topLevel(tags, source) {
        return deps.objectAssign(own(tags), source);
      }
    };
    function own(container) {
      if (ownedContainers.indexOf(container) !== -1) {
        return container;
      }
      const copy = deps.objectAssign({}, container);
      ownedContainers.push(copy);
      return copy;
    }
  }
  function buildMetadataRange(metadataBlocks, metadataTruncated, metadataResumeEnd, dataView, parsedGroups) {
    const blocks = (metadataBlocks || []).slice();
    const finderTruncated = !!metadataTruncated;
    if (parsedGroups && parsedGroups.mpf && Array.isArray(parsedGroups.mpf.Images)) {
      for (let i = 0; i < parsedGroups.mpf.Images.length; i++) {
        const image = parsedGroups.mpf.Images[i];
        if (!image || !image.ImageOffset || !image.ImageSize) {
          continue;
        }
        const offset = image.ImageOffset.value;
        const size = image.ImageSize.value;
        if (typeof offset !== "number" || offset <= 0 || typeof size !== "number" || size <= 0) {
          continue;
        }
        blocks.push({
          type: "mpfImage",
          start: offset,
          end: offset + size
        });
      }
    }
    blocks.sort((a, b) => a.start - b.start);
    const first = blocks[0];
    let end = finderTruncated && metadataResumeEnd || 0;
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i].end > end) {
        end = blocks[i].end;
      }
    }
    if (!first && !end) {
      return void 0;
    }
    const byteLength = dataView && typeof dataView.byteLength === "number" ? dataView.byteLength : 0;
    const complete = !finderTruncated && end <= byteLength;
    return { start: first ? first.start : 0, end, complete, blocks };
  }
  const MAX_BLOCK_DEPTH = 3;
  function run(composition, blocks, context) {
    const plan = createDispatchPlan(composition, blocks, context);
    const roots = [];
    const deferred = [];
    for (let i = 0; i < plan.finderBlocks.length; i++) {
      dispatchBlock(plan.finderBlocks[i], 1, roots, deferred, plan);
    }
    if (!context.options.async) {
      return { mergeBlocks: getMergeBlocks(roots) };
    }
    return runDeferredRounds(deferred, plan).then(() => ({ mergeBlocks: getMergeBlocks(roots) }));
  }
  function createDispatchPlan(composition, blocks, context) {
    const consumedKinds = /* @__PURE__ */ Object.create(null);
    const groups = composition.groups;
    for (let i = 0; i < groups.length; i++) {
      for (let j = 0; j < groups[i].consumes.length; j++) {
        consumedKinds[groups[i].consumes[j]] = true;
      }
    }
    const plan = {
      composition,
      context,
      consumedKinds,
      consumersOf,
      shouldDispatch: createShouldDispatch(groups, consumersOf, context.tagFilter),
      finderBlocks: void 0
    };
    plan.finderBlocks = getFinderBlocksToDispatch(composition.rank, getFinderCandidates(composition, blocks, plan));
    return plan;
    function consumersOf(kind) {
      return groups.filter((group) => group.consumes.indexOf(kind) !== -1);
    }
  }
  function createShouldDispatch(groups, consumersOf, tagFilter) {
    const verdicts = [];
    return shouldDispatch;
    function shouldDispatch(group) {
      const index = groups.indexOf(group);
      if (verdicts[index] === void 0) {
        verdicts[index] = "visiting";
        verdicts[index] = tagFilter.shouldParseGroup(group.key) || group.emits.some((kind) => consumersOf(kind).some(shouldDispatch));
      }
      return verdicts[index] === true;
    }
  }
  function getFinderCandidates(composition, blocks, plan) {
    const candidates = [];
    for (let i = 0; i < blocks.length; i++) {
      const position = getDispatchPosition(composition.groups, composition.dispatchKind(blocks[i]));
      if (position === -1 || isCompressedInSyncMode(blocks[i], plan.context)) {
        continue;
      }
      candidates.push({ block: blocks[i], index: i, position });
    }
    return candidates;
  }
  function getDispatchPosition(groups, kind) {
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].consumes.indexOf(kind) !== -1) {
        return i;
      }
    }
    return -1;
  }
  function getFinderBlocksToDispatch(rank2, candidates) {
    const topRanks = /* @__PURE__ */ Object.create(null);
    for (let i = 0; i < candidates.length; i++) {
      const kind = candidates[i].block.kind;
      candidates[i].rank = rank2(candidates[i].block);
      if (topRanks[kind] === void 0 || candidates[i].rank > topRanks[kind]) {
        topRanks[kind] = candidates[i].rank;
      }
    }
    return candidates.filter((candidate) => candidate.rank === topRanks[candidate.block.kind]).sort((a, b) => a.position - b.position || a.index - b.index).map((candidate) => candidate.block);
  }
  function isCompressedInSyncMode(block, context) {
    return !context.options.async && block.compression !== void 0;
  }
  function dispatchBlock(block, depth, siblings, deferred, plan) {
    const groups = plan.consumersOf(plan.composition.dispatchKind(block));
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      if (!plan.shouldDispatch(group)) {
        continue;
      }
      const node = { group, block, tags: void 0, children: [] };
      let result;
      try {
        result = group.read(block, plan.context);
      } catch (error) {
        continue;
      }
      if (isThenable(result)) {
        if (!plan.context.options.async) {
          throw new Error("Promise is required when async mode is enabled.");
        }
        siblings.push(node);
        deferred.push({ node, depth, promise: Promise.resolve(result).then(keepResult, dropResult) });
        continue;
      }
      if (result === void 0) {
        continue;
      }
      siblings.push(node);
      node.tags = result.tags;
      dispatchEmittedBlocks(result.blocks, depth + 1, node.children, deferred, plan);
    }
  }
  function keepResult(result) {
    return result;
  }
  function dropResult() {
    return void 0;
  }
  function dispatchEmittedBlocks(blocks, depth, children, deferred, plan) {
    if (!blocks) {
      return;
    }
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (depth > MAX_BLOCK_DEPTH || !plan.consumedKinds[plan.composition.dispatchKind(block)] || isCompressedInSyncMode(block, plan.context) || isSuppressed(block, plan)) {
        continue;
      }
      dispatchBlock(block, depth, children, deferred, plan);
    }
  }
  function isSuppressed(block, plan) {
    const rules = plan.composition.suppressions;
    for (let i = 0; i < rules.length; i++) {
      if (rules[i].kind === block.kind && rules[i].isSuppressed(block, plan.finderBlocks, plan.context)) {
        return true;
      }
    }
    return false;
  }
  function runDeferredRounds(deferred, plan) {
    if (deferred.length === 0) {
      return Promise.resolve();
    }
    return Promise.all(deferred.map((entry) => entry.promise)).then((results) => {
      const nextRound = [];
      for (let i = 0; i < deferred.length; i++) {
        const { node, depth } = deferred[i];
        if (results[i] === void 0) {
          continue;
        }
        node.tags = results[i].tags;
        dispatchEmittedBlocks(results[i].blocks, depth + 1, node.children, nextRound, plan);
      }
      return runDeferredRounds(nextRound, plan);
    });
  }
  function getMergeBlocks(nodes) {
    const mergeBlocks = [];
    for (let i = 0; i < nodes.length; i++) {
      mergeBlocks.push.apply(mergeBlocks, getNodeMergeBlocks(nodes[i]));
    }
    return mergeBlocks;
  }
  function getNodeMergeBlocks(node) {
    const merge = node.group.merge(node.block);
    const own = node.tags === void 0 ? [] : [objectAssign({ group: node.group.key, tags: node.tags }, merge)];
    const children = getMergeBlocks(node.children);
    if (children.length === 0 && merge.outerSlot === void 0) {
      return own;
    }
    return [{ slot: merge.outerSlot || merge.slot, mode: "nested", blocks: own.concat(children) }];
  }
  function createContext({ dataView, options, tagFilter, decompressConfig, getBase64Image: getBase64Image2, getDomParser, composed, decompression: decompression2 }) {
    const context = /* @__PURE__ */ Object.create(null);
    context.dataView = dataView;
    context.options = options;
    context.tagFilter = tagFilter;
    context.decompressConfig = decompressConfig;
    context.getBase64Image = getBase64Image2;
    context.getDomParser = getDomParser;
    context.composed = composed;
    context.valueBudget = void 0;
    context.decompress = decompression2 ? decompression2.createPooledDecompress(decompressConfig) : void 0;
    return context;
  }
  function readView(composition, dataView, options, environment) {
    const {
      expanded = false,
      async = false,
      computed = false,
      includeUnknown = false,
      includeOffsets = false,
      domParser = void 0,
      includeTags = void 0,
      excludeTags = void 0,
      decompress: decompressConfig = void 0
    } = options;
    dataView = getSelfContainedDataView(dataView);
    const { fileType, blocks: allBlocks, ranges, truncated, resumeEnd } = ImageHeader.parseAppMarkers(dataView, expanded && includeOffsets, composition.formats);
    if (async) {
      assertPromiseSupport();
    }
    const blocks = async ? allBlocks : allBlocks.filter((block) => !composition.isHiddenInSyncMode(block));
    const tagFilter = environment.createTagFilter({ includeTags, excludeTags, includeTagsIsLimit: environment.includeTagsIsLimit });
    const tagFilterIsReadCap = Boolean(environment.includeTagsIsLimit) && !excludeTags;
    const context = createContext({
      dataView,
      options: { expanded, async, computed, includeUnknown, includeOffsets, domParser, includeTags, excludeTags },
      tagFilter,
      decompressConfig: composition.decompression ? composition.decompression.withDecompressBudget(decompressConfig) : void 0,
      getBase64Image: environment.getBase64Image,
      getDomParser: environment.getDomParser,
      composed: composition.composed,
      decompression: composition.decompression
    });
    const result = run(composition, blocks, context);
    return async ? result.then(finish) : finish(result);
    function finish({ mergeBlocks }) {
      for (let i = 0; i < composition.prepareMergeBlocks.length; i++) {
        mergeBlocks = composition.prepareMergeBlocks[i](mergeBlocks);
      }
      let tags = buildTagsFromMergeBlocks({
        mergeBlocks: mergeBlocks.concat(getDerivedBlocks(composition, { expanded, includeOffsets, async, ranges, truncated, resumeEnd })),
        parsedGroups: /* @__PURE__ */ Object.create(null),
        expanded,
        tagFilter,
        tagFilterIsReadCap,
        dataView,
        fileType,
        modes: composition.mergeModes,
        deps: { objectAssign, filterTagsForReturn }
      });
      for (let i = 0; i < composition.finishTags.length; i++) {
        tags = composition.finishTags[i](tags, { expanded, async, tagFilter, blocks });
      }
      return tags;
    }
  }
  function getSelfContainedDataView(dataView) {
    if (isWindowIntoLargerBuffer(dataView)) {
      return getDataView(dataView.buffer.slice(dataView.byteOffset, dataView.byteOffset + dataView.byteLength));
    }
    return dataView;
  }
  function isWindowIntoLargerBuffer(dataView) {
    return isDataViewLike(dataView) && (dataView.byteOffset > 0 || dataView.byteLength < dataView.buffer.byteLength);
  }
  function isDataViewLike(dataView) {
    return !!dataView && typeof dataView.getUint8 === "function" && typeof dataView.byteOffset === "number" && typeof dataView.byteLength === "number" && !!dataView.buffer && typeof dataView.buffer.slice === "function";
  }
  function getDerivedBlocks(composition, { expanded, includeOffsets, async, ranges, truncated, resumeEnd }) {
    const blocks = composition.derived.map((group) => group.merge());
    blocks.push({ slot: "thumbnail", mode: "thumbnail" });
    blocks.push({ slot: "fileType", mode: "fileType" });
    if (expanded && includeOffsets) {
      blocks.push({
        slot: "metadataRange",
        mode: "metadataRange",
        metadataBlocks: getMetadataRangeBlocks(composition, ranges, async),
        metadataTruncated: !!truncated,
        metadataResumeEnd: resumeEnd
      });
    }
    return blocks;
  }
  function getMetadataRangeBlocks(composition, ranges, async) {
    const entries = ranges || [];
    const isCapped = entries.length >= MAX_METADATA_BLOCKS;
    const lastIndex = entries.length - 1;
    const metadataBlocks = [];
    for (let i = 0; i < entries.length; i++) {
      const { block, start, end } = entries[i];
      const isWidenedLast = isCapped && i === lastIndex;
      if (isWidenedLast || (async || !composition.isHiddenInSyncMode(block)) && isParsedRangeType(composition, block)) {
        metadataBlocks.push({ type: getRangeType(block), start, end });
      }
    }
    return metadataBlocks;
  }
  function isParsedRangeType(composition, block) {
    return composition.composed.kinds[composition.dispatchKind(block)] === true;
  }
  function getRangeType(block) {
    if (isPngTextChunkBlock(block) || block.kind === "pngChunk") {
      return "png";
    }
    if (block.kind === "pngFile") {
      return "file";
    }
    return block.kind;
  }
  const LITTLE_ENDIAN = 18761;
  const BIG_ENDIAN = 19789;
  var ByteOrder = {
    BIG_ENDIAN,
    LITTLE_ENDIAN,
    getByteOrder
  };
  function getByteOrder(dataView, tiffHeaderOffset) {
    if (dataView.getUint16(tiffHeaderOffset) === LITTLE_ENDIAN) {
      return LITTLE_ENDIAN;
    } else if (dataView.getUint16(tiffHeaderOffset) === BIG_ENDIAN) {
      return BIG_ENDIAN;
    }
    throw new Error("Illegal byte order value. Faulty image.");
  }
  const TIFF_BYTE_ORDER_OFFSET = 0;
  const TIFF_ID_OFFSET = 2;
  const TIFF_IFD_OFFSET_OFFSET = 4;
  const TIFF_HEADER_LENGTH = 8;
  const TIFF_ID = 42;
  const IFD_ENTRY_COUNT_LENGTH = 2;
  const IFD_ENTRY_LENGTH = 12;
  const NEXT_IFD_POINTER_LENGTH = 4;
  var Tiff = {
    isTiffFile,
    findTiffOffsets
  };
  function isTiffFile(dataView) {
    const MIN_TIFF_DATA_BUFFER_LENGTH = 4;
    return !!dataView && dataView.byteLength >= MIN_TIFF_DATA_BUFFER_LENGTH && hasTiffMarker(dataView);
  }
  function hasTiffMarker(dataView) {
    const littleEndian = dataView.getUint16(0) === ByteOrder.LITTLE_ENDIAN;
    return dataView.getUint16(TIFF_ID_OFFSET, littleEndian) === TIFF_ID;
  }
  function findTiffOffsets() {
    const TIFF_FILE_HEADER_OFFSET = 0;
    return [{ kind: "exif", tiffHeaderOffset: TIFF_FILE_HEADER_OFFSET }];
  }
  const FORMAT_BRAND = "exifreader.format";
  const GROUP_BRAND = "exifreader.group";
  const tiffHeader = {
    fileType: { value: "tiff", description: "TIFF" },
    detect: (dataView) => Tiff.isTiffFile(dataView),
    find: () => Tiff.findTiffOffsets()
  };
  const tiff = {
    header: tiffHeader,
    readers: [],
    brand: FORMAT_BRAND
  };
  var Jpeg = {
    isJpegFile,
    findJpegOffsets
  };
  const MIN_JPEG_DATA_BUFFER_LENGTH = 2;
  const JPEG_ID = 65496;
  const JPEG_ID_SIZE = 2;
  const APP_ID_OFFSET = 4;
  const APP_MARKER_SIZE = 2;
  const JFIF_DATA_OFFSET = 2;
  const TIFF_HEADER_OFFSET = 10;
  const IPTC_DATA_OFFSET = 18;
  const XMP_DATA_OFFSET = 33;
  const XMP_EXTENDED_DATA_OFFSET = 79;
  const APP2_ICC_DATA_OFFSET = 18;
  const MPF_DATA_OFFSET = 8;
  const APP2_ICC_IDENTIFIER = "ICC_PROFILE\0";
  const ICC_CHUNK_NUMBER_OFFSET = APP_ID_OFFSET + APP2_ICC_IDENTIFIER.length;
  const ICC_TOTAL_CHUNKS_OFFSET = ICC_CHUNK_NUMBER_OFFSET + 1;
  const MAX_ICC_CHUNKS = 255;
  const MAX_XMP_CHUNKS = 1024;
  const APP2_MPF_IDENTIFIER = "MPF\0";
  const SOF0_MARKER = 65472;
  const SOF2_MARKER = 65474;
  const DHT_MARKER = 65476;
  const DQT_MARKER = 65499;
  const DRI_MARKER = 65501;
  const SOS_MARKER = 65498;
  const APP0_MARKER = 65504;
  const APP1_MARKER = 65505;
  const APP2_MARKER = 65506;
  const APP13_MARKER = 65517;
  const APP15_MARKER = 65519;
  const COMMENT_MARKER = 65534;
  const FILL_BYTE = 65535;
  const APP0_JFIF_IDENTIFIER = "JFIF";
  const APP1_EXIF_IDENTIFIER = "Exif";
  const APP1_XMP_IDENTIFIER = "http://ns.adobe.com/xap/1.0/\0";
  const APP1_XMP_EXTENDED_IDENTIFIER = "http://ns.adobe.com/xmp/extension/\0";
  const APP13_IPTC_IDENTIFIER = "Photoshop 3.0";
  const APP13_RESOURCE_BLOCK_IDENTIFIER = "8BIM";
  function isJpegFile(dataView) {
    return !!dataView && dataView.byteLength >= MIN_JPEG_DATA_BUFFER_LENGTH && dataView.getUint16(0) === JPEG_ID;
  }
  function findJpegOffsets(dataView, ranges) {
    const blocks = [];
    let appMarkerPosition = JPEG_ID_SIZE;
    let fieldLength;
    let sof0DataOffset;
    let fileBlock;
    let jfifBlock;
    let exifBlock;
    let iptcBlock;
    let xmpBlock;
    let iccBlock;
    let mpfBlock;
    let exifSegmentCount = 0;
    let bestExifSegment;
    let sawSos = false;
    while (appMarkerPosition + APP_ID_OFFSET + 5 <= dataView.byteLength) {
      let block;
      if (dataView.getUint16(appMarkerPosition) === SOS_MARKER) {
        sawSos = true;
      }
      if (isSOF0Marker(dataView, appMarkerPosition)) {
        fieldLength = dataView.getUint16(appMarkerPosition + APP_MARKER_SIZE);
        sof0DataOffset = appMarkerPosition + APP_MARKER_SIZE;
        fileBlock = fileBlock || addBlock(blocks, { kind: "file" });
        fileBlock.dataOffset = sof0DataOffset;
        block = fileBlock;
      } else if (isSOF2Marker(dataView, appMarkerPosition)) {
        fieldLength = dataView.getUint16(appMarkerPosition + APP_MARKER_SIZE);
        fileBlock = fileBlock || addBlock(blocks, { kind: "file" });
        if (sof0DataOffset === void 0) {
          fileBlock.dataOffset = appMarkerPosition + APP_MARKER_SIZE;
        }
        block = fileBlock;
      } else if (isApp0JfifMarker(dataView, appMarkerPosition)) {
        fieldLength = dataView.getUint16(appMarkerPosition + APP_MARKER_SIZE);
        jfifBlock = jfifBlock || addBlock(blocks, { kind: "jfif" });
        jfifBlock.dataOffset = appMarkerPosition + JFIF_DATA_OFFSET;
        block = jfifBlock;
      } else if (isApp1ExifMarker(dataView, appMarkerPosition)) {
        fieldLength = dataView.getUint16(appMarkerPosition + APP_MARKER_SIZE);
        exifSegmentCount++;
        const currentTiffHeaderOffset = appMarkerPosition + TIFF_HEADER_OFFSET;
        if (exifSegmentCount === 1) {
          bestExifSegment = {
            appMarkerPosition,
            fieldLength,
            tiffHeaderOffset: currentTiffHeaderOffset,
            score: void 0
          };
        } else {
          if (bestExifSegment.score === void 0) {
            bestExifSegment.score = getExifMarkerScore(
              dataView,
              bestExifSegment.appMarkerPosition,
              bestExifSegment.fieldLength,
              bestExifSegment.tiffHeaderOffset
            );
          }
          const currentExifSegmentScore = getExifMarkerScore(
            dataView,
            appMarkerPosition,
            fieldLength,
            currentTiffHeaderOffset
          );
          if (currentExifSegmentScore > bestExifSegment.score) {
            bestExifSegment = {
              appMarkerPosition,
              fieldLength,
              tiffHeaderOffset: currentTiffHeaderOffset,
              score: currentExifSegmentScore
            };
          }
        }
        exifBlock = exifBlock || addBlock(blocks, { kind: "exif" });
        exifBlock.tiffHeaderOffset = bestExifSegment.tiffHeaderOffset;
        block = exifBlock;
      } else if (isApp1XmpMarker(dataView, appMarkerPosition)) {
        xmpBlock = xmpBlock || addBlock(blocks, { kind: "xmp", chunks: [] });
        fieldLength = dataView.getUint16(appMarkerPosition + APP_MARKER_SIZE);
        if (xmpBlock.chunks.length < MAX_XMP_CHUNKS) {
          xmpBlock.chunks.push(getXmpChunkDetails(appMarkerPosition, fieldLength));
        }
        block = xmpBlock;
      } else if (isApp1ExtendedXmpMarker(dataView, appMarkerPosition)) {
        xmpBlock = xmpBlock || addBlock(blocks, { kind: "xmp", chunks: [] });
        fieldLength = dataView.getUint16(appMarkerPosition + APP_MARKER_SIZE);
        if (xmpBlock.chunks.length < MAX_XMP_CHUNKS) {
          xmpBlock.chunks.push(getExtendedXmpChunkDetails(appMarkerPosition, fieldLength));
        }
        block = xmpBlock;
      } else if (isApp13PhotoshopMarker(dataView, appMarkerPosition)) {
        fieldLength = dataView.getUint16(appMarkerPosition + APP_MARKER_SIZE);
        iptcBlock = iptcBlock || addBlock(blocks, { kind: "iptc" });
        iptcBlock.dataOffset = appMarkerPosition + IPTC_DATA_OFFSET;
        block = iptcBlock;
      } else if (isApp2ICCMarker(dataView, appMarkerPosition)) {
        fieldLength = dataView.getUint16(appMarkerPosition + APP_MARKER_SIZE);
        iccBlock = iccBlock || addBlock(blocks, { kind: "icc", chunks: [] });
        if (iccBlock.chunks.length < MAX_ICC_CHUNKS) {
          const iccDataOffset = appMarkerPosition + APP2_ICC_DATA_OFFSET;
          const iccDataLength = fieldLength - (APP2_ICC_DATA_OFFSET - APP_MARKER_SIZE);
          const iccChunkNumber = dataView.getUint8(appMarkerPosition + ICC_CHUNK_NUMBER_OFFSET);
          const iccChunksTotal = dataView.getUint8(appMarkerPosition + ICC_TOTAL_CHUNKS_OFFSET);
          iccBlock.chunks.push({ offset: iccDataOffset, length: iccDataLength, chunkNumber: iccChunkNumber, chunksTotal: iccChunksTotal });
        }
        block = iccBlock;
      } else if (isApp2MPFMarker(dataView, appMarkerPosition)) {
        fieldLength = dataView.getUint16(appMarkerPosition + APP_MARKER_SIZE);
        mpfBlock = mpfBlock || addBlock(blocks, { kind: "mpf" });
        mpfBlock.dataOffset = appMarkerPosition + MPF_DATA_OFFSET;
        block = mpfBlock;
      } else if (isAppMarker(dataView, appMarkerPosition)) {
        fieldLength = dataView.getUint16(appMarkerPosition + APP_MARKER_SIZE);
      } else if (isFillByte(dataView, appMarkerPosition)) {
        appMarkerPosition++;
        continue;
      } else {
        break;
      }
      pushRange(ranges, block, appMarkerPosition, appMarkerPosition + APP_MARKER_SIZE + fieldLength);
      appMarkerPosition += APP_MARKER_SIZE + fieldLength;
    }
    if (exifSegmentCount > 1) {
      warnAboutMultipleExifSegments(exifSegmentCount);
    }
    if (ranges) {
      if (!sawSos && appMarkerPosition + APP_MARKER_SIZE <= dataView.byteLength && dataView.getUint16(appMarkerPosition) === SOS_MARKER) {
        sawSos = true;
      }
      ranges.truncated = !sawSos;
    }
    return blocks;
  }
  function isSOF0Marker(dataView, appMarkerPosition) {
    return dataView.getUint16(appMarkerPosition) === SOF0_MARKER;
  }
  function isSOF2Marker(dataView, appMarkerPosition) {
    return dataView.getUint16(appMarkerPosition) === SOF2_MARKER;
  }
  function isApp2ICCMarker(dataView, appMarkerPosition) {
    const markerIdLength = APP2_ICC_IDENTIFIER.length;
    return dataView.getUint16(appMarkerPosition) === APP2_MARKER && appMarkerPosition + ICC_TOTAL_CHUNKS_OFFSET < dataView.byteLength && getStringFromDataView(dataView, appMarkerPosition + APP_ID_OFFSET, markerIdLength) === APP2_ICC_IDENTIFIER;
  }
  function isApp2MPFMarker(dataView, appMarkerPosition) {
    const markerIdLength = APP2_MPF_IDENTIFIER.length;
    return dataView.getUint16(appMarkerPosition) === APP2_MARKER && getStringFromDataView(dataView, appMarkerPosition + APP_ID_OFFSET, markerIdLength) === APP2_MPF_IDENTIFIER;
  }
  function isApp0JfifMarker(dataView, appMarkerPosition) {
    const markerIdLength = APP0_JFIF_IDENTIFIER.length;
    return dataView.getUint16(appMarkerPosition) === APP0_MARKER && getStringFromDataView(dataView, appMarkerPosition + APP_ID_OFFSET, markerIdLength) === APP0_JFIF_IDENTIFIER && dataView.getUint8(appMarkerPosition + APP_ID_OFFSET + markerIdLength) === 0;
  }
  function isApp1ExifMarker(dataView, appMarkerPosition) {
    const markerIdLength = APP1_EXIF_IDENTIFIER.length;
    return dataView.getUint16(appMarkerPosition) === APP1_MARKER && getStringFromDataView(dataView, appMarkerPosition + APP_ID_OFFSET, markerIdLength) === APP1_EXIF_IDENTIFIER && dataView.getUint8(appMarkerPosition + APP_ID_OFFSET + markerIdLength) === 0;
  }
  function isApp1XmpMarker(dataView, appMarkerPosition) {
    return dataView.getUint16(appMarkerPosition) === APP1_MARKER && isXmpIdentifier(dataView, appMarkerPosition);
  }
  function isXmpIdentifier(dataView, appMarkerPosition) {
    const markerIdLength = APP1_XMP_IDENTIFIER.length;
    return getStringFromDataView(dataView, appMarkerPosition + APP_ID_OFFSET, markerIdLength) === APP1_XMP_IDENTIFIER;
  }
  function isApp1ExtendedXmpMarker(dataView, appMarkerPosition) {
    return dataView.getUint16(appMarkerPosition) === APP1_MARKER && isExtendedXmpIdentifier(dataView, appMarkerPosition);
  }
  function isExtendedXmpIdentifier(dataView, appMarkerPosition) {
    const markerIdLength = APP1_XMP_EXTENDED_IDENTIFIER.length;
    return getStringFromDataView(dataView, appMarkerPosition + APP_ID_OFFSET, markerIdLength) === APP1_XMP_EXTENDED_IDENTIFIER;
  }
  function getXmpChunkDetails(appMarkerPosition, fieldLength) {
    return {
      dataOffset: appMarkerPosition + XMP_DATA_OFFSET,
      length: fieldLength - (XMP_DATA_OFFSET - APP_MARKER_SIZE)
    };
  }
  function getExtendedXmpChunkDetails(appMarkerPosition, fieldLength) {
    return {
      dataOffset: appMarkerPosition + XMP_EXTENDED_DATA_OFFSET,
      length: fieldLength - (XMP_EXTENDED_DATA_OFFSET - APP_MARKER_SIZE)
    };
  }
  function isApp13PhotoshopMarker(dataView, appMarkerPosition) {
    const markerIdLength = APP13_IPTC_IDENTIFIER.length;
    const resourceIdentifierLength = APP13_RESOURCE_BLOCK_IDENTIFIER.length;
    const resourceIdentifierOffset = appMarkerPosition + APP_ID_OFFSET + markerIdLength + 1;
    return resourceIdentifierOffset + resourceIdentifierLength <= dataView.byteLength && dataView.getUint16(appMarkerPosition) === APP13_MARKER && getStringFromDataView(dataView, appMarkerPosition + APP_ID_OFFSET, markerIdLength) === APP13_IPTC_IDENTIFIER && dataView.getUint8(appMarkerPosition + APP_ID_OFFSET + markerIdLength) === 0 && getStringFromDataView(dataView, resourceIdentifierOffset, resourceIdentifierLength) === APP13_RESOURCE_BLOCK_IDENTIFIER;
  }
  function isAppMarker(dataView, appMarkerPosition) {
    const appMarker = dataView.getUint16(appMarkerPosition);
    return appMarker >= APP0_MARKER && appMarker <= APP15_MARKER || appMarker === COMMENT_MARKER || appMarker === SOF0_MARKER || appMarker === SOF2_MARKER || appMarker === DHT_MARKER || appMarker === DQT_MARKER || appMarker === DRI_MARKER || appMarker === SOS_MARKER;
  }
  function isFillByte(dataView, appMarkerPosition) {
    return dataView.getUint16(appMarkerPosition) === FILL_BYTE;
  }
  function getExifMarkerScore(dataView, appMarkerPosition, fieldLength, tiffHeaderOffset) {
    const segmentEnd = appMarkerPosition + APP_MARKER_SIZE + fieldLength;
    const details = getExifTiffHeaderDetails(dataView, tiffHeaderOffset, segmentEnd);
    if (!details) {
      return 0;
    }
    const ifdEntriesScore = Number.isInteger(details.ifdEntries) ? details.ifdEntries : 0;
    return (details.isValid ? 1e9 : 0) + ifdEntriesScore * 1e6 + fieldLength;
  }
  function getExifTiffHeaderDetails(dataView, tiffHeaderOffset, segmentEnd) {
    try {
      if (tiffHeaderOffset + TIFF_HEADER_LENGTH > segmentEnd) {
        return void 0;
      }
      const byteOrderRaw = dataView.getUint16(
        tiffHeaderOffset + TIFF_BYTE_ORDER_OFFSET
      );
      const isLittleEndian = byteOrderRaw === ByteOrder.LITTLE_ENDIAN;
      if (!isLittleEndian && byteOrderRaw !== ByteOrder.BIG_ENDIAN) {
        return void 0;
      }
      const tiffId = dataView.getUint16(
        tiffHeaderOffset + TIFF_ID_OFFSET,
        isLittleEndian
      );
      if (tiffId !== TIFF_ID) {
        return void 0;
      }
      const ifdOffset = dataView.getUint32(
        tiffHeaderOffset + TIFF_IFD_OFFSET_OFFSET,
        isLittleEndian
      );
      const ifdEntryCountOffset = tiffHeaderOffset + ifdOffset;
      if (ifdEntryCountOffset + IFD_ENTRY_COUNT_LENGTH > segmentEnd) {
        return void 0;
      }
      const ifdEntries = dataView.getUint16(ifdEntryCountOffset, isLittleEndian);
      const ifdTotalLength = IFD_ENTRY_COUNT_LENGTH + ifdEntries * IFD_ENTRY_LENGTH + NEXT_IFD_POINTER_LENGTH;
      const hasFullIfd = ifdEntryCountOffset + ifdTotalLength <= segmentEnd;
      const isValid = hasFullIfd && ifdEntries > 0;
      return { ifdEntries, isValid };
    } catch (error) {
      return void 0;
    }
  }
  function warnAboutMultipleExifSegments(exifSegmentCount) {
    if (typeof console === "undefined" || typeof console.warn !== "function") {
      return;
    }
    console.warn(
      `ExifReader: Found ${exifSegmentCount} Exif segments (APP1). Will pick the best candidate segment.`
    );
  }
  const typeSizes = {
    1: 1,
    // BYTE
    2: 1,
    // ASCII
    3: 2,
    // SHORT
    4: 4,
    // LONG
    5: 8,
    // RATIONAL
    6: 1,
    // SBYTE
    7: 1,
    // UNDEFINED
    8: 2,
    // SSHORT
    9: 4,
    // SLONG
    10: 8,
    // SRATIONAL
    11: 4,
    // FLOAT
    12: 8,
    // DOUBLE
    13: 4,
    // IFD
    129: 1
    // UTF8
  };
  const tagTypes = {
    "BYTE": 1,
    "ASCII": 2,
    "SHORT": 3,
    "LONG": 4,
    "RATIONAL": 5,
    "SBYTE": 6,
    "UNDEFINED": 7,
    "SSHORT": 8,
    "SLONG": 9,
    "SRATIONAL": 10,
    "FLOAT": 11,
    "DOUBLE": 12,
    "IFD": 13,
    "UTF8": 129
  };
  var Types = {
    getByteAt,
    getAsciiAt,
    getShortAt,
    getLongAt,
    getRationalAt,
    getSbyteAt,
    getUndefinedAt,
    getSshortAt,
    getSlongAt,
    getSrationalAt,
    getFloatAt,
    getDoubleAt,
    getIfdPointerAt,
    typeSizes,
    tagTypes,
    getTypeSize
  };
  function getByteAt(dataView, offset) {
    return dataView.getUint8(offset);
  }
  function getAsciiAt(dataView, offset) {
    return dataView.getUint8(offset);
  }
  function getShortAt(dataView, offset, byteOrder) {
    return dataView.getUint16(offset, byteOrder === ByteOrder.LITTLE_ENDIAN);
  }
  function getLongAt(dataView, offset, byteOrder) {
    return dataView.getUint32(offset, byteOrder === ByteOrder.LITTLE_ENDIAN);
  }
  function getRationalAt(dataView, offset, byteOrder) {
    return [getLongAt(dataView, offset, byteOrder), getLongAt(dataView, offset + 4, byteOrder)];
  }
  function getSbyteAt(dataView, offset) {
    return dataView.getInt8(offset);
  }
  function getUndefinedAt(dataView, offset) {
    return getByteAt(dataView, offset);
  }
  function getSshortAt(dataView, offset, byteOrder) {
    return dataView.getInt16(offset, byteOrder === ByteOrder.LITTLE_ENDIAN);
  }
  function getSlongAt(dataView, offset, byteOrder) {
    return dataView.getInt32(offset, byteOrder === ByteOrder.LITTLE_ENDIAN);
  }
  function getSrationalAt(dataView, offset, byteOrder) {
    return [getSlongAt(dataView, offset, byteOrder), getSlongAt(dataView, offset + 4, byteOrder)];
  }
  function getFloatAt(dataView, offset, byteOrder) {
    return dataView.getFloat32(offset, byteOrder === ByteOrder.LITTLE_ENDIAN);
  }
  function getDoubleAt(dataView, offset, byteOrder) {
    return dataView.getFloat64(offset, byteOrder === ByteOrder.LITTLE_ENDIAN);
  }
  function getIfdPointerAt(dataView, offset, byteOrder) {
    return getLongAt(dataView, offset, byteOrder);
  }
  function getTypeSize(typeName) {
    if (tagTypes[typeName] === void 0) {
      throw new Error("No such type found.");
    }
    return typeSizes[tagTypes[typeName]];
  }
  var FileTags = {
    read: read$g
  };
  function read$g(dataView, fileDataOffset) {
    const tags = {};
    const length = getLength$1(dataView, fileDataOffset);
    const numberOfColorComponents = getNumberOfColorComponents(dataView, fileDataOffset, length);
    addTagIfDefined$1(tags, "Bits Per Sample", getDataPrecision(dataView, fileDataOffset, length));
    addTagIfDefined$1(tags, "Image Height", getImageHeight(dataView, fileDataOffset, length));
    addTagIfDefined$1(tags, "Image Width", getImageWidth(dataView, fileDataOffset, length));
    addTagIfDefined$1(tags, "Color Components", numberOfColorComponents);
    if (numberOfColorComponents !== void 0) {
      addTagIfDefined$1(tags, "Subsampling", getSubsampling(dataView, fileDataOffset, numberOfColorComponents.value, length));
    }
    return tags;
  }
  function addTagIfDefined$1(tags, name, tag) {
    if (tag !== void 0) {
      tags[name] = tag;
    }
  }
  function getLength$1(dataView, fileDataOffset) {
    return Math.min(getShortAt(dataView, fileDataOffset), dataView.byteLength - fileDataOffset);
  }
  function getDataPrecision(dataView, fileDataOffset, length) {
    const OFFSET = 2;
    const SIZE = 1;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const value = getByteAt(dataView, fileDataOffset + OFFSET);
    return {
      value,
      description: "" + value
    };
  }
  function getImageHeight(dataView, fileDataOffset, length) {
    const OFFSET = 3;
    const SIZE = 2;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const value = getShortAt(dataView, fileDataOffset + OFFSET);
    return {
      value,
      description: `${value}px`
    };
  }
  function getImageWidth(dataView, fileDataOffset, length) {
    const OFFSET = 5;
    const SIZE = 2;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const value = getShortAt(dataView, fileDataOffset + OFFSET);
    return {
      value,
      description: `${value}px`
    };
  }
  function getNumberOfColorComponents(dataView, fileDataOffset, length) {
    const OFFSET = 7;
    const SIZE = 1;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const value = getByteAt(dataView, fileDataOffset + OFFSET);
    return {
      value,
      description: "" + value
    };
  }
  function getSubsampling(dataView, fileDataOffset, numberOfColorComponents, length) {
    const OFFSET = 8;
    const SIZE = 3 * numberOfColorComponents;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const components = [];
    for (let i = 0; i < numberOfColorComponents; i++) {
      const componentOffset = fileDataOffset + OFFSET + i * 3;
      components.push([
        getByteAt(dataView, componentOffset),
        getByteAt(dataView, componentOffset + 1),
        getByteAt(dataView, componentOffset + 2)
      ]);
    }
    return {
      value: components,
      description: components.length > 1 ? getComponentIds(components) + getSamplingType(components) : ""
    };
  }
  function getComponentIds(components) {
    const ids = {
      1: "Y",
      2: "Cb",
      3: "Cr",
      4: "I",
      5: "Q"
    };
    return components.map((compontent) => ids[compontent[0]]).join("");
  }
  function getSamplingType(components) {
    const types = {
      17: "4:4:4 (1 1)",
      18: "4:4:0 (1 2)",
      20: "4:4:1 (1 4)",
      33: "4:2:2 (2 1)",
      34: "4:2:0 (2 2)",
      36: "4:2:1 (2 4)",
      65: "4:1:1 (4 1)",
      66: "4:1:0 (4 2)"
    };
    if (components.length === 0 || components[0][1] === void 0 || types[components[0][1]] === void 0) {
      return "";
    }
    return types[components[0][1]];
  }
  var JfifTags = {
    read: read$f
  };
  function read$f(dataView, jfifDataOffset) {
    const length = getLength(dataView, jfifDataOffset);
    const thumbnailWidth = getThumbnailWidth(dataView, jfifDataOffset, length);
    const thumbnailHeight = getThumbnailHeight(dataView, jfifDataOffset, length);
    const tags = {
      "JFIF Version": getVersion(dataView, jfifDataOffset, length),
      "Resolution Unit": getResolutionUnit(dataView, jfifDataOffset, length),
      "XResolution": getXResolution(dataView, jfifDataOffset, length),
      "YResolution": getYResolution(dataView, jfifDataOffset, length),
      "JFIF Thumbnail Width": thumbnailWidth,
      "JFIF Thumbnail Height": thumbnailHeight
    };
    if (thumbnailWidth !== void 0 && thumbnailHeight !== void 0) {
      const thumbnail2 = getThumbnail(dataView, jfifDataOffset, 3 * thumbnailWidth.value * thumbnailHeight.value, length);
      if (thumbnail2) {
        tags["JFIF Thumbnail"] = thumbnail2;
      }
    }
    for (const tagName in tags) {
      if (tags[tagName] === void 0) {
        delete tags[tagName];
      }
    }
    return tags;
  }
  function getLength(dataView, jfifDataOffset) {
    return Math.min(getShortAt(dataView, jfifDataOffset), dataView.byteLength - jfifDataOffset);
  }
  function getVersion(dataView, jfifDataOffset, length) {
    const OFFSET = 7;
    const SIZE = 2;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const majorVersion = getByteAt(dataView, jfifDataOffset + OFFSET);
    const minorVersion = getByteAt(dataView, jfifDataOffset + OFFSET + 1);
    return {
      value: majorVersion * 256 + minorVersion,
      description: majorVersion + "." + minorVersion
    };
  }
  function getResolutionUnit(dataView, jfifDataOffset, length) {
    const OFFSET = 9;
    const SIZE = 1;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const value = getByteAt(dataView, jfifDataOffset + OFFSET);
    return {
      value,
      description: getResolutionUnitDescription$1(value)
    };
  }
  function getResolutionUnitDescription$1(value) {
    if (value === 0) {
      return "None";
    }
    if (value === 1) {
      return "inches";
    }
    if (value === 2) {
      return "cm";
    }
    return "Unknown";
  }
  function getXResolution(dataView, jfifDataOffset, length) {
    const OFFSET = 10;
    const SIZE = 2;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const value = getShortAt(dataView, jfifDataOffset + OFFSET);
    return {
      value,
      description: "" + value
    };
  }
  function getYResolution(dataView, jfifDataOffset, length) {
    const OFFSET = 12;
    const SIZE = 2;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const value = getShortAt(dataView, jfifDataOffset + OFFSET);
    return {
      value,
      description: "" + value
    };
  }
  function getThumbnailWidth(dataView, jfifDataOffset, length) {
    const OFFSET = 14;
    const SIZE = 1;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const value = getByteAt(dataView, jfifDataOffset + OFFSET);
    return {
      value,
      description: `${value}px`
    };
  }
  function getThumbnailHeight(dataView, jfifDataOffset, length) {
    const OFFSET = 15;
    const SIZE = 1;
    if (OFFSET + SIZE > length) {
      return void 0;
    }
    const value = getByteAt(dataView, jfifDataOffset + OFFSET);
    return {
      value,
      description: `${value}px`
    };
  }
  function getThumbnail(dataView, jfifDataOffset, thumbnailLength, length) {
    const OFFSET = 16;
    if (thumbnailLength === 0 || OFFSET + thumbnailLength > length) {
      return void 0;
    }
    const byteOffset = dataView.byteOffset;
    const value = dataView.buffer.slice(byteOffset + jfifDataOffset + OFFSET, byteOffset + jfifDataOffset + OFFSET + thumbnailLength);
    return {
      value,
      description: "<24-bit RGB pixel data>"
    };
  }
  const jpegHeader = {
    fileType: { value: "jpeg", description: "JPEG" },
    detect: (dataView) => Jpeg.isJpegFile(dataView),
    find: (dataView, ranges) => Jpeg.findJpegOffsets(dataView, ranges)
  };
  const file = {
    key: "file",
    consumes: ["file"],
    emits: [],
    read: readFileBlock,
    merge: () => ({ slot: "file", mode: "assign" })
  };
  const jfif = {
    key: "jfif",
    consumes: ["jfif"],
    emits: [],
    read: (block, ctx) => parsedTags("jfif", JfifTags.read(ctx.dataView, block.dataOffset), ctx),
    merge: () => ({ slot: "jfif", mode: "assign" })
  };
  function readFileBlock(block, ctx) {
    if (!shouldReadFileTagsForFileTypeOnlyOptimization(ctx.options.includeTags)) {
      return void 0;
    }
    return parsedTags("file", FileTags.read(ctx.dataView, block.dataOffset), ctx);
  }
  function shouldReadFileTagsForFileTypeOnlyOptimization(includeTagsOptions) {
    if (!includeTagsOptions) {
      return true;
    }
    const { composite: composite2, file: fileTagNames } = includeTagsOptions;
    if (composite2 === true || Array.isArray(composite2) && composite2.length > 0) {
      return true;
    }
    return !(Array.isArray(fileTagNames) && fileTagNames.length === 1 && fileTagNames[0] === "FileType");
  }
  var Png = {
    isPngFile,
    findPngOffsets
  };
  const PNG_ID = "PNG\r\n\n";
  const PNG_CHUNK_LENGTH_SIZE = 4;
  const PNG_CHUNK_TYPE_SIZE = 4;
  const PNG_CHUNK_LENGTH_OFFSET = 0;
  const PNG_CHUNK_TYPE_OFFSET = PNG_CHUNK_LENGTH_SIZE;
  const PNG_CHUNK_DATA_OFFSET = PNG_CHUNK_LENGTH_SIZE + PNG_CHUNK_TYPE_SIZE;
  const PNG_XMP_PREFIX = "XML:com.adobe.xmp\0";
  const TYPE_TEXT = "tEXt";
  const TYPE_ITXT = "iTXt";
  const TYPE_ZTXT = "zTXt";
  const TYPE_PHYS = "pHYs";
  const TYPE_TIME = "tIME";
  const TYPE_EXIF$1 = "eXIf";
  const TYPE_ICCP = "iCCP";
  const MAX_ICC_PROFILE_NAME_LENGTH = 79;
  const EXIF_PROFILE_NAME = "raw profile type exif";
  const IPTC_PROFILE_NAME = "raw profile type iptc";
  const STATE_KEYWORD = "STATE_KEYWORD";
  const STATE_COMPRESSION = "STATE_COMPRESSION";
  const STATE_LANG = "STATE_LANG";
  const STATE_TRANSLATED_KEYWORD = "STATE_TRANSLATED_KEYWORD";
  const STATE_TEXT = "STATE_TEXT";
  const COMPRESSION_SECTION_ITXT_EXTRA_BYTE = 1;
  const COMPRESSION_FLAG_COMPRESSED = 1;
  const COMPRESSION_METHOD_DEFLATE = 0;
  const MAX_KEYWORD_LENGTH = 79;
  const MAX_LANGUAGE_TAG_LENGTH = 79;
  const MAX_TEXT_CHUNK_BLOCKS = MAX_METADATA_BLOCKS;
  const DROPPED_TEXT_CHUNK_BLOCKS = {};
  DROPPED_TEXT_CHUNK_BLOCKS[TYPE_TEXT] = getDroppedTextChunkBlock(TYPE_TEXT);
  DROPPED_TEXT_CHUNK_BLOCKS[TYPE_ITXT] = getDroppedTextChunkBlock(TYPE_ITXT);
  DROPPED_TEXT_CHUNK_BLOCKS[TYPE_ZTXT] = getDroppedTextChunkBlock(TYPE_ZTXT);
  function getDroppedTextChunkBlock(chunkType) {
    return { kind: "pngText", text: { chunkType, name: void 0, valueOffset: void 0, valueLength: void 0 } };
  }
  function isPngFile(dataView) {
    return !!dataView && getStringFromDataView(dataView, 0, PNG_ID.length) === PNG_ID;
  }
  function findPngOffsets(dataView, ranges) {
    const PNG_CRC_SIZE = 4;
    const TYPE_IEND = "IEND";
    const TYPE_IHDR = "IHDR";
    const blocks = [];
    let fileBlock;
    let xmpBlock;
    let exifBlock;
    let iccBlock;
    let textChunkCount = 0;
    let offset = PNG_ID.length;
    let sawIEnd = false;
    while (offset + PNG_CHUNK_LENGTH_SIZE + PNG_CHUNK_TYPE_SIZE <= dataView.byteLength) {
      let block;
      const chunkDataLength = dataView.getUint32(offset + PNG_CHUNK_LENGTH_OFFSET);
      const chunkType = getStringFromDataView(dataView, offset + PNG_CHUNK_TYPE_OFFSET, PNG_CHUNK_TYPE_SIZE);
      if (chunkType === TYPE_IEND) {
        sawIEnd = true;
      } else if (chunkType === TYPE_IHDR) {
        fileBlock = fileBlock || addBlock(blocks, { kind: "pngFile" });
        fileBlock.dataOffset = offset + PNG_CHUNK_DATA_OFFSET;
        fileBlock.length = chunkDataLength;
        block = fileBlock;
      } else if (isPngXmpChunk(dataView, chunkType, offset)) {
        const dataOffset = getPngXmpDataOffset(dataView, offset);
        if (dataOffset !== void 0) {
          xmpBlock = xmpBlock || addBlock(blocks, { kind: "xmp" });
          xmpBlock.chunks = [{
            dataOffset,
            length: chunkDataLength - (dataOffset - (offset + PNG_CHUNK_DATA_OFFSET))
          }];
          block = xmpBlock;
        }
      } else if (isPngTextChunk(chunkType)) {
        if (textChunkCount < MAX_TEXT_CHUNK_BLOCKS) {
          block = addBlock(blocks, getTextChunkBlock(dataView, offset + PNG_CHUNK_DATA_OFFSET, chunkDataLength, chunkType));
        } else {
          block = DROPPED_TEXT_CHUNK_BLOCKS[chunkType];
        }
        textChunkCount++;
      } else if (chunkType === TYPE_EXIF$1) {
        exifBlock = exifBlock || addBlock(blocks, { kind: "exif" });
        exifBlock.tiffHeaderOffset = offset + PNG_CHUNK_DATA_OFFSET;
        block = exifBlock;
      } else if (chunkType === TYPE_ICCP) {
        const iccHeaderOffset = offset + PNG_CHUNK_DATA_OFFSET;
        const iccHeader = parseIccHeader(dataView, iccHeaderOffset, chunkDataLength);
        if (iccHeader !== void 0) {
          if (!iccBlock) {
            iccBlock = addBlock(blocks, {
              kind: "icc",
              compression: iccHeader.compressionMethod === COMPRESSION_METHOD_DEFLATE ? "deflate" : "unknown",
              chunks: [{
                offset: iccHeader.compressedProfileOffset,
                length: chunkDataLength - (iccHeader.compressedProfileOffset - iccHeaderOffset),
                chunkNumber: 1,
                chunksTotal: 1,
                profileName: iccHeader.profileName,
                compressionMethod: iccHeader.compressionMethod
              }]
            });
          }
          block = iccBlock;
        }
      } else if (isPngChunk(chunkType)) {
        block = addBlock(blocks, { kind: "pngChunk", dataOffset: offset + PNG_CHUNK_LENGTH_OFFSET });
      }
      const chunkTotalSize = chunkDataLength + PNG_CHUNK_LENGTH_SIZE + PNG_CHUNK_TYPE_SIZE + PNG_CRC_SIZE;
      pushRange(ranges, block, offset, offset + chunkTotalSize);
      offset += chunkTotalSize;
    }
    if (ranges) {
      ranges.truncated = !sawIEnd;
      if (!sawIEnd) {
        ranges.resumeEnd = Infinity;
      }
    }
    return blocks;
  }
  function isPngXmpChunk(dataView, chunkType, offset) {
    return chunkType === TYPE_ITXT && getStringFromDataView(dataView, offset + PNG_CHUNK_DATA_OFFSET, PNG_XMP_PREFIX.length) === PNG_XMP_PREFIX;
  }
  function isPngTextChunk(chunkType) {
    return chunkType === TYPE_TEXT || chunkType === TYPE_ITXT || chunkType === TYPE_ZTXT;
  }
  function isPngChunk(chunkType) {
    const SUPPORTED_PNG_CHUNK_TYPES = [TYPE_PHYS, TYPE_TIME];
    return SUPPORTED_PNG_CHUNK_TYPES.includes(chunkType);
  }
  function getTextChunkBlock(dataView, offset, length, chunkType) {
    const textChunk = parseTextChunk(dataView, offset, length, chunkType);
    if (textChunk === void 0) {
      return getDroppedTextChunkBlock(chunkType);
    }
    const name = getName(chunkType, textChunk.langChars, textChunk.keywordChars);
    const block = { kind: getTextChunkKind(name) };
    if (textChunk.compressionMethod !== COMPRESSION_METHOD_NONE) {
      block.compression = textChunk.compressionMethod === COMPRESSION_METHOD_DEFLATE ? "deflate" : "unknown";
    }
    block.text = { chunkType, name, valueOffset: textChunk.valueOffset, valueLength: textChunk.valueLength };
    return block;
  }
  function parseTextChunk(dataView, offset, length, type) {
    const keywordChars = [];
    const langChars = [];
    let valueOffset;
    let valueLength;
    let parsingState = STATE_KEYWORD;
    let compressionMethod = COMPRESSION_METHOD_NONE;
    const chunkEnd = Math.min(offset + length, dataView.byteLength);
    for (let i = 0; i < length && offset + i < dataView.byteLength; i++) {
      if (parsingState === STATE_COMPRESSION) {
        compressionMethod = getTextChunkCompressionMethod({ type, dataView, offset: offset + i, chunkEnd });
        if (type === TYPE_ITXT) {
          i += COMPRESSION_SECTION_ITXT_EXTRA_BYTE;
        }
        parsingState = moveToNextState(type, parsingState);
        continue;
      } else if (parsingState === STATE_TEXT) {
        valueOffset = offset + i;
        valueLength = length - i;
        break;
      }
      const byte = dataView.getUint8(offset + i);
      if (byte === 0) {
        parsingState = moveToNextState(type, parsingState);
      } else if (parsingState === STATE_KEYWORD) {
        if (keywordChars.length >= MAX_KEYWORD_LENGTH) {
          return void 0;
        }
        keywordChars.push(byte);
      } else if (parsingState === STATE_LANG) {
        if (langChars.length >= MAX_LANGUAGE_TAG_LENGTH) {
          return void 0;
        }
        langChars.push(byte);
      }
    }
    return { keywordChars, langChars, compressionMethod, valueOffset, valueLength };
  }
  function getTextChunkCompressionMethod({ type, dataView, offset, chunkEnd }) {
    if (type === TYPE_ITXT) {
      if (offset + 1 < chunkEnd && dataView.getUint8(offset) === COMPRESSION_FLAG_COMPRESSED) {
        return dataView.getUint8(offset + 1);
      }
    } else if (type === TYPE_ZTXT) {
      return dataView.getUint8(offset);
    }
    return COMPRESSION_METHOD_NONE;
  }
  function moveToNextState(type, parsingState) {
    if (parsingState === STATE_KEYWORD && [TYPE_ITXT, TYPE_ZTXT].includes(type)) {
      return STATE_COMPRESSION;
    }
    if (parsingState === STATE_COMPRESSION) {
      if (type === TYPE_ITXT) {
        return STATE_LANG;
      }
      return STATE_TEXT;
    }
    if (parsingState === STATE_LANG) {
      return STATE_TRANSLATED_KEYWORD;
    }
    return STATE_TEXT;
  }
  function getName(type, langChars, keywordChars) {
    const name = getStringValueFromArray(keywordChars);
    if (type === TYPE_TEXT || langChars.length === 0) {
      return name;
    }
    const lang = getStringValueFromArray(langChars);
    return `${name} (${lang})`;
  }
  function getTextChunkKind(name) {
    const lowerCaseName = name.toLowerCase();
    if (lowerCaseName === EXIF_PROFILE_NAME) {
      return "exif";
    }
    if (lowerCaseName === IPTC_PROFILE_NAME) {
      return "iptc";
    }
    return "pngText";
  }
  function getPngXmpDataOffset(dataView, offset) {
    const COMPRESSION_FLAG_SIZE = 1;
    const COMPRESSION_METHOD_SIZE = 1;
    offset += PNG_CHUNK_DATA_OFFSET + PNG_XMP_PREFIX.length + COMPRESSION_FLAG_SIZE + COMPRESSION_METHOD_SIZE;
    let numberOfNullSeparators = 0;
    while (numberOfNullSeparators < 2 && offset < dataView.byteLength) {
      if (dataView.getUint8(offset) === 0) {
        numberOfNullSeparators++;
      }
      offset++;
    }
    if (numberOfNullSeparators < 2) {
      return void 0;
    }
    return offset;
  }
  function parseIccHeader(dataView, offset, chunkDataLength) {
    const NULL_SEPARATOR_SIZE = 1;
    const COMPRESSION_METHOD_SIZE = 1;
    const chunkEnd = Math.min(offset + chunkDataLength, dataView.byteLength);
    const profileNameLength = getIccProfileNameLength(dataView, offset, chunkEnd);
    if (profileNameLength === void 0) {
      return void 0;
    }
    const compressionMethodOffset = offset + profileNameLength + NULL_SEPARATOR_SIZE;
    if (compressionMethodOffset + COMPRESSION_METHOD_SIZE > chunkEnd) {
      return void 0;
    }
    return {
      profileName: getStringFromDataView(dataView, offset, profileNameLength),
      compressionMethod: dataView.getUint8(compressionMethodOffset),
      compressedProfileOffset: compressionMethodOffset + COMPRESSION_METHOD_SIZE
    };
  }
  function getIccProfileNameLength(dataView, offset, chunkEnd) {
    for (let i = 0; i <= MAX_ICC_PROFILE_NAME_LENGTH && offset + i < chunkEnd; i++) {
      if (dataView.getUint8(offset + i) === 0) {
        return i;
      }
    }
    return void 0;
  }
  var PngFileTags = {
    read: read$e
  };
  const COLOR_TYPES = {
    0: "Grayscale",
    2: "RGB",
    3: "Palette",
    4: "Grayscale with Alpha",
    6: "RGB with Alpha"
  };
  const INTERLACE_TYPES = {
    0: "Noninterlaced",
    1: "Adam7 Interlace"
  };
  const FIELDS$1 = [
    { name: "Image Width", offset: 0, size: 4, read: Types.getLongAt, description: (value) => `${value}px` },
    { name: "Image Height", offset: 4, size: 4, read: Types.getLongAt, description: (value) => `${value}px` },
    { name: "Bit Depth", offset: 8, size: 1, read: Types.getByteAt, description: (value) => `${value}` },
    { name: "Color Type", offset: 9, size: 1, read: Types.getByteAt, description: (value) => COLOR_TYPES[value] || "Unknown" },
    { name: "Compression", offset: 10, size: 1, read: Types.getByteAt, description: (value) => value === 0 ? "Deflate/Inflate" : "Unknown" },
    { name: "Filter", offset: 11, size: 1, read: Types.getByteAt, description: (value) => value === 0 ? "Adaptive" : "Unknown" },
    { name: "Interlace", offset: 12, size: 1, read: Types.getByteAt, description: (value) => INTERLACE_TYPES[value] || "Unknown" }
  ];
  function read$e(dataView, fileDataOffset, chunkDataLength) {
    const tags = {};
    const dataEnd = Math.min(fileDataOffset + chunkDataLength, dataView.byteLength);
    for (let i = 0; i < FIELDS$1.length; i++) {
      const tag = getFieldTag$1(dataView, fileDataOffset, dataEnd, FIELDS$1[i]);
      if (tag !== void 0) {
        tags[FIELDS$1[i].name] = tag;
      }
    }
    return tags;
  }
  function getFieldTag$1(dataView, fileDataOffset, dataEnd, field) {
    const fieldOffset = fileDataOffset + field.offset;
    if (!(fieldOffset + field.size <= dataEnd)) {
      return void 0;
    }
    const value = field.read(dataView, fieldOffset);
    return {
      value,
      description: field.description(value)
    };
  }
  var TextDecoder$1 = {
    get: get$2
  };
  function get$2() {
    if (typeof TextDecoder !== "undefined") {
      return TextDecoder;
    }
    return void 0;
  }
  const TAG_HEADER_SIZE = 5;
  const WINDOWS_1252_C1_MAP = {
    128: 8364,
    130: 8218,
    131: 402,
    132: 8222,
    133: 8230,
    134: 8224,
    135: 8225,
    136: 710,
    137: 8240,
    138: 352,
    139: 8249,
    140: 338,
    142: 381,
    145: 8216,
    146: 8217,
    147: 8220,
    148: 8221,
    149: 8226,
    150: 8211,
    151: 8212,
    152: 732,
    153: 8482,
    154: 353,
    155: 8250,
    156: 339,
    158: 382,
    159: 376
  };
  var TagDecoder = {
    decode,
    TAG_HEADER_SIZE
  };
  function decode(encoding, tagValue) {
    if (typeof tagValue === "string") {
      return decodeUtf8ByteString(tagValue);
    }
    const Decoder = TextDecoder$1.get();
    if (typeof Decoder !== "undefined" && encoding !== void 0) {
      try {
        return new Decoder(encoding).decode(tagValue instanceof DataView ? tagValue.buffer : Uint8Array.from(tagValue));
      } catch (error) {
      }
    }
    const stringValue = getByteString(tagValue);
    const decoded = tryDecodeUtf8ByteString(stringValue);
    if (decoded !== void 0) {
      return decoded;
    }
    return decodeWindows1252(tagValue);
  }
  function decodeWindows1252(tagValue) {
    const isDataView = tagValue instanceof DataView;
    const length = isDataView ? tagValue.byteLength : tagValue.length;
    const getByte = isDataView ? (i) => tagValue.getUint8(i) : (i) => tagValue[i];
    const codePoints = new Array(length);
    for (let i = 0; i < length; i++) {
      const byte = getByte(i);
      const mapped = WINDOWS_1252_C1_MAP[byte];
      codePoints[i] = mapped !== void 0 ? mapped : byte;
    }
    return getByteString(codePoints);
  }
  var PngTextTags = {
    read: read$d
  };
  const EXIF_OFFSET = 6;
  const MAX_COMPRESSED_TEXT_CHUNKS = 255;
  function read$d(block, context) {
    if (block.text.name === void 0) {
      return void 0;
    }
    if (block.compression === void 0) {
      return classify(getUncompressedTag(context.dataView, block.text), context, false);
    }
    const count = context.compressedPngTextChunks || 0;
    if (count >= MAX_COMPRESSED_TEXT_CHUNKS) {
      return void 0;
    }
    context.compressedPngTextChunks = count + 1;
    return decompressTextChunk(context, block).then((tag) => classify(tag, context, true));
  }
  function classify({ name, value, description }, context, decompressed) {
    if (isExifGroupTag(name, value)) {
      return { tags: {}, blocks: [{ kind: "exif", tiffHeaderOffset: EXIF_OFFSET, origin: "rawProfile", decompressed, getDataView: () => decodeRawData(value) }] };
    }
    if (isIptcGroupTag(name, value)) {
      return { tags: {}, blocks: [{ kind: "iptc", dataOffset: 0, origin: "rawProfile", decompressed, getDataView: () => decodeRawData(value) }] };
    }
    if (name && context.tagFilter.shouldParseGroup("png")) {
      const tags = {};
      setProperty(tags, getTagKey(name), { value, description });
      return { tags: filterTagsForParse("png", tags, context.tagFilter) };
    }
    return void 0;
  }
  function hasRawIptcProfile(finderBlocks, dataView) {
    let compressedChunks = 0;
    for (let i = 0; i < finderBlocks.length; i++) {
      const block = finderBlocks[i];
      if (block.text === void 0 || block.text.name === void 0) {
        continue;
      }
      if (block.compression !== void 0) {
        compressedChunks++;
        if (block.kind === "iptc" && compressedChunks <= MAX_COMPRESSED_TEXT_CHUNKS) {
          return true;
        }
      } else if (block.kind === "iptc" && isUncompressedIptcProfile(block, dataView)) {
        return true;
      }
    }
    return false;
  }
  function isUncompressedIptcProfile(block, dataView) {
    const tag = getUncompressedTag(dataView, block.text);
    return isIptcGroupTag(tag.name, tag.value);
  }
  function getUncompressedTag(dataView, text) {
    const decodedValueChars = decompress(getValueView(dataView, text), COMPRESSION_METHOD_NONE, getEncodingFromType(text.chunkType), "string");
    return constructTag(decodedValueChars, text.chunkType, text.name);
  }
  function getValueView(dataView, { valueOffset, valueLength }) {
    if (valueOffset === void 0) {
      return void 0;
    }
    const byteOffset = dataView.byteOffset;
    return new DataView(dataView.buffer.slice(byteOffset + valueOffset, byteOffset + valueOffset + valueLength));
  }
  function decompressTextChunk(context, { compression, text }) {
    const valueView = getValueView(context.dataView, text);
    if (valueView === void 0) {
      return Promise.resolve(constructPlaceholderTag(text));
    }
    return context.decompress(valueView, getCompressionMethod(compression), getEncodingFromType(text.chunkType), "string").then((decompressedValueChars) => constructTag(decompressedValueChars, text.chunkType, text.name)).catch(() => constructPlaceholderTag(text));
  }
  function constructPlaceholderTag({ chunkType, name }) {
    return constructTag("<text using unknown compression>", chunkType, name);
  }
  function getEncodingFromType(type) {
    if (type === TYPE_TEXT || type === TYPE_ZTXT) {
      return "latin1";
    }
    return "utf-8";
  }
  function constructTag(valueChars, chunkType, name) {
    const value = getValue(valueChars);
    return {
      name,
      value,
      description: chunkType === TYPE_ITXT ? getDescription$1(valueChars) : value
    };
  }
  function getValue(valueChars) {
    if (valueChars instanceof DataView) {
      return getStringFromDataView(valueChars, 0, valueChars.byteLength);
    }
    return valueChars;
  }
  function getDescription$1(valueChars) {
    return TagDecoder.decode("UTF-8", valueChars);
  }
  function isExifGroupTag(name, value) {
    return name.toLowerCase() === EXIF_PROFILE_NAME && value.substring(1, 5) === "exif";
  }
  function isIptcGroupTag(name, value) {
    return name.toLowerCase() === IPTC_PROFILE_NAME && value.substring(1, 5) === "iptc";
  }
  function decodeRawData(value) {
    const header = /\n(exif|iptc)\n\s*\d+\n/.exec(value);
    if (!header) {
      throw new Error("Invalid raw profile header.");
    }
    const dataStart = header.index + header[0].length;
    const digitCount = countHexDigits(value, dataStart);
    if (digitCount % 2 !== 0) {
      throw new Error("Odd number of hex digits in raw profile.");
    }
    const bytes = new Uint8Array(digitCount / 2);
    let byteIndex = 0;
    let highNibble = -1;
    for (let i = dataStart; i < value.length; i++) {
      const nibble = getHexDigitValue(value.charCodeAt(i));
      if (nibble < 0) {
        continue;
      }
      if (highNibble < 0) {
        highNibble = nibble;
      } else {
        bytes[byteIndex++] = highNibble << 4 | nibble;
        highNibble = -1;
      }
    }
    return new DataView(bytes.buffer);
  }
  function countHexDigits(value, start) {
    let count = 0;
    for (let i = start; i < value.length; i++) {
      if (getHexDigitValue(value.charCodeAt(i)) >= 0) {
        count++;
      }
    }
    return count;
  }
  var PngTags = {
    read: read$c
  };
  function read$c(dataView, chunkOffsets) {
    const tags = {};
    for (let i = 0; i < chunkOffsets.length; i++) {
      const chunkLength = Types.getLongAt(dataView, chunkOffsets[i] + PNG_CHUNK_LENGTH_OFFSET);
      const chunkType = getStringFromDataView(dataView, chunkOffsets[i] + PNG_CHUNK_TYPE_OFFSET, PNG_CHUNK_TYPE_SIZE);
      if (chunkType === TYPE_PHYS) {
        addTagIfDefined(tags, "Pixels Per Unit X", getPixelsPerUnitX(dataView, chunkOffsets[i], chunkLength));
        addTagIfDefined(tags, "Pixels Per Unit Y", getPixelsPerUnitY(dataView, chunkOffsets[i], chunkLength));
        addTagIfDefined(tags, "Pixel Units", getPixelUnits(dataView, chunkOffsets[i], chunkLength));
      } else if (chunkType === TYPE_TIME) {
        addTagIfDefined(tags, "Modify Date", getModifyDate(dataView, chunkOffsets[i], chunkLength));
      }
    }
    return tags;
  }
  function addTagIfDefined(tags, name, tag) {
    if (tag !== void 0) {
      tags[name] = tag;
    }
  }
  function getPixelsPerUnitX(dataView, chunkOffset, chunkLength) {
    const TAG_OFFSET = 0;
    const TAG_SIZE = 4;
    if (!tagFitsInBuffer(dataView, chunkOffset, chunkLength, TAG_OFFSET, TAG_SIZE)) {
      return void 0;
    }
    const value = Types.getLongAt(dataView, chunkOffset + PNG_CHUNK_DATA_OFFSET + TAG_OFFSET);
    return {
      value,
      description: "" + value
    };
  }
  function getPixelsPerUnitY(dataView, chunkOffset, chunkLength) {
    const TAG_OFFSET = 4;
    const TAG_SIZE = 4;
    if (!tagFitsInBuffer(dataView, chunkOffset, chunkLength, TAG_OFFSET, TAG_SIZE)) {
      return void 0;
    }
    const value = Types.getLongAt(dataView, chunkOffset + PNG_CHUNK_DATA_OFFSET + TAG_OFFSET);
    return {
      value,
      description: "" + value
    };
  }
  function getPixelUnits(dataView, chunkOffset, chunkLength) {
    const TAG_OFFSET = 8;
    const TAG_SIZE = 1;
    if (!tagFitsInBuffer(dataView, chunkOffset, chunkLength, TAG_OFFSET, TAG_SIZE)) {
      return void 0;
    }
    const value = Types.getByteAt(dataView, chunkOffset + PNG_CHUNK_DATA_OFFSET + TAG_OFFSET);
    return {
      value,
      description: value === 1 ? "meters" : "Unknown"
    };
  }
  function getModifyDate(dataView, chunkOffset, chunkLength) {
    const TIME_TAG_SIZE = 7;
    if (!tagFitsInBuffer(dataView, chunkOffset, chunkLength, 0, TIME_TAG_SIZE)) {
      return void 0;
    }
    const year = Types.getShortAt(dataView, chunkOffset + PNG_CHUNK_DATA_OFFSET);
    const month = Types.getByteAt(dataView, chunkOffset + PNG_CHUNK_DATA_OFFSET + 2);
    const day = Types.getByteAt(dataView, chunkOffset + PNG_CHUNK_DATA_OFFSET + 3);
    const hours = Types.getByteAt(dataView, chunkOffset + PNG_CHUNK_DATA_OFFSET + 4);
    const minutes = Types.getByteAt(dataView, chunkOffset + PNG_CHUNK_DATA_OFFSET + 5);
    const seconds = Types.getByteAt(dataView, chunkOffset + PNG_CHUNK_DATA_OFFSET + 6);
    return {
      value: [year, month, day, hours, minutes, seconds],
      description: `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)} ${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}`
    };
  }
  function tagFitsInBuffer(dataView, chunkOffset, chunkLength, tagOffset, tagSize) {
    return tagOffset + tagSize <= chunkLength && chunkOffset + PNG_CHUNK_DATA_OFFSET + tagOffset + tagSize <= dataView.byteLength;
  }
  function pad(number, size) {
    return padStart("" + number, size, "0");
  }
  const MAX_DECOMPRESSIONS_IN_FLIGHT = 4;
  const decompression = {
    withDecompressBudget,
    createPooledDecompress
  };
  function createPooledDecompress(decompressConfig) {
    const pool = createPool(MAX_DECOMPRESSIONS_IN_FLIGHT);
    return (view, compressionMethod, encoding, returnType) => pool.run(() => decompress(view, compressionMethod, encoding, returnType, decompressConfig));
  }
  function createPool(limit) {
    const queue = [];
    let running = 0;
    return {
      run(task) {
        return new Promise((resolve, reject) => {
          queue.push({ task, resolve, reject });
          startNext();
        });
      }
    };
    function startNext() {
      if (running >= limit || queue.length === 0) {
        return;
      }
      const { task, resolve, reject } = queue.shift();
      running++;
      new Promise((start) => start(task())).then((result) => {
        running--;
        startNext();
        resolve(result);
      }, (error) => {
        running--;
        startNext();
        reject(error);
      });
    }
  }
  const pngHeader = {
    fileType: { value: "png", description: "PNG" },
    detect: (dataView) => Png.isPngFile(dataView),
    find: (dataView, ranges) => Png.findPngOffsets(dataView, ranges),
    isHiddenInSyncMode: isCompressedTextChunkTypeBlock,
    decompression
  };
  const pngFile = {
    key: "png",
    consumes: ["pngFile"],
    emits: [],
    read: (block, ctx) => parsedTags("png", PngFileTags.read(ctx.dataView, block.dataOffset, block.length), ctx),
    merge: () => ({ slot: "pngFile", mode: "pngFile" }),
    mergeModes: { pngFile: mergePngFileTags }
  };
  const pngText = {
    key: "png",
    consumes: ["pngText"],
    emits: ["exif", "iptc"],
    read: (block, ctx) => PngTextTags.read(block, ctx),
    merge: (block) => ({ slot: block.compression !== void 0 ? "deferredPngText" : "pngText", mode: "pngTextTags" }),
    suppressions: [{ kind: "iptc", isSuppressed: isRawProfileIptcSuppressed }],
    mergeModes: { pngTextTags: mergePngTextTags },
    prepareMergeBlocks: combineUncompressedPngTextBlocks,
    finishTags: addPngTextCopyOfPng
  };
  const pngChunk = {
    key: "png",
    consumes: ["pngChunk"],
    emits: [],
    read: (block, ctx) => parsedTags("png", PngTags.read(ctx.dataView, [block.dataOffset]), ctx),
    merge: () => ({ slot: "pngChunk", mode: "merge" })
  };
  function isCompressedTextChunkTypeBlock(block) {
    return isPngTextChunkBlock(block) && block.text.chunkType === TYPE_ZTXT;
  }
  function mergePngFileTags(tags, block, context) {
    context.parsedGroups.pngFile = block.tags;
    addToCompositeInput(block.tags, context);
    if (!context.tagFilter.shouldReturnGroup("png")) {
      return tags;
    }
    const returnedTags = context.deps.filterTagsForReturn("png", block.tags, context.tagFilter);
    if (context.expanded) {
      context.merge.group(tags, "png", returnedTags);
      tags.pngFile = returnedTags;
      return tags;
    }
    return context.merge.topLevel(tags, returnedTags);
  }
  function isRawProfileIptcSuppressed(block, finderBlocks, ctx) {
    if (block.carried !== "rawProfile") {
      return false;
    }
    if (ctx.hasRawIptcProfile === void 0) {
      ctx.hasRawIptcProfile = hasRawIptcProfile(finderBlocks, ctx.dataView);
    }
    return ctx.hasRawIptcProfile;
  }
  function mergePngTextTags(tags, block, context) {
    addToCompositeInput(block.tags, context);
    if (!context.tagFilter.shouldReturnGroup("png")) {
      return tags;
    }
    const returnedTags = context.deps.filterTagsForReturn("png", block.tags, context.tagFilter);
    if (context.expanded) {
      context.merge.group(tags, "png", returnedTags);
      if (Object.keys(returnedTags).length > 0) {
        context.merge.group(tags, "pngText", returnedTags);
      }
      return tags;
    }
    return context.merge.topLevel(tags, returnedTags);
  }
  function combineUncompressedPngTextBlocks(mergeBlocks) {
    const combined = [];
    const leaves = [];
    let tierIndex = -1;
    for (let i = 0; i < mergeBlocks.length; i++) {
      if (mergeBlocks[i].slot !== "pngText") {
        combined.push(mergeBlocks[i]);
        continue;
      }
      if (tierIndex === -1) {
        tierIndex = combined.length;
        combined.push(void 0);
      }
      collectLeafBlocks(mergeBlocks[i], leaves);
    }
    if (tierIndex !== -1) {
      combined[tierIndex] = { slot: "pngText", mode: "nested", blocks: leaves };
    }
    return combined;
  }
  function collectLeafBlocks(block, leaves) {
    if (block.mode !== "nested") {
      leaves.push(block);
      return;
    }
    for (let i = 0; i < block.blocks.length; i++) {
      collectLeafBlocks(block.blocks[i], leaves);
    }
  }
  function addPngTextCopyOfPng(tags, { expanded, async, tagFilter, blocks }) {
    const pngTextBlocks = blocks.filter(isPngTextChunkBlock);
    if (expanded && async && pngTextBlocks.some(isNamedCompressedPngTextChunk) && tagFilter.shouldReturnGroup("png") && tags.png) {
      tags.pngText = objectAssign({}, tags.png);
    }
    if (expanded && tagFilter.shouldReturnGroup("png") && pngTextBlocks.length > 0 && tags.png && !tags.pngText) {
      tags.pngText = objectAssign({}, tags.png);
    }
    return tags;
  }
  function isNamedCompressedPngTextChunk(block) {
    return block.compression !== void 0 && block.text.name !== void 0;
  }
  function get64BitValue(dataView, offset) {
    return dataView.getUint32(offset + 4);
  }
  function hasBytes(dataView, offset, length) {
    return offset + length <= dataView.byteLength;
  }
  const MAX_TOTAL_EXTENTS = 1024 * 1024;
  function parseItemLocationBox(dataView, startOffset, version, contentOffset, boxLength, containerEnd) {
    const FLAGS_SIZE = 3;
    const { offsets, sizes } = getItemLocationBoxOffsetsAndSizes(version, contentOffset + FLAGS_SIZE);
    const offsetSize = dataView.getUint8(offsets.offsetSize) >> 4;
    sizes.item.extent.extentOffset = offsetSize;
    const lengthSize = dataView.getUint8(offsets.lengthSize) & 15;
    sizes.item.extent.extentLength = lengthSize;
    const baseOffsetSize = dataView.getUint8(offsets.baseOffsetSize) >> 4;
    sizes.item.baseOffset = baseOffsetSize;
    const indexSize = getIndexSize(dataView, offsets.indexSize, version);
    sizes.item.extent.extentIndex = indexSize !== void 0 ? indexSize : 0;
    const itemCount = getItemCount(dataView, offsets.itemCount, version);
    const boxEnd = Math.min(startOffset + boxLength, containerEnd);
    return {
      type: "iloc",
      items: getItems(dataView, boxEnd, version, offsets, sizes, offsetSize, lengthSize, indexSize, itemCount),
      uses64BitFields: hasAny64BitField(offsetSize, lengthSize, baseOffsetSize, indexSize),
      length: boxLength
    };
  }
  function getItemLocationBoxOffsetsAndSizes(version, contentOffset) {
    const sizes = {
      item: {
        dataReferenceIndex: 2,
        extentCount: 2,
        extent: {}
      }
    };
    if (version < 2) {
      sizes.itemCount = 2;
      sizes.item.itemId = 2;
    } else if (version === 2) {
      sizes.itemCount = 4;
      sizes.item.itemId = 4;
    }
    if (version === 1 || version === 2) {
      sizes.item.constructionMethod = 2;
    } else {
      sizes.item.constructionMethod = 0;
    }
    const offsets = {
      offsetSize: contentOffset,
      lengthSize: contentOffset,
      baseOffsetSize: contentOffset + 1,
      indexSize: contentOffset + 1
    };
    offsets.itemCount = contentOffset + 2;
    offsets.items = offsets.itemCount + sizes.itemCount;
    offsets.item = {
      itemId: 0
    };
    offsets.item.constructionMethod = offsets.item.itemId + sizes.item.itemId;
    offsets.item.dataReferenceIndex = offsets.item.constructionMethod + sizes.item.constructionMethod;
    return { offsets, sizes };
  }
  function getIndexSize(dataView, offset, version) {
    if (version === 1 || version === 2) {
      return dataView.getUint8(offset) & 15;
    }
    return void 0;
  }
  function getItemCount(dataView, offset, version) {
    if (version < 2) {
      return dataView.getUint16(offset);
    } else if (version === 2) {
      return dataView.getUint32(offset);
    }
    return void 0;
  }
  function getItems(dataView, boxEnd, version, offsets, sizes, offsetSize, lengthSize, indexSize, itemCount) {
    if (itemCount === void 0) {
      return [];
    }
    const items = [];
    let offset = offsets.items;
    const extentByteSize = sizes.item.extent.extentIndex + sizes.item.extent.extentOffset + sizes.item.extent.extentLength;
    const itemHeaderByteSize = sizes.item.itemId + sizes.item.constructionMethod + sizes.item.dataReferenceIndex + sizes.item.baseOffset + sizes.item.extentCount;
    let totalExtents = 0;
    for (let i = 0; i < itemCount; i++) {
      if (offset + itemHeaderByteSize > boxEnd) {
        break;
      }
      const item = { extents: [] };
      item.itemId = getItemId(dataView, offset, version);
      offset += sizes.item.itemId;
      item.constructionMethod = version === 1 || version === 2 ? dataView.getUint16(offset) & 15 : void 0;
      offset += sizes.item.constructionMethod;
      item.dataReferenceIndex = dataView.getUint16(offset);
      offset += sizes.item.dataReferenceIndex;
      item.baseOffset = getVariableSizedValue(dataView, offset, sizes.item.baseOffset);
      offset += sizes.item.baseOffset;
      item.extentCount = dataView.getUint16(offset);
      offset += sizes.item.extentCount;
      const extentCount = getBoundedExtentCount(item.extentCount, extentByteSize, offset, boxEnd, MAX_TOTAL_EXTENTS - totalExtents);
      for (let j = 0; j < extentCount; j++) {
        const extent = {};
        extent.extentIndex = getExtentIndex(dataView, version, offset, indexSize);
        offset += sizes.item.extent.extentIndex;
        extent.extentOffset = getVariableSizedValue(dataView, offset, offsetSize);
        offset += sizes.item.extent.extentOffset;
        extent.extentLength = getVariableSizedValue(dataView, offset, lengthSize);
        offset += sizes.item.extent.extentLength;
        item.extents.push(extent);
      }
      totalExtents += extentCount;
      items.push(item);
      if ((item.extentCount - extentCount) * extentByteSize > 0) {
        break;
      }
    }
    return items;
  }
  function getBoundedExtentCount(declaredCount, extentByteSize, offset, boxEnd, remainingBudget) {
    if (extentByteSize === 0) {
      return 0;
    }
    const fitInBox = Math.floor((boxEnd - offset) / extentByteSize);
    return Math.max(0, Math.min(declaredCount, fitInBox, remainingBudget));
  }
  function getItemId(dataView, offset, version) {
    if (version < 2) {
      return dataView.getUint16(offset);
    } else if (version === 2) {
      return dataView.getUint32(offset);
    }
    return void 0;
  }
  function getExtentIndex(dataView, version, offset, indexSize) {
    if ((version === 1 || version === 2) && indexSize > 0) {
      return getVariableSizedValue(dataView, offset, indexSize);
    }
    return void 0;
  }
  function getVariableSizedValue(dataView, offset, size) {
    if (size === 4) {
      return dataView.getUint32(offset);
    }
    if (size === 8) {
      return get64BitValue(dataView, offset);
    }
    return 0;
  }
  function hasAny64BitField(offsetSize, lengthSize, baseOffsetSize, indexSize) {
    return offsetSize === 8 || lengthSize === 8 || baseOffsetSize === 8 || indexSize === 8;
  }
  const TYPE_FTYP = 1718909296;
  const TYPE_IPRP = 1768977008;
  const TYPE_META = 1835365473;
  const TYPE_ILOC = 1768714083;
  const TYPE_IDAT = 1768186228;
  const TYPE_IINF = 1768517222;
  const TYPE_INFE = 1768842853;
  const TYPE_IPCO = 1768973167;
  const TYPE_COLR = 1668246642;
  const TYPE_PITM = 1885959277;
  const TYPE_IPMA = 1768975713;
  const TYPE_ISPE = 1769173093;
  const TYPE_PIXI = 1885960297;
  const TYPE_IROT = 1769107316;
  const TYPE_IMIR = 1768778098;
  const ITEM_INFO_TYPE_EXIF = 1165519206;
  const ITEM_INFO_TYPE_MIME = 1835625829;
  const ITEM_INFO_TYPE_URI = 1970432288;
  const MAX_INFE_STRING_LENGTH = 65536;
  const BOX_TYPE_OFFSET = 4;
  const BOX_MIN_LENGTH = 8;
  const FULL_BOX_VERSION_AND_FLAGS_SIZE = 4;
  const UNKNOWN_PROPERTY = { type: void 0 };
  function parseBox(dataView, offset, containerEnd = Infinity) {
    const VERSION_SIZE = 1;
    if (!hasBytes(dataView, offset, BOX_MIN_LENGTH)) {
      return void 0;
    }
    try {
      const { length, contentOffset } = getBoxLength(dataView, offset);
      if (length < contentOffset - offset || contentOffset > containerEnd) {
        return void 0;
      }
      const type = dataView.getUint32(offset + BOX_TYPE_OFFSET);
      if (type === TYPE_FTYP) {
        return parseFileTypeBox(dataView, contentOffset, length);
      }
      if (type === TYPE_IPRP) {
        return parseItemPropertiesBox(dataView, offset, contentOffset, length, containerEnd);
      }
      if (type === TYPE_IPCO) {
        return parseItemPropertyContainerBox(dataView, offset, contentOffset, length, containerEnd);
      }
      if (type === TYPE_COLR) {
        return parseColorInformationBox(dataView, offset, contentOffset, length, containerEnd);
      }
      if (type === TYPE_IDAT) {
        return parseItemDataBox(contentOffset, length);
      }
      if (type === TYPE_IROT) {
        return parseImageRotationBox(dataView, offset, contentOffset, length, containerEnd);
      }
      if (type === TYPE_IMIR) {
        return parseImageMirrorBox(dataView, offset, contentOffset, length, containerEnd);
      }
      if (!hasBytes(dataView, contentOffset, VERSION_SIZE)) {
        return void 0;
      }
      const version = dataView.getUint8(contentOffset);
      if (type === TYPE_META) {
        return parseMetadataBox(dataView, offset, contentOffset + VERSION_SIZE, length, containerEnd);
      }
      if (type === TYPE_ILOC) {
        return parseItemLocationBox(dataView, offset, version, contentOffset + VERSION_SIZE, length, Math.min(containerEnd, dataView.byteLength));
      }
      if (type === TYPE_IINF) {
        return parseItemInformationBox(dataView, offset, version, contentOffset + VERSION_SIZE, length, containerEnd);
      }
      if (type === TYPE_INFE) {
        return parseItemInformationEntryBox(dataView, offset, version, contentOffset + VERSION_SIZE, length, containerEnd);
      }
      if (type === TYPE_PITM) {
        return parsePrimaryItemBox(dataView, offset, version, contentOffset, length, containerEnd);
      }
      if (type === TYPE_IPMA) {
        return parseItemPropertyAssociationBox(dataView, offset, version, contentOffset, length, containerEnd);
      }
      if (type === TYPE_ISPE) {
        return parseImageSpatialExtentsBox(dataView, offset, contentOffset, length, containerEnd);
      }
      if (type === TYPE_PIXI) {
        return parsePixelInformationBox(dataView, offset, version, contentOffset, length, containerEnd);
      }
      return getUnknownBox(length);
    } catch (error) {
      return void 0;
    }
  }
  function hasMajorBrand(dataView, brands) {
    if (!dataView) {
      return false;
    }
    try {
      const headerBox = parseBox(dataView, 0);
      return headerBox !== void 0 && brands.indexOf(headerBox.majorBrand) !== -1;
    } catch (error) {
      return false;
    }
  }
  function getBoxLength(dataView, offset) {
    const BOX_LENGTH_SIZE = 4;
    const BOX_TYPE_SIZE = 4;
    const BOX_EXTENDED_SIZE = 8;
    const BOX_EXTENDED_SIZE_LOW_OFFSET = 12;
    const BOX_EXTENDED_FULL_SIZE = BOX_LENGTH_SIZE + BOX_TYPE_SIZE + BOX_EXTENDED_SIZE;
    const boxLength = dataView.getUint32(offset);
    if (extendsToEndOfFile(boxLength)) {
      return {
        length: dataView.byteLength - offset,
        contentOffset: offset + BOX_LENGTH_SIZE + BOX_TYPE_SIZE
      };
    }
    if (hasExtendedSize(boxLength)) {
      if (!hasBytes(dataView, offset, BOX_EXTENDED_FULL_SIZE)) {
        return { length: 0, contentOffset: offset + BOX_LENGTH_SIZE + BOX_TYPE_SIZE };
      }
      if (hasEmptyHighBits(dataView, offset)) {
        return {
          length: dataView.getUint32(offset + BOX_EXTENDED_SIZE_LOW_OFFSET),
          contentOffset: offset + BOX_LENGTH_SIZE + BOX_TYPE_SIZE + BOX_EXTENDED_SIZE
        };
      }
    }
    return {
      length: boxLength,
      contentOffset: offset + BOX_LENGTH_SIZE + BOX_TYPE_SIZE
    };
  }
  function extendsToEndOfFile(boxLength) {
    return boxLength === 0;
  }
  function hasExtendedSize(boxLength) {
    return boxLength === 1;
  }
  function hasEmptyHighBits(dataView, offset) {
    const BOX_EXTENDED_SIZE_OFFSET = 8;
    return dataView.getUint32(offset + BOX_EXTENDED_SIZE_OFFSET) === 0;
  }
  function findOffsets$3(dataView, ranges) {
    const blocks = [];
    const metaBox = findMetaBox(dataView);
    if (metaBox) {
      warnIfUnsupportedFieldSize(metaBox);
      pushDefinedBlock$1(blocks, findExifBlock(dataView, metaBox, ranges));
      pushDefinedBlock$1(blocks, findXmpBlock(dataView, metaBox, ranges));
      pushDefinedBlock$1(blocks, findIccBlock(metaBox, ranges));
    }
    pushDefinedBlock$1(blocks, findPrimaryItemPropertyBlock(dataView, metaBox));
    return blocks;
  }
  function pushDefinedBlock$1(blocks, block) {
    if (block !== void 0) {
      blocks.push(block);
    }
  }
  function findMetaBox(dataView) {
    const BOX_LENGTH_SIZE = 4;
    const BOX_TYPE_SIZE = 4;
    let offset = 0;
    while (offset + BOX_LENGTH_SIZE + BOX_TYPE_SIZE <= dataView.byteLength) {
      const box = parseBox(dataView, offset);
      if (box === void 0) {
        break;
      }
      if (box.type === "meta") {
        return box;
      }
      offset += box.length;
    }
    return void 0;
  }
  function warnIfUnsupportedFieldSize(metaBox) {
    const ilocBox = metaBox.subBoxes.find((box) => box.type === "iloc");
    if (ilocBox && ilocBox.uses64BitFields) {
      console.warn("This file uses 8-byte iloc offset, length or index fields which are currently not fully supported by ExifReader. Contact the maintainer to get it fixed.");
    }
  }
  function findExifBlock(dataView, metaBox, ranges) {
    try {
      const exifItemId = findIinfExifItemId(metaBox).itemId;
      const ilocItem = findIlocItem(metaBox, exifItemId);
      warnIfUnsupportedConstructionMethod(ilocItem);
      const idatContentOffset = findIdatContentOffset(metaBox);
      const block = { kind: "exif" };
      pushIlocExtentRanges(ranges, ilocItem, block, idatContentOffset);
      if (ilocItem.extents.length > 1) {
        const assembled = assembleExtents(dataView, ilocItem, idatContentOffset);
        if (assembled === void 0) {
          return void 0;
        }
        block.tiffHeaderOffset = getTiffHeaderOffset(assembled, 0);
        block.dataView = assembled;
        return block;
      }
      const exifOffset = resolveExtentToFileOffset(ilocItem, ilocItem.extents[0], idatContentOffset);
      if (exifOffset === void 0) {
        return void 0;
      }
      block.tiffHeaderOffset = getTiffHeaderOffset(dataView, exifOffset);
      return block;
    } catch (error) {
      return void 0;
    }
  }
  function pushIlocExtentRanges(ranges, ilocItem, block, idatContentOffset) {
    if (!ranges) {
      return;
    }
    for (let i = 0; i < ilocItem.extents.length; i++) {
      const extent = ilocItem.extents[i];
      const start = resolveExtentToFileOffset(ilocItem, extent, idatContentOffset);
      if (start === void 0) {
        continue;
      }
      pushRange(ranges, block, start, start + extent.extentLength);
    }
  }
  function resolveExtentToFileOffset(ilocItem, extent, idatContentOffset) {
    const cm = ilocItem.constructionMethod;
    if (cm === void 0 || cm === 0) {
      return ilocItem.baseOffset + extent.extentOffset;
    }
    if (cm === 1 && idatContentOffset !== void 0) {
      return idatContentOffset + ilocItem.baseOffset + extent.extentOffset;
    }
    return void 0;
  }
  function findIdatContentOffset(metaBox) {
    const idatBox = metaBox.subBoxes.find((box) => box.type === "idat");
    return idatBox ? idatBox.contentOffset : void 0;
  }
  function warnIfUnsupportedConstructionMethod(ilocItem) {
    if (ilocItem.constructionMethod === 2) {
      console.warn("This file uses iloc constructionMethod 2 (item_offset) which is currently not supported by ExifReader. Contact the maintainer to get it fixed.");
    }
  }
  function assembleExtents(dataView, ilocItem, idatContentOffset) {
    const resolved = [];
    let totalLength = 0;
    for (let i = 0; i < ilocItem.extents.length; i++) {
      const extent = ilocItem.extents[i];
      const start = resolveExtentToFileOffset(ilocItem, extent, idatContentOffset);
      if (start === void 0 || start + extent.extentLength > dataView.byteLength) {
        return void 0;
      }
      resolved.push({ start, length: extent.extentLength });
      totalLength += extent.extentLength;
      if (totalLength > dataView.byteLength) {
        return void 0;
      }
    }
    const buffer = new Uint8Array(totalLength);
    let writeOffset = 0;
    for (let i = 0; i < resolved.length; i++) {
      const { start, length } = resolved[i];
      for (let j = 0; j < length; j++) {
        buffer[writeOffset + j] = dataView.getUint8(start + j);
      }
      writeOffset += length;
    }
    return new DataView(buffer.buffer);
  }
  function findIinfExifItemId(metaBox) {
    return metaBox.subBoxes.find((box) => box.type === "iinf").itemInfos.find((itemInfo) => itemInfo.itemType === ITEM_INFO_TYPE_EXIF);
  }
  function findIlocItem(metaBox, itemId) {
    return metaBox.subBoxes.find((box) => box.type === "iloc").items.find((item) => item.itemId === itemId);
  }
  function getTiffHeaderOffset(dataView, exifOffset) {
    const TIFF_HEADER_OFFSET_SIZE = 4;
    return exifOffset + TIFF_HEADER_OFFSET_SIZE + dataView.getUint32(exifOffset);
  }
  function findXmpBlock(dataView, metaBox, ranges) {
    try {
      const xmpItemId = findIinfXmpItemId(metaBox).itemId;
      const ilocItem = findIlocItem(metaBox, xmpItemId);
      warnIfUnsupportedConstructionMethod(ilocItem);
      const idatContentOffset = findIdatContentOffset(metaBox);
      const block = { kind: "xmp" };
      pushIlocExtentRanges(ranges, ilocItem, block, idatContentOffset);
      if (ilocItem.extents.length > 1) {
        const assembled = assembleExtents(dataView, ilocItem, idatContentOffset);
        if (assembled === void 0) {
          return void 0;
        }
        block.chunks = [{ dataOffset: 0, length: assembled.byteLength }];
        block.dataView = assembled;
        return block;
      }
      const ilocItemExtent = ilocItem.extents[0];
      const dataOffset = resolveExtentToFileOffset(ilocItem, ilocItemExtent, idatContentOffset);
      if (dataOffset === void 0) {
        return void 0;
      }
      block.chunks = [{ dataOffset, length: ilocItemExtent.extentLength }];
      return block;
    } catch (error) {
      return void 0;
    }
  }
  function findIinfXmpItemId(metaBox) {
    return metaBox.subBoxes.find((box) => box.type === "iinf").itemInfos.find((itemInfo) => itemInfo.itemType === ITEM_INFO_TYPE_MIME && itemInfo.contentType === "application/rdf+xml");
  }
  function findIccBlock(metaBox, ranges) {
    try {
      const icc2 = metaBox.subBoxes.find((box) => box.type === "iprp").subBoxes.find((box) => box.type === "ipco").properties.find((box) => box.type === "colr").icc;
      if (icc2) {
        const block = { kind: "icc", chunks: [icc2] };
        pushRange(ranges, block, icc2.offset, icc2.offset + icc2.length);
        return block;
      }
    } catch (error) {
    }
    return void 0;
  }
  function findPrimaryItemPropertyBlock(dataView, metaBox) {
    const OFFSET_NAMES = ["imageDimensionsOffset", "pixelInformationOffset", "rotationOffset", "mirrorOffset"];
    const offsets = findPrimaryItemPropertyOffsets(dataView, metaBox);
    const block = { kind: "isoBmffFile" };
    let hasOffset = false;
    for (let i = 0; i < OFFSET_NAMES.length; i++) {
      if (offsets[OFFSET_NAMES[i]] !== void 0) {
        block[OFFSET_NAMES[i]] = offsets[OFFSET_NAMES[i]];
        hasOffset = true;
      }
    }
    return hasOffset ? block : void 0;
  }
  function findPrimaryItemPropertyOffsets(dataView, metaBox) {
    try {
      if (!metaBox) {
        return {};
      }
      const pitm = metaBox.subBoxes.find((box) => box.type === "pitm");
      const iprp = metaBox.subBoxes.find((box) => box.type === "iprp");
      if (!pitm || !iprp) {
        return {};
      }
      const ipco = iprp.subBoxes.find((box) => box.type === "ipco");
      if (!ipco) {
        return {};
      }
      const propertyIndexes = findItemPropertyIndexes(dataView, iprp.subBoxes, pitm.itemId);
      if (!propertyIndexes) {
        return {};
      }
      const ispe = findProperty(propertyIndexes, ipco.properties, "ispe");
      const pixi = findProperty(propertyIndexes, ipco.properties, "pixi");
      const irot = findProperty(propertyIndexes, ipco.properties, "irot");
      const imir = findProperty(propertyIndexes, ipco.properties, "imir");
      return {
        imageDimensionsOffset: ispe && ispe.dimensionsOffset,
        pixelInformationOffset: pixi && pixi.channelCountOffset,
        rotationOffset: irot && irot.angleOffset,
        mirrorOffset: imir && imir.modeOffset
      };
    } catch (error) {
      return {};
    }
  }
  function findItemPropertyIndexes(dataView, iprpSubBoxes, itemId) {
    for (let i = 0; i < iprpSubBoxes.length; i++) {
      if (iprpSubBoxes[i].type === "ipma") {
        const propertyIndexes = findItemPropertyIndexesInIpma(dataView, iprpSubBoxes[i], itemId);
        if (propertyIndexes) {
          return propertyIndexes;
        }
      }
    }
    return void 0;
  }
  function findItemPropertyIndexesInIpma(dataView, ipma, itemId) {
    const ENTRY_COUNT_SIZE = 4;
    const ASSOCIATION_COUNT_SIZE = 1;
    const itemIdSize = ipma.version === 0 ? 2 : 4;
    const associationSize = (ipma.flags & 1) === 1 ? 2 : 1;
    const entryCount = dataView.getUint32(ipma.entryCountOffset);
    let offset = ipma.entryCountOffset + ENTRY_COUNT_SIZE;
    for (let i = 0; i < entryCount && offset + itemIdSize + ASSOCIATION_COUNT_SIZE <= ipma.end; i++) {
      const entryItemId = itemIdSize === 2 ? dataView.getUint16(offset) : dataView.getUint32(offset);
      const count = dataView.getUint8(offset + itemIdSize);
      offset += itemIdSize + ASSOCIATION_COUNT_SIZE;
      if (entryItemId === itemId) {
        const countWithinBox = Math.min(count, Math.floor((ipma.end - offset) / associationSize));
        return readPropertyIndexes(dataView, offset, countWithinBox, associationSize);
      }
      offset += count * associationSize;
    }
    return void 0;
  }
  function readPropertyIndexes(dataView, offset, count, associationSize) {
    const indexMask = associationSize === 2 ? 32767 : 127;
    const propertyIndexes = [];
    for (let i = 0; i < count; i++) {
      const associationOffset = offset + i * associationSize;
      const association = associationSize === 2 ? dataView.getUint16(associationOffset) : dataView.getUint8(associationOffset);
      propertyIndexes.push(association & indexMask);
    }
    return propertyIndexes;
  }
  function findProperty(propertyIndexes, properties, type) {
    for (let i = 0; i < propertyIndexes.length; i++) {
      const property = properties[propertyIndexes[i] - 1];
      if (property !== void 0 && property.type === type) {
        return property;
      }
    }
    return void 0;
  }
  function parseFileTypeBox(dataView, contentOffset, boxLength) {
    const MAJOR_BRAND_SIZE = 4;
    const majorBrand = getStringFromDataView(dataView, contentOffset, MAJOR_BRAND_SIZE);
    return {
      type: "ftyp",
      majorBrand,
      length: boxLength
    };
  }
  function parseItemPropertiesBox(dataView, startOffset, contentOffset, length, containerEnd) {
    return {
      type: "iprp",
      subBoxes: parseSubBoxes(dataView, contentOffset, length - (contentOffset - startOffset), containerEnd),
      length
    };
  }
  function parseItemPropertyContainerBox(dataView, startOffset, contentOffset, length, containerEnd) {
    return {
      type: "ipco",
      properties: parseProperties(dataView, contentOffset, length - (contentOffset - startOffset), containerEnd),
      length
    };
  }
  function parseProperties(dataView, offset, length, containerEnd) {
    const properties = [];
    walkSubBoxes(dataView, offset, length, containerEnd, (box) => {
      properties.push(box.type !== void 0 ? box : UNKNOWN_PROPERTY);
    });
    return properties;
  }
  function parseColorInformationBox(dataView, startOffset, contentOffset, length, containerEnd) {
    return {
      type: "colr",
      icc: parseIcc(dataView, contentOffset, getDeclaredBoxEnd(startOffset, length, containerEnd)),
      length
    };
  }
  function getDeclaredBoxEnd(startOffset, length, containerEnd) {
    return Math.min(startOffset + length, containerEnd);
  }
  function parseIcc(dataView, contentOffset, boxEnd) {
    const COLOR_TYPE_SIZE = 4;
    const PROFILE_SIZE_SIZE = 4;
    const profileOffset = contentOffset + COLOR_TYPE_SIZE;
    if (profileOffset + PROFILE_SIZE_SIZE > boxEnd) {
      return void 0;
    }
    const colorType = getStringFromDataView(dataView, contentOffset, COLOR_TYPE_SIZE);
    if (colorType !== "prof" && colorType !== "rICC") {
      return void 0;
    }
    return {
      offset: profileOffset,
      length: getProfileLength(dataView, profileOffset, boxEnd),
      chunkNumber: 1,
      chunksTotal: 1
    };
  }
  function getProfileLength(dataView, profileOffset, boxEnd) {
    const declaredLength = dataView.getUint32(profileOffset);
    if (profileOffset + declaredLength <= dataView.byteLength) {
      return declaredLength;
    }
    return Math.min(declaredLength, boxEnd - profileOffset);
  }
  function parseMetadataBox(dataView, startOffset, contentOffset, length, containerEnd) {
    const FLAGS_SIZE = 3;
    return {
      type: "meta",
      subBoxes: parseSubBoxes(dataView, contentOffset + FLAGS_SIZE, length - (contentOffset + FLAGS_SIZE - startOffset), containerEnd),
      length
    };
  }
  function parseItemDataBox(contentOffset, length) {
    return {
      type: "idat",
      contentOffset,
      length
    };
  }
  function parseImageRotationBox(dataView, startOffset, contentOffset, length, containerEnd) {
    const ANGLE_SIZE = 1;
    if (contentOffset + ANGLE_SIZE > getBoxEnd(dataView, startOffset, length, containerEnd)) {
      return getUnknownBox(length);
    }
    return {
      type: "irot",
      angleOffset: contentOffset,
      length
    };
  }
  function parseImageMirrorBox(dataView, startOffset, contentOffset, length, containerEnd) {
    const MODE_SIZE = 1;
    if (contentOffset + MODE_SIZE > getBoxEnd(dataView, startOffset, length, containerEnd)) {
      return getUnknownBox(length);
    }
    return {
      type: "imir",
      modeOffset: contentOffset,
      length
    };
  }
  function parsePrimaryItemBox(dataView, startOffset, version, contentOffset, length, containerEnd) {
    const itemIdOffset = contentOffset + FULL_BOX_VERSION_AND_FLAGS_SIZE;
    const itemIdSize = version === 0 ? 2 : 4;
    if (itemIdOffset + itemIdSize > getBoxEnd(dataView, startOffset, length, containerEnd)) {
      return getUnknownBox(length);
    }
    return {
      type: "pitm",
      itemId: version === 0 ? dataView.getUint16(itemIdOffset) : dataView.getUint32(itemIdOffset),
      length
    };
  }
  function parseItemPropertyAssociationBox(dataView, startOffset, version, contentOffset, length, containerEnd) {
    const ENTRY_COUNT_SIZE = 4;
    const FLAGS_MASK = 16777215;
    const entryCountOffset = contentOffset + FULL_BOX_VERSION_AND_FLAGS_SIZE;
    const end = getBoxEnd(dataView, startOffset, length, containerEnd);
    if (entryCountOffset + ENTRY_COUNT_SIZE > end) {
      return getUnknownBox(length);
    }
    return {
      type: "ipma",
      version,
      flags: dataView.getUint32(contentOffset) & FLAGS_MASK,
      entryCountOffset,
      end,
      length
    };
  }
  function parseImageSpatialExtentsBox(dataView, startOffset, contentOffset, length, containerEnd) {
    const DIMENSIONS_SIZE2 = 8;
    const dimensionsOffset = contentOffset + FULL_BOX_VERSION_AND_FLAGS_SIZE;
    if (dimensionsOffset + DIMENSIONS_SIZE2 > getBoxEnd(dataView, startOffset, length, containerEnd)) {
      return getUnknownBox(length);
    }
    return {
      type: "ispe",
      dimensionsOffset,
      length
    };
  }
  function parsePixelInformationBox(dataView, startOffset, version, contentOffset, length, containerEnd) {
    const CHANNEL_COUNT_SIZE2 = 1;
    const channelCountOffset = contentOffset + FULL_BOX_VERSION_AND_FLAGS_SIZE;
    const end = getBoxEnd(dataView, startOffset, length, containerEnd);
    if (version !== 0 || channelCountOffset + CHANNEL_COUNT_SIZE2 > end) {
      return getUnknownBox(length);
    }
    const channelCount = dataView.getUint8(channelCountOffset);
    if (channelCountOffset + CHANNEL_COUNT_SIZE2 + channelCount > end) {
      return getUnknownBox(length);
    }
    return {
      type: "pixi",
      channelCountOffset,
      length
    };
  }
  function getBoxEnd(dataView, startOffset, length, containerEnd) {
    return Math.min(startOffset + length, containerEnd, dataView.byteLength);
  }
  function getUnknownBox(length) {
    return {
      type: void 0,
      length
    };
  }
  function parseSubBoxes(dataView, offset, length, containerEnd) {
    const ACCEPTED_ITEM_INFO_TYPES = [
      ITEM_INFO_TYPE_EXIF,
      ITEM_INFO_TYPE_MIME
    ];
    const subBoxes = [];
    walkSubBoxes(dataView, offset, length, containerEnd, (box) => {
      if (box.type !== void 0 && (box.itemType === void 0 || ACCEPTED_ITEM_INFO_TYPES.indexOf(box.itemType) !== -1)) {
        subBoxes.push(box);
      }
    });
    return subBoxes;
  }
  function walkSubBoxes(dataView, offset, length, containerEnd, onBox) {
    const subBoxesEnd = Math.min(offset + length, containerEnd);
    let currentOffset = offset;
    while (currentOffset + BOX_MIN_LENGTH <= subBoxesEnd) {
      const box = parseBox(dataView, currentOffset, subBoxesEnd);
      if (box === void 0) {
        break;
      }
      onBox(box);
      currentOffset += box.length;
    }
  }
  function parseItemInformationBox(dataView, startOffset, version, contentOffset, length, containerEnd) {
    const FLAGS_SIZE = 3;
    const entryCountSize = version === 0 ? 2 : 4;
    const itemInfosOffset = contentOffset + FLAGS_SIZE + entryCountSize;
    return {
      type: "iinf",
      itemInfos: parseSubBoxes(dataView, itemInfosOffset, length - (itemInfosOffset - startOffset), containerEnd),
      length
    };
  }
  function parseItemInformationEntryBox(dataView, startOffset, version, contentOffset, length, containerEnd) {
    const FLAGS_SIZE = 3;
    contentOffset += FLAGS_SIZE;
    const entry = { type: "infe", length };
    const entryEnd = getBoxEnd(dataView, startOffset, length, containerEnd);
    if (version === 0 || version === 1) {
      entry.itemId = dataView.getUint16(contentOffset);
      contentOffset += 2;
      entry.itemProtectionIndex = dataView.getUint16(contentOffset);
      contentOffset += 2;
      entry.itemName = readEntryString(dataView, contentOffset, entryEnd).value;
      contentOffset += entry.itemName.length + 1;
    }
    if (version >= 2) {
      if (version === 2) {
        entry.itemId = dataView.getUint16(contentOffset);
        contentOffset += 2;
      } else if (version === 3) {
        entry.itemId = dataView.getUint32(contentOffset);
        contentOffset += 4;
      }
      entry.itemProtectionIndex = dataView.getUint16(contentOffset);
      contentOffset += 2;
      entry.itemType = dataView.getUint32(contentOffset);
      contentOffset += 4;
      const itemName = readEntryString(dataView, contentOffset, entryEnd);
      entry.itemName = itemName.value;
      if (!itemName.isTerminated) {
        return entry;
      }
      contentOffset += entry.itemName.length + 1;
      if (entry.itemType === ITEM_INFO_TYPE_MIME) {
        const contentType = readEntryString(dataView, contentOffset, entryEnd);
        entry.contentType = contentType.value;
        if (!contentType.isTerminated) {
          return entry;
        }
        contentOffset += entry.contentType.length + 1;
        if (entryEnd > contentOffset) {
          entry.contentEncoding = readEntryString(dataView, contentOffset, entryEnd).value;
        }
      } else if (entry.itemType === ITEM_INFO_TYPE_URI) {
        entry.itemUri = readEntryString(dataView, contentOffset, entryEnd).value;
      }
    }
    return entry;
  }
  function readEntryString(dataView, offset, entryEnd) {
    const limit = Math.min(entryEnd, offset + MAX_INFE_STRING_LENGTH);
    const value = getNullTerminatedStringFromDataView(dataView, offset, limit);
    return { value, isTerminated: offset + value.length < limit };
  }
  var Heic = {
    isHeicFile,
    findHeicOffsets
  };
  const HEIC_MAJOR_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1"];
  function isHeicFile(dataView) {
    return hasMajorBrand(dataView, HEIC_MAJOR_BRANDS);
  }
  function findHeicOffsets(dataView, ranges) {
    return findOffsets$3(dataView, ranges);
  }
  var IsoBmffFileTags = {
    read: read$b
  };
  const DIMENSIONS_SIZE = 8;
  const HEIGHT_OFFSET = 4;
  const CHANNEL_COUNT_SIZE = 1;
  const TRANSFORM_SIZE = 1;
  function read$b(dataView, offsets) {
    const tags = {};
    if (offsets.imageDimensionsOffset !== void 0) {
      objectAssign(tags, readImageDimensions(dataView, offsets.imageDimensionsOffset));
    }
    if (offsets.pixelInformationOffset !== void 0) {
      objectAssign(tags, readPixelInformation(dataView, offsets.pixelInformationOffset));
    }
    if (offsets.rotationOffset !== void 0) {
      objectAssign(tags, readRotation(dataView, offsets.rotationOffset));
    }
    if (offsets.mirrorOffset !== void 0) {
      objectAssign(tags, readMirror(dataView, offsets.mirrorOffset));
    }
    return tags;
  }
  function readImageDimensions(dataView, offset) {
    if (!hasBytes(dataView, offset, DIMENSIONS_SIZE)) {
      return {};
    }
    const width = dataView.getUint32(offset);
    const height = dataView.getUint32(offset + HEIGHT_OFFSET);
    return {
      "Image Width": { value: width, description: `${width}px` },
      "Image Height": { value: height, description: `${height}px` }
    };
  }
  function readPixelInformation(dataView, offset) {
    if (!hasBytes(dataView, offset, CHANNEL_COUNT_SIZE)) {
      return {};
    }
    const channelCount = dataView.getUint8(offset);
    const depthsOffset = offset + CHANNEL_COUNT_SIZE;
    if (!hasBytes(dataView, depthsOffset, channelCount)) {
      return {};
    }
    const tags = {
      "Color Components": { value: channelCount, description: `${channelCount}` }
    };
    const bitsPerSample = getSharedBitDepth(dataView, depthsOffset, channelCount);
    if (bitsPerSample !== void 0) {
      tags["Bits Per Sample"] = { value: bitsPerSample, description: `${bitsPerSample}` };
    }
    return tags;
  }
  function getSharedBitDepth(dataView, offset, channelCount) {
    if (channelCount === 0) {
      return void 0;
    }
    const firstDepth = dataView.getUint8(offset);
    for (let i = 1; i < channelCount; i++) {
      if (dataView.getUint8(offset + i) !== firstDepth) {
        return void 0;
      }
    }
    return firstDepth;
  }
  function readRotation(dataView, offset) {
    if (!hasBytes(dataView, offset, TRANSFORM_SIZE)) {
      return {};
    }
    const angle = dataView.getUint8(offset) & 3;
    return {
      "Rotation": { value: angle * 90, description: getRotationDescription(angle) }
    };
  }
  function getRotationDescription(angle) {
    return ["None", "Rotate 270 CW", "Rotate 180", "Rotate 90 CW"][angle];
  }
  function readMirror(dataView, offset) {
    if (!hasBytes(dataView, offset, TRANSFORM_SIZE)) {
      return {};
    }
    const mode = dataView.getUint8(offset) & 1;
    return {
      "Mirror": { value: mode, description: mode === 0 ? "Mirror vertical" : "Mirror horizontal" }
    };
  }
  const isoBmffFile = {
    key: "file",
    consumes: ["isoBmffFile"],
    emits: [],
    read: (block, ctx) => parsedTags("file", IsoBmffFileTags.read(ctx.dataView, block), ctx),
    merge: () => ({ slot: "isoBmffFile", mode: "assign" })
  };
  const heicHeader = {
    fileType: { value: "heic", description: "HEIC" },
    detect: (dataView) => Heic.isHeicFile(dataView),
    find: (dataView, ranges) => Heic.findHeicOffsets(dataView, ranges)
  };
  const heic = {
    header: heicHeader,
    readers: [isoBmffFile],
    brand: FORMAT_BRAND
  };
  var Avif = {
    isAvifFile,
    findAvifOffsets
  };
  const AVIF_MAJOR_BRANDS = ["avif"];
  function isAvifFile(dataView) {
    return hasMajorBrand(dataView, AVIF_MAJOR_BRANDS);
  }
  function findAvifOffsets(dataView, ranges) {
    return findOffsets$3(dataView, ranges);
  }
  const avifHeader = {
    fileType: { value: "avif", description: "AVIF" },
    detect: (dataView) => Avif.isAvifFile(dataView),
    find: (dataView, ranges) => Avif.findAvifOffsets(dataView, ranges)
  };
  const avif = {
    header: avifHeader,
    readers: [isoBmffFile],
    brand: FORMAT_BRAND
  };
  var Jxl = {
    isJxlFile,
    findJxlOffsets
  };
  const JXL_CONTAINER_SIGNATURE = [
    0,
    0,
    0,
    12,
    74,
    88,
    76,
    32,
    13,
    10,
    135,
    10
  ];
  const JXL_CODESTREAM_SIGNATURE = [255, 10];
  const TYPE_EXIF = 1165519206;
  const TYPE_XML = 2020437024;
  const TYPE_BROB = 1651666786;
  const TYPE_JXLC = 1786276963;
  const TYPE_JXLP = 1786276976;
  const JXLP_SEQUENCE_NUMBER_SIZE = 4;
  const BROB_ORIGINAL_TYPE_SIZE = 4;
  const EXIF_TIFF_HEADER_OFFSET_SIZE = 4;
  function isJxlFile(dataView) {
    try {
      return isJxlContainer(dataView) || isJxlCodestream(dataView);
    } catch (_error) {
      return false;
    }
  }
  function isJxlContainer(dataView) {
    if (!dataView || dataView.byteLength < JXL_CONTAINER_SIGNATURE.length) {
      return false;
    }
    for (let i = 0; i < JXL_CONTAINER_SIGNATURE.length; i++) {
      if (dataView.getUint8(i) !== JXL_CONTAINER_SIGNATURE[i]) {
        return false;
      }
    }
    return true;
  }
  function isJxlCodestream(dataView) {
    if (!dataView || dataView.byteLength < JXL_CODESTREAM_SIGNATURE.length) {
      return false;
    }
    return dataView.getUint8(0) === JXL_CODESTREAM_SIGNATURE[0] && dataView.getUint8(1) === JXL_CODESTREAM_SIGNATURE[1];
  }
  function findJxlOffsets(dataView, ranges) {
    const blocks = [];
    let offset = 0;
    let exifBoxBlock;
    let brobExifBlock;
    let xmlBoxBlock;
    let brobXmpBlock;
    let jxlFileBlock;
    if (isJxlCodestream(dataView)) {
      return [{ kind: "jxlFile", codestreamOffset: 0 }];
    }
    while (offset + BOX_MIN_LENGTH <= dataView.byteLength) {
      const { length, contentOffset } = getBoxLength(dataView, offset);
      if (length < contentOffset - offset) {
        break;
      }
      const contentEnd = Math.min(offset + length, dataView.byteLength);
      const boxType = dataView.getUint32(offset + BOX_TYPE_OFFSET);
      let block;
      if (boxType === TYPE_EXIF) {
        if (contentOffset + EXIF_TIFF_HEADER_OFFSET_SIZE <= contentEnd) {
          exifBoxBlock = exifBoxBlock || { kind: "exif" };
          exifBoxBlock.tiffHeaderOffset = getTiffHeaderOffset(dataView, contentOffset);
          block = exifBoxBlock;
        } else {
          block = { kind: "exif" };
        }
      }
      if (boxType === TYPE_XML) {
        xmlBoxBlock = xmlBoxBlock || { kind: "xmp" };
        xmlBoxBlock.chunks = [{
          dataOffset: contentOffset,
          length: length - (contentOffset - offset)
        }];
        block = xmlBoxBlock;
      }
      if (boxType === TYPE_JXLC && jxlFileBlock === void 0) {
        jxlFileBlock = { kind: "jxlFile", codestreamOffset: contentOffset };
      }
      if (boxType === TYPE_JXLP && jxlFileBlock === void 0 && contentOffset + JXLP_SEQUENCE_NUMBER_SIZE <= contentEnd) {
        const sequenceNumber = dataView.getUint32(contentOffset) & 2147483647;
        if (sequenceNumber === 0) {
          jxlFileBlock = { kind: "jxlFile", codestreamOffset: contentOffset + JXLP_SEQUENCE_NUMBER_SIZE };
        }
      }
      if (boxType === TYPE_BROB && contentOffset + BROB_ORIGINAL_TYPE_SIZE <= contentEnd) {
        const originalType = dataView.getUint32(contentOffset);
        const compressedDataOffset = contentOffset + BROB_ORIGINAL_TYPE_SIZE;
        const compressedDataLength = length - (compressedDataOffset - offset);
        if (originalType === TYPE_EXIF) {
          block = { kind: "exif", compression: "brotli", dataOffset: compressedDataOffset, length: compressedDataLength };
          brobExifBlock = brobExifBlock || block;
        }
        if (originalType === TYPE_XML) {
          block = { kind: "xmp", compression: "brotli", dataOffset: compressedDataOffset, length: compressedDataLength };
          brobXmpBlock = brobXmpBlock || block;
        }
      }
      pushRange(ranges, block, offset, offset + length);
      offset += length;
    }
    pushDefinedBlock(blocks, exifBoxBlock || brobExifBlock);
    pushDefinedBlock(blocks, xmlBoxBlock || brobXmpBlock);
    pushDefinedBlock(blocks, jxlFileBlock);
    return blocks;
  }
  function pushDefinedBlock(blocks, block) {
    if (block !== void 0) {
      blocks.push(block);
    }
  }
  var JxlFileTags = {
    read: read$a
  };
  const CODESTREAM_SIGNATURE_SIZE = 2;
  const SIZE_U32_BITS = [9, 13, 18, 30];
  const RATIOS = [0, 1, 12 / 10, 4 / 3, 3 / 2, 16 / 9, 5 / 4, 2];
  function read$a(dataView, codestreamOffset) {
    const tags = {};
    try {
      const reader = createBitReader(dataView, codestreamOffset + CODESTREAM_SIGNATURE_SIZE);
      const { height, width } = parseSizeHeader(reader);
      tags["Image Height"] = { value: height, description: `${height}px` };
      tags["Image Width"] = { value: width, description: `${width}px` };
    } catch (_error) {
    }
    return tags;
  }
  function parseSizeHeader(reader) {
    const small = reader.readBits(1);
    let height;
    let width;
    if (small) {
      height = (reader.readBits(5) + 1) * 8;
      const ratio = reader.readBits(3);
      width = ratio === 0 ? (reader.readBits(5) + 1) * 8 : Math.ceil(height * RATIOS[ratio]);
    } else {
      height = readSizeU32(reader);
      const ratio = reader.readBits(3);
      width = ratio === 0 ? readSizeU32(reader) : Math.ceil(height * RATIOS[ratio]);
    }
    return { height, width };
  }
  function readSizeU32(reader) {
    const selector = reader.readBits(2);
    return 1 + reader.readBits(SIZE_U32_BITS[selector]);
  }
  function createBitReader(dataView, byteOffset) {
    let currentByte = byteOffset;
    let currentBit = 0;
    return {
      readBits(n) {
        let value = 0;
        for (let i = 0; i < n; i++) {
          if (currentByte >= dataView.byteLength) {
            throw new Error("Unexpected end of data");
          }
          const bit = dataView.getUint8(currentByte) >> currentBit & 1;
          value |= bit << i;
          currentBit++;
          if (currentBit >= 8) {
            currentBit = 0;
            currentByte++;
          }
        }
        return value;
      }
    };
  }
  const jxlHeader = {
    fileType: { value: "jxl", description: "JPEG XL" },
    detect: (dataView) => Jxl.isJxlFile(dataView),
    find: (dataView, ranges) => Jxl.findJxlOffsets(dataView, ranges),
    decompression
  };
  const jxlFile = {
    key: "file",
    consumes: ["jxlFile"],
    emits: [],
    read: (block, ctx) => parsedTags("file", JxlFileTags.read(ctx.dataView, block.codestreamOffset), ctx),
    merge: () => ({ slot: "jxlFile", mode: "assign" })
  };
  const jxl = {
    header: jxlHeader,
    readers: [jxlFile],
    brand: FORMAT_BRAND
  };
  var Webp = {
    isWebpFile,
    findOffsets: findOffsets$2
  };
  function isWebpFile(dataView) {
    const RIFF_ID_OFFSET = 0;
    const RIFF_ID = "RIFF";
    const WEBP_MARKER_OFFSET = 8;
    const WEBP_MARKER = "WEBP";
    return !!dataView && getStringFromDataView(dataView, RIFF_ID_OFFSET, RIFF_ID.length) === RIFF_ID && getStringFromDataView(dataView, WEBP_MARKER_OFFSET, WEBP_MARKER.length) === WEBP_MARKER;
  }
  function findOffsets$2(dataView, ranges) {
    const SUB_CHUNK_START_OFFSET = 12;
    const CHUNK_SIZE_OFFSET = 4;
    const EXIF_IDENTIFIER = "Exif\0\0";
    const CHUNK_HEADER_SIZE = 8;
    const RIFF_SIZE_OFFSET = 4;
    const RIFF_DATA_OFFSET = 8;
    const blocks = [];
    let offset = SUB_CHUNK_START_OFFSET;
    let exifBlock;
    let xmpBlock;
    let iccBlock;
    let riffBlock;
    while (offset + CHUNK_HEADER_SIZE < dataView.byteLength) {
      const chunkId = getStringFromDataView(dataView, offset, 4);
      const chunkSize = dataView.getUint32(offset + CHUNK_SIZE_OFFSET, true);
      let block;
      if (chunkId === "EXIF") {
        exifBlock = exifBlock || addBlock(blocks, { kind: "exif" });
        if (getStringFromDataView(dataView, offset + CHUNK_HEADER_SIZE, EXIF_IDENTIFIER.length) === EXIF_IDENTIFIER) {
          exifBlock.tiffHeaderOffset = offset + CHUNK_HEADER_SIZE + EXIF_IDENTIFIER.length;
        } else {
          exifBlock.tiffHeaderOffset = offset + CHUNK_HEADER_SIZE;
        }
        block = exifBlock;
      } else if (chunkId === "XMP ") {
        xmpBlock = xmpBlock || addBlock(blocks, { kind: "xmp" });
        xmpBlock.chunks = [{
          dataOffset: offset + CHUNK_HEADER_SIZE,
          length: chunkSize
        }];
        block = xmpBlock;
      } else if (chunkId === "ICCP") {
        iccBlock = iccBlock || addBlock(blocks, { kind: "icc" });
        iccBlock.chunks = [{
          offset: offset + CHUNK_HEADER_SIZE,
          length: chunkSize,
          chunkNumber: 1,
          chunksTotal: 1
        }];
        block = iccBlock;
      } else if (chunkId === "VP8X") {
        riffBlock = riffBlock || addBlock(blocks, { kind: "riff" });
        riffBlock.dataOffset = offset + CHUNK_HEADER_SIZE;
        block = riffBlock;
      }
      const chunkTotalSize = CHUNK_HEADER_SIZE + (chunkSize % 2 === 0 ? chunkSize : chunkSize + 1);
      pushRange(ranges, block, offset, offset + chunkTotalSize);
      offset += chunkTotalSize;
    }
    if (ranges) {
      const riffEnd = RIFF_DATA_OFFSET + dataView.getUint32(RIFF_SIZE_OFFSET, true);
      ranges.truncated = offset + CHUNK_HEADER_SIZE < riffEnd && mayHaveExifOrXmp(dataView, riffBlock);
      if (ranges.truncated) {
        ranges.resumeEnd = riffEnd;
      }
    }
    return blocks;
  }
  function mayHaveExifOrXmp(dataView, riffBlock) {
    const EXIF_FLAG = 8;
    const XMP_FLAG = 4;
    return !riffBlock || (dataView.getUint8(riffBlock.dataOffset) & (EXIF_FLAG | XMP_FLAG)) !== 0;
  }
  var Vp8xTags = {
    read: read$9
  };
  const IMAGE_WIDTH_OFFSET = 4;
  const IMAGE_HEIGHT_OFFSET = 7;
  const VP8X_DATA_SIZE = 10;
  function read$9(dataView, chunkOffset) {
    const tags = {};
    if (chunkOffset + VP8X_DATA_SIZE > dataView.byteLength) {
      return tags;
    }
    const flags = Types.getByteAt(dataView, chunkOffset);
    tags["Alpha"] = getAlpha(flags);
    tags["Animation"] = getAnimation(flags);
    tags["ImageWidth"] = getThreeByteValue(dataView, chunkOffset + IMAGE_WIDTH_OFFSET);
    tags["ImageHeight"] = getThreeByteValue(dataView, chunkOffset + IMAGE_HEIGHT_OFFSET);
    return tags;
  }
  function getAlpha(flags) {
    const value = flags & 16;
    return {
      value: value ? 1 : 0,
      description: value ? "Yes" : "No"
    };
  }
  function getAnimation(flags) {
    const value = flags & 2;
    return {
      value: value ? 1 : 0,
      description: value ? "Yes" : "No"
    };
  }
  function getThreeByteValue(dataView, offset) {
    const value = Types.getByteAt(dataView, offset) + 256 * Types.getByteAt(dataView, offset + 1) + 256 * 256 * Types.getByteAt(dataView, offset + 2) + 1;
    return {
      value,
      description: value + "px"
    };
  }
  const webpHeader = {
    fileType: { value: "webp", description: "WebP" },
    detect: (dataView) => Webp.isWebpFile(dataView),
    find: (dataView, ranges) => Webp.findOffsets(dataView, ranges)
  };
  const riff = {
    key: "riff",
    consumes: ["riff"],
    emits: [],
    read: (block, ctx) => parsedTags("riff", Vp8xTags.read(ctx.dataView, block.dataOffset), ctx),
    merge: () => ({ slot: "riff", mode: "merge" })
  };
  const webp = {
    header: webpHeader,
    readers: [riff],
    brand: FORMAT_BRAND
  };
  var Gif = {
    isGifFile,
    findOffsets: findOffsets$1
  };
  const GIF_SIGNATURE_SIZE = 6;
  const GIF_SIGNATURES = ["GIF87a", "GIF89a"];
  const GIF_HEADER_SIZE = 13;
  function isGifFile(dataView) {
    return !!dataView && GIF_SIGNATURES.includes(getStringFromDataView(dataView, 0, GIF_SIGNATURE_SIZE));
  }
  function findOffsets$1(_dataView, ranges) {
    const block = { kind: "gif", dataOffset: 0 };
    pushRange(ranges, block, 0, GIF_HEADER_SIZE);
    return [block];
  }
  var GifFileTags = {
    read: read$8
  };
  const bitsDescription = (value) => `${value} ${value === 1 ? "bit" : "bits"}`;
  const FIELDS = [
    { name: "GIF Version", offset: 3, size: 3, getValue: (dataView, offset) => getStringFromDataView(dataView, offset, 3), description: (value) => value },
    { name: "Image Width", offset: 6, size: 2, getValue: (dataView, offset) => dataView.getUint16(offset, true), description: (value) => `${value}px` },
    { name: "Image Height", offset: 8, size: 2, getValue: (dataView, offset) => dataView.getUint16(offset, true), description: (value) => `${value}px` },
    { name: "Global Color Map", offset: 10, size: 1, getValue: (dataView, offset) => (dataView.getUint8(offset) & 128) >>> 7, description: (value) => value === 1 ? "Yes" : "No" },
    { name: "Bits Per Pixel", offset: 10, size: 1, getValue: (dataView, offset) => (dataView.getUint8(offset) & 7) + 1, description: bitsDescription },
    { name: "Color Resolution Depth", offset: 10, size: 1, getValue: (dataView, offset) => ((dataView.getUint8(offset) & 112) >>> 4) + 1, description: bitsDescription }
  ];
  function read$8(dataView) {
    const tags = {};
    for (let i = 0; i < FIELDS.length; i++) {
      const tag = getFieldTag(dataView, FIELDS[i]);
      if (tag !== void 0) {
        tags[FIELDS[i].name] = tag;
      }
    }
    return tags;
  }
  function getFieldTag(dataView, field) {
    if (field.offset + field.size > dataView.byteLength) {
      return void 0;
    }
    const value = field.getValue(dataView, field.offset);
    return {
      value,
      description: field.description(value)
    };
  }
  const gifHeader = {
    fileType: { value: "gif", description: "GIF" },
    detect: (dataView) => Gif.isGifFile(dataView),
    find: (dataView, ranges) => Gif.findOffsets(dataView, ranges)
  };
  const gifReader = {
    key: "gif",
    consumes: ["gif"],
    emits: [],
    read: (block, ctx) => parsedTags("gif", GifFileTags.read(ctx.dataView, block.dataOffset), ctx),
    merge: () => ({ slot: "gif", mode: "merge" })
  };
  const gif = {
    header: gifHeader,
    readers: [gifReader],
    brand: FORMAT_BRAND
  };
  var Xml = {
    isXMLFile,
    findOffsets
  };
  const XML_MARKER_OFFSET = 0;
  const XML_MARKER = "<?xpacket begin";
  const XMP_END_PATTERNS = [
    "<?xpacket end=",
    "</x:xmpmeta>"
  ];
  function isXMLFile(dataView) {
    return !!dataView && getStringFromDataView(dataView, XML_MARKER_OFFSET, XML_MARKER.length) === XML_MARKER;
  }
  function findOffsets(dataView, ranges) {
    const block = { kind: "xmp", chunks: [{ dataOffset: XML_MARKER_OFFSET, length: dataView.byteLength }] };
    pushRange(ranges, block, 0, dataView.byteLength);
    if (ranges) {
      ranges.truncated = !hasXmpClosingMarker(dataView);
    }
    return [block];
  }
  function hasXmpClosingMarker(dataView) {
    for (let i = 0; i < XMP_END_PATTERNS.length; i++) {
      if (containsAsciiString(dataView, XMP_END_PATTERNS[i])) {
        return true;
      }
    }
    return false;
  }
  function containsAsciiString(dataView, string) {
    for (let offset = 0; offset + string.length <= dataView.byteLength; offset++) {
      if (hasAsciiStringAt(dataView, offset, string)) {
        return true;
      }
    }
    return false;
  }
  function hasAsciiStringAt(dataView, offset, string) {
    for (let i = 0; i < string.length; i++) {
      if (dataView.getUint8(offset + i) !== string.charCodeAt(i)) {
        return false;
      }
    }
    return true;
  }
  const xmlHeader = {
    fileType: { value: "xml", description: "XML" },
    detect: (dataView) => Xml.isXMLFile(dataView),
    find: (dataView, ranges) => Xml.findOffsets(dataView, ranges)
  };
  const xml = {
    header: xmlHeader,
    readers: [],
    brand: FORMAT_BRAND
  };
  var TagNamesCommon = {
    ApertureValue: getApertureValueDescription,
    ColorSpace: getColorSpaceDescription,
    ComponentsConfiguration: getComponentsConfigurationDescription,
    Contrast: getContrastDescription,
    CustomRendered: getCustomRenderedDescription,
    ExposureMode: getExposureModeDescription,
    ExposureProgram: getExposureProgramDescription,
    ExposureTime: getExposureTimeDescription,
    FNumber: getFNumberDescription,
    FocalLength: getFocalLengthDescription,
    FocalPlaneResolutionUnit: getFocalPlaneResolutionUnitDescription,
    LightSource: getLightSourceDescription,
    MeteringMode: getMeteringModeDescription,
    ResolutionUnit: getResolutionUnitDescription,
    Saturation: getSaturationDescription,
    FocalLengthIn35mmFilm: getFocalLengthIn35mmFilmDescription,
    SceneCaptureType: getSceneCaptureTypeDescription,
    Sharpness: getSharpnessDescription,
    ShutterSpeedValue: getShutterSpeedValueDescription,
    WhiteBalance: getWhiteBalanceDescription,
    XResolution: getXResolutionDescription,
    YResolution: getYResolutionDescription
  };
  function getApertureValueDescription(value) {
    return Math.pow(Math.sqrt(2), value[0] / value[1]).toFixed(2);
  }
  function getColorSpaceDescription(value) {
    if (value === 1) {
      return "sRGB";
    } else if (value === 65535) {
      return "Uncalibrated";
    }
    return "Unknown";
  }
  function getComponentsConfigurationDescription(value) {
    return joinMapped(value, getComponentText, "");
  }
  function getComponentText(component) {
    if (component === 1) {
      return "Y";
    } else if (component === 2) {
      return "Cb";
    } else if (component === 3) {
      return "Cr";
    } else if (component === 4) {
      return "R";
    } else if (component === 5) {
      return "G";
    } else if (component === 6) {
      return "B";
    }
  }
  function getContrastDescription(value) {
    if (value === 0) {
      return "Normal";
    } else if (value === 1) {
      return "Soft";
    } else if (value === 2) {
      return "Hard";
    }
    return "Unknown";
  }
  function getCustomRenderedDescription(value) {
    if (value === 0) {
      return "Normal process";
    } else if (value === 1) {
      return "Custom process";
    }
    return "Unknown";
  }
  function getExposureModeDescription(value) {
    if (value === 0) {
      return "Auto exposure";
    } else if (value === 1) {
      return "Manual exposure";
    } else if (value === 2) {
      return "Auto bracket";
    }
    return "Unknown";
  }
  function getExposureProgramDescription(value) {
    if (value === 0) {
      return "Undefined";
    } else if (value === 1) {
      return "Manual";
    } else if (value === 2) {
      return "Normal program";
    } else if (value === 3) {
      return "Aperture priority";
    } else if (value === 4) {
      return "Shutter priority";
    } else if (value === 5) {
      return "Creative program";
    } else if (value === 6) {
      return "Action program";
    } else if (value === 7) {
      return "Portrait mode";
    } else if (value === 8) {
      return "Landscape mode";
    } else if (value === 9) {
      return "Bulb";
    }
    return "Unknown";
  }
  function getExposureTimeDescription(value) {
    if (value[0] / value[1] > 0.25) {
      const decimal = value[0] / value[1];
      if (Number.isInteger(decimal)) {
        return "" + decimal;
      }
      return decimal.toFixed(1);
    }
    if (value[0] !== 0) {
      return `1/${Math.round(value[1] / value[0])}`;
    }
    return `0/${value[1]}`;
  }
  function getFNumberDescription(value) {
    return `f/${Number(value[0] / value[1]).toFixed(1)}`;
  }
  function getFocalLengthDescription(value) {
    return value[0] / value[1] + " mm";
  }
  function getFocalPlaneResolutionUnitDescription(value) {
    if (value === 2) {
      return "inches";
    } else if (value === 3) {
      return "centimeters";
    } else if (value === 4) {
      return "millimeters";
    }
    return "Unknown";
  }
  function getLightSourceDescription(value) {
    if (value === 1) {
      return "Daylight";
    } else if (value === 2) {
      return "Fluorescent";
    } else if (value === 3) {
      return "Tungsten (incandescent light)";
    } else if (value === 4) {
      return "Flash";
    } else if (value === 9) {
      return "Fine weather";
    } else if (value === 10) {
      return "Cloudy weather";
    } else if (value === 11) {
      return "Shade";
    } else if (value === 12) {
      return "Daylight fluorescent (D 5700 – 7100K)";
    } else if (value === 13) {
      return "Day white fluorescent (N 4600 – 5400K)";
    } else if (value === 14) {
      return "Cool white fluorescent (W 3900 – 4500K)";
    } else if (value === 15) {
      return "White fluorescent (WW 3200 – 3700K)";
    } else if (value === 17) {
      return "Standard light A";
    } else if (value === 18) {
      return "Standard light B";
    } else if (value === 19) {
      return "Standard light C";
    } else if (value === 20) {
      return "D55";
    } else if (value === 21) {
      return "D65";
    } else if (value === 22) {
      return "D75";
    } else if (value === 23) {
      return "D50";
    } else if (value === 24) {
      return "ISO studio tungsten";
    } else if (value === 255) {
      return "Other light source";
    }
    return "Unknown";
  }
  function getMeteringModeDescription(value) {
    if (value === 1) {
      return "Average";
    } else if (value === 2) {
      return "CenterWeightedAverage";
    } else if (value === 3) {
      return "Spot";
    } else if (value === 4) {
      return "MultiSpot";
    } else if (value === 5) {
      return "Pattern";
    } else if (value === 6) {
      return "Partial";
    } else if (value === 255) {
      return "Other";
    }
    return "Unknown";
  }
  function getResolutionUnitDescription(value) {
    if (value === 2) {
      return "inches";
    }
    if (value === 3) {
      return "centimeters";
    }
    return "Unknown";
  }
  function getSaturationDescription(value) {
    if (value === 0) {
      return "Normal";
    } else if (value === 1) {
      return "Low saturation";
    } else if (value === 2) {
      return "High saturation";
    }
    return "Unknown";
  }
  function getFocalLengthIn35mmFilmDescription(value) {
    if (value === 0) {
      return "Unknown";
    }
    return value + " mm";
  }
  function getSceneCaptureTypeDescription(value) {
    if (value === 0) {
      return "Standard";
    } else if (value === 1) {
      return "Landscape";
    } else if (value === 2) {
      return "Portrait";
    } else if (value === 3) {
      return "Night scene";
    }
    return "Unknown";
  }
  function getSharpnessDescription(value) {
    if (value === 0) {
      return "Normal";
    } else if (value === 1) {
      return "Soft";
    } else if (value === 2) {
      return "Hard";
    }
    return "Unknown";
  }
  function getShutterSpeedValueDescription(value) {
    const denominator = Math.pow(2, value[0] / value[1]);
    if (denominator <= 1) {
      return `${Math.round(1 / denominator)}`;
    }
    return `1/${Math.round(denominator)}`;
  }
  function getWhiteBalanceDescription(value) {
    if (value === 0) {
      return "Auto white balance";
    } else if (value === 1) {
      return "Manual white balance";
    }
    return "Unknown";
  }
  function getXResolutionDescription(value) {
    return "" + Math.round(value[0] / value[1]);
  }
  function getYResolutionDescription(value) {
    return "" + Math.round(value[0] / value[1]);
  }
  function getEncodedString(value) {
    if (isArrayWithoutCharacterCodes(value)) {
      return getStringsText(value) || "Undefined";
    }
    if (value.length >= 8) {
      const encoding = getStringValueFromArray(value.slice(0, 8));
      if (encoding === "ASCII\0\0\0") {
        return getByteString(value, 8);
      } else if (encoding === "JIS\0\0\0\0\0") {
        return "[JIS encoded text]";
      } else if (encoding === "UNICODE\0") {
        return "[Unicode encoded text]";
      } else if (encoding === "\0\0\0\0\0\0\0\0") {
        const text = getByteString(value, 8);
        if (/[\x20-\x7e]/.test(text)) {
          return text;
        }
        return "[Undefined encoding]";
      }
    }
    return "Undefined";
  }
  function getVersionString(value) {
    if (Array.isArray(value)) {
      if (isArrayWithoutCharacterCodes(value)) {
        return getStringsText(value);
      }
      return getByteString(value);
    }
    return String(value);
  }
  function isArrayWithoutCharacterCodes(value) {
    return Array.isArray(value) && typeof value[0] !== "number";
  }
  function getStringsText(value) {
    return value.filter(isString).join(", ");
  }
  function isString(item) {
    return typeof item === "string";
  }
  function getTableDescription(table, value) {
    const key = String(value);
    return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : "Unknown";
  }
  function getGpsCoordinateDescription(value) {
    if (!startsWithThreeRationalPairs(value)) {
      return NaN;
    }
    return getCalculatedGpsValue(value);
  }
  function startsWithThreeRationalPairs(value) {
    return Array.isArray(value) && isRationalPair(value[0]) && isRationalPair(value[1]) && isRationalPair(value[2]);
  }
  function isRationalPair(value) {
    return Array.isArray(value) && value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number";
  }
  function getCalculatedGpsValue(value) {
    return value[0][0] / value[0][1] + value[1][0] / value[1][1] / 60 + value[2][0] / value[2][1] / 3600;
  }
  function getSubfileTypeDescription(value) {
    return getTableDescription({
      0: "Full-resolution image",
      1: "Reduced-resolution image",
      2: "Single page of multi-page image",
      3: "Single page of multi-page reduced-resolution image",
      4: "Transparency mask",
      5: "Transparency mask of reduced-resolution image",
      6: "Transparency mask of multi-page image",
      7: "Transparency mask of reduced-resolution multi-page image",
      65537: "Alternate reduced-resolution image",
      4294967295: "Invalid"
    }, value);
  }
  function getOldSubfileTypeDescription(value) {
    return getTableDescription({
      0: "Full-resolution image",
      1: "Reduced-resolution image",
      2: "Single page of multi-page image"
    }, value);
  }
  function getThresholdingDescription(value) {
    return getTableDescription({
      1: "No dithering or halftoning",
      2: "Ordered dither or halfton",
      3: "Randomized dither"
    }, value);
  }
  function getFillOrderDescription(value) {
    return getTableDescription({
      1: "Normal",
      2: "Reversed"
    }, value);
  }
  function getOrientationDescription$1(value) {
    if (value === 1) {
      return "top-left";
    }
    if (value === 2) {
      return "top-right";
    }
    if (value === 3) {
      return "bottom-right";
    }
    if (value === 4) {
      return "bottom-left";
    }
    if (value === 5) {
      return "left-top";
    }
    if (value === 6) {
      return "right-top";
    }
    if (value === 7) {
      return "right-bottom";
    }
    if (value === 8) {
      return "left-bottom";
    }
    return "Undefined";
  }
  function getXPositionDescription(value) {
    return "" + Math.round(value[0] / value[1]);
  }
  function getYPositionDescription(value) {
    return "" + Math.round(value[0] / value[1]);
  }
  function getGrayResponseUnitDescription(value) {
    return getTableDescription({
      1: "0.1",
      2: "0.001",
      3: "0.0001",
      4: "1e-05",
      5: "1e-06"
    }, value);
  }
  function getWhitePointDescription(values) {
    return joinMapped(values, getRationalText, ", ");
  }
  function getPrimaryChromaticitiesDescription(values) {
    return joinMapped(values, getRationalText, ", ");
  }
  function getInkSetDescription(value) {
    return getTableDescription({
      1: "CMYK",
      2: "Not CMYK"
    }, value);
  }
  function getExtraSamplesDescription(value) {
    return getTableDescription({
      0: "Unspecified",
      1: "Associated Alpha",
      2: "Unassociated Alpha"
    }, value);
  }
  function getSampleFormatDescription(value) {
    if (!Array.isArray(value)) {
      return getSampleFormatText(value);
    }
    return value.map(getSampleFormatText).join(", ");
  }
  function getYCbCrCoefficientsDescription(values) {
    return values.map((value) => "" + value[0] / value[1]).join("/");
  }
  function getYCbCrPositioningDescription(value) {
    if (value === 1) {
      return "centered";
    }
    if (value === 2) {
      return "co-sited";
    }
    return "undefined " + value;
  }
  function getReferenceBlackWhiteDescription(values) {
    return values.map((value) => "" + value[0] / value[1]).join(", ");
  }
  function getCopyrightDescription(value) {
    return value.join("; ");
  }
  function getDngVersionDescription(value) {
    return value.join(".");
  }
  function getMakerNoteSafetyDescription(value) {
    return getTableDescription({
      0: "Unsafe",
      1: "Safe"
    }, value);
  }
  function getProfileEmbedPolicyDescription(value) {
    return getTableDescription({
      0: "Allow Copying",
      1: "Embed if Used",
      2: "Never Embed",
      3: "No Restrictions"
    }, value);
  }
  function getPreviewColorSpaceDescription(value) {
    return getTableDescription({
      1: "Gray Gamma 2.2",
      2: "sRGB",
      3: "Adobe RGB",
      4: "ProPhoto RGB"
    }, value);
  }
  function getProfileHueSatMapEncodingDescription(value) {
    return getTableDescription({
      0: "Linear",
      1: "sRGB"
    }, value);
  }
  function getProfileLookTableEncodingDescription(value) {
    return getTableDescription({
      0: "Linear",
      1: "sRGB"
    }, value);
  }
  function getDefaultBlackRenderDescription(value) {
    return getTableDescription({
      0: "Auto",
      1: "None"
    }, value);
  }
  function getRationalText(value) {
    if (!Array.isArray(value)) {
      throw new TypeError("Expected a rational.");
    }
    return `${value[0]}/${value[1]}`;
  }
  function getSampleFormatText(sample) {
    const formats = {
      1: "Unsigned",
      2: "Signed",
      3: "Float",
      4: "Undefined",
      5: "Complex int",
      6: "Complex float"
    };
    return getTableDescription(formats, sample);
  }
  function decodeXPValue(value) {
    if (!Array.isArray(value)) {
      return "";
    }
    if (isArrayWithoutCharacterCodes(value)) {
      return getStringsText(value);
    }
    const decodedValue = new TextDecoder("utf-16").decode(new Uint8Array(value));
    return removeTrailingNulls(decodedValue);
  }
  function removeTrailingNulls(text) {
    let end = text.length;
    while (end > 0 && text.charCodeAt(end - 1) === 0) {
      end--;
    }
    return text.slice(0, end);
  }
  var TagNames0thIfd = {
    11: "ProcessingSoftware",
    254: {
      name: "SubfileType",
      description: getSubfileTypeDescription
    },
    255: {
      name: "OldSubfileType",
      description: getOldSubfileTypeDescription
    },
    256: "ImageWidth",
    257: "ImageLength",
    258: "BitsPerSample",
    259: "Compression",
    262: "PhotometricInterpretation",
    263: {
      name: "Thresholding",
      description: getThresholdingDescription
    },
    264: "CellWidth",
    265: "CellLength",
    266: {
      name: "FillOrder",
      description: getFillOrderDescription
    },
    269: "DocumentName",
    270: "ImageDescription",
    271: "Make",
    272: "Model",
    273: "StripOffsets",
    274: {
      name: "Orientation",
      description: getOrientationDescription$1
    },
    277: "SamplesPerPixel",
    278: "RowsPerStrip",
    279: "StripByteCounts",
    280: "MinSampleValue",
    281: "MaxSampleValue",
    282: {
      "name": "XResolution",
      "description": TagNamesCommon.XResolution
    },
    283: {
      "name": "YResolution",
      "description": TagNamesCommon.YResolution
    },
    284: "PlanarConfiguration",
    285: "PageName",
    286: {
      "name": "XPosition",
      "description": getXPositionDescription
    },
    287: {
      "name": "YPosition",
      "description": getYPositionDescription
    },
    290: {
      name: "GrayResponseUnit",
      description: getGrayResponseUnitDescription
    },
    296: {
      name: "ResolutionUnit",
      description: TagNamesCommon.ResolutionUnit
    },
    297: "PageNumber",
    301: "TransferFunction",
    305: "Software",
    306: "DateTime",
    315: "Artist",
    316: "HostComputer",
    317: "Predictor",
    318: {
      "name": "WhitePoint",
      "description": getWhitePointDescription
    },
    319: {
      "name": "PrimaryChromaticities",
      "description": getPrimaryChromaticitiesDescription
    },
    321: "HalftoneHints",
    322: "TileWidth",
    323: "TileLength",
    330: "A100DataOffset",
    332: {
      name: "InkSet",
      description: getInkSetDescription
    },
    337: "TargetPrinter",
    338: {
      name: "ExtraSamples",
      description: getExtraSamplesDescription
    },
    339: {
      name: "SampleFormat",
      description: getSampleFormatDescription
    },
    513: "JPEGInterchangeFormat",
    514: "JPEGInterchangeFormatLength",
    529: {
      "name": "YCbCrCoefficients",
      "description": getYCbCrCoefficientsDescription
    },
    530: "YCbCrSubSampling",
    531: {
      name: "YCbCrPositioning",
      description: getYCbCrPositioningDescription
    },
    532: {
      "name": "ReferenceBlackWhite",
      "description": getReferenceBlackWhiteDescription
    },
    700: "ApplicationNotes",
    18246: "Rating",
    18249: "RatingPercent",
    33432: {
      name: "Copyright",
      description: getCopyrightDescription
    },
    33550: "PixelScale",
    33723: "IPTC-NAA",
    33920: "IntergraphMatrix",
    33922: "ModelTiePoint",
    34118: "SEMInfo",
    34264: "ModelTransform",
    34377: "PhotoshopSettings",
    34665: "Exif IFD Pointer",
    34675: "ICC_Profile",
    34735: "GeoTiffDirectory",
    34736: "GeoTiffDoubleParams",
    34737: "GeoTiffAsciiParams",
    34853: "GPS Info IFD Pointer",
    40091: {
      name: "XPTitle",
      description: decodeXPValue
    },
    40092: {
      name: "XPComment",
      description: decodeXPValue
    },
    40093: {
      name: "XPAuthor",
      description: decodeXPValue
    },
    40094: {
      name: "XPKeywords",
      description: decodeXPValue
    },
    40095: {
      name: "XPSubject",
      description: decodeXPValue
    },
    42112: "GDALMetadata",
    42113: "GDALNoData",
    50341: "PrintIM",
    50706: {
      name: "DNGVersion",
      description: getDngVersionDescription
    },
    50707: {
      name: "DNGBackwardVersion",
      description: getDngVersionDescription
    },
    50708: "UniqueCameraModel",
    50709: "LocalizedCameraModel",
    50721: "ColorMatrix1",
    50722: "ColorMatrix2",
    50723: "CameraCalibration1",
    50724: "CameraCalibration2",
    50725: "ReductionMatrix1",
    50726: "ReductionMatrix2",
    50727: "AnalogBalance",
    50728: "AsShotNeutral",
    50729: "AsShotWhiteXY",
    50730: "BaselineExposure",
    50731: "BaselineNoise",
    50732: "BaselineSharpness",
    50734: "LinearResponseLimit",
    50735: "CameraSerialNumber",
    50736: "DNGLensInfo",
    50739: "ShadowScale",
    50741: {
      name: "MakerNoteSafety",
      description: getMakerNoteSafetyDescription
    },
    50778: {
      name: "CalibrationIlluminant1",
      description: TagNamesCommon["LightSource"]
    },
    50779: {
      name: "CalibrationIlluminant2",
      description: TagNamesCommon["LightSource"]
    },
    50781: "RawDataUniqueID",
    50827: "OriginalRawFileName",
    50828: "OriginalRawFileData",
    50831: "AsShotICCProfile",
    50832: "AsShotPreProfileMatrix",
    50833: "CurrentICCProfile",
    50834: "CurrentPreProfileMatrix",
    50879: "ColorimetricReference",
    50885: "SRawType",
    50898: "PanasonicTitle",
    50899: "PanasonicTitle2",
    50931: "CameraCalibrationSig",
    50932: "ProfileCalibrationSig",
    50933: "ProfileIFD",
    50934: "AsShotProfileName",
    50936: "ProfileName",
    50937: "ProfileHueSatMapDims",
    50938: "ProfileHueSatMapData1",
    50939: "ProfileHueSatMapData2",
    50940: "ProfileToneCurve",
    50941: {
      name: "ProfileEmbedPolicy",
      description: getProfileEmbedPolicyDescription
    },
    50942: "ProfileCopyright",
    50964: "ForwardMatrix1",
    50965: "ForwardMatrix2",
    50966: "PreviewApplicationName",
    50967: "PreviewApplicationVersion",
    50968: "PreviewSettingsName",
    50969: "PreviewSettingsDigest",
    50970: {
      name: "PreviewColorSpace",
      description: getPreviewColorSpaceDescription
    },
    50971: "PreviewDateTime",
    50972: "RawImageDigest",
    50973: "OriginalRawFileDigest",
    50981: "ProfileLookTableDims",
    50982: "ProfileLookTableData",
    51043: "TimeCodes",
    51044: "FrameRate",
    51058: "TStop",
    51081: "ReelName",
    51089: "OriginalDefaultFinalSize",
    51090: "OriginalBestQualitySize",
    51091: "OriginalDefaultCropSize",
    51105: "CameraLabel",
    51107: {
      name: "ProfileHueSatMapEncoding",
      description: getProfileHueSatMapEncodingDescription
    },
    51108: {
      name: "ProfileLookTableEncoding",
      description: getProfileLookTableEncodingDescription
    },
    51109: "BaselineExposureOffset",
    51110: {
      name: "DefaultBlackRender",
      description: getDefaultBlackRenderDescription
    },
    51111: "NewRawImageDigest",
    51112: "RawToPreviewGain"
  };
  function getOECFDescription() {
    return "[Raw OECF table data]";
  }
  function getSensitivityTypeDescription(value) {
    return getTableDescription({
      1: "Standard Output Sensitivity",
      2: "Recommended Exposure Index",
      3: "ISO Speed",
      4: "Standard Output Sensitivity and Recommended Exposure Index",
      5: "Standard Output Sensitivity and ISO Speed",
      6: "Recommended Exposure Index and ISO Speed",
      7: "Standard Output Sensitivity, Recommended Exposure Index and ISO Speed"
    }, value);
  }
  function getMaxApertureValueDescription(value) {
    return Math.pow(Math.sqrt(2), value[0] / value[1]).toFixed(2);
  }
  function getSubjectDistanceDescription(value) {
    if (value[0] === 0) {
      return "Unknown";
    }
    if (value[0] === 4294967295) {
      return "Infinity";
    }
    return value[0] / value[1] + " m";
  }
  function getFlashDescription(value) {
    if (value === 0) {
      return "Flash did not fire";
    } else if (value === 1) {
      return "Flash fired";
    } else if (value === 5) {
      return "Strobe return light not detected";
    } else if (value === 7) {
      return "Strobe return light detected";
    } else if (value === 9) {
      return "Flash fired, compulsory flash mode";
    } else if (value === 13) {
      return "Flash fired, compulsory flash mode, return light not detected";
    } else if (value === 15) {
      return "Flash fired, compulsory flash mode, return light detected";
    } else if (value === 16) {
      return "Flash did not fire, compulsory flash mode";
    } else if (value === 24) {
      return "Flash did not fire, auto mode";
    } else if (value === 25) {
      return "Flash fired, auto mode";
    } else if (value === 29) {
      return "Flash fired, auto mode, return light not detected";
    } else if (value === 31) {
      return "Flash fired, auto mode, return light detected";
    } else if (value === 32) {
      return "No flash function";
    } else if (value === 65) {
      return "Flash fired, red-eye reduction mode";
    } else if (value === 69) {
      return "Flash fired, red-eye reduction mode, return light not detected";
    } else if (value === 71) {
      return "Flash fired, red-eye reduction mode, return light detected";
    } else if (value === 73) {
      return "Flash fired, compulsory flash mode, red-eye reduction mode";
    } else if (value === 77) {
      return "Flash fired, compulsory flash mode, red-eye reduction mode, return light not detected";
    } else if (value === 79) {
      return "Flash fired, compulsory flash mode, red-eye reduction mode, return light detected";
    } else if (value === 89) {
      return "Flash fired, auto mode, red-eye reduction mode";
    } else if (value === 93) {
      return "Flash fired, auto mode, return light not detected, red-eye reduction mode";
    } else if (value === 95) {
      return "Flash fired, auto mode, return light detected, red-eye reduction mode";
    }
    return "Unknown";
  }
  function getSecurityClassificationDescription(value) {
    return getTableDescription({
      "C": "Confidential",
      "R": "Restricted",
      "S": "Secret",
      "T": "Top Secret",
      "U": "Unclassified"
    }, value);
  }
  function getSubjectAreaDescription(value) {
    if (value.length === 2) {
      return `Location; X: ${value[0]}, Y: ${value[1]}`;
    } else if (value.length === 3) {
      return `Circle; X: ${value[0]}, Y: ${value[1]}, diameter: ${value[2]}`;
    } else if (value.length === 4) {
      return `Rectangle; X: ${value[0]}, Y: ${value[1]}, width: ${value[2]}, height: ${value[3]}`;
    }
    return "Unknown";
  }
  function getMakerNoteDescription() {
    return "[Raw maker note data]";
  }
  function getAmbientTemperatureDescription(value) {
    return value[0] / value[1] + " °C";
  }
  function getHumidityDescription(value) {
    return value[0] / value[1] + " %";
  }
  function getPressureDescription(value) {
    return value[0] / value[1] + " hPa";
  }
  function getWaterDepthDescription(value) {
    return value[0] / value[1] + " m";
  }
  function getAccelerationDescription(value) {
    return value[0] / value[1] + " mGal";
  }
  function getCameraElevationAngleDescription(value) {
    return value[0] / value[1] + " °";
  }
  function getSpatialFrequencyResponseDescription() {
    return "[Raw SFR table data]";
  }
  function getSubjectLocationDescription([x, y]) {
    return `X: ${x}, Y: ${y}`;
  }
  function getSensingMethodDescription(value) {
    if (value === 1) {
      return "Undefined";
    } else if (value === 2) {
      return "One-chip color area sensor";
    } else if (value === 3) {
      return "Two-chip color area sensor";
    } else if (value === 4) {
      return "Three-chip color area sensor";
    } else if (value === 5) {
      return "Color sequential area sensor";
    } else if (value === 7) {
      return "Trilinear sensor";
    } else if (value === 8) {
      return "Color sequential linear sensor";
    }
    return "Unknown";
  }
  function getFileSourceDescription(value) {
    if (value === 3) {
      return "DSC";
    }
    return "Unknown";
  }
  function getSceneTypeDescription(value) {
    if (value === 1) {
      return "A directly photographed image";
    }
    return "Unknown";
  }
  function getCFAPatternDescription() {
    return "[Raw CFA pattern table data]";
  }
  function getDigitalZoomRatioDescription(value) {
    if (value[0] === 0) {
      return "Digital zoom was not used";
    }
    return "" + value[0] / value[1];
  }
  function getGainControlDescription(value) {
    if (value === 0) {
      return "None";
    } else if (value === 1) {
      return "Low gain up";
    } else if (value === 2) {
      return "High gain up";
    } else if (value === 3) {
      return "Low gain down";
    } else if (value === 4) {
      return "High gain down";
    }
    return "Unknown";
  }
  function getDeviceSettingDescriptionDescription() {
    return "[Raw device settings table data]";
  }
  function getSubjectDistanceRangeDescription(value) {
    if (value === 1) {
      return "Macro";
    } else if (value === 2) {
      return "Close view";
    } else if (value === 3) {
      return "Distant view";
    }
    return "Unknown";
  }
  function getLensSpecificationDescription(value) {
    return `${getLensFocalLengths(value[0], value[1])} mm f/${getLensApertures(value[2], value[3])}`;
  }
  function getCompositeImageDescription(value) {
    return getTableDescription({
      1: "Not a Composite Image",
      2: "General Composite Image",
      3: "Composite Image Captured While Shooting"
    }, value);
  }
  function getLensFocalLengths(from, to) {
    const focalLengthFrom = getRoundedRational(from);
    const focalLengthTo = getRoundedRational(to);
    if (focalLengthTo === 0 || focalLengthTo === focalLengthFrom) {
      return `${focalLengthFrom}`;
    }
    return `${focalLengthFrom}-${focalLengthTo}`;
  }
  function getLensApertures(wide, long) {
    const apertures = [wide, long].filter(isKnownRational).map(getRoundedRational);
    if (apertures.length === 0) {
      return "?";
    }
    if (apertures.length === 1 || apertures[1] === 0 || apertures[1] === apertures[0]) {
      return `${apertures[0]}`;
    }
    return `${apertures[0]}-${apertures[1]}`;
  }
  function getRoundedRational(rational) {
    return parseFloat((rational[0] / rational[1]).toFixed(5));
  }
  function isKnownRational(rational) {
    return rational[1] !== 0;
  }
  var TagNamesExifIfd = {
    33434: {
      "name": "ExposureTime",
      "description": TagNamesCommon.ExposureTime
    },
    33437: {
      "name": "FNumber",
      "description": TagNamesCommon.FNumber
    },
    34850: {
      "name": "ExposureProgram",
      "description": TagNamesCommon.ExposureProgram
    },
    34852: "SpectralSensitivity",
    34855: "ISOSpeedRatings",
    34856: {
      "name": "OECF",
      "description": getOECFDescription
    },
    34858: "TimeZoneOffset",
    34859: "SelfTimerMode",
    34864: {
      name: "SensitivityType",
      description: getSensitivityTypeDescription
    },
    34865: "StandardOutputSensitivity",
    34866: "RecommendedExposureIndex",
    34867: "ISOSpeed",
    34868: "ISOSpeedLatitudeyyy",
    34869: "ISOSpeedLatitudezzz",
    36864: {
      "name": "ExifVersion",
      "description": getVersionString
    },
    36867: "DateTimeOriginal",
    36868: "DateTimeDigitized",
    36873: "GooglePlusUploadCode",
    36880: "OffsetTime",
    36881: "OffsetTimeOriginal",
    36882: "OffsetTimeDigitized",
    37121: {
      "name": "ComponentsConfiguration",
      "description": TagNamesCommon.ComponentsConfiguration
    },
    37122: "CompressedBitsPerPixel",
    37377: {
      "name": "ShutterSpeedValue",
      "description": TagNamesCommon.ShutterSpeedValue
    },
    37378: {
      "name": "ApertureValue",
      "description": TagNamesCommon.ApertureValue
    },
    37379: "BrightnessValue",
    37380: "ExposureBiasValue",
    37381: {
      "name": "MaxApertureValue",
      "description": getMaxApertureValueDescription
    },
    37382: {
      "name": "SubjectDistance",
      "description": getSubjectDistanceDescription
    },
    37383: {
      "name": "MeteringMode",
      "description": TagNamesCommon.MeteringMode
    },
    37384: {
      "name": "LightSource",
      description: TagNamesCommon.LightSource
    },
    37385: {
      "name": "Flash",
      "description": getFlashDescription
    },
    37386: {
      "name": "FocalLength",
      "description": TagNamesCommon.FocalLength
    },
    37393: "ImageNumber",
    37394: {
      name: "SecurityClassification",
      description: getSecurityClassificationDescription
    },
    37395: "ImageHistory",
    37396: {
      "name": "SubjectArea",
      "description": getSubjectAreaDescription
    },
    37500: {
      "name": "MakerNote",
      "description": getMakerNoteDescription
    },
    37510: {
      "name": "UserComment",
      "description": getEncodedString
    },
    37520: "SubSecTime",
    37521: "SubSecTimeOriginal",
    37522: "SubSecTimeDigitized",
    37724: "ImageSourceData",
    37888: {
      "name": "AmbientTemperature",
      "description": getAmbientTemperatureDescription
    },
    37889: {
      "name": "Humidity",
      "description": getHumidityDescription
    },
    37890: {
      "name": "Pressure",
      "description": getPressureDescription
    },
    37891: {
      "name": "WaterDepth",
      "description": getWaterDepthDescription
    },
    37892: {
      "name": "Acceleration",
      "description": getAccelerationDescription
    },
    37893: {
      "name": "CameraElevationAngle",
      "description": getCameraElevationAngleDescription
    },
    40960: {
      "name": "FlashpixVersion",
      "description": getVersionString
    },
    40961: {
      "name": "ColorSpace",
      "description": TagNamesCommon.ColorSpace
    },
    40962: "PixelXDimension",
    40963: "PixelYDimension",
    40964: "RelatedSoundFile",
    40965: "Interoperability IFD Pointer",
    41483: "FlashEnergy",
    41484: {
      "name": "SpatialFrequencyResponse",
      "description": getSpatialFrequencyResponseDescription
    },
    41486: "FocalPlaneXResolution",
    41487: "FocalPlaneYResolution",
    41488: {
      "name": "FocalPlaneResolutionUnit",
      "description": TagNamesCommon.FocalPlaneResolutionUnit
    },
    41492: {
      "name": "SubjectLocation",
      "description": getSubjectLocationDescription
    },
    41493: "ExposureIndex",
    41495: {
      "name": "SensingMethod",
      "description": getSensingMethodDescription
    },
    41728: {
      "name": "FileSource",
      "description": getFileSourceDescription
    },
    41729: {
      "name": "SceneType",
      "description": getSceneTypeDescription
    },
    41730: {
      "name": "CFAPattern",
      "description": getCFAPatternDescription
    },
    41985: {
      "name": "CustomRendered",
      "description": TagNamesCommon.CustomRendered
    },
    41986: {
      "name": "ExposureMode",
      "description": TagNamesCommon.ExposureMode
    },
    41987: {
      "name": "WhiteBalance",
      "description": TagNamesCommon.WhiteBalance
    },
    41988: {
      "name": "DigitalZoomRatio",
      "description": getDigitalZoomRatioDescription
    },
    41989: {
      "name": "FocalLengthIn35mmFilm",
      // Sometimes called FocalLengthIn35mmFormat.
      "description": TagNamesCommon.FocalLengthIn35mmFilm
    },
    41990: {
      "name": "SceneCaptureType",
      "description": TagNamesCommon.SceneCaptureType
    },
    41991: {
      "name": "GainControl",
      "description": getGainControlDescription
    },
    41992: {
      "name": "Contrast",
      "description": TagNamesCommon.Contrast
    },
    41993: {
      "name": "Saturation",
      "description": TagNamesCommon.Saturation
    },
    41994: {
      "name": "Sharpness",
      "description": TagNamesCommon.Sharpness
    },
    41995: {
      "name": "DeviceSettingDescription",
      "description": getDeviceSettingDescriptionDescription
    },
    41996: {
      "name": "SubjectDistanceRange",
      "description": getSubjectDistanceRangeDescription
    },
    42016: "ImageUniqueID",
    42032: "CameraOwnerName",
    42033: "BodySerialNumber",
    42034: {
      "name": "LensSpecification",
      "description": getLensSpecificationDescription
    },
    42035: "LensMake",
    42036: "LensModel",
    42037: "LensSerialNumber",
    42080: {
      name: "CompositeImage",
      description: getCompositeImageDescription
    },
    42081: "SourceImageNumberOfCompositeImage",
    42082: "SourceExposureTimesOfCompositeImage",
    42240: "Gamma",
    59932: "Padding",
    59933: "OffsetSchema",
    65e3: "OwnerName",
    65001: "SerialNumber",
    65002: "Lens",
    65100: "RawFile",
    65101: "Converter",
    65102: "WhiteBalance",
    65105: "Exposure",
    65106: "Shadows",
    65107: "Brightness",
    65108: "Contrast",
    65109: "Saturation",
    65110: "Sharpness",
    65111: "Smoothness",
    65112: "MoireFilter"
  };
  function getGPSVersionIDDescription(value) {
    if (value[0] === 2 && value[1] === 2 && value[2] === 0 && value[3] === 0) {
      return "Version 2.2";
    }
    return "Unknown";
  }
  function getGPSLatitudeRefDescription(value) {
    const ref = value.join("");
    if (ref === "N") {
      return "North latitude";
    } else if (ref === "S") {
      return "South latitude";
    }
    return "Unknown";
  }
  function getGPSLongitudeRefDescription(value) {
    const ref = value.join("");
    if (ref === "E") {
      return "East longitude";
    } else if (ref === "W") {
      return "West longitude";
    }
    return "Unknown";
  }
  function getGPSAltitudeRefDescription(value) {
    if (value === 0) {
      return "Sea level";
    } else if (value === 1) {
      return "Sea level reference (negative value)";
    }
    return "Unknown";
  }
  function getGPSAltitudeDescription(value) {
    return value[0] / value[1] + " m";
  }
  function getGPSTimeStampDescription(values) {
    return values.map(([numerator, denominator]) => {
      const num2 = numerator / denominator;
      if (/^\d(\.|$)/.test(`${num2}`)) {
        return `0${num2}`;
      }
      return num2;
    }).join(":");
  }
  function getGPSStatusDescription(value) {
    const status = value.join("");
    if (status === "A") {
      return "Measurement in progress";
    } else if (status === "V") {
      return "Measurement Interoperability";
    }
    return "Unknown";
  }
  function getGPSMeasureModeDescription(value) {
    const mode = value.join("");
    if (mode === "2") {
      return "2-dimensional measurement";
    } else if (mode === "3") {
      return "3-dimensional measurement";
    }
    return "Unknown";
  }
  function getGPSSpeedRefDescription(value) {
    const ref = value.join("");
    if (ref === "K") {
      return "Kilometers per hour";
    } else if (ref === "M") {
      return "Miles per hour";
    } else if (ref === "N") {
      return "Knots";
    }
    return "Unknown";
  }
  function getGPSTrackRefDescription(value) {
    const ref = value.join("");
    if (ref === "T") {
      return "True direction";
    } else if (ref === "M") {
      return "Magnetic direction";
    }
    return "Unknown";
  }
  function getGPSImgDirectionRefDescription(value) {
    const ref = value.join("");
    if (ref === "T") {
      return "True direction";
    } else if (ref === "M") {
      return "Magnetic direction";
    }
    return "Unknown";
  }
  function getGPSDestLatitudeRefDescription(value) {
    const ref = value.join("");
    if (ref === "N") {
      return "North latitude";
    } else if (ref === "S") {
      return "South latitude";
    }
    return "Unknown";
  }
  function getGPSDestLongitudeRefDescription(value) {
    const ref = value.join("");
    if (ref === "E") {
      return "East longitude";
    } else if (ref === "W") {
      return "West longitude";
    }
    return "Unknown";
  }
  function getGPSDestBearingRefDescription(value) {
    const ref = value.join("");
    if (ref === "T") {
      return "True direction";
    } else if (ref === "M") {
      return "Magnetic direction";
    }
    return "Unknown";
  }
  function getGPSDestDistanceRefDescription(value) {
    const ref = value.join("");
    if (ref === "K") {
      return "Kilometers";
    } else if (ref === "M") {
      return "Miles";
    } else if (ref === "N") {
      return "Knots";
    }
    return "Unknown";
  }
  function getGPSDifferentialDescription(value) {
    if (value === 0) {
      return "Measurement without differential correction";
    } else if (value === 1) {
      return "Differential correction applied";
    }
    return "Unknown";
  }
  var TagNamesGpsIfd = {
    0: {
      "name": "GPSVersionID",
      "description": getGPSVersionIDDescription
    },
    1: {
      "name": "GPSLatitudeRef",
      "description": getGPSLatitudeRefDescription
    },
    2: {
      "name": "GPSLatitude",
      "description": getGpsCoordinateDescription
    },
    3: {
      "name": "GPSLongitudeRef",
      "description": getGPSLongitudeRefDescription
    },
    4: {
      "name": "GPSLongitude",
      "description": getGpsCoordinateDescription
    },
    5: {
      "name": "GPSAltitudeRef",
      "description": getGPSAltitudeRefDescription
    },
    6: {
      "name": "GPSAltitude",
      "description": getGPSAltitudeDescription
    },
    7: {
      "name": "GPSTimeStamp",
      "description": getGPSTimeStampDescription
    },
    8: "GPSSatellites",
    9: {
      "name": "GPSStatus",
      "description": getGPSStatusDescription
    },
    10: {
      "name": "GPSMeasureMode",
      "description": getGPSMeasureModeDescription
    },
    11: "GPSDOP",
    12: {
      "name": "GPSSpeedRef",
      "description": getGPSSpeedRefDescription
    },
    13: "GPSSpeed",
    14: {
      "name": "GPSTrackRef",
      "description": getGPSTrackRefDescription
    },
    15: "GPSTrack",
    16: {
      "name": "GPSImgDirectionRef",
      "description": getGPSImgDirectionRefDescription
    },
    17: "GPSImgDirection",
    18: "GPSMapDatum",
    19: {
      "name": "GPSDestLatitudeRef",
      "description": getGPSDestLatitudeRefDescription
    },
    20: {
      "name": "GPSDestLatitude",
      "description": getGpsCoordinateDescription
    },
    21: {
      "name": "GPSDestLongitudeRef",
      "description": getGPSDestLongitudeRefDescription
    },
    22: {
      "name": "GPSDestLongitude",
      "description": getGpsCoordinateDescription
    },
    23: {
      "name": "GPSDestBearingRef",
      "description": getGPSDestBearingRefDescription
    },
    24: "GPSDestBearing",
    25: {
      "name": "GPSDestDistanceRef",
      "description": getGPSDestDistanceRefDescription
    },
    26: "GPSDestDistance",
    27: {
      "name": "GPSProcessingMethod",
      "description": getEncodedString
    },
    28: {
      "name": "GPSAreaInformation",
      "description": getEncodedString
    },
    29: "GPSDateStamp",
    30: {
      "name": "GPSDifferential",
      "description": getGPSDifferentialDescription
    },
    31: "GPSHPositioningError"
  };
  var TagNamesInteroperabilityIfd = {
    1: "InteroperabilityIndex",
    2: {
      name: "InteroperabilityVersion",
      description: getVersionString
    },
    4096: "RelatedImageFileFormat",
    4097: "RelatedImageWidth",
    4098: "RelatedImageHeight"
  };
  const IFD_TYPE_0TH = "0th";
  const IFD_TYPE_1ST = "1st";
  const IFD_TYPE_EXIF = "exif";
  const IFD_TYPE_GPS = "gps";
  const IFD_TYPE_INTEROPERABILITY = "interoperability";
  const IFD_TYPE_MPF = "mpf";
  const IFD_TYPE_CANON = "canon";
  const IFD_TYPE_PENTAX = "pentax";
  const MAX_VALUE_SIZE_PER_BUFFER_SIZE = 4;
  const MAX_DECOMPRESSED_VALUE_ALLOWANCE = 1024 * 1024;
  const MAX_IFD_ENTRY_READS_PER_BUFFER_ENTRY = 4;
  const FAULTY_VALUE = "<faulty value>";
  const BUDGET_BYTES_PER_EXTRA_ASCII_STRING = 2;
  const BYTES_PER_IPTC_DATASET = 48;
  const MIN_IPTC_DATASET_UNITS = 1024;
  const IPTC_DATASET_HEADER_SIZE = 5;
  const MAX_DECOMPRESSED_IPTC_ALLOWANCE = 8192;
  const getTagValueAt = {
    1: Types.getByteAt,
    3: Types.getShortAt,
    4: Types.getLongAt,
    5: Types.getRationalAt,
    6: Types.getSbyteAt,
    7: Types.getUndefinedAt,
    8: Types.getSshortAt,
    9: Types.getSlongAt,
    10: Types.getSrationalAt,
    11: Types.getFloatAt,
    12: Types.getDoubleAt,
    13: Types.getIfdPointerAt
  };
  function get0thIfdOffset(dataView, tiffHeaderOffset, byteOrder) {
    const offset = tiffHeaderOffset + TIFF_IFD_OFFSET_OFFSET;
    if (offset + Types.getTypeSize("LONG") > dataView.byteLength) {
      return void 0;
    }
    const ifdOffset = Types.getLongAt(dataView, offset, byteOrder);
    if (ifdOffset < TIFF_HEADER_LENGTH) {
      return void 0;
    }
    return tiffHeaderOffset + ifdOffset;
  }
  function readIfd(dataView, ifdType, offsetOrigin, offset, byteOrder, includeUnknown, computed = false, tagFilter = NOOP_TAG_FILTER, groupKey = "exif", valueBudget = getValueBudget(dataView), tagNames, readThumbnailIfd = tagNames[IFD_TYPE_1ST] !== void 0 && tagFilter.shouldParseGroup("thumbnail"), valueOffsets = void 0) {
    const FIELD_COUNT_SIZE = Types.getTypeSize("SHORT");
    const FIELD_SIZE = IFD_ENTRY_LENGTH;
    const tags = {};
    const numberOfFields = getNumberOfFields(dataView, offset, byteOrder);
    let ranOutOfIfdEntries = false;
    offset += FIELD_COUNT_SIZE;
    for (let fieldIndex = 0; fieldIndex < numberOfFields; fieldIndex++) {
      if (offset + FIELD_SIZE > dataView.byteLength) {
        ranOutOfIfdEntries = true;
        break;
      }
      if (!takeIfdEntry(valueBudget)) {
        ranOutOfIfdEntries = true;
        break;
      }
      const tag = readTag$1(
        dataView,
        ifdType,
        offsetOrigin,
        offset,
        byteOrder,
        includeUnknown,
        tagFilter,
        groupKey,
        valueBudget,
        tagNames
      );
      if (tag !== void 0) {
        tags[tag.name] = {
          "id": tag.id,
          "value": tag.value,
          "description": tag.description
        };
        if (computed) {
          tags[tag.name].computed = getComputedTagValue(tag.tagType, tag.value);
        }
        if (ifdType === IFD_TYPE_PENTAX && tag.name === "LevelInfo") {
          tags[tag.name].__offset = tag.__offset;
        }
        if (valueOffsets !== void 0 && tag.name === "MakerNote") {
          valueOffsets.MakerNote = tag.__offset;
        }
      }
      offset += FIELD_SIZE;
    }
    if (readThumbnailIfd && !ranOutOfIfdEntries && offset + Types.getTypeSize("LONG") <= dataView.byteLength) {
      const nextIfdOffset = Types.getLongAt(dataView, offset, byteOrder);
      if (nextIfdOffset >= TIFF_HEADER_LENGTH && ifdType === IFD_TYPE_0TH) {
        tags["Thumbnail"] = readIfd(
          dataView,
          IFD_TYPE_1ST,
          offsetOrigin,
          offsetOrigin + nextIfdOffset,
          byteOrder,
          includeUnknown,
          computed,
          tagFilter,
          "thumbnail",
          valueBudget,
          tagNames
        );
      }
    }
    return tags;
  }
  function takeIfdEntry(valueBudget) {
    if (valueBudget.ifdEntriesRemaining > 0) {
      valueBudget.ifdEntriesRemaining--;
      return true;
    }
    return false;
  }
  function getValueBudget(dataView) {
    return {
      remaining: dataView.byteLength * MAX_VALUE_SIZE_PER_BUFFER_SIZE,
      ifdEntriesRemaining: Math.floor(dataView.byteLength / IFD_ENTRY_LENGTH) * MAX_IFD_ENTRY_READS_PER_BUFFER_ENTRY,
      decompressedAllowanceRemaining: MAX_DECOMPRESSED_VALUE_ALLOWANCE,
      iptcDatasetsRemaining: MIN_IPTC_DATASET_UNITS + Math.floor(dataView.byteLength / BYTES_PER_IPTC_DATASET),
      decompressedIptcAllowanceRemaining: MAX_DECOMPRESSED_IPTC_ALLOWANCE
    };
  }
  function addDecompressedValueAllowance(valueBudget, decompressedByteLength) {
    if (valueBudget === void 0) {
      return;
    }
    const allowance = Math.min(
      decompressedByteLength * MAX_VALUE_SIZE_PER_BUFFER_SIZE,
      valueBudget.decompressedAllowanceRemaining
    );
    valueBudget.remaining += allowance;
    valueBudget.decompressedAllowanceRemaining -= allowance;
  }
  function addDecompressedIptcAllowance(valueBudget, decompressedByteLength) {
    if (valueBudget === void 0) {
      return;
    }
    const allowance = Math.min(
      Math.floor(decompressedByteLength / IPTC_DATASET_HEADER_SIZE),
      valueBudget.decompressedIptcAllowanceRemaining
    );
    valueBudget.iptcDatasetsRemaining += allowance;
    valueBudget.decompressedIptcAllowanceRemaining -= allowance;
  }
  function getNumberOfFields(dataView, offset, byteOrder) {
    if (offset + Types.getTypeSize("SHORT") <= dataView.byteLength) {
      return Types.getShortAt(dataView, offset, byteOrder);
    }
    return 0;
  }
  function readTag$1(dataView, ifdType, offsetOrigin, offset, byteOrder, includeUnknown = false, tagFilter = NOOP_TAG_FILTER, groupKey = "exif", valueBudget, tagNames) {
    const TAG_CODE_IPTC_NAA = 33723;
    const TAG_TYPE_OFFSET = Types.getTypeSize("SHORT");
    const TAG_COUNT_OFFSET = TAG_TYPE_OFFSET + Types.getTypeSize("SHORT");
    const TAG_VALUE_OFFSET = TAG_COUNT_OFFSET + Types.getTypeSize("LONG");
    const tagCode = Types.getShortAt(dataView, offset, byteOrder);
    const tagType = Types.getShortAt(dataView, offset + TAG_TYPE_OFFSET, byteOrder);
    const tagCount = Types.getLongAt(dataView, offset + TAG_COUNT_OFFSET, byteOrder);
    let tagValue;
    let tagValueOffset;
    let stringBudget;
    let isFaultyValue = false;
    if (Types.typeSizes[tagType] === void 0 || !includeUnknown && tagNames[ifdType][tagCode] === void 0) {
      return void 0;
    }
    const tagName = getTagName$2(ifdType, tagCode, tagNames);
    if (!tagFilter.shouldParseTag(groupKey, tagName, tagCode)) {
      return void 0;
    }
    if (tagValueFitsInOffsetSlot(tagType, tagCount)) {
      tagValueOffset = offset + TAG_VALUE_OFFSET - offsetOrigin;
      tagValue = getTagValue$2(dataView, offsetOrigin + tagValueOffset, tagType, tagCount, byteOrder);
    } else {
      tagValueOffset = Types.getLongAt(dataView, offset + TAG_VALUE_OFFSET, byteOrder);
      if (tagValueFitsInDataView(dataView, offsetOrigin, tagValueOffset, tagType, tagCount)) {
        const forceByteType = tagCode === TAG_CODE_IPTC_NAA;
        const boundedTagCount = getBoundedTagCount(valueBudget.remaining, tagType, tagCount);
        valueBudget.remaining -= boundedTagCount * Types.typeSizes[tagType];
        stringBudget = valueBudget;
        tagValue = getTagValue$2(dataView, offsetOrigin + tagValueOffset, tagType, boundedTagCount, byteOrder, forceByteType);
      } else {
        tagValue = FAULTY_VALUE;
        isFaultyValue = true;
      }
    }
    if (isStringType(tagType)) {
      tagValue = getAsciiTagValue(tagValue, stringBudget);
    }
    return {
      id: tagCode,
      name: tagName,
      value: tagValue,
      description: isFaultyValue ? getFaultyValueDescription(tagNames[ifdType][tagCode], tagType) : getTagDescription$1(tagNames[ifdType][tagCode], tagType, tagValue),
      tagType,
      __offset: tagValueOffset
    };
  }
  function getTagName$2(ifdType, tagCode, tagNames) {
    if (tagNames[ifdType][tagCode] !== void 0) {
      if (typeof tagNames[ifdType][tagCode] === "string") {
        return tagNames[ifdType][tagCode];
      }
      if (tagNames[ifdType][tagCode].name) {
        return tagNames[ifdType][tagCode].name;
      }
    }
    return `undefined-${tagCode}`;
  }
  function tagValueFitsInOffsetSlot(tagType, tagCount) {
    return Types.typeSizes[tagType] * tagCount <= Types.getTypeSize("LONG");
  }
  function getTagValue$2(dataView, offset, type, count, byteOrder, forceByteType = false) {
    const value = [];
    if (forceByteType) {
      count = count * Types.typeSizes[type];
      type = Types.tagTypes["BYTE"];
    }
    if (isStringType(type)) {
      return getAsciiBytes(dataView, offset, count);
    }
    for (let valueIndex = 0; valueIndex < count; valueIndex++) {
      value.push(getTagValueAt[type](dataView, offset, byteOrder));
      offset += Types.typeSizes[type];
    }
    if (value.length === 1) {
      return value[0];
    }
    return value;
  }
  function getAsciiBytes(dataView, offset, count) {
    const bytes = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      bytes[i] = Types.getAsciiAt(dataView, offset + i);
    }
    return bytes;
  }
  function tagValueFitsInDataView(dataView, offsetOrigin, tagValueOffset, tagType, tagCount) {
    return offsetOrigin + tagValueOffset + Types.typeSizes[tagType] * tagCount <= dataView.byteLength;
  }
  function getBoundedTagCount(remainingBudget, tagType, tagCount) {
    const boundedCount = Math.min(tagCount, Math.floor(remainingBudget / Types.typeSizes[tagType]));
    if (boundedCount === 1 && tagCount > 1) {
      return 0;
    }
    return boundedCount;
  }
  function isStringType(type) {
    return type === Types.tagTypes["ASCII"] || type === Types.tagTypes["UTF8"];
  }
  function getAsciiTagValue(tagValue, stringBudget) {
    if (tagValue instanceof Uint8Array) {
      return getNullSeparatedStrings(tagValue, stringBudget);
    }
    if (typeof tagValue === "string") {
      return [tagValue];
    }
    return tagValue.length > 0 ? [decodeUtf8ByteString(tagValue.join(""))] : [];
  }
  function getNullSeparatedStrings(bytes, stringBudget) {
    const strings = [];
    const charCodes = [];
    let hasString = false;
    let stringIndex = 0;
    let stringStart = 0;
    for (let i = 0; i <= bytes.length; i++) {
      if (i === bytes.length || bytes[i] === 0) {
        if (i > stringStart) {
          if (hasString && !drawExtraString(stringBudget)) {
            break;
          }
          strings[stringIndex] = decodeUtf8ByteString(getByteString(bytes, stringStart, i, charCodes));
          hasString = true;
        }
        stringIndex++;
        stringStart = i + 1;
      }
    }
    return strings;
  }
  function drawExtraString(stringBudget) {
    if (stringBudget === void 0) {
      return true;
    }
    if (stringBudget.remaining < BUDGET_BYTES_PER_EXTRA_ASCII_STRING) {
      return false;
    }
    stringBudget.remaining -= BUDGET_BYTES_PER_EXTRA_ASCII_STRING;
    return true;
  }
  function getFaultyValueDescription(tagEntry, tagType) {
    const description = getTagDescription$1(tagEntry, tagType, FAULTY_VALUE);
    return typeof description === "number" ? description : FAULTY_VALUE;
  }
  function getTagDescription$1(tagEntry, tagType, tagValue) {
    if (tagEntry !== void 0 && tagEntry["name"] !== void 0 && tagEntry["description"] !== void 0) {
      try {
        return tagEntry["description"](tagValue);
      } catch (error) {
        return getDescriptionFromTagValue(tagValue);
      }
    }
    if (tagType === Types.tagTypes["RATIONAL"] || tagType === Types.tagTypes["SRATIONAL"]) {
      return getQuotientsDescription(getComputedTagValue(tagType, tagValue));
    }
    return getDescriptionFromTagValue(tagValue);
  }
  function getDescriptionFromTagValue(tagValue) {
    if (tagValue instanceof Array) {
      return tagValue.join(", ");
    }
    return String(tagValue);
  }
  function getQuotientsDescription(quotients) {
    return [].concat(quotients).map((quotient) => quotient === null ? "n/d" : quotient).join(", ");
  }
  function getComputedTagValue(tagType, value) {
    if (isStringType(tagType)) {
      if (Array.isArray(value) && value.length === 1) {
        return value[0];
      }
      return value;
    }
    if (tagType === Types.tagTypes["RATIONAL"] || tagType === Types.tagTypes["SRATIONAL"]) {
      if (isSingleRationalValue(value)) {
        return getComputedRationalValue(value);
      }
      if (Array.isArray(value)) {
        return value.map((rational) => getComputedRationalValue(rational));
      }
      return value;
    }
    return value;
  }
  function isSingleRationalValue(value) {
    if (!Array.isArray(value) || value.length !== 2) {
      return false;
    }
    return typeof value[0] === "number" && typeof value[1] === "number";
  }
  function getComputedRationalValue(rational) {
    if (!Array.isArray(rational) || rational.length !== 2) {
      return rational;
    }
    const numerator = rational[0];
    const denominator = rational[1];
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) {
      return rational;
    }
    if (denominator === 0) {
      return null;
    }
    return numerator / denominator;
  }
  const SUB_IFDS = [
    { pointerKey: "Exif IFD Pointer", ifdType: IFD_TYPE_EXIF },
    { pointerKey: "GPS Info IFD Pointer", ifdType: IFD_TYPE_GPS },
    { pointerKey: "Interoperability IFD Pointer", ifdType: IFD_TYPE_INTEROPERABILITY }
  ];
  var Tags = {
    read: read$7
  };
  function read$7(dataView, tiffHeaderOffset, includeUnknown, computed = false, tagFilter = void 0, valueBudget = getValueBudget(dataView), tagNames = void 0, readThumbnailIfd = void 0) {
    const byteOrder = ByteOrder.getByteOrder(dataView, tiffHeaderOffset);
    const valueOffsets = {};
    let tags = read0thIfd(dataView, tiffHeaderOffset, byteOrder, includeUnknown, computed, tagFilter, valueBudget, tagNames, readThumbnailIfd, valueOffsets);
    for (let i = 0; i < SUB_IFDS.length; i++) {
      tags = readSubIfd(SUB_IFDS[i], tags, dataView, tiffHeaderOffset, byteOrder, includeUnknown, computed, tagFilter, valueBudget, tagNames, valueOffsets);
    }
    return { tags, byteOrder, makerNoteOffset: valueOffsets.MakerNote };
  }
  function read0thIfd(dataView, tiffHeaderOffset, byteOrder, includeUnknown, computed, tagFilter, valueBudget, tagNames, readThumbnailIfd, valueOffsets) {
    const ifdOffset = get0thIfdOffset(dataView, tiffHeaderOffset, byteOrder);
    if (ifdOffset === void 0) {
      return {};
    }
    return readIfd(
      dataView,
      IFD_TYPE_0TH,
      tiffHeaderOffset,
      ifdOffset,
      byteOrder,
      includeUnknown,
      computed,
      tagFilter,
      "exif",
      valueBudget,
      tagNames,
      readThumbnailIfd,
      valueOffsets
    );
  }
  function readSubIfd(subIfd, tags, dataView, tiffHeaderOffset, byteOrder, includeUnknown, computed, tagFilter, valueBudget, tagNames, valueOffsets) {
    const pointerTag = tags[subIfd.pointerKey];
    if (pointerTag === void 0) {
      return tags;
    }
    if (!isOffsetPastTiffHeader(pointerTag.value)) {
      return tags;
    }
    return objectAssign(
      tags,
      readIfd(
        dataView,
        subIfd.ifdType,
        tiffHeaderOffset,
        tiffHeaderOffset + pointerTag.value,
        byteOrder,
        includeUnknown,
        computed,
        tagFilter,
        "exif",
        valueBudget,
        tagNames,
        void 0,
        valueOffsets
      )
    );
  }
  function isOffsetPastTiffHeader(value) {
    return typeof value === "number" && value >= TIFF_HEADER_LENGTH && value % 1 === 0;
  }
  function getSharedValueBudget(ctx, view) {
    if (ctx.valueBudget === void 0) {
      const budgetView = view || ctx.dataView;
      if (budgetView !== void 0) {
        ctx.valueBudget = getValueBudget(budgetView);
      }
    }
    return ctx.valueBudget;
  }
  const EXIF_EMITTED_KINDS = ["iptc", "xmp", "photoshop", "icc", "makerNote", "thumbnail"];
  function readExifBlock(block, ctx, tagNames) {
    if (block.compression !== void 0) {
      if (!ctx.composed.formats.jxl) {
        return void 0;
      }
      return ctx.decompress(getBrobDataView(ctx.dataView, block), getCompressionMethod(block.compression), void 0, "dataview").then((view) => readExifView(view, getTiffHeaderOffset(view, 0), ctx, { carried: "brob", decompressed: true }, tagNames));
    }
    if (block.tiffHeaderOffset === void 0) {
      return void 0;
    }
    return readExifView(getBlockDataView(block, ctx), block.tiffHeaderOffset, ctx, {
      carried: block.origin || "main",
      decompressed: block.decompressed === true
    }, tagNames);
  }
  function readExifView(view, tiffHeaderOffset, ctx, { carried, decompressed }, tagNames) {
    const isMain = carried === "main";
    const valueBudget = isMain ? getSharedValueBudget(ctx, view) : getSharedValueBudget(ctx);
    if (decompressed) {
      addDecompressedValueAllowance(valueBudget, view.byteLength);
    }
    const read2 = isMain ? readExifTagsSafely : readExifTags;
    const { tags, byteOrder, makerNoteOffset } = read2(view, tiffHeaderOffset, ctx, valueBudget, tagNames);
    const thumbnailIfdTags = tags.Thumbnail;
    delete tags.Thumbnail;
    const parsed = filterTagsForParse("exif", tags, ctx.tagFilter);
    const blocks = getExifEmittedBlocks(ctx.composed.fromExif, parsed, { view, tiffHeaderOffset, byteOrder, makerNoteOffset, thumbnailIfdTags, carried, decompressed });
    if (carried === "brob" && Object.keys(parsed).length === 0) {
      return { tags: void 0, blocks };
    }
    return { tags: parsed, blocks };
  }
  function readExifTagsSafely(dataView, tiffHeaderOffset, ctx, valueBudget, tagNames) {
    try {
      return readExifTags(dataView, tiffHeaderOffset, ctx, valueBudget, tagNames);
    } catch (error) {
      return { tags: {}, byteOrder: ByteOrder.BIG_ENDIAN, makerNoteOffset: void 0 };
    }
  }
  function readExifTags(dataView, tiffHeaderOffset, ctx, valueBudget, tagNames) {
    return Tags.read(
      dataView,
      tiffHeaderOffset,
      ctx.options.includeUnknown,
      ctx.options.computed,
      ctx.tagFilter,
      valueBudget,
      tagNames,
      shouldReadThumbnailIfd(ctx)
    );
  }
  function shouldReadThumbnailIfd(ctx) {
    return ctx.composed.groups.thumbnail === true && ctx.tagFilter.shouldParseGroup("thumbnail");
  }
  function getExifEmittedBlocks(fromExif, parsed, exif2) {
    const blocks = [];
    for (let i = 0; i < EXIF_EMITTED_KINDS.length; i++) {
      const getBlock = fromExif[EXIF_EMITTED_KINDS[i]];
      const block = getBlock && getBlock(parsed, exif2);
      if (block) {
        blocks.push(block);
      }
    }
    return blocks;
  }
  function getExifMergeDescriptor(block) {
    if (block.compression !== void 0) {
      return { slot: "exif", mode: "merge", outerSlot: "brobExif" };
    }
    return { slot: "exif", mode: block.origin !== void 0 ? "merge" : "assign" };
  }
  let tagNames0thAndExifIfds;
  const exif = {
    key: "exif",
    consumes: ["exif"],
    emits: EXIF_EMITTED_KINDS,
    read: (block, ctx) => readExifBlock(block, ctx, getExifTagNames(ctx)),
    merge: getExifMergeDescriptor,
    brand: GROUP_BRAND
  };
  function getExifTagNames(ctx) {
    const tagNames = {};
    tagNames[IFD_TYPE_0TH] = getTagNames0thAndExifIfds();
    tagNames[IFD_TYPE_EXIF] = getTagNames0thAndExifIfds();
    tagNames[IFD_TYPE_GPS] = TagNamesGpsIfd;
    tagNames[IFD_TYPE_INTEROPERABILITY] = TagNamesInteroperabilityIfd;
    if (ctx.composed.groups.thumbnail) {
      tagNames[IFD_TYPE_1ST] = TagNames0thIfd;
    }
    return tagNames;
  }
  function getTagNames0thAndExifIfds() {
    if (tagNames0thAndExifIfds === void 0) {
      tagNames0thAndExifIfds = objectAssign({}, TagNames0thIfd, TagNamesExifIfd);
    }
    return tagNames0thAndExifIfds;
  }
  function getModelVersionDescription(value) {
    return ((value[0] << 8) + value[1]).toString();
  }
  function getFileFormatDescription(value) {
    return ((value[0] << 8) + value[1]).toString();
  }
  function getFileFormatVersionDescription(value) {
    return ((value[0] << 8) + value[1]).toString();
  }
  function getARMIdentifierDescription(value) {
    return ((value[0] << 8) + value[1]).toString();
  }
  function getARMVersionDescription(value) {
    return ((value[0] << 8) + value[1]).toString();
  }
  function getRecordVersionDescription(value) {
    return ((value[0] << 8) + value[1]).toString();
  }
  function getEditorialUpdateDescription(value) {
    if (getStringValueFromArray(value) === "01") {
      return "Additional Language";
    }
    return "Unknown";
  }
  function getSubjectReferenceDescription(value) {
    const parts = getStringValueFromArray(value).split(":");
    return parts[2] + (parts[3] ? "/" + parts[3] : "") + (parts[4] ? "/" + parts[4] : "");
  }
  function getActionAdvisedDescription(value) {
    const string = getStringValueFromArray(value);
    if (string === "01") {
      return "Object Kill";
    } else if (string === "02") {
      return "Object Replace";
    } else if (string === "03") {
      return "Object Append";
    } else if (string === "04") {
      return "Object Reference";
    }
    return "Unknown";
  }
  function getObjectCycleDescription(value) {
    const string = getStringValueFromArray(value);
    if (string === "a") {
      return "morning";
    } else if (string === "p") {
      return "evening";
    } else if (string === "b") {
      return "both";
    }
    return "Unknown";
  }
  function getRasterizedCaptionDescription(value) {
    return value;
  }
  function getImageOrientationDescription(value) {
    const string = getStringValueFromArray(value);
    if (string === "P") {
      return "Portrait";
    } else if (string === "L") {
      return "Landscape";
    } else if (string === "S") {
      return "Square";
    }
    return "Unknown";
  }
  function getAudioTypeDescription(value) {
    const stringValue = getStringValueFromArray(value);
    const character0 = stringValue.charAt(0);
    const character1 = stringValue.charAt(1);
    let description = "";
    if (character0 === "1") {
      description += "Mono";
    } else if (character0 === "2") {
      description += "Stereo";
    }
    if (character1 === "A") {
      description += ", actuality";
    } else if (character1 === "C") {
      description += ", question and answer session";
    } else if (character1 === "M") {
      description += ", music, transmitted by itself";
    } else if (character1 === "Q") {
      description += ", response to a question";
    } else if (character1 === "R") {
      description += ", raw sound";
    } else if (character1 === "S") {
      description += ", scener";
    } else if (character1 === "V") {
      description += ", voicer";
    } else if (character1 === "W") {
      description += ", wrap";
    }
    if (description !== "") {
      return description;
    }
    return stringValue;
  }
  function getAudioSamplingRateDescription(value) {
    return parseInt(getStringValueFromArray(value), 10) + " Hz";
  }
  function getAudioSamplingResolutionDescription(value) {
    const bits = parseInt(getStringValueFromArray(value), 10);
    return bits + (bits === 1 ? " bit" : " bits");
  }
  function getAudioDurationDescription(value) {
    const duration = getStringValueFromArray(value);
    if (duration.length >= 6) {
      return duration.substr(0, 2) + ":" + duration.substr(2, 2) + ":" + duration.substr(4, 2);
    }
    return duration;
  }
  function getRecord2DestinationDescription(value) {
    if (value.length === 2) {
      const intValue = getPreviewNumber(value);
      if (intValue === 0) {
        return "No ObjectData";
      } else if (intValue === 1) {
        return "IPTC-NAA Digital Newsphoto Parameter Record";
      } else if (intValue === 2) {
        return "IPTC7901 Recommended Message Format";
      } else if (intValue === 3) {
        return "Tagged Image File Format (Adobe/Aldus Image data)";
      } else if (intValue === 4) {
        return "Illustrator (Adobe Graphics data)";
      } else if (intValue === 5) {
        return "AppleSingle (Apple Computer Inc)";
      } else if (intValue === 6) {
        return "NAA 89-3 (ANPA 1312)";
      } else if (intValue === 7) {
        return "MacBinary II";
      } else if (intValue === 8) {
        return "IPTC Unstructured Character Oriented File Format (UCOFF)";
      } else if (intValue === 9) {
        return "United Press International ANPA 1312 variant";
      } else if (intValue === 10) {
        return "United Press International Down-Load Message";
      } else if (intValue === 11) {
        return "JPEG File Interchange (JFIF)";
      } else if (intValue === 12) {
        return "Photo-CD Image-Pac (Eastman Kodak)";
      } else if (intValue === 13) {
        return "Microsoft Bit Mapped Graphics File [*.BMP]";
      } else if (intValue === 14) {
        return "Digital Audio File [*.WAV] (Microsoft & Creative Labs)";
      } else if (intValue === 15) {
        return "Audio plus Moving Video [*.AVI] (Microsoft)";
      } else if (intValue === 16) {
        return "PC DOS/Windows Executable Files [*.COM][*.EXE]";
      } else if (intValue === 17) {
        return "Compressed Binary File [*.ZIP] (PKWare Inc)";
      } else if (intValue === 18) {
        return "Audio Interchange File Format AIFF (Apple Computer Inc)";
      } else if (intValue === 19) {
        return "RIFF Wave (Microsoft Corporation)";
      } else if (intValue === 20) {
        return "Freehand (Macromedia/Aldus)";
      } else if (intValue === 21) {
        return 'Hypertext Markup Language "HTML" (The Internet Society)';
      } else if (intValue === 22) {
        return "MPEG 2 Audio Layer 2 (Musicom), ISO/IEC";
      } else if (intValue === 23) {
        return "MPEG 2 Audio Layer 3, ISO/IEC";
      } else if (intValue === 24) {
        return "Portable Document File (*.PDF) Adobe";
      } else if (intValue === 25) {
        return "News Industry Text Format (NITF)";
      } else if (intValue === 26) {
        return "Tape Archive (*.TAR)";
      } else if (intValue === 27) {
        return "Tidningarnas Telegrambyrå NITF version (TTNITF DTD)";
      } else if (intValue === 28) {
        return "Ritzaus Bureau NITF version (RBNITF DTD)";
      } else if (intValue === 29) {
        return "Corel Draw [*.CDR]";
      }
      return `Unknown format ${intValue}`;
    }
    return getStringValueFromArray(value);
  }
  function getObjectDataPreviewFileFormatVersionDescription(value, tags) {
    const formatVersions = {
      0: { 0: "1" },
      1: { 1: "1", 2: "2", 3: "3", 4: "4" },
      2: { 4: "4" },
      3: { 1: "5.0", 2: "6.0" },
      4: { 1: "1.40" },
      5: { 1: "2" },
      6: { 1: "1" },
      11: { 1: "1.02" },
      20: { 1: "3.1", 2: "4.0", 3: "5.0", 4: "5.5" },
      21: { 2: "2.0" }
    };
    const version = getPreviewNumber(value);
    if (tags["ObjectData Preview File Format"]) {
      const format = getPreviewNumber(tags["ObjectData Preview File Format"].value);
      if (Object.prototype.hasOwnProperty.call(formatVersions, format) && Object.prototype.hasOwnProperty.call(formatVersions[format], version)) {
        return formatVersions[format][version];
      }
    }
    const versionNumber = getBinaryNumber(value);
    return versionNumber === null ? getStringValueFromArray(value) : String(versionNumber);
  }
  function getSizeModeDescription(value) {
    return value[0].toString();
  }
  function getMaxSubfileSizeDescription(value) {
    let n = 0;
    for (let i = 0; i < value.length; i++) {
      n = (n << 8) + value[i];
    }
    return n.toString();
  }
  function getObjectDataSizeAnnouncedDescription(value) {
    let n = 0;
    for (let i = 0; i < value.length; i++) {
      n = (n << 8) + value[i];
    }
    return n.toString();
  }
  function getMaximumObjectDataSizeDescription(value) {
    let n = 0;
    for (let i = 0; i < value.length; i++) {
      n = (n << 8) + value[i];
    }
    return n.toString();
  }
  function getCreationDate(value) {
    const date = getStringValueFromArray(value);
    if (date.length >= 8) {
      return date.substr(0, 4) + "-" + date.substr(4, 2) + "-" + date.substr(6, 2);
    }
    return date;
  }
  function getCreationTime(value) {
    const time = getStringValueFromArray(value);
    let parsedTime = time;
    if (time.length >= 6) {
      parsedTime = time.substr(0, 2) + ":" + time.substr(2, 2) + ":" + time.substr(4, 2);
      if (time.length === 11) {
        parsedTime += time.substr(6, 1) + time.substr(7, 2) + ":" + time.substr(9, 2);
      }
    }
    return parsedTime;
  }
  function getEncodingName(value) {
    const string = getStringValueFromArray(value);
    if (string === "\x1B%G") {
      return "UTF-8";
    } else if (string === "\x1B%5") {
      return "Windows-1252";
    } else if (string === "\x1B%/G") {
      return "UTF-8 Level 1";
    } else if (string === "\x1B%/H") {
      return "UTF-8 Level 2";
    } else if (string === "\x1B%/I") {
      return "UTF-8 Level 3";
    } else if (string === "\x1B/A") {
      return "ISO-8859-1";
    } else if (string === "\x1B/B") {
      return "ISO-8859-2";
    } else if (string === "\x1B/C") {
      return "ISO-8859-3";
    } else if (string === "\x1B/D") {
      return "ISO-8859-4";
    } else if (string === "\x1B/@") {
      return "ISO-8859-5";
    } else if (string === "\x1B/G") {
      return "ISO-8859-6";
    } else if (string === "\x1B/F") {
      return "ISO-8859-7";
    } else if (string === "\x1B/H") {
      return "ISO-8859-8";
    }
    return "Unknown";
  }
  function getPreviewNumber(value) {
    const number = getBinaryNumber(value);
    return number === null ? parseInt(getStringValueFromArray(value), 10) : number;
  }
  function getBinaryNumber(value) {
    if (value.length !== 2 || isAsciiDigit(value[0]) && isAsciiDigit(value[1])) {
      return null;
    }
    return (value[0] << 8) + value[1];
  }
  function isAsciiDigit(octet) {
    return octet >= 48 && octet <= 57;
  }
  var IptcTagNames = {
    "iptc": {
      256: {
        "name": "Model Version",
        "description": getModelVersionDescription
      },
      261: {
        "name": "Destination",
        "repeatable": true
      },
      276: {
        "name": "File Format",
        "description": getFileFormatDescription
      },
      278: {
        "name": "File Format Version",
        "description": getFileFormatVersionDescription
      },
      286: "Service Identifier",
      296: "Envelope Number",
      306: "Product ID",
      316: "Envelope Priority",
      326: {
        "name": "Date Sent",
        "description": getCreationDate
      },
      336: {
        "name": "Time Sent",
        "description": getCreationTime
      },
      346: {
        "name": "Coded Character Set",
        "description": getEncodingName
      },
      356: "UNO",
      376: {
        "name": "ARM Identifier",
        "description": getARMIdentifierDescription
      },
      378: {
        "name": "ARM Version",
        "description": getARMVersionDescription
      },
      512: {
        "name": "Record Version",
        "description": getRecordVersionDescription
      },
      515: "Object Type Reference",
      516: "Object Attribute Reference",
      517: "Object Name",
      519: "Edit Status",
      520: {
        "name": "Editorial Update",
        "description": getEditorialUpdateDescription
      },
      522: "Urgency",
      524: {
        "name": "Subject Reference",
        "repeatable": true,
        "description": getSubjectReferenceDescription
      },
      527: "Category",
      532: {
        "name": "Supplemental Category",
        "repeatable": true
      },
      534: "Fixture Identifier",
      537: {
        "name": "Keywords",
        "repeatable": true
      },
      538: {
        "name": "Content Location Code",
        "repeatable": true
      },
      539: {
        "name": "Content Location Name",
        "repeatable": true
      },
      542: "Release Date",
      547: "Release Time",
      549: "Expiration Date",
      550: "Expiration Time",
      552: "Special Instructions",
      554: {
        "name": "Action Advised",
        "description": getActionAdvisedDescription
      },
      557: {
        "name": "Reference Service",
        "repeatable": true
      },
      559: {
        "name": "Reference Date",
        "repeatable": true
      },
      562: {
        "name": "Reference Number",
        "repeatable": true
      },
      567: {
        "name": "Date Created",
        "description": getCreationDate
      },
      572: {
        "name": "Time Created",
        "description": getCreationTime
      },
      574: {
        "name": "Digital Creation Date",
        "description": getCreationDate
      },
      575: {
        "name": "Digital Creation Time",
        "description": getCreationTime
      },
      577: "Originating Program",
      582: "Program Version",
      587: {
        "name": "Object Cycle",
        "description": getObjectCycleDescription
      },
      592: {
        "name": "By-line",
        "repeatable": true
      },
      597: {
        "name": "By-line Title",
        "repeatable": true
      },
      602: "City",
      604: "Sub-location",
      607: "Province/State",
      612: "Country/Primary Location Code",
      613: "Country/Primary Location Name",
      615: "Original Transmission Reference",
      617: "Headline",
      622: "Credit",
      627: "Source",
      628: "Copyright Notice",
      630: {
        "name": "Contact",
        "repeatable": true
      },
      632: "Caption/Abstract",
      634: {
        "name": "Writer/Editor",
        "repeatable": true
      },
      637: {
        "name": "Rasterized Caption",
        "description": getRasterizedCaptionDescription
      },
      642: "Image Type",
      643: {
        "name": "Image Orientation",
        "description": getImageOrientationDescription
      },
      647: "Language Identifier",
      662: {
        "name": "Audio Type",
        "description": getAudioTypeDescription
      },
      663: {
        "name": "Audio Sampling Rate",
        "description": getAudioSamplingRateDescription
      },
      664: {
        "name": "Audio Sampling Resolution",
        "description": getAudioSamplingResolutionDescription
      },
      665: {
        "name": "Audio Duration",
        "description": getAudioDurationDescription
      },
      666: "Audio Outcue",
      698: "Short Document ID",
      699: "Unique Document ID",
      700: "Owner ID",
      712: {
        "name": (value) => {
          if (value.length === 2) {
            return "ObjectData Preview File Format";
          }
          return "Record 2 destination";
        },
        "description": getRecord2DestinationDescription
      },
      713: {
        "name": "ObjectData Preview File Format Version",
        "description": getObjectDataPreviewFileFormatVersionDescription
      },
      714: "ObjectData Preview Data",
      1802: {
        "name": "Size Mode",
        "description": getSizeModeDescription
      },
      1812: {
        "name": "Max Subfile Size",
        "description": getMaxSubfileSizeDescription
      },
      1882: {
        "name": "ObjectData Size Announced",
        "description": getObjectDataSizeAnnouncedDescription
      },
      1887: {
        "name": "Maximum ObjectData Size",
        "description": getMaximumObjectDataSizeDescription
      }
    }
  };
  const BYTES_8BIM = 943868237;
  const BYTES_8BIM_SIZE = 4;
  const RESOURCE_ID_SIZE = 2;
  const RESOURCE_NAME_SIZE_SIZE = 1;
  const RESOURCE_NAME_MIN_SIZE = 2;
  const RESOURCE_SIZE_SIZE = 4;
  const RESOURCE_BLOCK_MIN_HEADER_SIZE$1 = BYTES_8BIM_SIZE + RESOURCE_ID_SIZE + RESOURCE_NAME_MIN_SIZE + RESOURCE_SIZE_SIZE;
  const NAA_RESOURCE_BLOCK_TYPE = 1028;
  const CODED_CHARACTER_SET = 346;
  var IptcTags = {
    read: read$6
  };
  function read$6(dataView, dataOffset, includeUnknown, tagFilter, valueBudget) {
    return readIptcTags(dataView, dataOffset, IptcTagNames["iptc"], includeUnknown, tagFilter, valueBudget);
  }
  function readIptcTags(dataView, dataOffset, tagNames, includeUnknown, tagFilter = NOOP_TAG_FILTER, valueBudget) {
    try {
      if (Array.isArray(dataView)) {
        const arrayDataView = new DataView(Uint8Array.from(dataView).buffer);
        return parseTags$1(
          arrayDataView,
          { size: dataView.length },
          0,
          tagNames,
          includeUnknown,
          tagFilter,
          valueBudget || getValueBudget(arrayDataView)
        );
      }
      const { naaBlock, dataOffset: newDataOffset } = getNaaResourceBlock(dataView, dataOffset);
      return parseTags$1(dataView, naaBlock, newDataOffset, tagNames, includeUnknown, tagFilter, valueBudget || getValueBudget(dataView));
    } catch (error) {
      return {};
    }
  }
  function getNaaResourceBlock(dataView, dataOffset) {
    while (dataOffset + RESOURCE_BLOCK_MIN_HEADER_SIZE$1 <= dataView.byteLength) {
      const resourceBlock = getResourceBlock(dataView, dataOffset);
      if (isNaaResourceBlock(resourceBlock)) {
        return { naaBlock: resourceBlock, dataOffset: dataOffset + resourceBlock.headerSize };
      }
      dataOffset += resourceBlock.headerSize + resourceBlock.size + getBlockPadding(resourceBlock);
    }
    throw new Error("No IPTC NAA resource block.");
  }
  function getResourceBlock(dataView, dataOffset) {
    if (dataView.getUint32(dataOffset, false) !== BYTES_8BIM) {
      throw new Error("Not an IPTC resource block.");
    }
    const resourceNameSize = dataView.getUint8(dataOffset + BYTES_8BIM_SIZE + RESOURCE_ID_SIZE);
    const resourceNameTotalSize = (resourceNameSize % 2 === 0 ? resourceNameSize + 1 : resourceNameSize) + RESOURCE_NAME_SIZE_SIZE;
    return {
      headerSize: BYTES_8BIM_SIZE + RESOURCE_ID_SIZE + resourceNameTotalSize + RESOURCE_SIZE_SIZE,
      type: dataView.getUint16(dataOffset + BYTES_8BIM_SIZE),
      size: dataView.getUint32(dataOffset + BYTES_8BIM_SIZE + RESOURCE_ID_SIZE + resourceNameTotalSize)
    };
  }
  function isNaaResourceBlock(resourceBlock) {
    return resourceBlock.type === NAA_RESOURCE_BLOCK_TYPE;
  }
  function getBlockPadding(resourceBlock) {
    if (resourceBlock.size % 2 !== 0) {
      return 1;
    }
    return 0;
  }
  function parseTags$1(dataView, naaBlock, dataOffset, tagNames, includeUnknown, tagFilter, valueBudget) {
    const tags = {};
    let encoding = void 0;
    const endOfBlockOffset = dataOffset + naaBlock["size"];
    while (dataOffset < endOfBlockOffset && dataOffset < dataView.byteLength) {
      const { tag, tagSize, encoding: datasetEncoding } = readTag(
        dataView,
        dataOffset,
        tagNames,
        tags,
        encoding,
        includeUnknown,
        tagFilter,
        valueBudget
      );
      if (tag === null) {
        break;
      }
      if (datasetEncoding !== void 0) {
        encoding = datasetEncoding;
      }
      if (tag) {
        if (tags[tag.name] === void 0 || tag["repeatable"] === void 0) {
          tags[tag.name] = {
            id: tag.id,
            value: tag.value,
            description: tag.description
          };
        } else {
          if (!(tags[tag.name] instanceof Array)) {
            tags[tag.name] = [{
              id: tags[tag.name].id,
              value: tags[tag.name].value,
              description: tags[tag.name].description
            }];
          }
          tags[tag.name].push({
            id: tag.id,
            value: tag.value,
            description: tag.description
          });
        }
      }
      dataOffset += IPTC_DATASET_HEADER_SIZE + tagSize;
    }
    return tags;
  }
  function readTag(dataView, dataOffset, tagNames, tags = {}, encoding = void 0, includeUnknown = false, tagFilter = NOOP_TAG_FILTER, valueBudget) {
    const TAG_CODE_OFFSET = 1;
    const TAG_SIZE_OFFSET = 3;
    if (leadByteIsMissing(dataView, dataOffset) || headerIsTruncated(dataView, dataOffset)) {
      return { tag: null, tagSize: 0 };
    }
    const tagCode = dataView.getUint16(dataOffset + TAG_CODE_OFFSET);
    const tagSize = dataView.getUint16(dataOffset + TAG_SIZE_OFFSET);
    if (valueIsTruncated(dataView, dataOffset, tagSize) || !takeDatasetUnits(valueBudget, tagSize)) {
      return { tag: null, tagSize: 0 };
    }
    const datasetEncoding = getDatasetEncoding(dataView, dataOffset, tagCode, tagSize);
    const tagEntry = tagNames[tagCode];
    if (!includeUnknown && !tagEntry) {
      return { tag: void 0, tagSize, encoding: datasetEncoding };
    }
    if (!tagFilter.shouldParseTag(
      "iptc",
      getIptcTagNameForFiltering(tagEntry, tagCode, includeUnknown),
      tagCode
    )) {
      return { tag: void 0, tagSize, encoding: datasetEncoding };
    }
    const tagValue = getTagValue$1(dataView, dataOffset + IPTC_DATASET_HEADER_SIZE, tagSize);
    const tag = {
      id: tagCode,
      name: getTagName$1(tagEntry, tagCode, tagValue),
      value: tagValue,
      description: getTagDescription(tagEntry, tagValue, tags, encoding)
    };
    if (tagIsRepeatable(tagEntry)) {
      tag["repeatable"] = true;
    }
    return { tag, tagSize, encoding: datasetEncoding };
  }
  function takeDatasetUnits(valueBudget, tagSize) {
    const units = Math.ceil((IPTC_DATASET_HEADER_SIZE + tagSize) / BYTES_PER_IPTC_DATASET);
    if (valueBudget.iptcDatasetsRemaining >= units) {
      valueBudget.iptcDatasetsRemaining -= units;
      return true;
    }
    return false;
  }
  function getDatasetEncoding(dataView, dataOffset, tagCode, tagSize) {
    if (tagCode === CODED_CHARACTER_SET) {
      return getEncodingName(getTagValue$1(dataView, dataOffset + IPTC_DATASET_HEADER_SIZE, tagSize));
    }
    return void 0;
  }
  function getIptcTagNameForFiltering(tag, tagCode, includeUnknown) {
    if (!tag) {
      if (includeUnknown) {
        return `undefined-${tagCode}`;
      }
      return void 0;
    }
    if (typeof tag === "string") {
      return tag;
    }
    if (tag && typeof tag.name === "string") {
      return tag.name;
    }
    return void 0;
  }
  function leadByteIsMissing(dataView, dataOffset) {
    const TAG_LEAD_BYTE = 28;
    return dataView.getUint8(dataOffset) !== TAG_LEAD_BYTE;
  }
  function headerIsTruncated(dataView, dataOffset) {
    return dataOffset + IPTC_DATASET_HEADER_SIZE > dataView.byteLength;
  }
  function valueIsTruncated(dataView, dataOffset, tagSize) {
    return dataOffset + IPTC_DATASET_HEADER_SIZE + tagSize > dataView.byteLength;
  }
  function getTagValue$1(dataView, offset, size) {
    const value = [];
    for (let valueIndex = 0; valueIndex < size; valueIndex++) {
      value.push(dataView.getUint8(offset + valueIndex));
    }
    return value;
  }
  function getTagName$1(tag, tagCode, tagValue) {
    if (!tag) {
      return `undefined-${tagCode}`;
    }
    if (tagIsName(tag)) {
      return tag;
    }
    if (hasDynamicName(tag)) {
      return tag["name"](tagValue);
    }
    return tag["name"];
  }
  function tagIsName(tag) {
    return typeof tag === "string";
  }
  function hasDynamicName(tag) {
    return typeof tag["name"] === "function";
  }
  function getTagDescription(tag, tagValue, tags, encoding) {
    if (hasDescriptionProperty(tag)) {
      try {
        return tag["description"](tagValue, tags);
      } catch (error) {
      }
    }
    return TagDecoder.decode(encoding, tagValue);
  }
  function hasDescriptionProperty(tag) {
    return tag && tag["description"] !== void 0;
  }
  function tagIsRepeatable(tag) {
    return tag && tag["repeatable"];
  }
  const iptc = /* @__PURE__ */ createIptcGroup(readWithFullDictionary);
  function createIptcGroup(readTags2) {
    return {
      key: "iptc",
      consumes: ["iptc"],
      emits: [],
      read: (block, ctx) => readIptcBlock(block, ctx, readTags2),
      merge: getIptcMergeDescriptor,
      suppressions: [{ kind: "iptc", isSuppressed: isMainIptcSuppressed }],
      fromExif: getIptcBlockFromExif,
      brand: GROUP_BRAND
    };
  }
  function readWithFullDictionary(view, dataOffset, includeUnknown, tagFilter, valueBudget) {
    return IptcTags.read(view, dataOffset, includeUnknown, tagFilter, valueBudget);
  }
  function readIptcBlock(block, ctx, readTags2) {
    const view = getBlockDataView(block, ctx);
    const valueBudget = getSharedValueBudget(ctx);
    if (block.origin === "rawProfile" && block.decompressed) {
      addDecompressedIptcAllowance(valueBudget, view.byteLength);
    }
    return parsedTags("iptc", readTags2(view, block.dataOffset, ctx.options.includeUnknown, ctx.tagFilter, valueBudget), ctx);
  }
  function getIptcMergeDescriptor(block) {
    return getEmbeddableMergeDescriptor(block, "iptc", "carriedIptc");
  }
  function isMainIptcSuppressed(block, finderBlocks) {
    return block.carried === "main" && finderBlocks.some((finderBlock) => finderBlock.kind === "iptc" && !isPngTextChunkBlock(finderBlock));
  }
  function getIptcBlockFromExif(parsed, exif2) {
    return parsed["IPTC-NAA"] && { kind: "iptc", dataView: parsed["IPTC-NAA"].value, dataOffset: 0, carried: exif2.carried };
  }
  var XmpTagNames = {
    "tiff:Orientation"(value) {
      if (value === "1") {
        return "Horizontal (normal)";
      }
      if (value === "2") {
        return "Mirror horizontal";
      }
      if (value === "3") {
        return "Rotate 180";
      }
      if (value === "4") {
        return "Mirror vertical";
      }
      if (value === "5") {
        return "Mirror horizontal and rotate 270 CW";
      }
      if (value === "6") {
        return "Rotate 90 CW";
      }
      if (value === "7") {
        return "Mirror horizontal and rotate 90 CW";
      }
      if (value === "8") {
        return "Rotate 270 CW";
      }
      return value;
    },
    "tiff:ResolutionUnit": (value) => getResolutionUnitDescription(parseInt(value, 10)),
    "tiff:XResolution": (value) => fraction(getXResolutionDescription, value),
    "tiff:YResolution": (value) => fraction(getYResolutionDescription, value),
    "exif:ApertureValue": (value) => fraction(getApertureValueDescription, value),
    "exif:GPSLatitude": calculateGPSValue,
    "exif:GPSLongitude": calculateGPSValue,
    "exif:GPSDestLatitude": calculateGPSValue,
    "exif:GPSDestLongitude": calculateGPSValue,
    "exif:FNumber": (value) => fraction(getFNumberDescription, value),
    "exif:FocalLength": (value) => fraction(getFocalLengthDescription, value),
    "exif:FocalPlaneResolutionUnit": (value) => getFocalPlaneResolutionUnitDescription(parseInt(value, 10)),
    "exif:ColorSpace": (value) => getColorSpaceDescription(parseNumber(value)),
    "exif:ComponentsConfiguration"(value, description) {
      if (/^\d, \d, \d, \d$/.test(description)) {
        const numbers = description.split(", ").map((number) => parseInt(number, 10));
        return getComponentsConfigurationDescription(numbers);
      }
      return description;
    },
    "exif:Contrast": (value) => getContrastDescription(parseInt(value, 10)),
    "exif:CustomRendered": (value) => getCustomRenderedDescription(parseInt(value, 10)),
    "exif:ExposureMode": (value) => getExposureModeDescription(parseInt(value, 10)),
    "exif:ExposureProgram": (value) => getExposureProgramDescription(parseInt(value, 10)),
    "exif:ExposureTime"(value) {
      if (isFraction(value)) {
        return getExposureTimeDescription(value.split("/").map((number) => parseInt(number, 10)));
      }
      return value;
    },
    "exif:MeteringMode": (value) => getMeteringModeDescription(parseInt(value, 10)),
    "exif:Saturation": (value) => getSaturationDescription(parseInt(value, 10)),
    "exif:SceneCaptureType": (value) => getSceneCaptureTypeDescription(parseInt(value, 10)),
    "exif:Sharpness": (value) => getSharpnessDescription(parseInt(value, 10)),
    "exif:ShutterSpeedValue": (value) => fraction(getShutterSpeedValueDescription, value),
    "exif:WhiteBalance": (value) => getWhiteBalanceDescription(parseInt(value, 10))
  };
  function fraction(func, value) {
    if (isFraction(value)) {
      return func(value.split("/"));
    }
    return value;
  }
  function parseNumber(value) {
    if (value.substring(0, 2) === "0x") {
      return parseInt(value.substring(2), 16);
    }
    return parseInt(value, 10);
  }
  function isFraction(value) {
    return /^-?\d+\/-?\d+$/.test(value);
  }
  function calculateGPSValue(value) {
    const match = /^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?([NSEW])$/i.exec(value.trim());
    if (match) {
      const degrees = parseFloat(match[1]);
      const minutes = parseFloat(match[2]);
      const seconds = match[3] === void 0 ? 0 : parseFloat(match[3]);
      const decimal = degrees + minutes / 60 + seconds / 3600;
      if (Number.isFinite(decimal)) {
        return "" + decimal + match[4].toUpperCase();
      }
    }
    return value;
  }
  const CHROME_MESSAGE_START = "Namespace prefix ";
  const CHROME_MESSAGE_END = " is not defined";
  function isMissingNamespaceError(error) {
    const message = String(error.message);
    const missingNamespaceStrings = [
      // @xmldom/xmldom
      "prefix is non-null and namespace is null",
      // Firefox
      "prefix not bound to a namespace",
      // en
      "prefix inte bundet till en namnrymd"
      // sv
    ];
    for (let i = 0; i < missingNamespaceStrings.length; i++) {
      if (message.indexOf(missingNamespaceStrings[i]) !== -1) {
        return true;
      }
    }
    return isChromeMissingNamespaceMessage(message);
  }
  function isChromeMissingNamespaceMessage(message) {
    const lines = message.split(/[\n\r\u2028\u2029]/);
    for (let i = 0; i < lines.length; i++) {
      const prefixIndex = lines[i].indexOf(CHROME_MESSAGE_START);
      if (prefixIndex !== -1 && lines[i].lastIndexOf(CHROME_MESSAGE_END) > prefixIndex + CHROME_MESSAGE_START.length) {
        return true;
      }
    }
    return false;
  }
  function addMissingNamespaces(xmlString) {
    const rootTagStartIndex = findRootTagStartIndex(xmlString);
    if (rootTagStartIndex === -1) {
      return xmlString;
    }
    const { insertionIndex, attributeValueSpans } = scanStartTag(xmlString, rootTagStartIndex + 1);
    if (insertionIndex === -1) {
      return xmlString;
    }
    const declaredPrefixLookup = getDeclaredNamespacePrefixLookup(xmlString, rootTagStartIndex, insertionIndex, attributeValueSpans);
    const usedPrefixes = getUsedNamespacePrefixes(xmlString);
    const missingPrefixes = usedPrefixes.filter((prefix) => declaredPrefixLookup[prefix] === void 0);
    if (missingPrefixes.length === 0) {
      return xmlString;
    }
    const namespaceDeclarations = createNamespaceDeclarations(missingPrefixes);
    return xmlString.slice(0, insertionIndex) + namespaceDeclarations + xmlString.slice(insertionIndex);
  }
  function findRootTagStartIndex(xmlString) {
    let index = 0;
    while (index < xmlString.length) {
      index = xmlString.indexOf("<", index);
      if (index === -1) {
        return -1;
      }
      if (/[A-Za-z_]/.test(xmlString.charAt(index + 1))) {
        return index;
      }
      if (hasSubstringAt(xmlString, "<!--", index)) {
        index = skipPast(xmlString, index + "<!--".length, "-->");
      } else if (hasSubstringAt(xmlString, "<![CDATA[", index)) {
        index = skipPast(xmlString, index + "<![CDATA[".length, "]]>");
      } else if (xmlString.charAt(index + 1) === "?") {
        index = skipPast(xmlString, index + "<?".length, "?>");
      } else {
        index++;
      }
    }
    return -1;
  }
  function scanStartTag(xmlString, fromIndex) {
    const attributeValueSpans = [];
    let quoteCharacter;
    let valueStartIndex;
    for (let i = fromIndex; i < xmlString.length; i++) {
      const character = xmlString.charAt(i);
      if (quoteCharacter !== void 0) {
        if (character === quoteCharacter) {
          attributeValueSpans.push({ start: valueStartIndex, end: i });
          quoteCharacter = void 0;
        }
      } else if (character === '"' || character === "'") {
        quoteCharacter = character;
        valueStartIndex = i + 1;
      } else if (character === ">") {
        if (xmlString.charAt(i - 1) === "/") {
          return { insertionIndex: i - 1, attributeValueSpans };
        }
        return { insertionIndex: i, attributeValueSpans };
      }
    }
    return { insertionIndex: -1, attributeValueSpans };
  }
  function hasSubstringAt(xmlString, substring, index) {
    return xmlString.slice(index, index + substring.length) === substring;
  }
  function skipPast(xmlString, fromIndex, endMarker) {
    const endIndex = xmlString.indexOf(endMarker, fromIndex);
    if (endIndex === -1) {
      return xmlString.length;
    }
    return endIndex + endMarker.length;
  }
  function getDeclaredNamespacePrefixLookup(xmlContent, rootTagStartIndex, insertionIndex, attributeValueSpans) {
    const prefixes = /* @__PURE__ */ Object.create(null);
    const namespaceDeclarationRegex = /xmlns:([A-Za-z_][A-Za-z0-9._-]*)\s*=\s*["']([^"']*)["']/g;
    let match;
    let spanIndex = 0;
    while ((match = namespaceDeclarationRegex.exec(xmlContent)) !== null) {
      while (spanIndex < attributeValueSpans.length && attributeValueSpans[spanIndex].end <= match.index) {
        spanIndex++;
      }
      if (spanIndex < attributeValueSpans.length && attributeValueSpans[spanIndex].start <= match.index) {
        namespaceDeclarationRegex.lastIndex = attributeValueSpans[spanIndex].end;
        continue;
      }
      if (match[2] !== "" || isInRootStartTag(match.index, rootTagStartIndex, insertionIndex)) {
        prefixes[match[1]] = true;
      }
    }
    return prefixes;
  }
  function isInRootStartTag(index, rootTagStartIndex, insertionIndex) {
    return index > rootTagStartIndex && index < insertionIndex;
  }
  function getUsedNamespacePrefixes(xmlContent) {
    const prefixes = [];
    const seenPrefixes = /* @__PURE__ */ Object.create(null);
    const prefixUsageRegex = /(?:^|[^A-Za-z0-9._-])([A-Za-z_][A-Za-z0-9._-]*):[A-Za-z_][A-Za-z0-9._-]*/g;
    let match;
    while ((match = prefixUsageRegex.exec(xmlContent)) !== null) {
      const prefix = match[1];
      if (prefix === "xmlns" || prefix === "xml") {
        continue;
      }
      if (seenPrefixes[prefix] === void 0) {
        seenPrefixes[prefix] = true;
        prefixes.push(prefix);
      }
    }
    return prefixes;
  }
  const KNOWN_NAMESPACE_URIS = {
    xmp: "http://ns.adobe.com/xap/1.0/",
    tiff: "http://ns.adobe.com/tiff/1.0/",
    exif: "http://ns.adobe.com/exif/1.0/",
    dc: "http://purl.org/dc/elements/1.1/",
    xmpMM: "http://ns.adobe.com/xap/1.0/mm/",
    stEvt: "http://ns.adobe.com/xap/1.0/sType/ResourceEvent#",
    stRef: "http://ns.adobe.com/xap/1.0/sType/ResourceRef#",
    photoshop: "http://ns.adobe.com/photoshop/1.0/"
  };
  function createNamespaceDeclarations(prefixes) {
    const declarations = [];
    for (let i = 0; i < prefixes.length; i++) {
      const prefix = prefixes[i];
      declarations.push(" xmlns:" + prefix + '="' + getNamespaceUri(prefix) + '"');
    }
    return declarations.join("");
  }
  function getNamespaceUri(prefix) {
    if (Object.prototype.hasOwnProperty.call(KNOWN_NAMESPACE_URIS, prefix)) {
      return KNOWN_NAMESPACE_URIS[prefix];
    }
    return "http://fallback.namespace/" + prefix;
  }
  const WHITESPACE_CHARACTERS = " 	\r\n";
  const NAME_END_CHARACTERS = ` 	\r
/><="'`;
  function exceedsMarkupBounds(xmlString, maxDepth, maxNodes = Infinity) {
    let depth = 0;
    let nodeCount = 0;
    let index = xmlString.indexOf("<");
    while (index !== -1) {
      if (hasSubstringAt(xmlString, "<!--", index)) {
        nodeCount++;
        index = skipPast(xmlString, index + 4, "-->");
      } else if (hasSubstringAt(xmlString, "<![CDATA[", index)) {
        nodeCount++;
        index = skipPast(xmlString, index + 9, "]]>");
      } else if (hasSubstringAt(xmlString, "<?", index)) {
        const endIndex = skipPast(xmlString, index + 2, "?>");
        if (xmlString.slice(index + 2, endIndex).indexOf("<!") !== -1) {
          return true;
        }
        nodeCount++;
        index = endIndex;
      } else if (hasSubstringAt(xmlString, "<!", index)) {
        return true;
      } else if (hasSubstringAt(xmlString, "</", index)) {
        depth = Math.max(depth - 1, 0);
        index = skipPast(xmlString, index + 2, ">");
      } else {
        if (depth + 1 > maxDepth) {
          return true;
        }
        const nextTagIndex = xmlString.indexOf("<", index + 1);
        const limit = nextTagIndex === -1 ? xmlString.length : nextTagIndex;
        if (!isSelfClosingTag(xmlString, index + 1, limit)) {
          depth++;
        }
        nodeCount += 1 + countAttributes(xmlString, index + 1, limit);
        index++;
      }
      if (nodeCount > maxNodes) {
        return true;
      }
      index = xmlString.indexOf("<", index);
    }
    return false;
  }
  function isSelfClosingTag(xmlString, nameIndex, limit) {
    let index = skipName(xmlString, nameIndex, limit);
    if (index === nameIndex) {
      return false;
    }
    for (; ; ) {
      const attributeIndex = skipWhitespace(xmlString, index, limit);
      if (hasSubstringAt(xmlString, "/>", attributeIndex)) {
        return true;
      }
      if (attributeIndex === index) {
        return false;
      }
      index = skipAttribute(xmlString, attributeIndex, limit);
      if (index === -1) {
        return false;
      }
    }
  }
  function skipName(xmlString, fromIndex, limit) {
    let index = fromIndex;
    while (index < limit && NAME_END_CHARACTERS.indexOf(xmlString.charAt(index)) === -1) {
      index++;
    }
    return index;
  }
  function skipWhitespace(xmlString, fromIndex, limit) {
    let index = fromIndex;
    while (index < limit && WHITESPACE_CHARACTERS.indexOf(xmlString.charAt(index)) !== -1) {
      index++;
    }
    return index;
  }
  function skipAttribute(xmlString, nameIndex, limit) {
    const nameEndIndex = skipName(xmlString, nameIndex, limit);
    if (nameEndIndex === nameIndex) {
      return -1;
    }
    const equalsIndex = skipWhitespace(xmlString, nameEndIndex, limit);
    if (xmlString.charAt(equalsIndex) !== "=") {
      return -1;
    }
    const quoteIndex = skipWhitespace(xmlString, equalsIndex + 1, limit);
    const quote = xmlString.charAt(quoteIndex);
    if (quote !== '"' && quote !== "'") {
      return -1;
    }
    for (let index = quoteIndex + 1; index < limit; index++) {
      if (xmlString.charAt(index) === quote) {
        return index + 1;
      }
    }
    return -1;
  }
  const TAG = 0;
  const ATTRIBUTE_NAME = 1;
  const SPACE_AFTER_ATTRIBUTE_NAME = 2;
  const EQUALS = 3;
  const UNQUOTED_VALUE = 4;
  const ATTRIBUTE_END = 5;
  const TAG_SPACE = 6;
  const TAG_CLOSE = 7;
  function countAttributes(xmlString, nameIndex, limit) {
    let state = TAG;
    let count = 0;
    for (let index = nameIndex; index < limit; index++) {
      const character = xmlString.charAt(index);
      if (character === "=") {
        if (state !== ATTRIBUTE_NAME && state !== SPACE_AFTER_ATTRIBUTE_NAME) {
          return count;
        }
        state = EQUALS;
      } else if (character === '"' || character === "'") {
        if (state === EQUALS || state === ATTRIBUTE_NAME) {
          const quoteIndex = xmlString.indexOf(character, index + 1);
          if (quoteIndex === -1 || quoteIndex >= limit) {
            return count;
          }
          index = quoteIndex;
        } else if (state !== UNQUOTED_VALUE) {
          return count;
        }
        count++;
        state = ATTRIBUTE_END;
      } else if (character === "/") {
        if (state === EQUALS) {
          return count;
        }
        if (state === TAG || state === ATTRIBUTE_END || state === TAG_SPACE) {
          state = TAG_CLOSE;
        }
      } else if (character === ">") {
        return isAttributePending(state) ? count + 1 : count;
      } else if (isXmldomWhitespace(character)) {
        if (state === UNQUOTED_VALUE) {
          count++;
        }
        if (state === TAG || state === UNQUOTED_VALUE || state === ATTRIBUTE_END) {
          state = TAG_SPACE;
        } else if (state === ATTRIBUTE_NAME) {
          state = SPACE_AFTER_ATTRIBUTE_NAME;
        }
      } else {
        if (state === TAG_CLOSE) {
          return count;
        }
        if (state === SPACE_AFTER_ATTRIBUTE_NAME) {
          count++;
        }
        if (state === SPACE_AFTER_ATTRIBUTE_NAME || state === ATTRIBUTE_END || state === TAG_SPACE) {
          state = ATTRIBUTE_NAME;
        } else if (state === EQUALS) {
          state = UNQUOTED_VALUE;
        }
      }
    }
    return isAttributePending(state) ? count + 1 : count;
  }
  function isAttributePending(state) {
    return state === ATTRIBUTE_NAME || state === SPACE_AFTER_ATTRIBUTE_NAME || state === UNQUOTED_VALUE;
  }
  function isXmldomWhitespace(character) {
    return character <= " " || character === "" || character === "" || character === "\u2028" || character === "\u2029";
  }
  var XmpTags = {
    read: read$5
  };
  const ELEMENT_NODE = 1;
  const TEXT_NODE = 3;
  const CDATA_SECTION_NODE = 4;
  const PROCESSING_INSTRUCTION_NODE = 7;
  const COMMENT_NODE = 8;
  const PACKET_TRAILER_START = '<?xpacket end="';
  const PACKET_TRAILER_END = '"?>';
  const MAX_NESTING_DEPTH = 16;
  const MAX_ELEMENT_DEPTH = 256;
  const MAX_MARKUP_NODES = 25e4;
  let nestingDepth = 0;
  class ParseError extends Error {
    constructor(message) {
      super(message);
      this.name = "ParseError";
    }
  }
  function read$5(dataView, chunks, domParser, getDomParser) {
    const tags = {};
    if (typeof dataView === "string") {
      readTags(tags, dataView, domParser, getDomParser);
      return tags;
    }
    const [standardXmp, extendedXmp] = extractCompleteChunks(dataView, chunks);
    const hasStandardTags = readTags(tags, standardXmp, domParser, getDomParser);
    if (extendedXmp) {
      const hasExtendedTags = readTags(tags, extendedXmp, domParser, getDomParser);
      if (!hasStandardTags && !hasExtendedTags) {
        delete tags._raw;
        readTags(tags, combineChunks(dataView, chunks), domParser, getDomParser);
      }
    }
    return tags;
  }
  function extractCompleteChunks(dataView, chunks) {
    if (chunks.length === 0) {
      return [];
    }
    const completeChunks = [combineChunks(dataView, chunks.slice(0, 1))];
    if (chunks.length > 1) {
      completeChunks.push(combineChunks(dataView, chunks.slice(1)));
    }
    return completeChunks;
  }
  function combineChunks(dataView, chunks) {
    const slices = chunks.map((chunk) => getBoundedChunkBytes(dataView, chunk));
    const totalLength = slices.reduce((size, slice) => size + slice.length, 0);
    const combinedChunks = new Uint8Array(totalLength);
    let offset = 0;
    for (let i = 0; i < slices.length; i++) {
      combinedChunks.set(slices[i], offset);
      offset += slices[i].length;
    }
    return new DataView(combinedChunks.buffer);
  }
  function getBoundedChunkBytes(dataView, chunk) {
    const bufferLength = dataView.byteLength;
    const byteOffset = dataView.byteOffset;
    const start = Math.min(Math.max(chunk.dataOffset, 0), bufferLength);
    const end = Math.min(start + Math.max(chunk.length, 0), bufferLength);
    return new Uint8Array(dataView.buffer, byteOffset + start, end - start);
  }
  function readTags(tags, chunkDataView, domParser, getDomParser) {
    try {
      const { doc, raw, decodeValue } = getDocument(chunkDataView, domParser, getDomParser);
      tags._raw = (tags._raw || "") + raw;
      const rdf = getRDF(doc);
      const xmpTags = {};
      parseXMPObject(convertToObject(rdf, true, decodeValue), xmpTags, /* @__PURE__ */ Object.create(null));
      delete xmpTags._raw;
      const names = Object.keys(xmpTags);
      for (let i = 0; i < names.length; i++) {
        setProperty(tags, names[i], xmpTags[names[i]]);
      }
      return true;
    } catch (error) {
      return false;
    }
  }
  function getDocument(chunkDataView, _domParser, getDomParser) {
    const { parser: domParser, warning } = getDomParser(_domParser);
    if (!domParser) {
      console.warn(warning);
      throw new Error();
    }
    const { xmlString, decodeValue } = decodeXmlSource(chunkDataView);
    const doc = parseFromString(domParser, trimXmlSource(xmlString));
    return {
      doc,
      raw: xmlString,
      decodeValue
    };
  }
  function decodeXmlSource(source) {
    if (typeof source === "string") {
      return decodeByteString(source);
    }
    const Decoder = TextDecoder$1.get();
    if (Decoder !== void 0) {
      try {
        return {
          xmlString: new Decoder("utf-8", { fatal: true }).decode(source),
          decodeValue: keepValue
        };
      } catch (error) {
      }
    }
    const bytes = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    return decodeByteString(getByteString(bytes));
  }
  function decodeByteString(byteString) {
    const decoded = tryDecodeUtf8ByteString(byteString);
    if (decoded !== void 0) {
      return { xmlString: decoded, decodeValue: keepValue };
    }
    return { xmlString: byteString, decodeValue: decodeUtf8ByteString };
  }
  function keepValue(value) {
    return value;
  }
  function trimXmlSource(xmlSource) {
    return trimAfterPacketTrailer(xmlSource.replace(/^.+(<\?xpacket begin)/, "$1"));
  }
  function trimAfterPacketTrailer(xmlSource) {
    const lastLineStart = Math.max(
      xmlSource.lastIndexOf("\n"),
      xmlSource.lastIndexOf("\r"),
      xmlSource.lastIndexOf("\u2028"),
      xmlSource.lastIndexOf("\u2029")
    ) + 1;
    const trailerStart = xmlSource.indexOf(PACKET_TRAILER_START, lastLineStart);
    if (trailerStart === -1) {
      return xmlSource;
    }
    const trailerEnd = xmlSource.lastIndexOf(PACKET_TRAILER_END, xmlSource.length - PACKET_TRAILER_END.length - 1);
    if (trailerEnd < trailerStart + PACKET_TRAILER_START.length) {
      return xmlSource;
    }
    return xmlSource.slice(0, trailerEnd + PACKET_TRAILER_END.length);
  }
  function parseFromString(domParser, xmlString, isRetry = false) {
    if (exceedsMarkupBounds(xmlString, MAX_ELEMENT_DEPTH, MAX_MARKUP_NODES)) {
      throw new ParseError(`XMP has elements nested deeper than ${MAX_ELEMENT_DEPTH} levels, more than ${MAX_MARKUP_NODES} markup nodes, or a markup declaration.`);
    }
    try {
      const doc = domParser.parseFromString(xmlString, "application/xml");
      const errors = doc.getElementsByTagName("parsererror");
      if (errors.length > 0) {
        throw new ParseError(errors[0].textContent);
      }
      return doc;
    } catch (error) {
      if (error.name === "ParseError" && isMissingNamespaceError(error) && !isRetry) {
        return parseFromString(domParser, addMissingNamespaces(xmlString), true);
      }
      throw error;
    }
  }
  function getRDF(node) {
    const childNodes = node.childNodes;
    for (let i = 0; i < childNodes.length; i++) {
      if (childNodes[i].tagName === "x:xmpmeta") {
        return getRDF(childNodes[i]);
      }
      if (childNodes[i].tagName === "rdf:RDF") {
        return childNodes[i];
      }
    }
    throw new Error();
  }
  function convertToObject(node, isTopNode, decodeValue) {
    const childNodes = getChildNodes(node);
    if (hasTextOnlyContent(childNodes)) {
      if (isTopNode) {
        return {};
      }
      return decodeValue(getTextValue(childNodes));
    }
    return getElementsFromNodes(childNodes, decodeValue);
  }
  function getChildNodes(node) {
    const childNodes = node.childNodes;
    const nodes = [];
    for (let i = 0; i < childNodes.length; i++) {
      if (!isCommentOrProcessingInstruction(childNodes[i])) {
        nodes.push(childNodes[i]);
      }
    }
    return nodes;
  }
  function isCommentOrProcessingInstruction(node) {
    return node.nodeType === COMMENT_NODE || node.nodeType === PROCESSING_INSTRUCTION_NODE;
  }
  function hasTextOnlyContent(nodes) {
    return nodes.length > 0 && nodes.every(isText);
  }
  function isText(node) {
    return node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE;
  }
  function getTextValue(nodes) {
    return nodes.map((node) => node.nodeValue).join("");
  }
  function getElementsFromNodes(nodes, decodeValue) {
    const elements = /* @__PURE__ */ Object.create(null);
    nodes.forEach((node) => {
      if (isElement(node)) {
        const nodeElement = getElementFromNode(node, decodeValue);
        if (elements[node.nodeName] !== void 0) {
          if (!Array.isArray(elements[node.nodeName])) {
            elements[node.nodeName] = [elements[node.nodeName]];
          }
          elements[node.nodeName].push(nodeElement);
        } else {
          elements[node.nodeName] = nodeElement;
        }
      }
    });
    return elements;
  }
  function isElement(node) {
    return node.nodeType === ELEMENT_NODE;
  }
  function getElementFromNode(node, decodeValue) {
    return {
      attributes: getAttributes(node, decodeValue),
      value: convertToObject(node, false, decodeValue)
    };
  }
  function getAttributes(element, decodeValue) {
    const elementAttributes = element.attributes;
    const attributes = /* @__PURE__ */ Object.create(null);
    for (let i = 0; i < elementAttributes.length; i++) {
      setProperty(attributes, elementAttributes[i].nodeName, decodeValue(elementAttributes[i].value));
    }
    return attributes;
  }
  function parseXMPObject(xmpObject, tags, plainDescriptions) {
    for (const nodeName in xmpObject) {
      let nodes = xmpObject[nodeName];
      if (!Array.isArray(nodes)) {
        nodes = [nodes];
      }
      nodes.forEach((node) => {
        parseNodeAttributesAsTags(node.attributes, tags, plainDescriptions);
        if (typeof node.value === "object") {
          parseNodeChildrenAsTags(node.value, tags, plainDescriptions);
        }
      });
    }
  }
  function parseNodeAttributesAsTags(attributes, tags, plainDescriptions) {
    for (const name in attributes) {
      try {
        if (isTagAttribute(name)) {
          setParsedTag(tags, plainDescriptions, getLocalName(name), createParsedTag(attributes[name], attributes[name], {}, name));
        }
      } catch (error) {
      }
    }
  }
  function isTagAttribute(name) {
    return name !== "rdf:parseType" && !isNamespaceDefinition(name);
  }
  function isNamespaceDefinition(name) {
    return name.split(":")[0] === "xmlns";
  }
  function setParsedTag(tags, plainDescriptions, name, parsedTag) {
    const key = getTagKey(name);
    setProperty(tags, key, parsedTag.tag);
    setProperty(plainDescriptions, key, parsedTag.plainDescription);
  }
  function getLocalName(name) {
    if (/^MicrosoftPhoto(_\d+_)?:Rating$/i.test(name)) {
      return "RatingPercent";
    }
    const localName = name.split(":")[1];
    return localName || name;
  }
  function createParsedTag(value, plainDescription, attributes, name) {
    return {
      tag: {
        value,
        attributes,
        description: getDescription(value, plainDescription, name)
      },
      plainDescription
    };
  }
  function getDescription(value, plainDescription, name) {
    if (!hasTagNameFunction(name) || isObject(value)) {
      return plainDescription;
    }
    if (Array.isArray(value)) {
      try {
        const description = XmpTagNames[name](value, plainDescription);
        if (typeof description === "string") {
          return description;
        }
      } catch (error) {
      }
      return plainDescription;
    }
    try {
      return XmpTagNames[name](value);
    } catch (error) {
      return value;
    }
  }
  function hasTagNameFunction(name) {
    return Object.prototype.hasOwnProperty.call(XmpTagNames, name) && typeof XmpTagNames[name] === "function";
  }
  function isObject(value) {
    return typeof value === "object" && !Array.isArray(value);
  }
  function parseNodeChildrenAsTags(children, tags, plainDescriptions) {
    oneLevelDeeper(() => {
      for (const name in children) {
        try {
          if (!isNamespaceDefinition(name)) {
            setParsedTag(tags, plainDescriptions, getLocalName(name), parseNodeAsTag(children[name], name));
          }
        } catch (error) {
        }
      }
    });
  }
  function oneLevelDeeper(callback) {
    nestingDepth++;
    try {
      if (nestingDepth > MAX_NESTING_DEPTH) {
        throw new ParseError(`XMP value nested deeper than ${MAX_NESTING_DEPTH} levels.`);
      }
      return callback();
    } finally {
      nestingDepth--;
    }
  }
  function parseNodeAsTag(node, name) {
    if (isDuplicateTag(node)) {
      return parseNodeAsDuplicateTag(node, name);
    }
    if (isEmptyResourceTag(node)) {
      return { tag: { value: "", attributes: {}, description: "" }, plainDescription: "" };
    }
    if (hasNestedSimpleRdfDescription(node)) {
      return parseNodeAsSimpleRdfDescription(node, name);
    }
    if (hasNestedStructureRdfDescription(node)) {
      return parseNodeAsStructureRdfDescription(node, name);
    }
    if (isCompactStructure(node)) {
      return parseNodeAsCompactStructure(node, name);
    }
    if (isArray(node)) {
      return parseNodeAsArray(node, name);
    }
    return parseNodeAsSimpleValue(node, name);
  }
  function isEmptyResourceTag(node) {
    return node.attributes["rdf:parseType"] === "Resource" && typeof node.value === "string" && node.value.trim() === "";
  }
  function isDuplicateTag(node) {
    return Array.isArray(node);
  }
  function parseNodeAsDuplicateTag(node, name) {
    return parseNodeAsSimpleValue(node[node.length - 1], name);
  }
  function hasNestedSimpleRdfDescription(node) {
    return node.attributes["rdf:parseType"] === "Resource" && node.value["rdf:value"] !== void 0 || node.value["rdf:Description"] !== void 0 && node.value["rdf:Description"].value["rdf:value"] !== void 0;
  }
  function parseNodeAsSimpleRdfDescription(node, name) {
    const attributes = parseNodeAttributes(node);
    if (node.value["rdf:Description"] !== void 0) {
      node = node.value["rdf:Description"];
    }
    objectAssign(attributes, parseNodeAttributes(node), parseNodeChildrenAsAttributes(node));
    const { value, plainDescription } = parseRdfValue(node);
    return createParsedTag(value, plainDescription, attributes, name);
  }
  function parseNodeAttributes(node) {
    const attributes = {};
    for (const name in node.attributes) {
      if (name !== "rdf:parseType" && name !== "rdf:resource" && !isNamespaceDefinition(name)) {
        setProperty(attributes, getTagKey(getLocalName(name)), node.attributes[name]);
      }
    }
    return attributes;
  }
  function parseNodeChildrenAsAttributes(node) {
    const attributes = {};
    if (typeof node.value !== "object") {
      return attributes;
    }
    for (const name in node.value) {
      if (name !== "rdf:value" && !isNamespaceDefinition(name)) {
        setProperty(attributes, getTagKey(getLocalName(name)), node.value[name].value);
      }
    }
    return attributes;
  }
  function parseRdfValue(node) {
    const rdfValueNode = getLastNode(node.value["rdf:value"]);
    const uri = getURIValue(rdfValueNode);
    if (uri) {
      return { value: uri, plainDescription: uri };
    }
    return parseRdfValueContent(rdfValueNode);
  }
  function getLastNode(node) {
    if (isDuplicateTag(node)) {
      return node[node.length - 1];
    }
    return node;
  }
  function parseRdfValueContent(rdfValueNode) {
    if (isArray(rdfValueNode)) {
      return oneLevelDeeper(() => parseArrayItems(rdfValueNode));
    }
    if (typeof rdfValueNode.value === "object") {
      const tags = /* @__PURE__ */ Object.create(null);
      const plainDescriptions = /* @__PURE__ */ Object.create(null);
      parseNodeChildrenAsTags(rdfValueNode.value, tags, plainDescriptions);
      return { value: tags, plainDescription: getDescriptionOfObject(tags, plainDescriptions) };
    }
    return { value: rdfValueNode.value, plainDescription: rdfValueNode.value };
  }
  function getDescriptionOfObject(tags, plainDescriptions) {
    const descriptions = [];
    for (const key in tags) {
      descriptions.push(`${getClearTextKey(key)}: ${plainDescriptions[key]}`);
    }
    return descriptions.join("; ");
  }
  function getClearTextKey(key) {
    if (key === "CiAdrCity") {
      return "CreatorCity";
    }
    if (key === "CiAdrCtry") {
      return "CreatorCountry";
    }
    if (key === "CiAdrExtadr") {
      return "CreatorAddress";
    }
    if (key === "CiAdrPcode") {
      return "CreatorPostalCode";
    }
    if (key === "CiAdrRegion") {
      return "CreatorRegion";
    }
    if (key === "CiEmailWork") {
      return "CreatorWorkEmail";
    }
    if (key === "CiTelWork") {
      return "CreatorWorkPhone";
    }
    if (key === "CiUrlWork") {
      return "CreatorWorkUrl";
    }
    return key;
  }
  function hasNestedStructureRdfDescription(node) {
    return node.attributes["rdf:parseType"] === "Resource" || node.value["rdf:Description"] !== void 0 && node.value["rdf:Description"].value["rdf:value"] === void 0;
  }
  function parseNodeAsStructureRdfDescription(node, name) {
    const value = {};
    const plainDescriptions = /* @__PURE__ */ Object.create(null);
    const attributes = {};
    if (node.value["rdf:Description"] !== void 0) {
      parseNodeAttributesAsTags(node.value["rdf:Description"].attributes, value, plainDescriptions);
      objectAssign(attributes, parseNodeAttributes(node));
      node = node.value["rdf:Description"];
    }
    if (typeof node.value === "object") {
      parseNodeChildrenAsTags(node.value, value, plainDescriptions);
    }
    return createParsedTag(value, getDescriptionOfObject(value, plainDescriptions), attributes, name);
  }
  function isCompactStructure(node) {
    return isEmptyValue(node.value) && node.attributes["xml:lang"] === void 0 && node.attributes["rdf:resource"] === void 0;
  }
  function isEmptyValue(value) {
    if (typeof value === "string") {
      return value === "";
    }
    return Object.keys(value).length === 0;
  }
  function parseNodeAsCompactStructure(node, name) {
    const value = {};
    const plainDescriptions = /* @__PURE__ */ Object.create(null);
    parseNodeAttributesAsTags(node.attributes, value, plainDescriptions);
    return createParsedTag(value, getDescriptionOfObject(value, plainDescriptions), {}, name);
  }
  function isArray(node) {
    return getArrayChild(node.value) !== void 0;
  }
  function getArrayChild(value) {
    return getLastNode(value["rdf:Bag"] || value["rdf:Seq"] || value["rdf:Alt"]);
  }
  function parseNodeAsArray(node, name) {
    const attributes = parseNodeAttributes(node);
    const { value, plainDescription } = parseArrayItems(node);
    return createParsedTag(value, plainDescription, attributes, name);
  }
  function parseArrayItems(node) {
    let items = getArrayChild(node.value).value["rdf:li"];
    const value = [];
    const itemDescriptions = [];
    if (items === void 0) {
      items = [];
    } else if (!Array.isArray(items)) {
      items = [items];
    }
    items.forEach((item) => {
      const parsedItem = parseArrayValue(item);
      value.push(parsedItem.value);
      itemDescriptions.push(parsedItem.plainDescription);
    });
    return { value, plainDescription: itemDescriptions.join(", ") };
  }
  function parseArrayValue(item) {
    if (hasNestedSimpleRdfDescription(item)) {
      return getParsedTagAsItem(parseNodeAsSimpleRdfDescription(item));
    }
    if (hasNestedStructureRdfDescription(item)) {
      return getParsedStructureAsItem(parseNodeAsStructureRdfDescription(item));
    }
    if (isCompactStructure(item)) {
      return getParsedStructureAsItem(parseNodeAsCompactStructure(item));
    }
    return getParsedTagAsItem(parseNodeAsSimpleValue(item));
  }
  function getParsedTagAsItem(parsedTag) {
    return { value: parsedTag.tag, plainDescription: parsedTag.plainDescription };
  }
  function getParsedStructureAsItem(parsedStructure) {
    return { value: parsedStructure.tag.value, plainDescription: parsedStructure.plainDescription };
  }
  function parseNodeAsSimpleValue(node, name) {
    const { value, plainDescription } = parseSimpleValue(node);
    return createParsedTag(value, plainDescription, parseNodeAttributes(node), name);
  }
  function parseSimpleValue(node) {
    const uri = getURIValue(node);
    if (uri) {
      return { value: uri, plainDescription: uri };
    }
    if (typeof node.value === "string") {
      return { value: node.value, plainDescription: node.value };
    }
    const tags = {};
    const plainDescriptions = /* @__PURE__ */ Object.create(null);
    parseXMPObject(node.value, tags, plainDescriptions);
    return { value: tags, plainDescription: getDescriptionOfObject(tags, plainDescriptions) };
  }
  function getURIValue(node) {
    return node.attributes && node.attributes["rdf:resource"];
  }
  const BROB_XMP_SIZE_PER_INPUT_SIZE = 4;
  const BROB_XMP_SIZE_ALLOWANCE = 64 * 1024;
  const xmp = {
    key: "xmp",
    consumes: ["xmp"],
    emits: [],
    read: readXmpBlock,
    merge: getXmpMergeDescriptor,
    suppressions: [{ kind: "xmp", isSuppressed: isCarriedXmpSuppressed }],
    mergeModes: { brobXmp: assignBrobXmpTags },
    fromExif: getXmpBlockFromExif,
    brand: GROUP_BRAND
  };
  function readXmpBlock(block, ctx) {
    const { domParser } = ctx.options;
    if (block.compression !== void 0) {
      if (!ctx.composed.formats.jxl) {
        return void 0;
      }
      return ctx.decompress(getBrobDataView(ctx.dataView, block), getCompressionMethod(block.compression), void 0, "dataview").then((view) => readBrobXmpView(view, ctx));
    }
    if (block.carried !== void 0) {
      if (block.decompressed && !takeDecompressedApplicationNotesAllowance(ctx, block.byteLength)) {
        return void 0;
      }
      return parsedTags("xmp", XmpTags.read(getBlockDataView(block, ctx), void 0, domParser, ctx.getDomParser), ctx);
    }
    if (!hasXmpData(block)) {
      return void 0;
    }
    return parsedTags("xmp", XmpTags.read(block.dataView || ctx.dataView, block.chunks, domParser, ctx.getDomParser), ctx);
  }
  function readBrobXmpView(view, ctx) {
    if (exceedsBrobXmpSizeBound(ctx, view.byteLength)) {
      return parsedTags("xmp", {}, ctx);
    }
    return parsedTags("xmp", XmpTags.read(view, [{ dataOffset: 0, length: view.byteLength }], ctx.options.domParser, ctx.getDomParser), ctx);
  }
  function takeDecompressedApplicationNotesAllowance(ctx, byteLength) {
    if (!(typeof byteLength === "number" && byteLength >= 0)) {
      return false;
    }
    const total = (ctx.decompressedApplicationNotesSize || 0) + byteLength;
    if (exceedsBrobXmpSizeBound(ctx, total)) {
      return false;
    }
    ctx.decompressedApplicationNotesSize = total;
    return true;
  }
  function exceedsBrobXmpSizeBound(ctx, byteLength) {
    return !(typeof byteLength === "number" && byteLength <= getInputSizeBound(ctx.dataView, BROB_XMP_SIZE_PER_INPUT_SIZE, BROB_XMP_SIZE_ALLOWANCE));
  }
  function getXmpMergeDescriptor(block) {
    if (block.compression !== void 0) {
      return { slot: "brobXmp", mode: "brobXmp" };
    }
    return getEmbeddableMergeDescriptor(block, "xmp", "carriedXmp");
  }
  function isCarriedXmpSuppressed(block, finderBlocks) {
    return block.carried !== void 0 && finderBlocks.some((finderBlock) => finderBlock.kind === "xmp" && hasXmpData(finderBlock));
  }
  function assignBrobXmpTags(tags, block, context) {
    if (!block.tags || Object.keys(block.tags).length === 0) {
      return tags;
    }
    return assignGroupTags(tags, block, context);
  }
  function hasXmpData(xmpBlock) {
    return xmpBlock !== void 0 && xmpBlock.compression === void 0 && xmpBlock.chunks.length > 0;
  }
  function getXmpBlockFromExif(parsed, exif2) {
    const applicationNotes = parsed["ApplicationNotes"] && parsed["ApplicationNotes"].value;
    return isNumberArray(applicationNotes) && {
      kind: "xmp",
      carried: exif2.carried,
      decompressed: exif2.decompressed,
      byteLength: applicationNotes.length,
      getDataView: () => getByteString(applicationNotes)
    };
  }
  function isNumberArray(value) {
    return Array.isArray(value) && typeof value[0] === "number";
  }
  const iccTags = {
    "desc": {
      "name": "ICC Description"
    },
    "cprt": {
      "name": "ICC Copyright"
    },
    "dmdd": {
      "name": "ICC Device Model Description"
    },
    "vued": {
      "name": "ICC Viewing Conditions Description"
    },
    "dmnd": {
      "name": "ICC Device Manufacturer for Display"
    },
    "tech": {
      "name": "Technology"
    }
  };
  const iccProfile = {
    4: {
      "name": "Preferred CMM type",
      "value": (dataView, offset) => getStringFromDataView(dataView, offset, 4),
      "description": (value) => value !== null ? toCompany(value) : ""
    },
    8: {
      "name": "Profile Version",
      "value": (dataView, offset) => {
        return dataView.getUint8(offset).toString(10) + "." + (dataView.getUint8(offset + 1) >> 4).toString(10) + "." + (dataView.getUint8(offset + 1) % 16).toString(10);
      }
    },
    12: {
      "name": "Profile/Device class",
      "value": (dataView, offset) => getStringFromDataView(dataView, offset, 4),
      "description": (value) => {
        switch (value.toLowerCase()) {
          case "scnr":
            return "Input Device profile";
          case "mntr":
            return "Display Device profile";
          case "prtr":
            return "Output Device profile";
          case "link":
            return "DeviceLink profile";
          case "abst":
            return "Abstract profile";
          case "spac":
            return "ColorSpace profile";
          case "nmcl":
            return "NamedColor profile";
          case "cenc":
            return "ColorEncodingSpace profile";
          case "mid ":
            return "MultiplexIdentification profile";
          case "mlnk":
            return "MultiplexLink profile";
          case "mvis":
            return "MultiplexVisualization profile";
          default:
            return value;
        }
      }
    },
    16: {
      "name": "Color Space",
      "value": (dataView, offset) => getStringFromDataView(dataView, offset, 4)
    },
    20: {
      "name": "Connection Space",
      "value": (dataView, offset) => getStringFromDataView(dataView, offset, 4)
    },
    24: {
      "name": "ICC Profile Date",
      "value": (dataView, offset) => parseDate(dataView, offset).toISOString()
    },
    36: {
      "name": "ICC Signature",
      "value": (dataView, offset) => sliceToString(dataView.buffer.slice(offset, offset + 4))
    },
    40: {
      "name": "Primary Platform",
      "value": (dataView, offset) => getStringFromDataView(dataView, offset, 4),
      "description": (value) => toCompany(value)
    },
    48: {
      "name": "Device Manufacturer",
      "value": (dataView, offset) => getStringFromDataView(dataView, offset, 4),
      "description": (value) => toCompany(value)
    },
    52: {
      "name": "Device Model Number",
      "value": (dataView, offset) => getStringFromDataView(dataView, offset, 4)
    },
    64: {
      "name": "Rendering Intent",
      "value": (dataView, offset) => dataView.getUint32(offset),
      "description": (value) => {
        switch (value) {
          case 0:
            return "Perceptual";
          case 1:
            return "Relative Colorimetric";
          case 2:
            return "Saturation";
          case 3:
            return "Absolute Colorimetric";
          default:
            return String(value);
        }
      }
    },
    80: {
      "name": "Profile Creator",
      "value": (dataView, offset) => getStringFromDataView(dataView, offset, 4)
    }
  };
  function parseDate(dataView, offset) {
    const year = dataView.getUint16(offset);
    const month = dataView.getUint16(offset + 2) - 1;
    const day = dataView.getUint16(offset + 4);
    const hours = dataView.getUint16(offset + 6);
    const minutes = dataView.getUint16(offset + 8);
    const seconds = dataView.getUint16(offset + 10);
    return new Date(Date.UTC(year, month, day, hours, minutes, seconds));
  }
  function sliceToString(slice) {
    return getByteString(new Uint8Array(slice));
  }
  function toCompany(value) {
    switch (value.toLowerCase()) {
      case "appl":
        return "Apple";
      case "adbe":
        return "Adobe";
      case "msft":
        return "Microsoft";
      case "sunw":
        return "Sun Microsystems";
      case "sgi":
        return "Silicon Graphics";
      case "tgnt":
        return "Taligent";
      default:
        return value;
    }
  }
  var IccTags = {
    read: read$4
  };
  const PROFILE_HEADER_LENGTH = 84;
  const ICC_TAG_COUNT_OFFSET = 128;
  const ICC_SIGNATURE = "acsp";
  const TAG_TYPE_DESC = "desc";
  const TAG_TYPE_MULTI_LOCALIZED_UNICODE_TYPE = "mluc";
  const TAG_TYPE_TEXT = "text";
  const TAG_TYPE_SIGNATURE = "sig ";
  const TAG_TABLE_SINGLE_TAG_DATA = 12;
  const DESC_VALUE_SIZE_OFFSET_END = 12;
  const MIN_MULTI_LOCALIZED_UNICODE_RECORD_SIZE = 12;
  const MULTI_LOCALIZED_UNICODE_RECORDS_OFFSET = 16;
  const MAX_MLUC_RECORDS = 1e3;
  const MAX_TAG_COUNT = 1e3;
  const MAX_DECODE_BYTES = 1024 * 1024;
  function read$4(dataView, iccData, async, decompressConfig) {
    if (async && iccData[0].compressionMethod !== COMPRESSION_METHOD_NONE) {
      return readCompressedIcc(dataView, iccData, decompressConfig);
    }
    return readIcc(dataView, iccData);
  }
  function readCompressedIcc(dataView, iccData, decompressConfig) {
    if (!compressionMethodIsSupported(iccData[0].compressionMethod)) {
      return {};
    }
    const byteOffset = dataView.byteOffset || 0;
    const slice = dataView.buffer.slice(byteOffset + iccData[0].offset, byteOffset + iccData[0].offset + iccData[0].length);
    const compressedDataView = new DataView(slice);
    return decompress(compressedDataView, iccData[0].compressionMethod, "utf-8", "dataview", decompressConfig).then(parseTags).catch(() => ({}));
  }
  function compressionMethodIsSupported(compressionMethod) {
    return compressionMethod === COMPRESSION_METHOD_DEFLATE$1;
  }
  function readIcc(dataView, iccData) {
    try {
      const buffer = getBuffer(dataView);
      const byteOffset = dataView.byteOffset || 0;
      const declaredLength = iccData.reduce((sum, icc2) => sum + icc2.length, 0);
      const totalIccProfileLength = Math.min(declaredLength, buffer.byteLength);
      const iccBinaryData = new Uint8Array(totalIccProfileLength);
      let offset = 0;
      const chunksByNumber = getChunksByNumber(iccData);
      for (let chunkNumber = 1; chunkNumber <= iccData.length; chunkNumber++) {
        const iccDataChunk = chunksByNumber[chunkNumber];
        if (!iccDataChunk) {
          throw new Error(`ICC chunk ${chunkNumber} not found`);
        }
        const data = buffer.slice(byteOffset + iccDataChunk.offset, byteOffset + iccDataChunk.offset + iccDataChunk.length);
        const chunkData = new Uint8Array(data);
        iccBinaryData.set(chunkData, offset);
        offset += chunkData.length;
      }
      return parseTags(new DataView(iccBinaryData.buffer));
    } catch (error) {
      return {};
    }
  }
  function getBuffer(dataView) {
    if (Array.isArray(dataView)) {
      return new DataView(Uint8Array.from(dataView).buffer).buffer;
    }
    return dataView.buffer;
  }
  function getChunksByNumber(iccData) {
    const chunksByNumber = /* @__PURE__ */ Object.create(null);
    for (let i = 0; i < iccData.length; i++) {
      if (chunksByNumber[iccData[i].chunkNumber] === void 0) {
        chunksByNumber[iccData[i].chunkNumber] = iccData[i];
      }
    }
    return chunksByNumber;
  }
  function iccDoesNotHaveTagCount(dataView) {
    return dataView.byteLength < ICC_TAG_COUNT_OFFSET + 4;
  }
  function doesNotHaveTagData(dataView, tagHeaderOffset) {
    return dataView.byteLength < tagHeaderOffset + TAG_TABLE_SINGLE_TAG_DATA;
  }
  function parseTags(dataView) {
    const buffer = dataView.buffer;
    const length = dataView.getUint32();
    if (dataView.byteLength !== length) {
      throw new Error("ICC profile length not matching");
    }
    if (dataView.byteLength < PROFILE_HEADER_LENGTH) {
      throw new Error("ICC profile too short");
    }
    const tags = {};
    const iccProfileKeys = Object.keys(iccProfile);
    for (let i = 0; i < iccProfileKeys.length; i++) {
      const offset = iccProfileKeys[i];
      const profileEntry = iccProfile[offset];
      const value = profileEntry.value(dataView, parseInt(offset, 10));
      let description = value;
      if (profileEntry.description) {
        description = profileEntry.description(value);
      }
      tags[profileEntry.name] = {
        value,
        description
      };
    }
    const signature = sliceToString(buffer.slice(36, 40));
    if (signature !== ICC_SIGNATURE) {
      throw new Error("ICC profile: missing signature");
    }
    if (iccDoesNotHaveTagCount(dataView)) {
      return tags;
    }
    const tagCount = Math.min(dataView.getUint32(ICC_TAG_COUNT_OFFSET), MAX_TAG_COUNT);
    let tagHeaderOffset = 132;
    const decodeBudget = { remaining: Math.min(dataView.byteLength, MAX_DECODE_BYTES) };
    for (let i = 0; i < tagCount; i++) {
      if (doesNotHaveTagData(dataView, tagHeaderOffset)) {
        return tags;
      }
      const tagSignature = getStringFromDataView(dataView, tagHeaderOffset, 4);
      const tagOffset = dataView.getUint32(tagHeaderOffset + 4);
      const tagSize = dataView.getUint32(tagHeaderOffset + 8);
      if (tagOffset > dataView.byteLength) {
        return tags;
      }
      const tagType = getStringFromDataView(dataView, tagOffset, 4);
      if (tagType === TAG_TYPE_DESC) {
        if (tagOffset + DESC_VALUE_SIZE_OFFSET_END > dataView.byteLength) {
          return tags;
        }
        const tagValueSize = dataView.getUint32(tagOffset + 8);
        if (tagValueSize > tagSize) {
          return tags;
        }
        const val = readBoundedString(dataView, tagOffset + 12, tagValueSize - 1, decodeBudget);
        addTag(tags, tagSignature, val);
      } else if (tagType === TAG_TYPE_MULTI_LOCALIZED_UNICODE_TYPE) {
        if (tagOffset + MULTI_LOCALIZED_UNICODE_RECORDS_OFFSET > dataView.byteLength) {
          return tags;
        }
        const numRecords = dataView.getUint32(tagOffset + 8);
        const recordSize = dataView.getUint32(tagOffset + 12);
        if (recordSize < MIN_MULTI_LOCALIZED_UNICODE_RECORD_SIZE) {
          return tags;
        }
        if (numRecords > MAX_MLUC_RECORDS) {
          return tags;
        }
        const recordsSize = numRecords * recordSize;
        const availableRecordsSize = dataView.byteLength - tagOffset - MULTI_LOCALIZED_UNICODE_RECORDS_OFFSET;
        if (recordsSize > availableRecordsSize) {
          return tags;
        }
        if (recordsSize > decodeBudget.remaining) {
          return tags;
        }
        decodeBudget.remaining -= recordsSize;
        const tagTextEnd = Math.min(tagSize, dataView.byteLength - tagOffset);
        let offset = tagOffset + MULTI_LOCALIZED_UNICODE_RECORDS_OFFSET;
        const val = [];
        for (let recordNum = 0; recordNum < numRecords; recordNum++) {
          const languageCode = getStringFromDataView(dataView, offset + 0, 2);
          const countryCode = getStringFromDataView(dataView, offset + 2, 2);
          const textLength = dataView.getUint32(offset + 4);
          const textOffset = dataView.getUint32(offset + 8);
          const availableInTag = Math.max(0, tagTextEnd - textOffset);
          const boundedTextLength = Math.min(textLength, availableInTag, decodeBudget.remaining);
          decodeBudget.remaining -= boundedTextLength;
          const text = getUnicodeStringFromDataView(dataView, tagOffset + textOffset, boundedTextLength);
          val.push({ languageCode, countryCode, text });
          offset += recordSize;
        }
        if (numRecords === 1) {
          addTag(tags, tagSignature, val[0].text);
        } else {
          const valObj = {};
          for (let valIndex = 0; valIndex < val.length; valIndex++) {
            valObj[`${val[valIndex].languageCode}-${val[valIndex].countryCode}`] = val[valIndex].text;
          }
          addTag(tags, tagSignature, valObj, getLocalizedText(val));
        }
      } else if (tagType === TAG_TYPE_TEXT) {
        const val = readBoundedString(dataView, tagOffset + 8, tagSize - 8, decodeBudget);
        const nulIndex = val.indexOf("\0");
        addTag(tags, tagSignature, nulIndex === -1 ? val : val.slice(0, nulIndex));
      } else if (tagType === TAG_TYPE_SIGNATURE) {
        const val = sliceToString(buffer.slice(tagOffset + 8, tagOffset + 12));
        addTag(tags, tagSignature, val);
      }
      tagHeaderOffset = tagHeaderOffset + 12;
    }
    return tags;
  }
  function readBoundedString(dataView, start, requestedLength, budget) {
    const length = Math.max(0, Math.min(requestedLength, dataView.byteLength - start, budget.remaining));
    budget.remaining -= length;
    return sliceToString(dataView.buffer.slice(start, start + length));
  }
  function addTag(tags, tagSignature, value, description = value) {
    if (iccTags[tagSignature]) {
      tags[iccTags[tagSignature].name] = { value, description };
    } else {
      tags[tagSignature] = { value, description };
    }
  }
  function getLocalizedText(records) {
    const record = findRecord(records, "en", "US") || findRecord(records, "en") || records[0];
    return record ? record.text : "";
  }
  function findRecord(records, languageCode, countryCode) {
    for (let i = 0; i < records.length; i++) {
      if (records[i].languageCode === languageCode && (countryCode === void 0 || records[i].countryCode === countryCode)) {
        return records[i];
      }
    }
    return void 0;
  }
  const icc = {
    key: "icc",
    consumes: ["icc"],
    emits: [],
    read: readIccBlock,
    merge: (block) => getEmbeddableMergeDescriptor(block, "icc", "carriedIcc"),
    suppressions: [{ kind: "icc", isSuppressed: isCarriedIccSuppressed }],
    fromExif: getIccBlockFromExif,
    brand: GROUP_BRAND
  };
  function readIccBlock(block, ctx) {
    if (!hasIccData(block)) {
      return void 0;
    }
    if (block.chunks[0].compressionMethod !== COMPRESSION_METHOD_NONE && ctx.decompressConfig === void 0) {
      return void 0;
    }
    const readTags2 = IccTags.read(block.dataView || ctx.dataView, block.chunks, ctx.options.async, ctx.decompressConfig);
    if (isThenable(readTags2)) {
      return readTags2.then((resolvedTags) => parsedTags("icc", resolvedTags, ctx));
    }
    return parsedTags("icc", readTags2, ctx);
  }
  function isCarriedIccSuppressed(block, finderBlocks) {
    return block.carried !== void 0 && finderBlocks.some((finderBlock) => finderBlock.kind === "icc" && hasIccData(finderBlock));
  }
  function hasIccData(iccBlock) {
    return iccBlock !== void 0 && iccBlock.chunks.length > 0;
  }
  function getIccBlockFromExif(parsed, exif2) {
    if (!parsed["ICC_Profile"]) {
      return void 0;
    }
    const profile = parsed["ICC_Profile"].value;
    return { kind: "icc", dataView: profile, chunks: [{ offset: 0, length: profile.length, chunkNumber: 1, chunksTotal: 1 }], carried: exif2.carried };
  }
  const PathRecordTypes = {
    CLOSED_SUBPATH_LENGTH: 0,
    CLOSED_SUBPATH_BEZIER_LINKED: 1,
    CLOSED_SUBPATH_BEZIER_UNLINKED: 2,
    OPEN_SUBPATH_LENGTH: 3,
    OPEN_SUBPATH_BEZIER_LINKED: 4,
    OPEN_SUBPATH_BEZIER_UNLINKED: 5,
    FILL_RULE: 6,
    CLIPBOARD: 7,
    INITIAL_FILL_RULE: 8
  };
  const PATH_RECORD_SIZE = 24;
  const MAX_PATH_RECORDS = 32768;
  var TagNames = {
    2e3: {
      name: "PathInformation",
      description: pathResource
    },
    2999: {
      name: "ClippingPathName",
      description(dataView) {
        const [, string] = getPascalStringFromDataView(dataView, 0);
        return string;
      }
    }
  };
  function pathResource(dataView, recordBudget = { remaining: MAX_PATH_RECORDS }) {
    const TYPE_SIZE = 2;
    const types = {};
    const paths = [];
    for (let offset = 0; offset < dataView.byteLength && recordBudget.remaining > 0; offset += TYPE_SIZE + PATH_RECORD_SIZE) {
      const type = Types.getShortAt(dataView, offset);
      if (PATH_RECORD_TYPES[type]) {
        if (!types[type]) {
          types[type] = PATH_RECORD_TYPES[type].description;
        }
        paths.push({
          type,
          path: PATH_RECORD_TYPES[type].path(dataView, offset + TYPE_SIZE)
        });
        recordBudget.remaining--;
      }
    }
    return JSON.stringify({ types, paths });
  }
  const PATH_RECORD_TYPES = {
    [PathRecordTypes.CLOSED_SUBPATH_LENGTH]: {
      description: "Closed subpath length",
      path: (dataView, offset) => [Types.getShortAt(dataView, offset)]
    },
    [PathRecordTypes.CLOSED_SUBPATH_BEZIER_LINKED]: {
      description: "Closed subpath Bezier knot, linked",
      path: parseBezierKnot
    },
    [PathRecordTypes.CLOSED_SUBPATH_BEZIER_UNLINKED]: {
      description: "Closed subpath Bezier knot, unlinked",
      path: parseBezierKnot
    },
    [PathRecordTypes.OPEN_SUBPATH_LENGTH]: {
      description: "Open subpath length",
      path: (dataView, offset) => [Types.getShortAt(dataView, offset)]
    },
    [PathRecordTypes.OPEN_SUBPATH_BEZIER_LINKED]: {
      description: "Open subpath Bezier knot, linked",
      path: parseBezierKnot
    },
    [PathRecordTypes.OPEN_SUBPATH_BEZIER_UNLINKED]: {
      description: "Open subpath Bezier knot, unlinked",
      path: parseBezierKnot
    },
    [PathRecordTypes.FILL_RULE]: {
      description: "Path fill rule",
      path: () => []
    },
    [PathRecordTypes.INITIAL_FILL_RULE]: {
      description: "Initial fill rule",
      path: (dataView, offset) => [Types.getShortAt(dataView, offset)]
    },
    [PathRecordTypes.CLIPBOARD]: {
      description: "Clipboard",
      path: parseClipboard
    }
  };
  function parseBezierKnot(dataView, offset) {
    const PATH_POINT_SIZE = 8;
    const path = [];
    for (let i = 0; i < PATH_RECORD_SIZE; i += PATH_POINT_SIZE) {
      path.push(parsePathPoint(dataView, offset + i));
    }
    return path;
  }
  function parsePathPoint(dataView, offset) {
    const vertical = getFixedPointNumber(dataView, offset, 8);
    const horizontal = getFixedPointNumber(dataView, offset + 4, 8);
    return [horizontal, vertical];
  }
  function parseClipboard(dataView, offset) {
    return [
      [
        getFixedPointNumber(dataView, offset, 8),
        // Top
        getFixedPointNumber(dataView, offset + 4, 8),
        // Left
        getFixedPointNumber(dataView, offset + 8, 8),
        // Botton
        getFixedPointNumber(dataView, offset + 12, 8)
        // Right
      ],
      getFixedPointNumber(dataView, offset + 16, 8)
      // Resolution
    ];
  }
  function getFixedPointNumber(dataView, offset, binaryPoint) {
    const number = Types.getLongAt(dataView, offset);
    const sign = number >>> 31 === 0 ? 1 : -1;
    const integer = (number & 2130706432) >>> 32 - binaryPoint;
    const fraction2 = number & parseInt(strRepeat("1", 32 - binaryPoint), 2);
    return sign * parseFloatRadix(integer.toString(2) + "." + padStart(fraction2.toString(2), 32 - binaryPoint, "0"), 2);
  }
  var PhotoshopTags = {
    read: read$3
  };
  const SIGNATURE = "8BIM";
  const TAG_ID_SIZE = 2;
  const RESOURCE_LENGTH_SIZE = 4;
  const SIGNATURE_SIZE = SIGNATURE.length;
  const TAG_NAME_MIN_SIZE = 2;
  const RESOURCE_BLOCK_MIN_HEADER_SIZE = SIGNATURE_SIZE + TAG_ID_SIZE + TAG_NAME_MIN_SIZE + RESOURCE_LENGTH_SIZE;
  const MAX_RESOURCES = 4096;
  function read$3(bytes, includeUnknown, tagFilter = NOOP_TAG_FILTER) {
    if (!Array.isArray(bytes)) {
      return {};
    }
    const byteArray = new Uint8Array(bytes);
    const dataView = getDataView(byteArray.buffer);
    const pathRecordBudget = { remaining: MAX_PATH_RECORDS };
    const tags = {};
    let offset = 0;
    for (let resourceCount = 0; resourceCount < MAX_RESOURCES && offset + RESOURCE_BLOCK_MIN_HEADER_SIZE <= dataView.byteLength; resourceCount++) {
      const signature = getStringFromDataView(dataView, offset, SIGNATURE_SIZE);
      offset += SIGNATURE_SIZE;
      const tagId = Types.getShortAt(dataView, offset);
      offset += TAG_ID_SIZE;
      const { tagName, tagNameSize } = getTagName(dataView, offset);
      offset += tagNameSize;
      if (offset + RESOURCE_LENGTH_SIZE > dataView.byteLength) {
        break;
      }
      const declaredResourceSize = Types.getLongAt(dataView, offset);
      offset += RESOURCE_LENGTH_SIZE;
      const resourceSize = Math.min(declaredResourceSize, dataView.byteLength - offset);
      if (signature === SIGNATURE) {
        const tagKey = getResourceTagKey(tagId, tagName);
        if (!tagFilter.shouldParseTag("photoshop", tagKey, tagId)) {
          offset += resourceSize + resourceSize % 2;
          continue;
        }
        const valueDataView = getDataView(dataView.buffer, offset, resourceSize);
        const tag = {
          id: tagId,
          value: getByteString(byteArray, offset, offset + resourceSize)
        };
        if (TagNames[tagId]) {
          try {
            tag.description = TagNames[tagId].description(valueDataView, pathRecordBudget);
          } catch (error) {
            tag.description = "<no description formatter>";
          }
          setProperty(tags, tagKey, tag);
        } else if (includeUnknown) {
          tag.description = tag.value;
          tags[tagKey] = tag;
        }
      }
      offset += resourceSize + resourceSize % 2;
    }
    return tags;
  }
  function getResourceTagKey(tagId, tagName) {
    if (TagNames[tagId]) {
      return getTagKey(tagName || TagNames[tagId].name);
    }
    return `undefined-${tagId}`;
  }
  function getTagName(dataView, offset) {
    const [stringSize, string] = getPascalStringFromDataView(dataView, offset);
    return {
      tagName: string,
      tagNameSize: 1 + stringSize + (stringSize % 2 === 0 ? 1 : 0)
    };
  }
  const photoshop = {
    key: "photoshop",
    consumes: ["photoshop"],
    emits: [],
    read: (block, ctx) => parsedTags("photoshop", PhotoshopTags.read(block.value, ctx.options.includeUnknown, ctx.tagFilter), ctx),
    merge: (block) => getEmbeddableMergeDescriptor(block, "photoshop", "carriedPhotoshop"),
    fromExif: (parsed, exif2) => parsed["ImageSourceData"] && parsed["PhotoshopSettings"] && Array.isArray(parsed["PhotoshopSettings"].value) && { kind: "photoshop", value: parsed["PhotoshopSettings"].value, carried: exif2.carried },
    brand: GROUP_BRAND
  };
  var TagNamesMpfIfd = {
    45056: {
      "name": "MPFVersion",
      "description": getVersionString
    },
    45057: "NumberOfImages",
    45058: "MPEntry",
    45059: "ImageUIDList",
    45060: "TotalFrames"
  };
  var MpfTags = {
    read: read$2
  };
  const ENTRY_SIZE = 16;
  const MAX_IMAGE_SIZE_PER_BUFFER_SIZE = 8;
  const MAX_IMAGES = 256;
  function read$2(dataView, dataOffset, includeUnknown, computed = false, tagFilter = void 0, valueBudget = void 0, getBase64Image2 = void 0) {
    try {
      const byteOrder = ByteOrder.getByteOrder(dataView, dataOffset);
      const ifdOffset = get0thIfdOffset(dataView, dataOffset, byteOrder);
      if (ifdOffset === void 0) {
        return {};
      }
      const tags = readIfd(
        dataView,
        IFD_TYPE_MPF,
        dataOffset,
        ifdOffset,
        byteOrder,
        includeUnknown,
        computed,
        tagFilter,
        "mpf",
        valueBudget,
        getTagNames$2()
      );
      return addMpfImages(dataView, dataOffset, tags, byteOrder, getBase64Image2);
    } catch (error) {
      return {};
    }
  }
  function getTagNames$2() {
    const tagNames = {};
    tagNames[IFD_TYPE_MPF] = TagNamesMpfIfd;
    return tagNames;
  }
  function addMpfImages(dataView, dataOffset, tags, byteOrder, getBase64Image2) {
    if (!tags["MPEntry"]) {
      return tags;
    }
    const bufferLength = dataView.byteLength;
    const byteOffset = dataView.byteOffset;
    let remainingImageBytes = bufferLength * MAX_IMAGE_SIZE_PER_BUFFER_SIZE;
    const images = [];
    const imageCount = Math.min(Math.ceil(tags["MPEntry"].value.length / ENTRY_SIZE), MAX_IMAGES);
    for (let i = 0; i < imageCount; i++) {
      images[i] = {};
      const attributes = getImageNumberValue(tags["MPEntry"].value, i * ENTRY_SIZE, Types.getTypeSize("LONG"), byteOrder);
      images[i]["ImageFlags"] = getImageFlags(attributes);
      images[i]["ImageFormat"] = getImageFormat(attributes);
      images[i]["ImageType"] = getImageType(attributes);
      const imageSize = getImageNumberValue(tags["MPEntry"].value, i * ENTRY_SIZE + 4, Types.getTypeSize("LONG"), byteOrder);
      images[i]["ImageSize"] = {
        value: imageSize,
        description: "" + imageSize
      };
      const imageOffset = getImageOffset(i, tags["MPEntry"], byteOrder, dataOffset);
      images[i]["ImageOffset"] = {
        value: imageOffset,
        description: "" + imageOffset
      };
      const dependentImage1EntryNumber = getImageNumberValue(tags["MPEntry"].value, i * ENTRY_SIZE + 12, Types.getTypeSize("SHORT"), byteOrder);
      images[i]["DependentImage1EntryNumber"] = {
        value: dependentImage1EntryNumber,
        description: "" + dependentImage1EntryNumber
      };
      const dependentImage2EntryNumber = getImageNumberValue(tags["MPEntry"].value, i * ENTRY_SIZE + 14, Types.getTypeSize("SHORT"), byteOrder);
      images[i]["DependentImage2EntryNumber"] = {
        value: dependentImage2EntryNumber,
        description: "" + dependentImage2EntryNumber
      };
      const start = Math.min(Math.max(imageOffset, 0), bufferLength);
      const end = Math.min(start + Math.max(imageSize, 0), bufferLength, start + remainingImageBytes);
      images[i].image = dataView.buffer.slice(byteOffset + start, byteOffset + end);
      remainingImageBytes -= end - start;
      if (getBase64Image2) {
        deferInit(images[i], "base64", function() {
          return getBase64Image2(this.image);
        });
      }
    }
    tags["Images"] = images;
    return tags;
  }
  function getImageNumberValue(entries, offset, size, byteOrder) {
    if (byteOrder === ByteOrder.LITTLE_ENDIAN) {
      let value2 = 0;
      for (let i = 0; i < size; i++) {
        value2 += entries[offset + i] << 8 * i;
      }
      return value2;
    }
    let value = 0;
    for (let i = 0; i < size; i++) {
      value += entries[offset + i] << 8 * (size - 1 - i);
    }
    return value;
  }
  function getImageFlags(attributes) {
    const flags = [
      attributes >> 31 & 1,
      attributes >> 30 & 1,
      attributes >> 29 & 1
    ];
    const flagsDescription = [];
    if (flags[0]) {
      flagsDescription.push("Dependent Parent Image");
    }
    if (flags[1]) {
      flagsDescription.push("Dependent Child Image");
    }
    if (flags[2]) {
      flagsDescription.push("Representative Image");
    }
    return {
      value: flags,
      description: flagsDescription.join(", ") || "None"
    };
  }
  function getImageFormat(attributes) {
    const imageFormat = attributes >> 24 & 7;
    return {
      value: imageFormat,
      description: imageFormat === 0 ? "JPEG" : "Unknown"
    };
  }
  function getImageType(attributes) {
    const type = attributes & 16777215;
    const descriptions = {
      196608: "Baseline MP Primary Image",
      65537: "Large Thumbnail (VGA equivalent)",
      65538: "Large Thumbnail (Full HD equivalent)",
      131073: "Multi-Frame Image (Panorama)",
      131074: "Multi-Frame Image (Disparity)",
      131075: "Multi-Frame Image (Multi-Angle)",
      0: "Undefined"
    };
    return {
      value: type,
      description: descriptions[type] || "Unknown"
    };
  }
  function getImageOffset(imageIndex, mpEntry, byteOrder, dataOffset) {
    if (isFirstIndividualImage(imageIndex)) {
      return 0;
    }
    return getImageNumberValue(mpEntry.value, imageIndex * ENTRY_SIZE + 8, Types.getTypeSize("LONG"), byteOrder) + dataOffset;
  }
  function isFirstIndividualImage(imageIndex) {
    return imageIndex === 0;
  }
  const mpf = {
    key: "mpf",
    consumes: ["mpf"],
    emits: [],
    read: (block, ctx) => parsedTags("mpf", MpfTags.read(
      ctx.dataView,
      block.dataOffset,
      ctx.options.includeUnknown,
      ctx.options.computed,
      ctx.tagFilter,
      getSharedValueBudget(ctx),
      ctx.getBase64Image
    ), ctx),
    merge: () => ({ slot: "mpf", mode: "assign" }),
    brand: GROUP_BRAND
  };
  var TagNamesCanonIfd = {
    1: {
      "name": "CameraSettings",
      "description": (value) => value
    },
    4: {
      "name": "ShotInfo",
      "description": (value) => value
    },
    149: "LensModel"
  };
  const SHOT_INFO_AUTO_ROTATE = 27;
  const CAMERA_SETTINGS_LENS_TYPE = 22;
  var CanonTags = {
    read: read$1,
    SHOT_INFO_AUTO_ROTATE,
    CAMERA_SETTINGS_LENS_TYPE
  };
  function read$1(dataView, tiffHeaderOffset, offset, byteOrder, includeUnknown, computed = false, tagFilter = void 0, valueBudget = void 0) {
    let tags = readIfd(
      dataView,
      IFD_TYPE_CANON,
      tiffHeaderOffset,
      tiffHeaderOffset + offset,
      byteOrder,
      includeUnknown,
      computed,
      tagFilter,
      "makerNotes",
      valueBudget,
      getTagNames$1()
    );
    if (tags["ShotInfo"]) {
      tags = objectAssign({}, tags, parseShotInfo(tags["ShotInfo"].value));
      delete tags["ShotInfo"];
    }
    if (tags["CameraSettings"]) {
      tags = objectAssign({}, tags, parseCameraSettings(tags["CameraSettings"].value));
      delete tags["CameraSettings"];
    }
    return tags;
  }
  function getTagNames$1() {
    const tagNames = {};
    tagNames[IFD_TYPE_CANON] = TagNamesCanonIfd;
    return tagNames;
  }
  function parseShotInfo(shotInfoData) {
    const tags = {};
    const autoRotate = shotInfoData[SHOT_INFO_AUTO_ROTATE];
    if (Number.isFinite(autoRotate)) {
      tags["AutoRotate"] = {
        value: autoRotate,
        description: getAutoRotateDescription(autoRotate)
      };
    }
    return tags;
  }
  function parseCameraSettings(cameraSettingsData) {
    const tags = {};
    if (!Array.isArray(cameraSettingsData)) {
      return tags;
    }
    const lensType = cameraSettingsData[CAMERA_SETTINGS_LENS_TYPE];
    if (Number.isFinite(lensType)) {
      tags["LensType"] = {
        value: lensType,
        description: `${lensType}`
      };
    }
    return tags;
  }
  function getAutoRotateDescription(autoRotate) {
    if (autoRotate === 0) {
      return "None";
    }
    if (autoRotate === 1) {
      return "Rotate 90 CW";
    }
    if (autoRotate === 2) {
      return "Rotate 180";
    }
    if (autoRotate === 3) {
      return "Rotate 270 CW";
    }
    return "Unknown";
  }
  const canonDecoder = {
    name: "canon",
    matches: ({ make }) => make === "Canon",
    read: ({ tiffView, tiffHeaderOffset, makerNoteOffset, byteOrder, context }) => CanonTags.read(tiffView, tiffHeaderOffset, makerNoteOffset, byteOrder, context.includeUnknown, context.computed, context.engineContext.tagFilter, getSharedValueBudget(context.engineContext))
  };
  var TagNamesPentaxIfd = {
    0: {
      "name": "PentaxVersion",
      "description": (value) => value.join(".")
    },
    5: "PentaxModelID",
    555: "LevelInfo"
  };
  const BYTE_ORDER_OFFSET = 8;
  const PENTAX_IFD_OFFSET = BYTE_ORDER_OFFSET + 2;
  const MODEL_ID = {
    K3_III: 78420
  };
  const LIK3III = {
    CAMERA_ORIENTATION: 1,
    ROLL_ANGLE: 3,
    PITCH_ANGLE: 5
  };
  const INT8_SIZE = 1;
  const INT16_SIZE = 2;
  var PentaxTags = {
    read,
    PENTAX_IFD_OFFSET,
    MODEL_ID,
    LIK3III
  };
  function read(dataView, tiffHeaderOffset, offset, includeUnknown, computed = false, tagFilter = void 0, valueBudget = void 0) {
    try {
      const byteOrder = ByteOrder.getByteOrder(dataView, tiffHeaderOffset + offset + BYTE_ORDER_OFFSET);
      const originOffset = tiffHeaderOffset + offset;
      let tags = readIfd(
        dataView,
        IFD_TYPE_PENTAX,
        originOffset,
        originOffset + PENTAX_IFD_OFFSET,
        byteOrder,
        includeUnknown,
        computed,
        tagFilter,
        "makerNotes",
        valueBudget,
        getTagNames()
      );
      if (hasLevelInfoK3III(tags)) {
        tags = objectAssign({}, tags, parseLevelInfoK3III(
          dataView,
          originOffset + tags["LevelInfo"].__offset,
          getLevelInfoLength(tags["LevelInfo"].value),
          byteOrder
        ));
        delete tags["LevelInfo"];
      } else if (tags["LevelInfo"]) {
        delete tags["LevelInfo"].__offset;
      }
      return tags;
    } catch (error) {
      return {};
    }
  }
  function getTagNames() {
    const tagNames = {};
    tagNames[IFD_TYPE_PENTAX] = TagNamesPentaxIfd;
    return tagNames;
  }
  function hasLevelInfoK3III(tags) {
    return tags["PentaxModelID"] && tags["PentaxModelID"].value === MODEL_ID.K3_III && tags["LevelInfo"];
  }
  function getLevelInfoLength(levelInfoValue) {
    if (Array.isArray(levelInfoValue) && typeof levelInfoValue[0] === "number") {
      return levelInfoValue.length;
    }
    return 0;
  }
  function parseLevelInfoK3III(dataView, levelInfoOffset, levelInfoLength, byteOrder) {
    const tags = {};
    const littleEndian = byteOrder === ByteOrder.LITTLE_ENDIAN;
    if (fieldFitsInLevelInfo(LIK3III.CAMERA_ORIENTATION, INT8_SIZE, levelInfoLength)) {
      const cameraOrientation = dataView.getInt8(levelInfoOffset + LIK3III.CAMERA_ORIENTATION);
      tags["CameraOrientation"] = {
        value: cameraOrientation,
        description: getOrientationDescription(cameraOrientation)
      };
    }
    if (fieldFitsInLevelInfo(LIK3III.ROLL_ANGLE, INT16_SIZE, levelInfoLength)) {
      const rollAngle = dataView.getInt16(levelInfoOffset + LIK3III.ROLL_ANGLE, littleEndian);
      tags["RollAngle"] = {
        value: rollAngle,
        description: getRollAngleDescription(rollAngle)
      };
    }
    if (fieldFitsInLevelInfo(LIK3III.PITCH_ANGLE, INT16_SIZE, levelInfoLength)) {
      const pitchAngle = dataView.getInt16(levelInfoOffset + LIK3III.PITCH_ANGLE, littleEndian);
      tags["PitchAngle"] = {
        value: pitchAngle,
        description: getPitchAngleDescription(pitchAngle)
      };
    }
    return tags;
  }
  function fieldFitsInLevelInfo(fieldOffset, fieldSize, levelInfoLength) {
    return fieldOffset + fieldSize <= levelInfoLength;
  }
  function getOrientationDescription(orientation) {
    if (orientation === 0) {
      return "Horizontal (normal)";
    }
    if (orientation === 1) {
      return "Rotate 270 CW";
    }
    if (orientation === 2) {
      return "Rotate 180";
    }
    if (orientation === 3) {
      return "Rotate 90 CW";
    }
    if (orientation === 4) {
      return "Upwards";
    }
    if (orientation === 5) {
      return "Downwards";
    }
    return "Unknown";
  }
  function getRollAngleDescription(rollAngle) {
    return "" + rollAngle * -0.5;
  }
  function getPitchAngleDescription(pitchAngle) {
    return "" + pitchAngle * -0.5;
  }
  const pentaxDecoder = {
    name: "pentax",
    matches: ({ bytes }) => hasPentaxType1Prefix(bytes),
    read: ({ tiffView, tiffHeaderOffset, makerNoteOffset, context }) => PentaxTags.read(tiffView, tiffHeaderOffset, makerNoteOffset, context.includeUnknown, context.computed, context.engineContext.tagFilter, getSharedValueBudget(context.engineContext))
  };
  function hasPentaxType1Prefix(makerNoteBytes) {
    const PENTAX_ID_STRING = "PENTAX ";
    return Array.isArray(makerNoteBytes) && makerNoteBytes.length > PENTAX_ID_STRING.length && getStringValueFromArray(makerNoteBytes.slice(0, PENTAX_ID_STRING.length)) === PENTAX_ID_STRING;
  }
  const makerNotes = {
    key: "makerNotes",
    consumes: ["makerNote"],
    emits: [],
    decoders: [canonDecoder, pentaxDecoder],
    read: (block, ctx) => readMakerNoteWithDecoders(block, ctx, makerNotes.decoders),
    merge: (block) => getEmbeddableMergeDescriptor(block, "makerNotes", "carriedMakerNotes"),
    combine: mergeMakerNoteGroups,
    fromExif: getMakerNoteBlockFromExif,
    brand: GROUP_BRAND
  };
  const gps = {
    key: "gps",
    consumes: [],
    emits: [],
    merge: () => ({ slot: "gps", mode: "gps" }),
    mergeModes: { gps: addGpsGroup },
    brand: GROUP_BRAND
  };
  function addGpsGroup(tags, block, context) {
    if (context.expanded && context.tagFilter.shouldReturnGroup("gps") && context.parsedGroups.exif) {
      const gpsGroup = getGpsGroupFromExifTags(context.parsedGroups.exif);
      if (gpsGroup) {
        tags.gps = context.deps.filterTagsForReturn("gps", gpsGroup, context.tagFilter);
      }
    }
    return tags;
  }
  function getGpsGroupFromExifTags(exifTags) {
    let gpsGroup = void 0;
    if (exifTags.GPSLatitude && exifTags.GPSLatitudeRef) {
      gpsGroup = gpsGroup || {};
      try {
        gpsGroup.Latitude = getCalculatedGpsValue(exifTags.GPSLatitude.value);
        if (exifTags.GPSLatitudeRef.value.join("") === "S") {
          gpsGroup.Latitude = -gpsGroup.Latitude;
        }
      } catch (error) {
      }
    }
    if (exifTags.GPSLongitude && exifTags.GPSLongitudeRef) {
      gpsGroup = gpsGroup || {};
      try {
        gpsGroup.Longitude = getCalculatedGpsValue(exifTags.GPSLongitude.value);
        if (exifTags.GPSLongitudeRef.value.join("") === "W") {
          gpsGroup.Longitude = -gpsGroup.Longitude;
        }
      } catch (error) {
      }
    }
    if (exifTags.GPSAltitude && exifTags.GPSAltitudeRef) {
      gpsGroup = gpsGroup || {};
      try {
        gpsGroup.Altitude = exifTags.GPSAltitude.value[0] / exifTags.GPSAltitude.value[1];
        if (exifTags.GPSAltitudeRef.value === 1) {
          gpsGroup.Altitude = -gpsGroup.Altitude;
        }
      } catch (error) {
      }
    }
    return gpsGroup;
  }
  const FOCAL_PLANE_RESOLUTION_UNIT = {
    INCHES: 2,
    CENTIMETERS: 3,
    MILLIMETERS: 4
  };
  const UNIT_FACTORS = {
    INCHES_TO_MM: 25.4,
    // 1 inch = 25.4 mm
    CM_TO_MM: 10,
    // 1 cm = 10 mm
    MM_TO_MM: 1
    // Already in mm
  };
  var Composite = {
    get: get$1
  };
  function get$1(tags, expanded) {
    const compositeTags = {};
    let hasCompositeTags = false;
    const focalLength = getPositiveRational(getTagValue(tags, "exif", "FocalLength", expanded));
    const focalPlaneXResolution = getPositiveRational(getTagValue(tags, "exif", "FocalPlaneXResolution", expanded));
    const focalPlaneYResolution = getPositiveRational(getTagValue(tags, "exif", "FocalPlaneYResolution", expanded));
    const focalPlaneResolutionUnit = getPositiveNumber(getTagValue(tags, "exif", "FocalPlaneResolutionUnit", expanded));
    const pixelDimensions = getPixelDimensions(tags, expanded);
    const focalLengthIn35mmFilm = getPositiveNumber(getTagValue(tags, "exif", "FocalLengthIn35mmFilm", expanded)) || getFocalLengthIn35mmFilmValue(focalPlaneXResolution, focalPlaneYResolution, focalPlaneResolutionUnit, pixelDimensions.width, pixelDimensions.height, focalLength);
    if (focalLengthIn35mmFilm) {
      compositeTags.FocalLength35efl = {
        value: focalLengthIn35mmFilm,
        description: getFocalLengthIn35mmFilmDescription(focalLengthIn35mmFilm)
      };
      hasCompositeTags = true;
    }
    const scaleFactorTo35mmEquivalent = getScaleFactorTo35mmEquivalent(focalLength, focalLengthIn35mmFilm);
    if (scaleFactorTo35mmEquivalent) {
      compositeTags.ScaleFactorTo35mmEquivalent = scaleFactorTo35mmEquivalent;
      hasCompositeTags = true;
    }
    const fieldOfView = getFieldOfView(focalLengthIn35mmFilm);
    if (fieldOfView) {
      compositeTags.FieldOfView = fieldOfView;
      hasCompositeTags = true;
    }
    if (hasCompositeTags) {
      return compositeTags;
    }
    return void 0;
  }
  function getTagValue(tags, group, tagName, expanded) {
    if (expanded && tags[group] && tags[group][tagName]) {
      return tags[group][tagName].value;
    }
    if (!expanded && tags[tagName]) {
      return tags[tagName].value;
    }
    return void 0;
  }
  function getPositiveRational(value) {
    if (typeof value === "string") {
      const parts = value.split("/", 3);
      if (parts.length === 1) {
        return getPositiveNumber(value);
      }
      return getPositiveQuotient(parts);
    }
    if (Array.isArray(value)) {
      return getPositiveQuotient(value);
    }
    return getPositiveNumber(value);
  }
  function getPositiveNumber(value) {
    let number;
    if (typeof value === "number") {
      number = value;
    } else if (typeof value === "string") {
      number = Number(value);
    }
    return number > 0 && number < Infinity ? number : void 0;
  }
  function getPositiveQuotient(parts) {
    if (parts.length !== 2) {
      return void 0;
    }
    return getPositiveNumber(getPositiveNumber(parts[0]) / getPositiveNumber(parts[1]));
  }
  function getPixelDimensions(tags, expanded) {
    const pixelXDimension = getPositiveNumber(getTagValue(tags, "exif", "PixelXDimension", expanded));
    const pixelYDimension = getPositiveNumber(getTagValue(tags, "exif", "PixelYDimension", expanded));
    if (pixelXDimension && pixelYDimension) {
      return { width: pixelXDimension, height: pixelYDimension };
    }
    return {
      width: getPositiveNumber(getTagValue(tags, "file", "Image Width", expanded)),
      height: getPositiveNumber(getTagValue(tags, "file", "Image Height", expanded))
    };
  }
  function getFocalLengthIn35mmFilmValue(focalPlaneXResolution, focalPlaneYResolution, focalPlaneResolutionUnit, pixelWidth, pixelHeight, focalLength) {
    const DIAGONAL_35mm = 43.27;
    if (focalPlaneXResolution && focalPlaneYResolution && focalPlaneResolutionUnit && pixelWidth && pixelHeight && focalLength) {
      let resolutionUnitFactor;
      switch (focalPlaneResolutionUnit) {
        case FOCAL_PLANE_RESOLUTION_UNIT.INCHES:
          resolutionUnitFactor = UNIT_FACTORS.INCHES_TO_MM;
          break;
        case FOCAL_PLANE_RESOLUTION_UNIT.CENTIMETERS:
          resolutionUnitFactor = UNIT_FACTORS.CM_TO_MM;
          break;
        case FOCAL_PLANE_RESOLUTION_UNIT.MILLIMETERS:
          resolutionUnitFactor = UNIT_FACTORS.MM_TO_MM;
          break;
        default:
          return void 0;
      }
      const focalPlaneXResolutionMm = focalPlaneXResolution / resolutionUnitFactor;
      const focalPlaneYResolutionMm = focalPlaneYResolution / resolutionUnitFactor;
      const sensorWidthMm = pixelWidth / focalPlaneXResolutionMm;
      const sensorHeightMm = pixelHeight / focalPlaneYResolutionMm;
      const sensorDiagonal = Math.sqrt(sensorWidthMm ** 2 + sensorHeightMm ** 2);
      const focalLength35mm = focalLength * (DIAGONAL_35mm / sensorDiagonal);
      return getPositiveNumber(focalLength35mm);
    }
    return void 0;
  }
  function getScaleFactorTo35mmEquivalent(focalLength, focalLengthIn35mmFilm) {
    if (focalLength && focalLengthIn35mmFilm) {
      const value = getPositiveNumber(focalLengthIn35mmFilm / focalLength);
      if (value) {
        return {
          value,
          description: value.toFixed(1)
        };
      }
    }
    return void 0;
  }
  function getFieldOfView(focalLengthIn35mmFilm) {
    const FULL_FRAME_SENSOR_WIDTH_MM = 36;
    if (focalLengthIn35mmFilm) {
      const value = getPositiveNumber(2 * Math.atan(FULL_FRAME_SENSOR_WIDTH_MM / (2 * focalLengthIn35mmFilm)) * (180 / Math.PI));
      if (value) {
        return {
          value,
          description: value.toFixed(1) + " deg"
        };
      }
    }
    return void 0;
  }
  const composite = {
    key: "composite",
    consumes: [],
    emits: [],
    merge: () => ({ slot: "composite", mode: "composite" }),
    mergeModes: { composite: addCompositeGroup },
    brand: GROUP_BRAND
  };
  function addCompositeGroup(tags, block, context) {
    if (!context.tagFilter.shouldReturnGroup("composite")) {
      return tags;
    }
    let compositeInput = tags;
    let compositeInputExpanded = context.expanded;
    if (context.compositeInput) {
      compositeInput = context.compositeInput;
    } else if (context.tagFilter.isActive) {
      compositeInput = { exif: context.parsedGroups.exif, file: context.parsedGroups.file };
      compositeInputExpanded = true;
    }
    const compositeTags = Composite.get(compositeInput, compositeInputExpanded);
    if (!compositeTags) {
      return tags;
    }
    const returnedCompositeTags = context.deps.filterTagsForReturn("composite", compositeTags, context.tagFilter);
    return mergeAssignGroup(tags, "composite", returnedCompositeTags, context.expanded, context.deps);
  }
  const COMPRESSION_JPEG = [6, 7, 99];
  var Thumbnail = {
    get
  };
  function get(dataView, thumbnailTags, tiffHeaderOffset, getBase64Image2) {
    if (hasJpegThumbnail(thumbnailTags)) {
      const offset = tiffHeaderOffset + thumbnailTags.JPEGInterchangeFormat.value;
      const length = thumbnailTags.JPEGInterchangeFormatLength.value;
      if (fitsInDataView(dataView, offset, length)) {
        thumbnailTags.type = "image/jpeg";
        const byteOffset = dataView.byteOffset;
        thumbnailTags.image = dataView.buffer.slice(byteOffset + offset, byteOffset + offset + length);
        if (getBase64Image2) {
          deferInit(thumbnailTags, "base64", function() {
            return getBase64Image2(this.image);
          });
        }
      }
    }
    return thumbnailTags;
  }
  function hasJpegThumbnail(tags) {
    return tags && (tags.Compression === void 0 || COMPRESSION_JPEG.includes(tags.Compression.value)) && tags.JPEGInterchangeFormat && tags.JPEGInterchangeFormat.value && tags.JPEGInterchangeFormatLength && tags.JPEGInterchangeFormatLength.value;
  }
  function fitsInDataView(dataView, offset, length) {
    return isNonNegativeInteger$1(offset) && isNonNegativeInteger$1(length) && offset + length <= dataView.byteLength;
  }
  function isNonNegativeInteger$1(value) {
    return typeof value === "number" && value >= 0 && value % 1 === 0;
  }
  const EMBEDDED_THUMBNAIL_SIZE_PER_INPUT_SIZE = 2;
  const EMBEDDED_THUMBNAIL_SIZE_ALLOWANCE = 64 * 1024;
  const thumbnail = {
    key: "thumbnail",
    consumes: ["thumbnail"],
    emits: [],
    read: readThumbnailBlock,
    merge: (block) => ({ slot: "thumbnail", mode: "thumbnailCandidate", rank: block.rank }),
    mergeModes: { thumbnailCandidate: addThumbnailCandidate, thumbnail: addThumbnail },
    fromExif: getThumbnailBlockFromExif,
    brand: GROUP_BRAND
  };
  function readThumbnailBlock(block, ctx) {
    if (!ctx.tagFilter.shouldReturnTag("thumbnail", "Thumbnail")) {
      return void 0;
    }
    const parsed = filterTagsForParse("thumbnail", block.ifd1Tags, ctx.tagFilter);
    if (block.rank === "main") {
      return { tags: Thumbnail.get(block.dataView, parsed, block.tiffHeaderOffset, ctx.getBase64Image) };
    }
    if (ctx.hasEmbeddedThumbnailImage) {
      return void 0;
    }
    const lengthTag = parsed.JPEGInterchangeFormatLength;
    const copiedSize = ctx.copiedThumbnailSize || 0;
    const room = getInputSizeBound(ctx.dataView, EMBEDDED_THUMBNAIL_SIZE_PER_INPUT_SIZE, EMBEDDED_THUMBNAIL_SIZE_ALLOWANCE) - copiedSize;
    if (!(lengthTag && isNonNegativeInteger(lengthTag.value) && lengthTag.value <= room)) {
      return void 0;
    }
    const thumbnailTags = Thumbnail.get(block.dataView, parsed, block.tiffHeaderOffset, ctx.getBase64Image);
    if (!thumbnailTags.image) {
      return void 0;
    }
    ctx.copiedThumbnailSize = copiedSize + lengthTag.value;
    if (!block.decompressed) {
      ctx.hasEmbeddedThumbnailImage = true;
    }
    return { tags: thumbnailTags };
  }
  function isNonNegativeInteger(value) {
    return typeof value === "number" && value >= 0 && value % 1 === 0;
  }
  function addThumbnailCandidate(tags, block, context) {
    context.thumbnails.push({ rank: block.rank, thumbnail: block.tags });
    return tags;
  }
  function addThumbnail(tags, block, context) {
    removeThumbnailTag(tags);
    delete tags.thumbnail;
    const selected = getSelectedThumbnail(context);
    if (selected) {
      tags.thumbnail = selected;
    }
    return tags;
  }
  function getSelectedThumbnail(context) {
    if (!context.tagFilter.shouldReturnGroup("thumbnail") || !context.tagFilter.shouldReturnTag("thumbnail", "Thumbnail")) {
      return void 0;
    }
    return selectThumbnail(context.thumbnails);
  }
  function selectThumbnail(candidates) {
    const main = candidates.filter((candidate) => candidate.rank === "main")[0];
    if (main && hasImage(main.thumbnail)) {
      return main.thumbnail;
    }
    const embedded = candidates.filter((candidate) => candidate.rank === "embedded" && hasImage(candidate.thumbnail))[0];
    if (embedded) {
      return embedded.thumbnail;
    }
    return main ? main.thumbnail : void 0;
  }
  function hasImage(thumbnailTags) {
    return !!thumbnailTags && !!thumbnailTags.image;
  }
  function getThumbnailBlockFromExif(parsed, exif2) {
    return exif2.thumbnailIfdTags && {
      kind: "thumbnail",
      dataView: exif2.view,
      tiffHeaderOffset: exif2.tiffHeaderOffset,
      ifd1Tags: exif2.thumbnailIfdTags,
      decompressed: exif2.decompressed,
      rank: exif2.carried === "main" ? "main" : "embedded"
    };
  }
  var ExifReader = {
    load,
    loadView,
    errors: exifErrors
  };
  let defaultComposition;
  let defaultCompositionEntries;
  function load(data, options = {}) {
    if (options.length === "auto") {
      validateAutoOptions(options);
      return makeLoadAuto(loadFromData)(data, options);
    }
    if (isFilePathOrURL(data) || isBrowserFileObject(data)) {
      assertPromiseSupport();
      const loadFileFunction = isFilePathOrURL(data) ? loadFile : loadFileObject;
      const asyncOptions = objectAssign({}, options, { async: true });
      return loadFileFunction(data, asyncOptions).then((fileContents) => loadFromData(fileContents, asyncOptions));
    }
    return loadFromData(data, options);
  }
  function loadFromData(data, options) {
    return loadView(getDataViewFromBytes(data), options);
  }
  function loadView(dataView, options = {}) {
    return readView(getDefaultComposition(), dataView, options, getEnvironment());
  }
  function getDefaultComposition() {
    const tables = getDefaultTables();
    const entries = getTableEntries(tables);
    if (defaultComposition === void 0 || !haveSameItems(entries, defaultCompositionEntries)) {
      defaultComposition = Composition.createComposition(tables);
      defaultComposition.isHiddenInSyncMode = createIsHiddenInSyncMode(tables.formats);
      {
        defaultComposition.mergeModes = objectAssign(/* @__PURE__ */ Object.create(null), defaultComposition.mergeModes, { thumbnail: addThumbnailWithAlias });
      }
      defaultCompositionEntries = entries;
    }
    return defaultComposition;
  }
  function addThumbnailWithAlias(tags, block, context) {
    removeThumbnailTag(tags);
    const selected = getSelectedThumbnail(context);
    if (selected) {
      tags.Thumbnail = selected;
      if (!Object.prototype.hasOwnProperty.call(tags, "thumbnail")) {
        Object.defineProperty(tags, "thumbnail", { value: selected, writable: true, configurable: true });
      }
    }
    return tags;
  }
  function getEnvironment() {
    return {
      getDomParser: DOMParser$1.get,
      getBase64Image,
      createTagFilter
    };
  }
  function getDefaultTables() {
    return {
      formats: [
        tiff,
        {
          header: jpegHeader,
          readers: [
            file,
            jfif
          ]
        },
        {
          header: pngHeader,
          readers: [
            pngFile,
            pngText,
            pngChunk
          ]
        },
        heic,
        avif,
        jxl,
        webp,
        gif,
        xml
      ].filter(Boolean),
      groups: [
        exif,
        iptc,
        xmp,
        icc,
        mpf,
        photoshop,
        makerNotes,
        thumbnail,
        gps,
        composite
      ].filter(Boolean)
    };
  }
  function getTableEntries({ formats, groups }) {
    let entries = [];
    for (let i = 0; i < formats.length; i++) {
      entries = entries.concat([formats[i].header], formats[i].readers);
    }
    return entries.concat(groups);
  }
  function haveSameItems(items, otherItems) {
    if (items.length !== otherItems.length) {
      return false;
    }
    for (let i = 0; i < items.length; i++) {
      if (items[i] !== otherItems[i]) {
        return false;
      }
    }
    return true;
  }
  function exifLocal(dt, subsec) {
    if (!dt) return;
    const m = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(dt.trim());
    if (!m) return;
    const [, y, mo, d, h, mi, s] = m;
    const yr = +y;
    if (yr < 1990 || yr > 2100 || +mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59 || +s > 60) return;
    if (y === "2000" && mo === "01" && d === "01") return;
    const ms = subsec && /^\d+$/.test(subsec.trim()) ? "." + (subsec.trim() + "00").slice(0, 3) : "";
    const sec = +s > 59 ? "59" : s;
    const out = `${y}-${mo}-${d}T${h}:${mi}:${sec}${ms}`;
    return Number.isFinite(Date.parse(out + "Z")) && (/* @__PURE__ */ new Date(out + "Z")).getUTCDate() === +d ? out : void 0;
  }
  function parseOffset(s) {
    const m = s && /^([+-])(\d{2}):?(\d{2})$/.exec(s.trim());
    if (!m) return;
    const v = (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]);
    return v >= -12 * 60 && v <= 14 * 60 ? v : void 0;
  }
  function gpsUtc(date, time) {
    if (!date || !time) return;
    const d = /^(\d{4}):(\d{2}):(\d{2})/.exec(date.trim());
    const t = /^(\d{1,2}):(\d{1,2}):(\d{1,2}(?:\.\d+)?)/.exec(time.trim());
    if (!d || !t) return;
    const ms = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], 0) + Math.round(parseFloat(t[3]) * 1e3);
    return Number.isFinite(ms) && +d[1] > 1990 ? ms : void 0;
  }
  const EXT = {
    heic: "heic",
    heif: "heic",
    hif: "heic",
    jpg: "jpeg",
    jpeg: "jpeg",
    jfif: "jpeg",
    png: "png",
    webp: "webp",
    avif: "avif",
    gif: "gif",
    mov: "video",
    mp4: "video",
    m4v: "video",
    "3gp": "video",
    avi: "video",
    mkv: "video",
    webm: "video"
  };
  function kindByName(name) {
    const ext = name.split(".").pop()?.toLowerCase() ?? "";
    return EXT[ext] ?? "other";
  }
  function kindByBytes(b) {
    if (b.length < 12) return;
    if (b[0] === 255 && b[1] === 216 && b[2] === 255) return "jpeg";
    if (b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71) return "png";
    if (b[0] === 82 && b[1] === 73 && b[2] === 70 && b[3] === 70 && b[8] === 87 && b[9] === 69 && b[10] === 66 && b[11] === 80) return "webp";
    if (b[0] === 71 && b[1] === 73 && b[2] === 70) return "gif";
    const box = String.fromCharCode(b[4], b[5], b[6], b[7]);
    if (box === "ftyp") {
      const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
      const head = String.fromCharCode(...b.subarray(8, Math.min(b.length, 40)));
      if (/avif|avis/.test(head) && !/heic|heix/.test(head)) return "avif";
      if (/^(heic|heix|heim|heis|hevc|hevx|mif1|msf1|heif)$/.test(brand)) return "heic";
      if (/^(avif|avis)$/.test(brand)) return "avif";
      return "video";
    }
  }
  const str = (t) => t?.description !== void 0 ? String(t.description).replace(/\0/g, "").trim() || void 0 : void 0;
  const num = (t) => {
    if (!t) return;
    const v = t.value;
    if (typeof v === "number") return v;
    if (Array.isArray(v) && typeof v[0] === "number") return v.length === 2 && typeof v[1] === "number" && Number.isInteger(v[0]) ? v[0] / (v[1] || 1) : v[0];
    if (Array.isArray(v) && Array.isArray(v[0])) return v[0][0] / (v[0][1] || 1);
    const n = parseFloat(String(t.description));
    return Number.isFinite(n) ? n : void 0;
  };
  const HEAD = 256 * 1024;
  async function readMeta(file2) {
    let kind = kindByName(file2.name);
    let buf;
    try {
      buf = await file2.slice(0, Math.min(file2.size, HEAD)).arrayBuffer();
    } catch (e) {
      return { kind, meta: {}, error: "unreadable" };
    }
    kind = kindByBytes(new Uint8Array(buf, 0, Math.min(64, buf.byteLength))) ?? kind;
    if (kind === "video" || kind === "other") return { kind, meta: {} };
    let tags = parse(buf);
    if (!tags?.exif?.DateTimeOriginal && file2.size > HEAD && file2.size < 8e7) {
      try {
        const full = await file2.arrayBuffer();
        tags = parse(full) ?? tags;
      } catch {
      }
    }
    if (!tags) return { kind, meta: {}, error: kind === "png" || kind === "gif" ? void 0 : "nometa" };
    return { kind, meta: extract(tags, kind) };
  }
  function parse(buf) {
    try {
      return ExifReader.load(buf, { expanded: true, excludeTags: { mpf: true } });
    } catch {
      return void 0;
    }
  }
  function extract(t, kind) {
    const e = t.exif ?? {};
    const g = t.gps ?? {};
    const m = {};
    m.local = exifLocal(str(e.DateTimeOriginal) ?? str(e.CreateDate) ?? str(e.DateTimeDigitized), str(e.SubSecTimeOriginal)) ?? exifLocal(xmpDate(t));
    m.offsetMin = parseOffset(str(e.OffsetTimeOriginal) ?? str(e.OffsetTime));
    m.gpsUtc = gpsUtc(str(e.GPSDateStamp), gpsTime(e.GPSTimeStamp));
    if (typeof g.Latitude === "number" && typeof g.Longitude === "number" && Number.isFinite(g.Latitude) && Number.isFinite(g.Longitude) && Math.abs(g.Latitude) <= 90 && Math.abs(g.Longitude) <= 180 && !(Math.abs(g.Latitude) < 1e-6 && Math.abs(g.Longitude) < 1e-6)) {
      m.lat = g.Latitude;
      m.lng = g.Longitude;
      if (Number.isFinite(g.Altitude)) m.alt = g.Altitude;
    }
    m.gpsError = num(e.GPSHPositioningError);
    m.direction = num(e.GPSImgDirection);
    m.make = str(e.Make);
    m.model = str(e.Model);
    m.lens = str(e.LensModel);
    m.software = str(e.Software);
    const ori = num(e.Orientation);
    m.orientation = ori && ori >= 1 && ori <= 8 ? ori : void 0;
    const f = t.file ?? {};
    m.width = num(e.PixelXDimension) ?? num(f["Image Width"]) ?? num(e.ImageWidth);
    m.height = num(e.PixelYDimension) ?? num(f["Image Height"]) ?? num(e.ImageLength);
    m.uniqueId = str(e.ImageUniqueID);
    const comment = str(e.UserComment) ?? "";
    m.isScreenshot = /screenshot/i.test(comment) || kind === "png" && !m.make;
    const th = t.Thumbnail;
    if (th?.image && th.image.byteLength > 800 && th.image.byteLength < 2e5) m.thumb = th.image.slice(0);
    return m;
  }
  function gpsTime(t) {
    if (!t) return;
    const v = t.value;
    if (Array.isArray(v) && v.length === 3 && Array.isArray(v[0])) {
      const p = v.map(([a, b]) => a / (b || 1));
      return `${p[0]}:${p[1]}:${p[2]}`;
    }
    return str(t);
  }
  function xmpDate(t) {
    const x = t.xmp ?? {};
    const d = str(x.DateTimeOriginal) ?? str(x.DateCreated) ?? str(x.CreateDate);
    return d?.replace(/-/g, ":").replace("T", " ");
  }
  self.onmessage = async (e) => {
    const { id, input } = e.data;
    try {
      self.postMessage({ id, result: await readMeta(input) });
    } catch (err) {
      self.postMessage({ id, error: String(err?.message ?? err) });
    }
  };
  self.postMessage({ ready: true });
})();
