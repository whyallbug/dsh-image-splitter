# Publishing

How this package reaches the DSH plugin market (`awesome-dsh-plugin.com`, surfaced by the
`dshmarket` plugin). Steps are ordered so that each one is verifiable before the next.

> Never used GitHub before? Read [GITHUB-FIRST-TIME.md](GITHUB-FIRST-TIME.md) instead — same steps,
> click by click, in Chinese.

## 0. How listing works

The market does not host plugins. Its catalog is built from the curated list
[`awesome-dsh-plugin`](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin): you add **one
entry** by pull request there, the site and the in-app market pick it up (usually within a day).
Do not open a PR against `dsh-market` — that repository is the market application itself.

An entry installs from one of three sources:

| Source | Field | Updates |
| --- | --- | --- |
| npm package | `npm` / `install` = package name | version diff against `dist-tags.latest` |
| GitHub repo | `install` = `github:owner/repo` | locked commit compared against `HEAD` |
| Tarball URL | `install` = an `https://…tgz` | that URL's own source only |

npm is the smoothest: one command to publish, and version numbers drive the market's update row.

## 1. Make the identity yours

A DSH bundle names itself in three places, and the Web module table keys on the package name, so a
rename that misses one installs but never renders:

```bash
node scripts/set-name.mjs @you/dsh-image-splitter
```

That rewrites `package.json` `name`, the `window.__ModuleLoader__.load({ id })` in `client.js`, and
the patch row's `name`/`id` in `cordis.patch.yml`. Then fill in the placeholders this script cannot
know:

- `package.json`: `author`, `repository.url`, `homepage`, `bugs.url`
- `LICENSE`: the copyright holder
- `README.md` / `README.zh.md`: the install snippets if the name differs

## 2. Publish to npm

```bash
npm login                     # once per machine
npm publish --access public   # scoped names need --access public
npm view dsh-image-splitter version
```

`prepublishOnly` is not wired to anything, so run the test first:

```bash
node test/pipeline.test.mjs
```

## 3. Push the repository and tag it

```bash
git init && git add -A && git commit -m "feat: initial image splitter bundle"
git remote add origin git@github.com:you/dsh-image-splitter.git
git push -u origin main
git tag v0.1.0 && git push --tags
```

The README references `docs/how-it-works.svg` — keep `docs/` in the repo (it is not in the npm
`files` list, which is correct).

## 4. Get listed

Fork [`awesome-dsh-plugin`](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin), add one
entry for this plugin, open a PR, and mention what it does in one sentence.

**This repository cannot tell you the list's exact file format** — check the entry of an existing
plugin in that repo and copy its shape. The fields the built catalog carries, so fill them all:

| Field | Value for this plugin |
| --- | --- |
| `name` | `dsh-image-splitter` |
| `owner` | your GitHub handle |
| `url` | `https://github.com/you/dsh-image-splitter` |
| `category` | the closest existing category id (check the list's category table; image/attachment handling) |
| `description.en` | `Split oversized pasted or dropped images into tiles the attachment pipeline accepts, so huge screenshots can be sent.` |
| `description.zh` | `超大图片（粘贴/拖入）自动切成合规切片，不再被 10000px 限制挡住。` |
| `npm` | `dsh-image-splitter` |
| `install` | `dsh-image-splitter` (npm) or `github:you/dsh-image-splitter` |
| `added` | the PR date, `YYYY-MM-DD` |

Optional but worth it: a correct `category` decides which shelf it shows up on, and a repository
`README` screenshot improves the card.

## 5. Verify the listing

1. Market → search `dsh-image-splitter`; the card should show the English title/description from
   `locale/en.json` (`Image Splitter`) and the icon from `icon.svg`.
2. It must **not** show an incompatibility badge: `engines.dsh` is `>=0.2.0-0 <0.3.0`, which the
   market compares with `includePrerelease`, so `0.2.1-rc.3` passes.
3. Install from the market into a clean profile, reload the Web page, and paste an image wider than
   the policy limit. Expected: the status pill counts tiles, and the attachment rail shows one
   overview plus the tiles.

## 6. Migrating the local development copy

While developing, the plugin was installed from this workspace as `@local/dsh-image-splitter`
(a junction into the profile). Once the published package is installed, remove the local one so two
rows do not both claim intake: Plugin Manager → Installed → `@local/dsh-image-splitter` → remove
(the `plugin_manager` tool's `remove_bundle` does the same). The published bundle uses a different
package name and row id (`dsh-image-splitter`), so the two never collide in `cordis.patch.yml`, but
leaving both installed means two `paste` capture listeners.

## 7. Releasing an update

1. Bump `version` in `package.json` (semver) and add a `CHANGELOG.md` section.
2. `npm publish --access public`.
3. `git tag vX.Y.Z && git push --tags`.

The market's per-plugin update check follows `dist-tags.latest`, so a published version is enough —
no PR needed again.
