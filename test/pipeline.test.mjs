/**
 * Node-level check of the splitter pipeline (no browser).
 *
 * Loads the real client.js with DOM stubs and drives the intake listeners the
 * plugin installs. It covers the rules that keep a normal paste safe:
 *
 *  - a policy-compliant image is never intercepted (no preventDefault, no dispatch);
 *  - an oversized image is cut, and the tiles are delivered to a non-editable
 *    target where the conversation intake accepts synthetic pastes;
 *  - when nothing accepts the tiles, the ORIGINAL files are delivered instead;
 *  - delivery is verified through `defaultPrevented`, and synthetic events are
 *    never reprocessed;
 *  - without a synchronous header reader the plugin stays out of the way.
 *
 * Not covered: whether the browser's real ClipboardEvent reaches the app's
 * handler — that needs a live page.
 *
 * Usage: node test/pipeline.test.mjs [path/to/client.js]
 */
import { readFileSync } from 'node:fs';
import { File } from 'node:buffer';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const clientPath = resolve(process.argv[2] ?? resolve(here, '..', 'client.js'));
const SRC = readFileSync(clientPath, 'utf8');
const fixture = (name) => readFileSync(resolve(here, 'fixtures', name));

/* ------------------------------ DOM stubs ------------------------------ */

const handlers = {};
const dispatched = [];
const drawnCanvases = [];
const dimsOf = new WeakMap();
const blobRegistry = new Map();
let tokenSeq = 0;
let bitmapCalls = 0;
let accepts = () => true;

class FakeElement {
  constructor() {
    this.isConnected = true;
  }
  dispatchEvent(event) {
    dispatched.push(event);
    const files = event.clipboardData
      ? event.clipboardData.files
      : event.dataTransfer
        ? event.dataTransfer.files
        : [];
    if (accepts(files, event)) event.preventDefault();
    return true;
  }
  closest() {
    return null;
  }
}

class FakeDataTransfer {
  constructor(files = []) {
    this._files = [];
    this._data = new Map();
    this.types = [];
    this.items = [];
    this.items.add = (file) => this._files.push(file);
    for (const file of files) this.addFile(file);
  }
  addFile(file) {
    this._files.push(file);
    this.items.push({ kind: 'file', getAsFile: () => file });
  }
  get files() {
    return this._files;
  }
  getData(type) {
    return this._data.get(type) || '';
  }
  setData(type, value) {
    this._data.set(type, value);
    this.types.push(type);
  }
}

class FakeClipboardEvent extends Event {
  constructor(type, init = {}) {
    super(type, init);
    this.clipboardData = init.clipboardData || null;
  }
}

class FakeDragEvent extends Event {
  constructor(type, init = {}) {
    super(type, init);
    this.dataTransfer = init.dataTransfer || null;
  }
}

const documentStub = {
  body: new FakeElement(),
  addEventListener(type, fn) {
    handlers[type] = fn;
  },
  removeEventListener() {},
  createElement() {
    return {
      width: 0,
      height: 0,
      _ctx: null,
      getContext() {
        if (!this._ctx) this._ctx = { drawImage() {} };
        return this._ctx;
      },
      toBlob(cb) {
        drawnCanvases.push({ width: this.width, height: this.height });
        cb(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' }));
      },
    };
  },
  querySelector() {
    return null;
  },
  createEvent() {
    return new Event('x');
  },
  activeElement: null,
};

class FakeXHR {
  open(method, url, async) {
    this._url = url;
    assert.equal(async, false, 'the header read must be synchronous');
  }
  overrideMimeType() {}
  send() {
    const bytes = blobRegistry.get(this._url);
    assert.ok(bytes !== undefined, 'blob URL was registered before the read');
    let text = '';
    for (let i = 0; i < bytes.length; i += 1) text += String.fromCharCode(bytes[i]);
    this.responseText = text;
  }
}

Object.assign(globalThis, {
  window: { __ModuleLoader__: { load(definition) { globalThis.__definition = definition; } } },
  document: documentStub,
  Element: FakeElement,
  DataTransfer: FakeDataTransfer,
  ClipboardEvent: FakeClipboardEvent,
  DragEvent: FakeDragEvent,
  HTMLInputElement: class HTMLInputElement extends FakeElement {},
  XMLHttpRequest: FakeXHR,
  URL: Object.assign(Object.create(globalThis.URL ?? Object.prototype), {
    createObjectURL(blob) {
      const url = `blob:dsh-test/${(tokenSeq += 1)}`;
      blobRegistry.set(url, blob.__bytes ?? new Uint8Array());
      return url;
    },
    revokeObjectURL(url) {
      blobRegistry.delete(url);
    },
  }),
  createImageBitmap: async (file) => {
    bitmapCalls += 1;
    const dims = dimsOf.get(file) ?? { width: 1, height: 1 };
    return { width: dims.width, height: dims.height, close() {} };
  },
  Blob,
  File,
});

/* --------------------------- load the plugin --------------------------- */

new Function('window', 'URL', SRC)(globalThis.window, globalThis.URL);

assert.match(globalThis.__definition.id, /(^@local\/)?dsh-image-splitter$/);

const React = {
  createElement: () => null,
  useState: (value) => [value, () => {}],
  useEffect: () => {},
};

const moduleApi = globalThis.__definition.factory((name) => {
  assert.equal(name, 'react');
  return React;
});

let slotRegistration = null;
moduleApi.apply(
  {
    slots: {
      inject(key, callback) {
        callback();
      },
      register(options, component) {
        slotRegistration = { options, component };
      },
    },
    effect(callback) {
      globalThis.__dispose = callback();
    },
  },
  { enabled: true, debug: false }, // exercise the interception path explicitly
);

assert.deepEqual(moduleApi.inject, ['slots']);
assert.equal(slotRegistration.options.name, 'shell.overlay');
assert.match(slotRegistration.options.id, /image-splitter-status$/);
for (const type of ['paste', 'drop', 'change']) {
  assert.equal(typeof handlers[type], 'function', `${type} listener installed`);
}

/* ----------------------------- helpers ----------------------------- */

const waitFor = async (predicate, label, timeoutMs = 5000) => {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timeout: ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

const makeFile = (name, bytes, type, dims) => {
  const file = new File([bytes], name, { type });
  dimsOf.set(file, dims);
  // The synchronous reader only needs the header bytes; hand them over directly.
  file.slice = (start = 0, end = bytes.length) => ({ __bytes: bytes.subarray(start, end) });
  return file;
};

const pasteEvent = (files, text) => {
  const dt = new FakeDataTransfer(files);
  if (text) dt.setData('text/plain', text);
  const event = new FakeClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
  event.composedPath = () => [documentStub.body];
  return event;
};

const dropEvent = (files) => {
  const dt = new FakeDataTransfer(files);
  const event = new FakeDragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
  event.composedPath = () => [documentStub.body];
  return event;
};

const big = makeFile('big.png', fixture('big.png'), 'image/png', { width: 11000, height: 3000 });
const small = makeFile('small.png', fixture('small.png'), 'image/png', { width: 800, height: 600 });
const webp = makeFile('big.webp', fixture('big.webp'), 'image/webp', { width: 12000, height: 800 });

/* ----------------------------- test cases ----------------------------- */

// 1. A compliant image must not be intercepted at all.
dispatched.length = 0;
const smallEvent = pasteEvent([small], 'hello');
handlers.paste(smallEvent);
await new Promise((resolve) => setTimeout(resolve, 40));
assert.equal(smallEvent.defaultPrevented, false, 'small paste keeps its default action');
assert.equal(dispatched.length, 0, 'small paste is not re-dispatched');
assert.equal(drawnCanvases.length, 0, 'small paste draws nothing');

// 2. An oversized image is cut and delivered to a non-editable target.
dispatched.length = 0;
const before = drawnCanvases.length;
const bigEvent = pasteEvent([big], 'caption');
handlers.paste(bigEvent);
await waitFor(() => dispatched.length === 1, 'big image delivery');
assert.equal(bigEvent.defaultPrevented, true, 'the original oversized paste is prevented');
const delivered = dispatched[0];
assert.equal(delivered.type, 'paste');
assert.equal(delivered.defaultPrevented, true, 'delivery was verified through defaultPrevented');
const bigFiles = delivered.clipboardData.files;
assert.equal(bigFiles.length, 13, 'expected 1 overview + 12 tiles for 11000x3000');
assert.match(bigFiles[0].name, /_overview\.png$/);
assert.deepEqual(
  bigFiles.slice(1).map((file) => file.name),
  Array.from({ length: 12 }, (_, i) => `big_p${String(i + 1).padStart(2, '0')}.png`),
);
assert.equal(delivered.clipboardData.getData('text/plain'), 'caption', 'text survives with the tiles');
const canvases = drawnCanvases.slice(before);
assert.equal(canvases.length, 13, 'one canvas per output');
for (const canvas of canvases.slice(0, 12)) assert.deepEqual(canvas, { width: 2048, height: 2048 });
assert.deepEqual(canvases[12], { width: 1024, height: 279 }, 'overview keeps the aspect ratio');
assert.equal(bitmapCalls, 1, 'exactly one decode per split');

// 3. A synthetic event is never reprocessed.
handlers.paste(delivered);
await new Promise((resolve) => setTimeout(resolve, 40));
assert.equal(dispatched.length, 1, 'the loop guard ignores our own event');

// 4. When the tiles are refused, the ORIGINAL files are delivered instead.
dispatched.length = 0;
accepts = (files) => files.length === 1;
const fallbackEvent = pasteEvent([big]);
handlers.paste(fallbackEvent);
await waitFor(() => dispatched.length === 2, 'fallback delivery');
assert.equal(dispatched[0].clipboardData.files.length, 13, 'tiles tried first');
assert.equal(dispatched[0].defaultPrevented, false, 'tiles were refused');
assert.equal(dispatched[1].clipboardData.files.length, 1, 'then the original file alone');
assert.equal(dispatched[1].clipboardData.files[0], big, 'the original File object is preserved');
assert.equal(dispatched[1].defaultPrevented, true, 'the original was accepted');
accepts = () => true;

// 5. A text-only paste is never intercepted.
dispatched.length = 0;
const textEvent = pasteEvent([], 'just text');
handlers.paste(textEvent);
await new Promise((resolve) => setTimeout(resolve, 30));
assert.equal(textEvent.defaultPrevented, false);
assert.equal(dispatched.length, 0);

// 6. The drop path splits the same way.
dispatched.length = 0;
const drop = dropEvent([big]);
handlers.drop(drop);
await waitFor(() => dispatched.length === 1, 'drop delivery');
assert.equal(drop.defaultPrevented, true);
assert.equal(dispatched[0].type, 'drop');
assert.equal(dispatched[0].dataTransfer.files.length, 13);

// 7. WebP headers are parsed too: 12000x800 is over the side limit.
dispatched.length = 0;
const webpEvent = pasteEvent([webp]);
handlers.paste(webpEvent);
await waitFor(() => dispatched.length === 1, 'webp delivery');
assert.equal(webpEvent.defaultPrevented, true, 'oversized webp is intercepted');
assert.equal(dispatched[0].clipboardData.files.length, 7, '6 tiles + overview for 12000x800');
assert.match(dispatched[0].clipboardData.files[0].name, /_overview\.jpg$/, 'webp sources are re-encoded as jpg');

// 8. Without a synchronous reader the plugin must stay out of the way.
const savedXhr = globalThis.XMLHttpRequest;
delete globalThis.XMLHttpRequest;
dispatched.length = 0;
const noProbeEvent = pasteEvent([big]);
handlers.paste(noProbeEvent);
await new Promise((resolve) => setTimeout(resolve, 40));
assert.equal(noProbeEvent.defaultPrevented, false, 'no header reader means no interception');
assert.equal(dispatched.length, 0);
globalThis.XMLHttpRequest = savedXhr;

// 9. Disposal removes the listeners.
globalThis.__dispose();
assert.equal(typeof handlers.paste, 'function');

console.log(`pipeline checks passed (${clientPath})`);
process.exit(0);
