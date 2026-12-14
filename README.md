# JaysDev Kit

ServiceNow extensions, update sets, scripts and guides, published as a small site with one-click downloads.

- **Site:** GitHub Pages for this repo (`https://jayanthwork.github.io/jaysdev-kit/`)
- **Portfolio:** https://jaysdev.vercel.app/

JaysDev Kit is an independent project. It is not affiliated with or endorsed by ServiceNow.

## Adding things

Everything lives in `content/`, one folder per type. Add or change a file on github.com
(**Add file > Upload files** inside the right folder) or with git, and the site updates by itself
about a minute later.

| Type | Where | What to add |
|---|---|---|
| Update set | `content/update-sets/` | The exported `.xml`. Optional `<same-name>.json` for areas, tags, tested-on families and notes |
| Script | `content/scripts/` | A `.js` (or `.ts`, `.html`, `.css`, `.json`, `.xml`, `.sql`, `.txt`) file with a `/** @title ... */` header |
| Guide | `content/guides/` | A `.md` file with front matter, or a folder with `guide.md` and its images |
| Extension | `content/extensions/<id>/` | `extension.json`, `src/` with `manifest.json`, `icon.png`, `CHANGELOG.md`, `screenshots/` |

Ready-to-copy examples are in [`templates/`](templates).

### Areas

Each item lists one or more ServiceNow areas, which become the filters on the site. These spellings are
recognised and tidied automatically: ITSM, CSM, HRSD, ITOM, IRM (or GRC), CMDB, CSDM, SPM, FSM, SOM,
SecOps, Platform, Integrations, Service Portal, Workspace, Flow Designer, ATF. Anything else is shown as written.
Items with no area are listed under Platform.

### Script header

```javascript
/**
 * @title Get a user's manager chain
 * @summary One line for the list.
 * @kind Script Include          (Business Rule, Client Script, UI Action, Fix Script, Background Script...)
 * @table sys_user
 * @areas ITSM, HRSD
 * @tags users, approvals
 * @usage How to call it, any limits.
 */
```

### Guide front matter

```markdown
---
title: How to move an update set between instances
summary: One line for the list.
areas: Platform
tags: update sets, deployment
---
```

### New extension version

1. Change files in `content/extensions/<id>/src/`.
2. Raise `"version"` in its `manifest.json`.
3. Add a `## <version> (<date>)` section with bullet points at the top of its `CHANGELOG.md`.

A GitHub Release `<id>-v<version>` with the zip is created automatically, and people using the extension
see an "update available" notice in its popup.

## How it works

`.github/workflows/store.yml` runs on every push (and daily, to refresh download counts):

1. `node tools/kit.mjs release` creates releases for new extension versions.
2. `node tools/kit.mjs site` reads `content/`, builds the site into `_site/`, and GitHub Pages publishes it.

If a file can't be read (for example an XML that isn't an exported update set), the run fails with a message
naming the file, and the live site stays as it was.

## Preview locally

```sh
node tools/kit.mjs site --local
cd _site && python3 -m http.server 8000
```

## Notes

- Releases and Pages need this repo to be public on GitHub Free.
- Each extension's `manifest.json` has a fixed `key`, so its ID, and its users' settings, stay the same across versions.
- DM Sans is self-hosted under the SIL Open Font License.
