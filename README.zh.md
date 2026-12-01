# dsh-image-splitter · 大图自动切割

把超出限制的图片自动切成 DSH 附件管道能接收的切片：粘贴、拖入、点附件按钮都行，超大截图照发。

DSH 会拒绝超过部署图片策略的附件：

> 图片宽高不能超过 **10000** px，请缩小后重试
> Image sides must be at most **10000** px; downscale it and try again

图已经在你屏幕上了，却发不出去。这个插件接管输入框的图片入口，在上传前把这类图片切成多张。

![工作方式](docs/how-it-works.svg)

## 它做了什么

- **只在会被拒绝时才动手**：合规的图**完全不拦**——同步读文件头（PNG `IHDR`、JPEG `SOF`、GIF 屏幕描述符、WebP `VP8/VP8L/VP8X`）拿到宽高，不超限就把原事件原样交给原生处理，连 `preventDefault` 都不调。
- **投递有校验**：合成粘贴发往**非可编辑元素**（对话的文件摄入在 document 级监听里，且会跳过来源在 `contenteditable` 内的粘贴）；若没有处理者接收切片，就改投**原图**——最差回到“图片过大”的原始提示，绝不出现粘了没反应。
- **默认 2048px 切片**：DSH 存图会归一化到 2048×2048 以内，按 2048 切等于原始细节不被重采样。
- **先给一张整图预览**：缩放后的全图（1024px）排在切片前面，模型先看全局再看细节。
- **不会让发送失败**：页面里解不动的超大位图，或切片数会超过单条消息附件上限时，退化成一张缩放图，而不是报错。
- **三条入口**：粘贴（`Ctrl+V`）、拖拽、附件按钮。

## 安装

插件市场里搜 `dsh-image-splitter` 安装。

本地开发时，用「插件管理」指向这个目录（会把它链接进 profile 并写入 bundle 行）。装完刷新一次
Web 页面，让新的 Web 模块被加载。

## 配置

改 [`client.js`](client.js) 顶部的 `DEFAULTS`，然后刷新页面。

| 字段 | 默认 | 作用 |
| --- | --- | --- |
| `enabled` | `true` | 关掉拦截，立即恢复原生行为 |
| `interceptUnknown` | `false` | 连“读不出文件头”的图片也拦截（默认不拦，交给原生） |
| `tileSize` | `2048` | 单块最大边长。调大 → 张数少、细节少；调小 → 更清晰、更费 token |
| `splitAboveSide` | `8192` | 单边超过该值才切（对应 `maxImageDimension`） |
| `splitAbovePixels` | `64000000` | 像素数超过该值才切（`maxImagePixels`） |
| `splitAboveBytes` | `20971520` | 字节数超过该值才切（`maxImageBytes`） |
| `maxTiles` | `16` | 单图最多切几张；超了就放大切块 |
| `maxTileSide` | `8192` | 单块边长硬上限 |
| `maxAttachments` | `20` | 单条消息附件数上限（`maxImagesPerMessage`） |
| `overview` | `true` | 是否附带整图预览 |
| `overviewMaxSide` | `1024` | 预览图长边 |
| `format` | `'auto'` | `auto` 时 PNG/GIF 源保持 PNG，其余转 JPEG |
| `quality` | `0.92` | JPEG 质量 |
| `status` | `true` | 是否显示切割状态提示 |
| `debug` | `false` | 控制台打印 `[image-splitter]` 日志；排查时改成 `true` |

## 排查

先把 `client.js` 里的 `debug` 改成 `true` 并刷新，然后在控制台过滤 `[image-splitter]`：

- `intake listeners installed` —— 模块已生效。
- `paste seen image/png:123456B` → `paste left to the native handler (nothing oversized)` —— 合规图片，按设计**完全没拦**。
- `intercepting paste …` → `split big.png 11000x3000 into 12 tile(s) + overview` → `status: 已切割为 13 张图片` —— 全链路跑通。
- `status: 已按原图发送` 或 `status: 没能送进输入框…` —— 投递失败，已回退原图（或彻底无法投递）。

`window.__dshImageSplitter.config` 看当前生效参数；`triage(files)` 只跑同步判定，`plan(files)` 跑完整规划。
- 万一拦截影响了正常粘贴：把 `enabled` 设为 `false`（或停用插件）即可立刻恢复原生行为。

## 兼容性

- 声明 `engines.dsh: ">=0.2.0-0 <0.3.0"`，在 `0.2.1-rc.3` 上开发和验证。
- 只使用公开扩展点：一个 `shell.overlay` 槽条目、`ctx.effect`、DOM 监听；不注册工具、命令或 Host 服务，也不与自带 UI 抢任何 slot id。
- 运行时不读取附件策略，上面的阈值对齐出厂默认值；如果你的部署改过 `@deepseek-ai/dsh-attachment-local`，把阈值改成对应值即可。

## 开发

```bash
node test/pipeline.test.mjs
```

测试用 DOM 替身加载 `client.js`，对真实 PNG fixture 驱动已安装的监听器，覆盖：只读文件头测尺寸、12 块网格、预览优先顺序、每张图只解码一次、小图透传、文本保留、拖拽路径、合成事件防递归。**不覆盖**浏览器里 `ClipboardEvent` 的投递，那需要真实页面。

## 许可

MIT。
