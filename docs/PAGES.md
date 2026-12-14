# tilari.fi (GitHub Pages)

Everything a visitor sees lives in [`site/`](../site/), not in this `docs/` folder: a product
home page and the user guide, each in four languages. The single-file app is **built in CI**
(`frontend` `build:singlefile`) and published as [`tilari.html`](https://tilari.fi/tilari.html)
next to them. Do not commit that generated file.

| URL | File | Content |
|-----|------|---------|
| `/` | [`site/index.html`](../site/index.html) | Home page, Finnish (default) |
| `/en/`, `/sv/`, `/de/` | `site/{en,sv,de}/index.html` | Home page in that language |
| `/docs/` | [`site/docs/index.html`](../site/docs/index.html) | User guide, Finnish |
| `/en/docs/`, `/sv/docs/`, `/de/docs/` | `site/{en,sv,de}/docs/index.html` | User guide in that language |
| `/img/` | `site/img/*.jpg` | Home-page screenshots (`-fi` for Finnish, `-en` for the other three) |
| `/tilari.html` | CI only | The app, one file, https. `tilari.html?demo` opens the invented sample company, built in the tab (`frontend/src/book/demoBook/`) |
| `/tilari-demo.kitsas` | CI copies [`testdb/tilari-demo.kitsas`](../testdb/tilari-demo.kitsas) | The same sample company as a download |
| This `docs/` tree | GitHub only | Developers and agents, English Markdown |

All pages are static HTML with one stylesheet ([`site/styles.css`](../site/styles.css); the home
rules sit under `body.home`). No framework, no external fonts or scripts.

**Old links:** until 2026-12 the guide was the home page, so links such as `tilari.fi/#supabase`
exist. Each home page ends with a few lines of script: a hash that is not an element of the home
page is sent to `docs/` + the hash, so the old link opens the guide's section.

**Screenshots** come only from invented books: `testdb/tilari-demo.kitsas` (a consulting company
with two closed years: summary, balance sheet, company page, tax return; built by
`npm run build:testdb:demo` from `frontend/src/book/demoBook/`) and
`testdb/tilari-properties-loans.kitsas` (rental objects). `cd frontend && npm run screenshots:site`
(Playwright, Chromium, 1440x900 JPEG into `site/img/`; config `playwright.screenshots.config.ts`,
script `e2e/site/`). Look at every image before you commit it. The home pages lead with the
bookkeeping, the company's yearly cycle and the tax return; rental objects come last, as an extra
(owner, 2026-12-14).

Architecture of the modes (wasm vs locker vs On the server): [WORKING_MODES.md](WORKING_MODES.md).
Keep that file in sync when you change user-visible save/locker behaviour; then
update all four guide pages (they are not generated).

`https://…/tilari.html` is a **secure context**: OPFS, in-place save (Chromium
desktop), and the Supabase locker work. The same bytes opened as `file://`
do not. Storage CORS for a Supabase locker must allow this origin.

## Publish

Workflow: [`.github/workflows/pages.yml`](../.github/workflows/pages.yml).
It runs the shared [Test](TESTING.md#ci) workflow first, then copies `site/`,
adds `tilari.html` and `tilari-demo.kitsas`, copies [LICENSE](../LICENSE) and
[THIRD_PARTY.md](../THIRD_PARTY.md), and uploads the artifact. A failing suite
skips deploy.

In the GitHub repo: **Settings → Pages → Build and deployment → Source:
GitHub Actions**. First publish needs that click (or `workflow_dispatch`).

Paths in the HTML are relative (`styles.css`, `en/`, `docs/`, `../`, `tilari.html`) so
the site works at `https://<org>.github.io/<repo>/` and on a custom domain.

Do not point Pages at this repo's `docs/` folder - Jekyll would mix ADRs with the user guide
(the site's own `site/docs/` is the guide).
The user site is static HTML only (`.nojekyll` is present).

## PR previews

Workflow: [`.github/workflows/pr-preview.yml`](../.github/workflows/pr-preview.yml). Each push
to a PR from a branch of this repo builds `tilari.html` from the PR head and uploads it as the
non-zipped artifact `tilari-pr-<N>.html` (`upload-artifact` v7, `archive: false`). The PR's checks
get a **PR preview** status whose **Details** link opens that file in the browser. Closing or
merging the PR deletes its previews; otherwise they expire after 30 days.

- **Nothing is deployed.** The workflow holds no secret, and its token can only set the status
  and delete artifacts. Fork PRs get no preview (the Test workflow still runs for them).
- **Who can open it:** any signed-in GitHub user who finds the link. Artifact links need a
  sign-in and hand out a signed URL valid for a few minutes, so search engines do not index them.
  A reload after that fails; open the link again.
- **Origin:** the file is served from `https://productionresultssa<N>.blob.core.windows.net`, a
  storage host shared by the artifacts of every GitHub repo. Its OPFS, localStorage and IndexedDB
  are shared with any other HTML artifact opened in the same browser, and with earlier previews.
  It is never the `tilari.fi` origin, so a preview cannot touch the live app's working copies,
  file handles or locker credentials. Test with `testdb/` or a copy, preferably in a private
  window, and do not tick "remember" for locker credentials there.
- The footer links to `LICENSE` and `THIRD_PARTY.md` do not resolve in a preview, and a Tilari
  server only answers it if `TILARI_ALLOWED_ORIGINS` lists that origin.

## Custom domain

Yes. GitHub Pages will serve this site on a hostname you own (apex or
subdomain) and issue HTTPS once DNS is verified.

1. Pick a hostname (for example `tilari.fi`). Pages and the Tilari server locker
   tunnel ([DEPLOY.md](DEPLOY.md)) cannot share one name.
2. **Settings → Pages → Custom domain** — type the hostname, save, wait for
   DNS check, enable **Enforce HTTPS**.
3. DNS at your registrar (or Cloudflare DNS, **DNS only** / grey cloud unless
   you know you want a proxy):

   | Kind | Record | Target |
   |------|--------|--------|
   | Subdomain (`app.example.com`) | `CNAME` | `<org>.github.io` |
   | Apex (`example.com`) | `A` ×4 | `185.199.108.153` `185.199.109.153` `185.199.110.153` `185.199.111.153` |
   | Apex IPv6 (optional) | `AAAA` ×4 | `2606:50c0:8000::153` … `8003::153` |

   GitHub’s current IPs: [Managing a custom domain for your GitHub Pages site](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site).

4. Put the same hostname in `site/CNAME` (one line, no `https://`). The
   workflow copies `site/` into the artifact; without that file a later
   deploy can drop the custom domain. Add the file only after the name is
   chosen.

Supabase Storage CORS must list the custom `https://` origin as well as
`https://<org>.github.io` if you keep both.
