# NowKit

Free browser extensions for ServiceNow agents, admins and developers, with a small store page
that offers one-click zip downloads.

- **Store:** GitHub Pages for this repo (`https://<owner>.github.io/nowkit/`)
- **Downloads:** each version is a GitHub Release with a ready-to-load zip

NowKit is an independent project. It is not affiliated with or endorsed by ServiceNow.

## Extensions

| Extension | Folder |
|---|---|
| Time Compare for ServiceNow | [`extensions/time-compare`](extensions/time-compare) |

## How publishing works

Everything is automatic once a change lands on `main`:

1. The workflow (`.github/workflows/store.yml`) looks at every `extensions/<id>/src/manifest.json`.
2. If that version has no release yet, it zips the folder as `<id>-<version>.zip` and creates
   a GitHub Release tagged `<id>-v<version>`, with the notes from that extension's `CHANGELOG.md`.
3. It rebuilds the store from all releases and deploys it to GitHub Pages.

The store page and the "update available" notice inside each extension pick up the new version straight away.

### Release a new version of an extension

1. Change the files in `extensions/<id>/src/`.
2. Raise `"version"` in `extensions/<id>/src/manifest.json`, for example `1.0.0` to `1.1.0`.
3. Add a section at the top of `extensions/<id>/CHANGELOG.md`:

   ```markdown
   ## 1.1.0 (2027-01-15)

   - What changed, in one line per change.
   ```

4. Commit and push to `main`, either with git or by editing and uploading files on github.com.

If the version number is unchanged, no new release is made; the store is just rebuilt.

### Add a new extension

1. Create `extensions/<new-id>/` (lowercase letters, digits and dashes) containing:
   - `src/`: the extension itself, with `manifest.json` at its root
   - `extension.json`: store details (copy the one from `time-compare` and edit it)
   - `icon.png`: 128 × 128 icon
   - `CHANGELOG.md`
   - `screenshots/`: optional PNGs at 1280 × 800, listed in `extension.json`
2. Push to `main`. It appears in the store with its first release.

### Upload a zip by hand instead

Create a release on GitHub with the tag `<id>-v<version>` (for example `time-compare-v1.1.0`) and attach
the zip. The store rebuilds on its own when the release is published. Store descriptions and screenshots
still come from `extensions/<id>/`.

### `extension.json`

| Field | Purpose |
|---|---|
| `id` | Folder name and release tag prefix |
| `name`, `tagline`, `category` | Shown in the catalog. Categories become the filter chips |
| `description` | Paragraphs for "What it does" |
| `features` | `{ "title", "text" }` items |
| `screenshots` | `{ "file", "caption" }` items |
| `permissions` | `{ "name", "why" }`: plain-language reasons for each permission |
| `browsers` | e.g. `"Chrome 111+, Edge"` |

## Preview the store locally

```sh
node scripts/nowkit.mjs site --local
cd _site && python3 -m http.server 8000
```

Open http://localhost:8000. Zips are built into `_site/downloads/` so downloads work offline.

## Notes

- Each extension's `manifest.json` has a fixed `key`, so its extension ID stays the same across versions
  and folders. That is why users keep their settings when they update.
- Releases need a public repo so anyone can download without signing in.
- Fonts (Bricolage Grotesque, Instrument Sans) are self-hosted under the SIL Open Font License.
