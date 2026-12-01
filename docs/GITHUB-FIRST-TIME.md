# 第一次发 GitHub：从零到这个插件上架

写给没用过 GitHub 的人。全程三条主线：**① 代码放上 GitHub → ② 发到 npm → ③ 去 awesome 列表提一个 PR**。
每条都有「做完怎么确认」。

三个词先说清楚，后面就不会晕：

- **仓库（repository / repo）**：GitHub 上的一个文件夹，带版本历史。
- **提交（commit）**：一次存档。改了文件 → commit 一次，历史里就多一条。
- **PR（Pull Request）**：你改了别人的仓库，请求对方合并。市场列表就是这么收录的——你改一行，作者点合并，你的插件就进目录了。

---

## 里程碑 0：注册 GitHub 账号

1. 打开 <https://github.com/signup>，用邮箱注册，用户名会出现在仓库地址里（例如 `wyh` → `github.com/wyh/dsh-image-splitter`）。
2. 邮箱收验证邮件点一下。
3. 建议顺手开两步验证（Settings → Password and authentication → Two-factor authentication）。不发公开仓库可以先跳过，但后面提 PR 时 GitHub 会提醒。

**确认**：登录后右上角头像是你，能看到自己的 profile 页。

---

## 里程碑 1：把 `dsh-image-splitter` 文件夹放上 GitHub

### 路线 A：纯网页上传（今天就能发，零安装，推荐先用这条）

1. 右上角 `+` → **New repository**。
2. 填：
   - **Repository name**：`dsh-image-splitter`
   - **Description**：`Split oversized images into tiles the DSH attachment pipeline accepts.`（可不填）
   - 选 **Public**
   - **不要**勾 "Add a README file"（我们已经有 README.md，勾了会冲突）
3. **Create repository**。新仓库页面会显示 "Quick setup"，找 **uploading an existing file** 这个链接。
4. 打开资源管理器，进入 `C:\Users\wyh\Documents\deepseek-harness\default-workspace\dsh-image-splitter`，**全选里面的文件和文件夹**（`Ctrl+A`），拖进浏览器上传区。
   - 注意：拖的是**文件夹里面的内容**，不是文件夹本身。子目录（`locale/`、`docs/`、`test/`、`scripts/`）会被一起带上。
   - 如果 `docs/` 里显示成文件而不是文件夹，就先把 `docs` 单独拖一次，保持目录结构。
   - 根目录那个 `.gitignore` 是隐藏文件，很可能没被选中——**不影响发布**，漏了也无所谓；想补就在仓库页 `Add file → Create new file`，文件名填 `.gitignore`，内容三行：`node_modules/`、`*.tgz`、`.DS_Store`。
5. 下面 "Commit changes" 填 `feat: initial image splitter bundle`，点 **Commit changes**。

**确认**：仓库首页能看到 `package.json`、`client.js`、`README.md`，点进 `locale/` 能看到两个 json，一共 20 个文件（`.gitignore` 传不上去的话是 19 个）。

> 上传后 GitHub 会在仓库页右上角显示 **About**（齿轮图标）：填一句描述，**Topics** 里加 `dsh`、`dsh-plugin`、`deepseek-harness`、`image`。市场卡片和搜索会用到。

### 路线 B：装 GitHub Desktop（以后要频繁改代码再上这条）

它是官方图形客户端，自带 git，不需要单独装 git。

1. 装：<https://desktop.github.com/>（下载 → 双击 → 安装）。
2. 打开后 `Sign in to GitHub.com`，浏览器里授权。
3. 菜单 **File → Add local repository…**，选 `...\default-workspace\dsh-image-splitter`。
   - 它会说这不是 Git 仓库、问要不要在这里创建 → 点 **create a repository**。
4. 左侧会出现一批 "Changes"（所有文件），底部 Summary 填 `feat: initial image splitter bundle` → 点 **Commit to main**。
5. 顶部出现 **Publish repository** → 点开，**取消勾选** "Keep this code private" → **Publish repository**。

**确认**：浏览器打开 `https://github.com/你的用户名/dsh-image-splitter`，文件都在。

---

## 里程碑 2：发到 npm

市场读的是 npm 上的版本号，所以这步不能省。你的机器**已经装了 npm**，只是 PowerShell 禁止运行 `npm.ps1`，所以下面一律写 `npm.cmd`。

1. 注册 npm 账号：<https://www.npmjs.com/signup>，然后邮箱验证 + 按要求开两步验证（publish 时会强制）。
2. 在 PowerShell 里登录（会弹浏览器让你授权）：

   ```powershell
   npm.cmd login
   npm.cmd whoami          # 显示你的用户名就成功了
   ```

3. 先把包里 5 个 `TODO` 填掉（作者、仓库地址、版权人）。逐行改 `package.json` 和 `LICENSE` 即可，仓库地址用里程碑 1 里你自己的：

   ```json
   "author": "你的名字 <你的邮箱>",
   "repository": { "type": "git", "url": "git+https://github.com/你的用户名/dsh-image-splitter.git" },
   "homepage": "https://github.com/你的用户名/dsh-image-splitter#readme",
   "bugs": { "url": "https://github.com/你的用户名/dsh-image-splitter/issues" }
   ```

   改完要**同步到 GitHub**（路线 A：仓库里点文件 → 铅笔图标改 → Commit；路线 B：Desktop 里 Commit → Push）。

4. 跑测试再发：

   ```powershell
   cd C:\Users\wyh\Documents\deepseek-harness\default-workspace\dsh-image-splitter
   node test\pipeline.test.mjs        # 看到 pipeline checks passed
   npm.cmd publish --access public
   ```

5. 验证：

   ```powershell
   npm.cmd view dsh-image-splitter version     # 输出 0.1.0
   ```

**如果 `publish` 报名字被占用**（`403 ... already exists`）：

```powershell
node scripts\set-name.mjs @你的npm用户名/dsh-image-splitter
```

这个脚本会同时改 `package.json`、`client.js` 里的模块 id、`cordis.patch.yml` 的行名，三处必须一致。
带 `@` 的名字首次发布一定要 `--access public`，否则会被发成私有包（市场读不到）。

> npm 包名只能小写、不能有空格。发布后 5 分钟内可以 `npm.cmd unpublish 包名@版本 --force` 撤回重发；超过就别撤了，直接发新版本号。

---

## 里程碑 3：把插件加进市场列表（提 PR）

这一步就是在别人的仓库里改一行，然后请求合并。

1. 打开 <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin>。
2. 右上角 **Fork** → **Create fork**。现在你有了自己的副本：`github.com/你的用户名/awesome-dsh-plugin`。
3. **找到「条目文件」**——我不知道它当前叫什么，两秒就能找到：
   - 在仓库页按键盘 **`t`** 打开文件搜索，输入 `plugins`，看有哪些候选（可能是 `plugins.yml` / `data/plugins.json` / `plugins/` 目录）；
   - 或者直接在仓库左上角搜索框输入一个已知插件名，例如 `dsh-vision-router`，它出现的那一行所在的文件就是条目文件，点进去。
4. 点右上角**铅笔图标**（Edit this file），照着**相邻条目的结构**复制一段，改成你的信息：

   | 字段 | 你的值 |
   | --- | --- |
   | `name` | `dsh-image-splitter` |
   | `owner` | 你的 GitHub 用户名 |
   | `url` | `https://github.com/你的用户名/dsh-image-splitter` |
   | `category` | 从文件里已有的分类里挑最贴近的（图像/附件相关） |
   | `description.en` | `Split oversized pasted or dropped images into tiles the attachment pipeline accepts, so huge screenshots can be sent.` |
   | `description.zh` | `超大图片（粘贴/拖入）自动切成合规切片，不再被 10000px 限制挡住。` |
   | `npm` | `dsh-image-splitter`（若改了名，写改名后的） |
   | `install` | `dsh-image-splitter` |
   | `added` | 今天的日期，`2026-12-01` |

   注意**缩进和标点跟邻居完全一致**（YAML 用两个空格，JSON 用逗号），这是 PR 被打回最常见的原因。
5. 页面下方 **Commit changes**：填 `add dsh-image-splitter`，选 "Commit directly to the `main` branch" → **Commit changes**。
6. 回到你的 fork 首页，会出现一条黄色横条 **Compare & pull request**（没有就点 **Contribute** → **Open pull request**）。
7. 标题填 `Add dsh-image-splitter`，描述里写两句：解决什么问题（DSH 拒绝 >10000px 图片）、怎么实现（拦截 paste/drop/文件选择，按 2048 切片）、仓库和 npm 链接。
8. **Create pull request**。

**确认**：PR 页面出现，能看到你加的那几行 diff（绿色）。之后维护者可能留言要求改格式，直接在同一个 PR 里改文件再 commit 即可，不需要重开。

> 提示：提交后如果显示的 diff 里混进了不相关的改动，说明你改错了分支或格式坏了，关掉这个 PR 重来最省事。

---

## 里程碑 4：上架后验证

1. 等一会儿（通常一天内），打开 DSH → 插件市场 → 搜 `dsh-image-splitter`。
2. 卡片标题应是 **Image Splitter**、描述是 `locale/en.json` 里那句、图标是 `icon.svg`。
3. **不应该**出现"不兼容"标记：`package.json` 里 `engines.dsh: ">=0.2.0-0 <0.3.0"`，当前宿主 `0.2.1-rc.3` 落在区间内。
4. 从市场安装 → 刷新页面 → 粘贴一张超过 10000px 的图，附件栏应出现 1 张预览 + 若干 2048 切片。
5. 装好市场版后，把之前本地开发版 `@local/dsh-image-splitter` 移除（插件管理 → 已安装 → 移除），否则两个监听器会各拦一次。

---

## 以后发版（记住这三步就够）

1. 改 `package.json` 的 `version`（例如 `0.1.1`），在 `CHANGELOG.md` 加一节。
2. `npm.cmd publish --access public`。
3. 把改动同步到 GitHub（路线 A：网页改文件；路线 B：Desktop 里 Commit → Push）。

**不需要**再提 PR，市场按 npm 版本号自动提示更新。

---

## 常见坑

| 现象 | 原因 / 解决 |
| --- | --- |
| `npm : 无法加载文件 npm.ps1，因为在此系统上禁止运行脚本` | PowerShell 执行策略。用 `npm.cmd`，或在 cmd 窗口里用 `npm` |
| `npm publish` 报 403 名字已存在 | 用 `node scripts\set-name.mjs @你的用户名/dsh-image-splitter` 改名，再 `--access public` 发 |
| 发成了私有包，市场搜不到 | 首次发布漏了 `--access public`，改版本号重发 |
| PR 里维护者说分类/格式不对 | 在同一 PR 里改文件再 commit，别关 |
| fork 太久没动，提示有冲突 | fork 首页点 **Sync fork** → **Update branch** |
| 市场里一直搜不到 | 确认 PR 已合并（不是只提了 PR），以及 npm 上 `npm.cmd view 包名 version` 有版本 |
| 装完没生效 | Web 页面要刷新一次，新模块才会被加载 |

## 一句话路线

**注册 GitHub → 网页上传文件夹建仓库 → `npm.cmd login` + `npm.cmd publish --access public` → fork awesome-dsh-plugin，按 `t` 找到条目文件，抄邻居加一段，提 PR → 等一天。**
