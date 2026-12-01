# dsh-image-splitter

Split an oversized image into tiles the DSH attachment pipeline accepts — paste, drag, or pick a
huge screenshot and it just goes through.

DeepSeek Harness rejects an attachment whose width or height exceeds the deployment image policy:

> Image sides must be at most **10000** px; downscale it and try again
> 图片宽高不能超过 **10000** px，请缩小后重试

The prompt is gone either way: the image is already on your screen and you cannot send it. This
plugin takes over image intake in the composer and cuts such an image into tiles before upload.

![How it works](docs/how-it-works.svg)

## What it actually does

- **Only when it would be refused.** A compliant image is never intercepted: its dimensions are read
  synchronously from the header (PNG `IHDR`, JPEG `SOF`, GIF screen descriptor, WebP `VP8/VP8L/VP8X`),
  and unless the policy would reject it the native handler keeps the untouched event.
- **Delivery is verified.** The synthetic paste is dispatched at a non-editable ancestor, because the
  conversation's document-level intake ignores pastes originating inside a `contenteditable`. If no
  handler takes the tiles, the original files are delivered instead — the worst case is the stock
  "image too large" message, never a paste that silently disappears.
- **2048 px tiles by default.** DSH normalizes stored images to fit 2048×2048, so a tile at that
  size arrives at the model with native detail instead of being resampled.
- **One overview tile first.** A downscaled whole-image copy (1024 px) is placed ahead of the
  tiles, so the model sees the global layout before the detail.
- **Never fails a send.** If a raster is too large to decode in the page, or the tile plan would
  exceed the per-message attachment cap, it falls back to a single downscaled image instead of
  producing an error.
- **Three intake paths.** Paste (`Ctrl+V`), drag and drop, and the attachment button.

## Install

From the plugin market: search for `dsh-image-splitter` and install it.

From a local checkout instead, point Plugin Manager at this directory (it links the folder into the
profile and adds the bundle row). Either way, reload the Web page once after installing so the new
Web module is fetched.

## Configuration

Edit `DEFAULTS` at the top of [`client.js`](client.js) and reload the page.

| Field | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Turn interception off; native intake returns immediately. |
| `interceptUnknown` | `false` | Also intercept images whose header the parser cannot read. |
| `tileSize` | `2048` | Max side of one tile. Larger → fewer images, less detail; smaller → sharper, more tokens. |
| `splitAboveSide` | `8192` | Split when the longer side exceeds this (host `maxImageDimension`). |
| `splitAbovePixels` | `64000000` | Split when `width × height` exceeds this (host `maxImagePixels`). |
| `splitAboveBytes` | `20971520` | Split when the encoded file exceeds this (host `maxImageBytes`). |
| `maxTiles` | `16` | Most tiles per image; beyond it tiles are enlarged instead. |
| `maxTileSide` | `8192` | Hard ceiling for a tile side. |
| `maxAttachments` | `20` | Per-message attachment cap (host `maxImagesPerMessage`). |
| `overview` | `true` | Emit the downscaled whole-image tile. |
| `overviewMaxSide` | `1024` | Long side of the overview tile. |
| `format` | `'auto'` | `auto` keeps PNG sources lossless and encodes the rest as JPEG. |
| `quality` | `0.92` | JPEG quality. |
| `status` | `true` | Show the status pill while splitting. |
| `debug` | `false` | Log `[image-splitter]` lines to the console. Set `true` when diagnosing. |

## Troubleshooting

Set `debug: true` in `client.js`, reload, then in the console filter `[image-splitter]`:

- `intake listeners installed` — the module is live.
- `paste seen image/png:123456B` → `paste left to the native handler (nothing oversized)` — a
  compliant image, deliberately untouched.
- `intercepting paste …` → `split big.png 11000x3000 into 12 tile(s) + overview` → `status: 已切割为
  13 张图片` — the full path ran.
- `status: 已按原图发送` or `status: 没能送进输入框…` — delivery failed; the tiles were refused and the
  original was sent instead (or nothing could be delivered).

`window.__dshImageSplitter.config` shows the values in effect; `window.__dshImageSplitter.triage(files)`
runs only the synchronous decision step on any `File` list, and `plan(files)` runs the whole plan.
- If interception ever interferes with normal pasting, set `enabled: false` (or disable the plugin)
  and native intake is back immediately.

## Compatibility

- Declares `engines.dsh: ">=0.2.0-0 <0.3.0"`; developed and verified against `0.2.1-rc.3`.
- Image intake in that build runs at the document level and ignores pastes whose origin sits inside
  a `contenteditable`, while the editor's paste command only inserts text. The synthetic paste is
  therefore aimed at a non-editable ancestor; both drop and paste were verified end to end on a
  1260×18535 screenshot.
- Uses only public extension points: a `shell.overlay` slot entry, `ctx.effect`, and DOM listeners.
  It registers no tool, command, or Host service, and shares no slot id with the shipped UI.
- Reads the attachment policy nowhere at runtime: the thresholds above mirror the shipped defaults.
  Point them at your deployment's values if it overrides `@deepseek-ai/dsh-attachment-local`.

## Development

```bash
node test/pipeline.test.mjs
```

The test loads `client.js` with DOM stubs and drives the installed listeners against real PNG
fixtures: header-only probing, the 12-tile grid, overview-first ordering, one decode per image,
pass-through for small images, text preservation, the drop path, and the loop guard on synthetic
events. It does not exercise the browser's `ClipboardEvent` delivery — that needs a real page.

## License

MIT.
