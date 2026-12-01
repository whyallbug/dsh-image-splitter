# Changelog

## 0.1.0

First release. Splits an oversized pasted or dropped image into tiles the DSH
attachment pipeline accepts, so a >10000 px screenshot can be sent instead of
being rejected with "图片宽高不能超过 10000px，请缩小后重试".

- Intercept **paste**, **drop**, and the **file picker** in the composer.
- Decide **synchronously** from the image header (PNG `IHDR`, JPEG `SOF`, GIF
  screen descriptor, WebP `VP8`/`VP8L`/`VP8X`) whether the policy would reject
  the file. A compliant image is never intercepted: no `preventDefault`, no
  synthetic event, no decode.
- Cut oversized images at 2048 px per tile, the stored-image normalization cap,
  so tiles keep native detail instead of being resampled.
- Put one downscaled overview tile (1024 px) ahead of the tiles, so the model
  keeps the global view before the detail.
- Deliver the synthetic paste at a **non-editable** ancestor, because the
  conversation's document-level intake ignores pastes originating inside a
  `contenteditable`.
- Verify delivery through `defaultPrevented`; when nothing accepts the tiles,
  deliver the **original files** instead, and if even that fails, say so in the
  status pill. A paste is never silently lost.
- Degrade to a single downscaled image when a raster is too large to decode in
  the page, or when the tile plan would exceed the per-message attachment cap.
- Show a localized status pill through `shell.overlay`.
- Ship `test/pipeline.test.mjs`: DOM-stubbed checks over real PNG/WebP fixtures
  for the no-interception path, the 13-file split, verified delivery, the
  original-file fallback, the drop path, header parsing, and the loop guard.
