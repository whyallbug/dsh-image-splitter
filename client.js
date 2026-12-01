/**
 * DSH image splitter — Web client module.
 *
 * DeepSeek Harness rejects an attachment whose width or height exceeds the
 * deployment image policy (`maxImageDimension`, `maxImagePixels`,
 * `maxImageBytes`) with "图片宽高不能超过 {size}px，请缩小后重试". That check
 * runs after the composer uploads the file, so image intake is the only place
 * to fix it.
 *
 * Three rules keep this plugin from ever swallowing a normal paste:
 *
 * 1. Decide synchronously. The first bytes of every pasted image are read with
 *    a synchronous ranged read and parsed (PNG/JPEG/GIF/WebP), so an image that
 *    the policy would accept is never intercepted at all — the native handler
 *    sees the untouched event.
 * 2. Deliver where the composer accepts files. The synthetic paste is
 *    dispatched at a non-editable ancestor, because the conversation's
 *    document-level intake ignores pastes whose origin is inside a
 *    contenteditable (the editor itself only inserts text).
 * 3. Verify delivery. `defaultPrevented` after dispatch means some handler took
 *    the files. If no candidate takes them, the ORIGINAL files are delivered
 *    instead, so the worst case is the stock "image too large" message rather
 *    than a paste that silently vanishes.
 */
window.__ModuleLoader__.load({
  id: 'dsh-image-splitter',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const DEFAULTS = {
      enabled: true,
      /** Intercept images whose header could not be parsed (unknown container). */
      interceptUnknown: false,
      /** One tile's maximum side. 2048 matches the stored-image normalization cap. */
      tileSize: 2048,
      /** Split when the longer side exceeds this (Host `maxImageDimension`). */
      splitAboveSide: 8192,
      /** Split when width*height exceeds this (Host `maxImagePixels`). */
      splitAbovePixels: 64000000,
      /** Split when the encoded file exceeds this (Host `maxImageBytes`). */
      splitAboveBytes: 20971520,
      /** Upper bound on tiles per image; a larger plan enlarges the tiles instead. */
      maxTiles: 16,
      /** Hard ceiling for one tile's side, whatever `maxTiles` asks for. */
      maxTileSide: 8192,
      /** Attachment count the composer accepts per message (Host `maxImagesPerMessage`). */
      maxAttachments: 20,
      /** Also send one downscaled whole-image tile so the model keeps the global view. */
      overview: true,
      overviewMaxSide: 1024,
      /** 'auto' keeps PNG sources lossless and encodes everything else as JPEG. */
      format: 'auto',
      quality: 0.92,
      /** Show a short status pill while splitting. */
      status: true,
      debug: false,
    };

    const CFG = Object.assign({}, DEFAULTS);

    const MARK = '__dshImageSplitter';
    const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
    /** The intake handler skips pastes whose origin is inside one of these. */
    const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
    /** Enough header bytes for PNG/GIF/WebP and for JPEG's first frame marker. */
    const HEADER_BYTES = 131072;

    const log = (...args) => {
      if (CFG.debug) console.log('[image-splitter]', ...args);
    };

    /** Status copy follows the page language; the pill is the only visible text. */
    const TEXT = {
      zh: {
        splitting: (w, h, n) => `正在切割 ${w}×${h} → ${n} 张…`,
        split: (n) => `已切割为 ${n} 张图片`,
        tooLarge: (w, h) => `图片 ${w}×${h} 过大，已缩放为合规尺寸`,
        failed: '切割失败，已缩放为合规尺寸',
        undeliverable: '这张图没能送进输入框，请用附件按钮手动添加',
        reverted: '切割结果没能送进输入框，已按原图发送',
      },
      en: {
        splitting: (w, h, n) => `Splitting ${w}×${h} into ${n} tiles…`,
        split: (n) => `Split into ${n} images`,
        tooLarge: (w, h) => `${w}×${h} is too large to tile; sent one downscaled image`,
        failed: 'Splitting failed; sent one downscaled image',
        undeliverable: 'Could not hand this image to the composer; use the attachment button',
        reverted: 'Tiles could not be delivered; sent the original instead',
      },
    };

    function t() {
      const pageLang =
        typeof document !== 'undefined' && document.documentElement ? document.documentElement.lang : '';
      const lang = String(
        (typeof navigator !== 'undefined' && navigator.language) || pageLang || 'en',
      ).toLowerCase();
      return lang.startsWith('zh') ? TEXT.zh : TEXT.en;
    }

    /* ------------------------------------------------------------------ *
     * Status pill (rendered through `shell.overlay`, never raw DOM writes)
     * ------------------------------------------------------------------ */

    const status = { text: '', timer: 0 };
    const statusListeners = new Set();

    function notify(text, ms) {
      if (!CFG.status) return;
      if (CFG.debug) console.log('[image-splitter] status:', text);
      status.text = text;
      statusListeners.forEach((fn) => fn());
      if (status.timer) clearTimeout(status.timer);
      status.timer = setTimeout(() => {
        status.timer = 0;
        status.text = '';
        statusListeners.forEach((fn) => fn());
      }, ms === undefined ? 2600 : ms);
    }

    const PILL_STYLE = {
      position: 'fixed',
      left: '50%',
      bottom: '104px',
      transform: 'translateX(-50%)',
      zIndex: 1200,
      display: 'inline-flex',
      alignItems: 'center',
      gap: '8px',
      maxWidth: 'min(420px, 90vw)',
      padding: '7px 14px',
      borderRadius: '999px',
      border: '1px solid var(--dsw-alias-border-l1)',
      background: 'var(--dsw-alias-bg-overlay)',
      boxShadow: '0 8px 28px rgba(0, 0, 0, 0.18)',
      color: 'var(--dsw-alias-label-primary)',
      fontSize: '12px',
      lineHeight: '18px',
      pointerEvents: 'none',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    };

    function StatusPill() {
      const [text, setText] = React.useState(status.text);
      React.useEffect(() => {
        statusListeners.add(setText);
        setText(status.text);
        return () => statusListeners.delete(setText);
      }, []);
      if (!text) return null;
      return h('div', { role: 'status', style: PILL_STYLE }, text);
    }

    /* ------------------------------------------------------------------ *
     * Header parsing — dimensions without decoding the raster
     * ------------------------------------------------------------------ */

    function parseDimensions(bytes) {
      if (bytes.length < 16) return null;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

      // PNG: signature, then IHDR width/height at 16/20.
      if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
        if (bytes.length < 24) return null;
        return { width: view.getUint32(16), height: view.getUint32(20) };
      }

      // GIF: logical screen descriptor.
      if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
        if (bytes.length < 10) return null;
        return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
      }

      // JPEG: walk segments to the first start-of-frame.
      if (bytes[0] === 0xff && bytes[1] === 0xd8) {
        let i = 2;
        while (i + 9 <= bytes.length) {
          if (bytes[i] !== 0xff) {
            i += 1;
            continue;
          }
          const marker = bytes[i + 1];
          if (marker === 0xff) {
            i += 1;
            continue;
          }
          if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            i += 2;
            continue;
          }
          if (marker === 0xda) return null;
          const length = view.getUint16(i + 2);
          if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            return { height: view.getUint16(i + 5), width: view.getUint16(i + 7) };
          }
          i += 2 + length;
        }
        return null;
      }

      // WebP: RIFF container with VP8 / VP8L / VP8X payload.
      if (
        bytes.length > 30 &&
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
      ) {
        const fourcc = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
        if (fourcc === 'VP8X') {
          const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
          const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
          return { width, height };
        }
        if (fourcc === 'VP8 ') {
          if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
          return {
            width: view.getUint16(26, true) & 0x3fff,
            height: view.getUint16(28, true) & 0x3fff,
          };
        }
        if (fourcc === 'VP8L') {
          if (bytes[20] !== 0x2f) return null;
          const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
          return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
        }
      }

      return null;
    }

    /**
     * Read the first bytes of a File synchronously.
     *
     * A blob URL plus a synchronous XHR is the only way to read bytes in the
     * same task; it runs in a fraction of a millisecond for a local slice. Any
     * failure returns null, which means "do not intercept".
     */
    function readHeaderSync(file) {
      if (typeof XMLHttpRequest === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        return null;
      }
      let url = null;
      try {
        url = URL.createObjectURL(file.slice(0, HEADER_BYTES));
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, false);
        xhr.overrideMimeType('text/plain; charset=x-user-defined');
        xhr.send(null);
        const text = xhr.responseText || '';
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i) & 0xff;
        return bytes;
      } catch (error) {
        log('sync header read failed', error);
        return null;
      } finally {
        if (url !== null) {
          try {
            URL.revokeObjectURL(url);
          } catch (error) {
            /* nothing to clean up */
          }
        }
      }
    }

    /** Dimensions of a pasted image, decided before the event is released. */
    function probeDimensionsSync(file) {
      const bytes = readHeaderSync(file);
      if (bytes === null) return null;
      const dims = parseDimensions(bytes);
      if (!dims || !dims.width || !dims.height) return null;
      return dims;
    }

    /** Fallback probe for a raster whose header the sync read could not see. */
    async function probeDimensions(file) {
      const bytes = readHeaderSync(file);
      const dims = bytes === null ? null : parseDimensions(bytes);
      if (dims && dims.width > 0 && dims.height > 0) return dims;
      const bitmap = await createImageBitmap(file);
      try {
        return { width: bitmap.width, height: bitmap.height };
      } finally {
        if (typeof bitmap.close === 'function') bitmap.close();
      }
    }

    /* ------------------------------------------------------------------ *
     * Splitting
     * ------------------------------------------------------------------ */

    /** Evenly spaced tile offsets covering `total`, as in split_image.py. */
    function axisStarts(total, tile) {
      if (total <= tile) return [0];
      const count = Math.max(2, Math.ceil(total / tile));
      const span = total - tile;
      const starts = new Array(count);
      for (let k = 0; k < count; k += 1) starts[k] = Math.round((k * span) / (count - 1));
      return starts;
    }

    function planGrid(width, height) {
      const side = Math.max(width, height);
      const pixelCeiling = Math.floor(Math.sqrt(CFG.splitAbovePixels)) || CFG.maxTileSide;
      const hardMax = Math.max(256, Math.min(CFG.maxTileSide, pixelCeiling));
      let tile = Math.max(256, Math.min(CFG.tileSize, side));
      let xs = axisStarts(width, tile);
      let ys = axisStarts(height, tile);
      let guard = 0;
      while (xs.length * ys.length > CFG.maxTiles && tile < side && guard < 32) {
        tile = Math.min(side, Math.ceil(tile * 1.5));
        xs = axisStarts(width, tile);
        ys = axisStarts(height, tile);
        guard += 1;
      }
      if (tile > hardMax) {
        tile = hardMax;
        xs = axisStarts(width, tile);
        ys = axisStarts(height, tile);
      }
      return { tile, xs, ys };
    }

    function pickMime(file) {
      if (CFG.format === 'png') return 'image/png';
      if (CFG.format === 'jpeg') return 'image/jpeg';
      return file.type === 'image/png' || file.type === 'image/gif' ? 'image/png' : 'image/jpeg';
    }

    function baseName(name) {
      const stem = String(name || 'image').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');
      return stem.trim() === '' ? 'image' : stem.slice(0, 64);
    }

    function makeCanvas(width, height) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      return canvas;
    }

    function toBlob(canvas, mime) {
      return new Promise((resolve, reject) => {
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('canvas encoding failed'))),
          mime,
          CFG.quality,
        );
      });
    }

    function release(canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }

    function needsSplit(file, dim) {
      if (!dim) return false;
      const side = Math.max(dim.width, dim.height);
      return (
        side > CFG.splitAboveSide ||
        dim.width * dim.height > CFG.splitAbovePixels ||
        file.size > CFG.splitAboveBytes
      );
    }

    /** Whole image scaled to fit the policy: one attachment, reduced detail. */
    async function downscaleToFit(file, dim, mime) {
      const sideLimit = Math.min(CFG.splitAboveSide, CFG.maxTileSide);
      const scale = Math.min(
        1,
        sideLimit / Math.max(dim.width, dim.height),
        Math.sqrt(CFG.splitAbovePixels / (dim.width * dim.height)),
      );
      const width = Math.max(1, Math.round(dim.width * scale));
      const height = Math.max(1, Math.round(dim.height * scale));
      const bitmap = await createImageBitmap(file);
      try {
        const canvas = makeCanvas(width, height);
        canvas.getContext('2d').drawImage(bitmap, 0, 0, dim.width, dim.height, 0, 0, width, height);
        const blob = await toBlob(canvas, mime);
        release(canvas);
        return new File([blob], `${baseName(file.name)}_${width}x${height}.${EXT[mime]}`, {
          type: mime,
          lastModified: Date.now(),
        });
      } finally {
        if (typeof bitmap.close === 'function') bitmap.close();
      }
    }

    async function makeOverview(bitmap, dim, mime, stem) {
      const scale = Math.min(1, CFG.overviewMaxSide / Math.max(dim.width, dim.height));
      if (scale >= 1) return null;
      const width = Math.max(1, Math.round(dim.width * scale));
      const height = Math.max(1, Math.round(dim.height * scale));
      const canvas = makeCanvas(width, height);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, dim.width, dim.height, 0, 0, width, height);
      const blob = await toBlob(canvas, mime);
      release(canvas);
      return new File([blob], `${stem}_overview.${EXT[mime]}`, { type: mime, lastModified: Date.now() });
    }

    async function splitImage(file, dim, plan) {
      const mime = pickMime(file);
      const stem = baseName(file.name);
      const total = plan.xs.length * plan.ys.length;
      notify(t().splitting(dim.width, dim.height, total), 60000);
      const bitmap = await createImageBitmap(file);
      const tiles = [];
      try {
        for (let row = 0; row < plan.ys.length; row += 1) {
          for (let col = 0; col < plan.xs.length; col += 1) {
            const x = plan.xs[col];
            const y = plan.ys[row];
            const width = Math.min(plan.tile, dim.width - x);
            const height = Math.min(plan.tile, dim.height - y);
            const canvas = makeCanvas(width, height);
            canvas.getContext('2d').drawImage(bitmap, x, y, width, height, 0, 0, width, height);
            const blob = await toBlob(canvas, mime);
            release(canvas);
            const index = row * plan.xs.length + col + 1;
            const suffix = String(index).padStart(2, '0');
            tiles.push(
              new File([blob], `${stem}_p${suffix}.${EXT[mime]}`, {
                type: mime,
                lastModified: Date.now(),
              }),
            );
          }
        }
        const overview = CFG.overview ? await makeOverview(bitmap, dim, mime, stem) : null;
        log(`split ${file.name} ${dim.width}x${dim.height} into ${tiles.length} tile(s)${overview ? ' + overview' : ''}`);
        return { tiles, overview };
      } finally {
        if (typeof bitmap.close === 'function') bitmap.close();
      }
    }

    /* ------------------------------------------------------------------ *
     * Triage — decide synchronously whether to intercept at all
     * ------------------------------------------------------------------ */

    /**
     * Returns the image entries when the batch has to be intercepted, or null
     * when the native handler must keep the event untouched.
     */
    function triage(files) {
      const entries = [];
      for (const file of files) {
        if (!IMAGE_TYPES.includes(file.type)) continue;
        entries.push({ file, dims: probeDimensionsSync(file) });
      }
      if (entries.length === 0) return null;

      const known = entries.filter((entry) => entry.dims !== null);
      const oversized = known.filter((entry) => needsSplit(entry.file, entry.dims));
      if (oversized.length > 0) return entries;
      if (known.length < entries.length && CFG.interceptUnknown) return entries;
      if (known.length < entries.length && CFG.debug) {
        log('unparsed header, leaving the paste to the native handler');
      }
      return null;
    }

    /**
     * Turn an intercepted batch into the files the composer should receive.
     * Returns null when nothing needs splitting, so the caller re-delivers the
     * original content unchanged.
     */
    async function planIntake(files, entries) {
      const byFile = new Map(entries.map((entry) => [entry.file, entry.dims]));
      const targets = [];
      for (const entry of entries) {
        let dims = entry.dims;
        if (!dims) {
          try {
            dims = await probeDimensions(entry.file);
          } catch (error) {
            log('probe failed', entry.file.name, error);
          }
        }
        if (dims && needsSplit(entry.file, dims)) targets.push({ file: entry.file, dims });
      }
      if (targets.length === 0) return null;

      const produced = [];
      let overview = null;
      for (const target of targets) {
        const mime = pickMime(target.file);
        const plan = planGrid(target.dims.width, target.dims.height);
        const tileCount = plan.xs.length * plan.ys.length;
        // A raster the page cannot decode, or a plan the composer would refuse,
        // degrades to one downscaled image instead of failing the send.
        if (target.dims.width * target.dims.height > 150000000 || tileCount + 1 > CFG.maxAttachments) {
          notify(t().tooLarge(target.dims.width, target.dims.height));
          produced.push(await downscaleToFit(target.file, target.dims, mime));
          continue;
        }
        try {
          const result = await splitImage(target.file, target.dims, plan);
          produced.push(...result.tiles);
          overview = overview || result.overview;
        } catch (error) {
          log('split failed, falling back to downscale', error);
          notify(t().failed);
          produced.push(await downscaleToFit(target.file, target.dims, mime));
        }
      }
      if (produced.length === 0) return null;

      const replaced = new Set(targets.map((target) => target.file));
      const untouched = entries
        .map((entry) => entry.file)
        .filter((file) => !replaced.has(file));
      if (produced.length > 1) notify(t().split(produced.length + (overview ? 1 : 0)));
      return { overview, produced, untouched, others: files.filter((file) => !byFile.has(file)) };
    }

    /* ------------------------------------------------------------------ *
     * Delivery — dispatch, then verify that something took the files
     * ------------------------------------------------------------------ */

    function copyTransfer(source, files) {
      const out = new DataTransfer();
      if (source) {
        let types = [];
        try {
          types = Array.from(source.types || []);
        } catch (error) {
          types = [];
        }
        for (const type of types) {
          if (type === 'Files') continue;
          let value = '';
          try {
            value = source.getData(type);
          } catch (error) {
            value = '';
          }
          if (value) out.setData(type, value);
        }
      }
      for (const file of files) out.items.add(file);
      return out;
    }

    function orderedFiles(files, plan) {
      const list = [];
      if (plan.overview) list.push(plan.overview);
      list.push(...plan.produced);
      list.push(...plan.untouched);
      list.push(...plan.others);
      return list;
    }

    function stamp(event, dt) {
      event[MARK] = true;
      try {
        Object.defineProperty(event, 'clipboardData', { value: dt, configurable: true });
      } catch (error) {
        /* the constructor argument already carries it */
      }
      try {
        Object.defineProperty(event, 'dataTransfer', { value: dt, configurable: true });
      } catch (error) {
        /* the constructor argument already carries it */
      }
      return event;
    }

    function makePasteEvent(dt) {
      let event;
      try {
        event = new ClipboardEvent('paste', {
          clipboardData: dt,
          bubbles: true,
          cancelable: true,
          composed: true,
        });
      } catch (error) {
        event = document.createEvent('Event');
        event.initEvent('paste', true, true);
      }
      return stamp(event, dt);
    }

    function makeDropEvent(dt) {
      let event;
      try {
        event = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true });
      } catch (error) {
        event = document.createEvent('Event');
        event.initEvent('drop', true, true);
      }
      return stamp(event, dt);
    }

    /**
     * The intake handler ignores any paste whose origin is inside an editable
     * element, so aim just outside the editor: the nearest non-editable
     * ancestor, then the body (which still routes to the focused composer).
     * The editor root stays last for builds that handle files in the editor.
     */
    function pasteTargets(origin) {
      const list = [];
      const push = (element) => {
        if (element instanceof Element && element.isConnected && !list.includes(element)) list.push(element);
      };
      let node = origin instanceof Element ? origin : null;
      while (node && node.closest && node.closest(EDITABLE_SELECTOR) !== null) {
        node = node.parentElement;
      }
      push(node);
      push(document.body);
      push(origin instanceof Element ? origin : null);
      push(document.querySelector('[data-lexical-editor="true"]'));
      return list;
    }

    /** @returns whether a handler accepted the files (`defaultPrevented`). */
    function deliverPaste(files, source, origin) {
      for (const element of pasteTargets(origin)) {
        const event = makePasteEvent(copyTransfer(source, files));
        try {
          element.dispatchEvent(event);
        } catch (error) {
          log('paste dispatch failed', error);
          continue;
        }
        if (event.defaultPrevented) return true;
      }
      return false;
    }

    function deliverDrop(files, source, origin) {
      const list = [];
      if (origin instanceof Element && origin.isConnected) list.push(origin);
      list.push(document.body);
      for (const element of list) {
        const event = makeDropEvent(copyTransfer(source, files));
        try {
          element.dispatchEvent(event);
        } catch (error) {
          log('drop dispatch failed', error);
          continue;
        }
        if (event.defaultPrevented) return true;
      }
      return false;
    }

    function deliverChange(input, files) {
      try {
        input.files = copyTransfer(null, files).files;
      } catch (error) {
        log('could not set input.files', error);
        return false;
      }
      const event = new Event('change', { bubbles: true, cancelable: true });
      event[MARK] = true;
      input.dispatchEvent(event);
      return true;
    }

    /* ------------------------------------------------------------------ *
     * Intake listeners
     * ------------------------------------------------------------------ */

    function clipboardFiles(transfer) {
      const files = [];
      try {
        for (const item of Array.from(transfer.items || [])) {
          if (item.kind !== 'file') continue;
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      } catch (error) {
        log('clipboard read failed', error);
      }
      return files;
    }

    function onPaste(event) {
      if (event[MARK]) return;
      const dt = event.clipboardData;
      if (!dt) return;
      const files = clipboardFiles(dt);
      if (files.length === 0) return;
      log('paste seen', files.map((file) => `${file.type}:${file.size}B`).join(', '));
      const entries = triage(files);
      if (entries === null) {
        log('paste left to the native handler (nothing oversized)');
        return;
      }

      const origin = event.composedPath ? event.composedPath()[0] : event.target;
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
      log('intercepting paste', files.map((file) => `${file.name || 'clipboard'} ${file.size}B`).join(', '));

      void (async () => {
        let plan = null;
        try {
          plan = await planIntake(files, entries);
        } catch (error) {
          log('intake planning failed', error);
        }
        const out = plan === null ? files : orderedFiles(files, plan);
        if (deliverPaste(out, dt, origin)) return;
        if (plan !== null && out !== files && deliverPaste(files, dt, origin)) {
          notify(t().reverted);
          return;
        }
        notify(t().undeliverable, 5000);
      })();
    }

    function onDrop(event) {
      if (event[MARK]) return;
      const dt = event.dataTransfer;
      if (!dt) return;
      const files = Array.from(dt.files || []);
      if (files.length === 0) return;
      const entries = triage(files);
      if (entries === null) return;

      const origin = event.composedPath ? event.composedPath()[0] : event.target;
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
      log('intercepting drop', files.length, 'file(s)');

      void (async () => {
        let plan = null;
        try {
          plan = await planIntake(files, entries);
        } catch (error) {
          log('intake planning failed', error);
        }
        const out = plan === null ? files : orderedFiles(files, plan);
        if (deliverDrop(out, dt, origin)) return;
        if (plan !== null && out !== files && deliverDrop(files, dt, origin)) {
          notify(t().reverted);
          return;
        }
        notify(t().undeliverable, 5000);
      })();
    }

    function onChange(event) {
      if (event[MARK]) return;
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.type !== 'file') return;
      const files = Array.from(input.files || []);
      if (files.length === 0) return;
      const entries = triage(files);
      if (entries === null) return;

      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
      log('intercepting picker', files.length, 'file(s)');

      void (async () => {
        let plan = null;
        try {
          plan = await planIntake(files, entries);
        } catch (error) {
          log('intake planning failed', error);
        }
        const out = plan === null ? files : orderedFiles(files, plan);
        if (deliverChange(input, out)) return;
        notify(t().undeliverable, 5000);
      })();
    }

    const LISTENER_OPTIONS = { capture: true };

    function installListeners() {
      if (!CFG.enabled) {
        log('disabled by config; native intake untouched');
        return () => {};
      }
      document.addEventListener('paste', onPaste, LISTENER_OPTIONS);
      document.addEventListener('drop', onDrop, LISTENER_OPTIONS);
      document.addEventListener('change', onChange, LISTENER_OPTIONS);
      log('intake listeners installed');
      return () => {
        document.removeEventListener('paste', onPaste, LISTENER_OPTIONS);
        document.removeEventListener('drop', onDrop, LISTENER_OPTIONS);
        document.removeEventListener('change', onChange, LISTENER_OPTIONS);
      };
    }

    return {
      inject: ['slots'],
      apply(ctx, config) {
        if (config && typeof config === 'object') Object.assign(CFG, config);
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            { name: 'shell.overlay', id: 'dsh-image-splitter-status', order: 90, label: 'Image splitter status' },
            StatusPill,
          ),
        );
        ctx.effect(() => installListeners());
        // Inspection hook: run the same pipeline by hand from the dev console.
        ctx.effect(() => {
          if (typeof window === 'undefined') return () => {};
          window.__dshImageSplitter = {
            version: '0.1.0',
            config: CFG,
            triage: (files) => triage(Array.from(files || [])),
            plan: (files) => {
              const list = Array.from(files || []);
              const entries = triage(list) || list.map((file) => ({ file, dims: null }));
              return planIntake(list, entries);
            },
          };
          return () => {
            delete window.__dshImageSplitter;
          };
        });
      },
    };
  },
});
