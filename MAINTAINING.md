# Maintaining the Hazelcast documentation site

This guide is for the Hazelcast docs team. It covers releases, deployment, external content, and the third-party services the site loads.

## Release a version

When a product is released, its docs need new version numbers, and a major or minor release also needs a new version of the docs. The script `.github/scripts/version-update` makes these changes for every versioned product.

Run `npm run test:version-update` if you change the script.

### Run the version update script

There are three ways to run the script:
- **Platform release pipeline**: the Hazelcast release pipeline calls `package.yml`, which opens a draft PR, and then `promote.yml`, which marks the PR ready, waits for its checks, and merges it. A member of the docs team must approve the PR before Promote Release runs, or the merge fails. See [Reviews and merging](#reviews-and-merging). If the pipeline cannot run, start Package Release and then Promote Release by hand from the Actions tab, or run the script locally.
- **Version update workflow**: run `version-update.yml` from the Actions tab for Management Center, Operator, or CLC. It opens a PR. Tick **merge** to merge the PR once its checks pass and a member of the docs team approves it. A product's own release workflow can start it with the GitHub CLI, e.g. `gh workflow run version-update.yml -R hazelcast/documentation -f component=clc -f version=5.5.2`.
- **Locally**: run the script from the repo root on an up-to-date `main`, then open the PR yourself. Add `--dry-run` to list the changes without making them.

Re-running a workflow for the same release closes the earlier PR and opens a new one, which needs its own approval. If the script fails partway through, it restores every file it changed.

### Commands

The command for each product:

| Product           | Patch release                                                  | Major or minor release                                                                |
| ----------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Platform          | `node .github/scripts/version-update hazelcast 5.7.2`          | `node .github/scripts/version-update hazelcast 6.0.0 --next 6.1.0-SNAPSHOT`           |
| Management Center | `node .github/scripts/version-update management-center 5.11.2` | `node .github/scripts/version-update management-center 5.12.0 --next 5.13.0-SNAPSHOT` |
| Operator          | `node .github/scripts/version-update operator 5.19.1`          | `node .github/scripts/version-update operator 5.20.0 --next 5.21.0`                   |
| CLC               | `node .github/scripts/version-update clc 5.5.2`                | `node .github/scripts/version-update clc 5.6.0`                                       |

The options:
- `--next`: for a Platform or Management Center major or minor release, the development version that `main` moves to, e.g. `6.1.0-SNAPSHOT`. For Operator, the next planned release, e.g. `5.21.0`. A release of a new Operator line needs it. On a patch, leave it out to keep `main`'s value. In the Version update workflow, these are the `next-snapshot` and `next-release` inputs.
- `--hazelcast` and `--mc`: Operator only, on any release. The newest Platform and Management Center versions that the release supports, e.g. `--hazelcast 5.7.1 --mc 5.11.1`. Leave them out to keep the current values. In the workflow, these are the `supported-hazelcast` and `supported-mc` inputs.

### What the script changes

A patch release updates the version numbers of the version it belongs to, in `src/variables.ts`. For Management Center, a patch release also sets `mc-repo-swagger-branch` and adds a `release-notes/X-Y-Z` redirect to the release notes page, which the downloads page on `hazelcast.com` links to. If the version is not in the repo, for example a patch to a line that has been retired, the script skips it instead of failing.

A major or minor release makes a new version of the docs:
- The product's `main` pages are copied to `<product>_versioned_docs/version-X.Y`, together with its variables, its page redirects in `src/redirects.ts`, and its files in `static/<product>/`. The new version is added to `<product>_versions.json`.
- Links in the copy that pointed at `main`'s version now point at the new version.
- For Platform and Management Center, `main` moves to the next snapshot. The script renames `main`'s URL segment in `src/currentVersions.json`, updates `main`'s variables, and points links in `main` at the new segment.
- The `latest` rule in `static/_redirects` points at the new version. For Platform and Management Center, the `latest-dev` rule points at the new snapshot.
- For Platform and Management Center, the script adds a rule from the old snapshot's URL to the new version. It adds the rule to the end of the "Snapshot versions that have since been released" section of `static/_redirects`, and adds the section if it is missing.

Each product has its own differences:
- **Platform and Management Center**: a new version of one also updates the other's "latest supported" value, `page-latest-supported-mc` or `page-latest-supported-hazelcast`. A Management Center patch release does too, unless Platform already names a newer Management Center. A Platform patch release does not. When the script sets `page-latest-supported-mc` for a Platform release, it also sets `page-latest-supported-mc-installer` to the same version, if the release has that variable. A new Platform version gets the newest released Operator version as its `page-latest-supported-po`.
- **Operator**: a release is a new version when its X.Y line does not exist yet, whatever its patch number. A release of an existing line updates that version's variables. `main` is always `latest-snapshot`, and the script never renames it. A new version, or a patch release of the newest version, also sets `main`'s supported versions, and its `operator-chart-version` from `--next`, if given. A patch release of an older version leaves `main` as it is. The Version update workflow also regenerates the release's `reference/api-ref.mdx` from the CRD types at the release tag, with the generator in `apidocgen/` on the Operator repo's `main`. The script does not. A local run therefore leaves the page as it is.
- **CLC**: `main` is always the newest release, not a snapshot. Every CLC release, including a patch release, copies `main` to a version named after the outgoing release, and renames `main` to the new release. Merge the new release's content into `main` after the version update. The outgoing content then stays in the outgoing version.

### What the script refuses

The script stops without changing anything when:
- The version is a beta, or is not `X.Y.Z`.
- A Platform or Management Center major or minor release does not match `main`'s snapshot version, or has already been released. For example, if `main` is `5.8-snapshot`, the only major or minor release it accepts is 5.8.0.
- A CLC release is not newer than `main`. For example, if `main` is 5.5.1, then 5.5.2 and 5.6.0 are accepted, but 5.5.1 and 5.5.0 are refused.

## Deployment

The site is hosted on Netlify. Netlify reads its build settings from `netlify.toml`:
- It runs `npm run build` and publishes the `build/` folder.
- It serves `static/_redirects`, which is copied into `build/`, as the site's redirect rules.
- It sets a cross-origin header on `/api/*`, because the Hazelcast Cloud console fetches `/api/cloud.json` from another domain.
- It tells browsers to cache files under `/assets/` for a year without checking for a newer copy. Docusaurus puts a content hash in the name of every file there. A changed file therefore always gets a new name.
- It redirects the per-product sitemaps of the previous Antora site, such as `/sitemap-hazelcast.xml`, to `/sitemap.xml`.
- It serves each page's Markdown copy, such as `/hazelcast/5.7/maps.md`, as `text/markdown` with a `noindex` header. Search engines index the HTML page instead.

Netlify also runs the edge function in `netlify/edge-functions/markdown-negotiation.js` on requests whose `Accept` header contains `text/markdown`, as some AI agents send. If the header prefers Markdown to HTML, the request gets the page's Markdown copy at the page's own URL. Any other request gets the HTML page.

When an agent requests a URL that has no page, it can get a short Markdown 404 page instead of the HTML one. The Markdown 404 page has status 404 and links to `/llms.txt` and the sitemap. Which request gets it depends on the URL:
- A request for a URL without `.md`, such as `/hazelcast/5.7/no-such-page`, gets the Markdown 404 page if its `Accept` header prefers Markdown. The `markdown-negotiation.js` function serves it. Any other request for that URL gets the HTML 404 page.
- A request for a URL that ends in `.md`, such as `/hazelcast/5.7/no-such-page.md`, always gets the Markdown 404 page. The `netlify/edge-functions/markdown-not-found.js` function serves it.

The edge functions run only on Netlify. The dev server and `npm run serve` do not run them.

The sitemap lists only pages that are their own canonical URL. A page in an older release has the same page in the latest release as its canonical URL, and the sitemap leaves it out. A page that exists only in an older release stays in. Snapshot pages are always left out.

Netlify builds a deploy preview for every PR from a branch in this repo, and links it from the PR. PRs from forks do not get a preview.

The Netlify build needs a GitHub token to fetch the OpenAPI specs from private repos. See [GitHub token](#github-token).

Other repos start a production build with `build-site.yml`, a reusable workflow that calls a Netlify build hook. The calling workflow passes the hook's ID as the `netlify_build_hook_id` secret. The Platform and Management Center product repos call it when their REST API specs change. The API reference pages fetch those specs when the site builds, and a new build is the only way a spec change reaches the site.

<!-- TODO: document how a merge to `main` reaches production, where the Netlify site and its environment variables are managed, and who has access. -->

The page redirects in `src/redirects` are processed by Docusaurus during the build, and are treated as instant meta refreshes.

### Archived versions

Retired versions are not in this repo. They are static HTML, rendered once from the previous Antora site, and hosted on a separate Netlify site. The `build-frozen-versions` workflow in the `hazelcast-docs` repo builds and deploys that site. Each archived page has a banner that links to the latest version, and has no search, Ask AI, feedback widget, or help and support card.

The archived versions keep their `docs.hazelcast.com` URLs. After the build, `plugins/archived-versions` adds a rewrite to `build/_redirects` for each version listed in `src/archivedVersions.json`, which serves it from the archive site. Each product's version dropdown has an **Archives** link to its newest archived version.

Management Center 3.8 to 4.2020.10 and IMDG 2 to 3.11 are not archived. Their pages only linked to manuals on docs.hazelcast.org. The plugin redirects each of these versions to its manual, using the `redirects` entries in `src/archivedVersions.json`.

IMDG has no live version. Its archived pages link to the latest Platform documentation, and `/imdg/latest/` redirects to IMDG 4.2.

The rewrites exist only in the built site, and only Netlify applies them. The dev server (`npm run start`) and `npm run serve` do not apply them, and archived versions are missing locally. Check archived versions on a Netlify deploy.

The list in `src/archivedVersions.json` must match `archive/archived-versions.json` in `hazelcast-docs`. To archive more versions, change both lists, run the workflow, and then remove the versions from this repo.

### Private preview site

To preview documentation without making it public, use `hazelcast/documentation-private`, an internal, Hazelcast-only mirror of this repo. A separate Netlify site builds a password-protected deploy preview for every PR in the mirror. These private previews have a banner saying so, configured via the `DOCS_PRIVATE_PREVIEW` Netlify environment variable.

Do not merge PRs in the mirror. To publish the work, squash the branch's commits into one, push the branch to this repo, and open a PR here. Squash before you push, because pushing a branch makes its whole commit history public. GitHub Actions are turned off in the mirror. Its PRs get no CI checks until the branch reaches a PR in this repo.

The `private-mirror.yml` workflow keeps the mirror up to date. It pushes `main` to the mirror after every push to `main` in this repo, using a deploy key secret.

## Reviews and merging

A ruleset on `main` controls how changes reach it:
- Nobody can push to `main` directly, including admins. Every change goes through a PR.
- A PR needs one approval before it can be merged. Anyone with write access can then merge it.
- A PR that changes a path listed in `.github/CODEOWNERS` needs an approval from one of that path's listed reviewers. The file lists the build, the site code, the workflows, the release script's files, and the contributor guides, which the docs team (`@hazelcast/documentation`) reviews. CLC pages can also be approved by the CLC maintainer.
- A new commit on a PR dismisses its approvals, and the approval must come from someone other than the author of the last push.
- PRs are squash-merged.

Every release PR changes `src/variables.ts`, which means a member of the docs team must approve it. The release workflows open their PRs as `github-actions[bot]`, which cannot approve its own PR.

A second ruleset, a push ruleset, applies to every branch in this repo and in its forks. Only repository admins can push a commit that changes a file in `.github/`. A workflow on any branch can read the repo's secrets, and this rule stops anyone else from adding one. To change a workflow without admin access, send the change to an admin, who pushes it and opens the PR. Anyone else's push that changes `.github/` fails with a "repository rule violations" error.

## CI workflows

These GitHub Actions workflows run in this repo:

| Workflow                                           | Runs                                                                                         | What it does                                                                                                                                              |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build-site.yml`                                   | When another repo's workflow calls it                                                        | Starts a production build on Netlify through a build hook. See [Deployment](#deployment).                                                                 |
| `maven-pr-builder.yaml`                            | On PRs that change `hazelcast/examples/`, `pom.xml`, or `src/variables.ts`, and every Sunday | Compiles the Java examples against the Platform version and minimum Java version of `main`, from `src/variables.ts`                                       |
| `private-mirror.yml`                               | On every push to `main`, or by hand                                                          | Pushes `main` to the private mirror. See [Private preview site](#private-preview-site).                                                                   |
| `tests.yml`                                        | On every PR to `main`                                                                        | Runs `npm test`, the unit tests for the plugins, remark plugins, and scripts. Then runs `npm run lint:css`, which lints the CSS in `src/` with Stylelint. |
| `validate-docs-on-schedule.yml`                    | Every Monday, or by hand                                                                     | Builds the site and checks every external link. A link that returns 404 fails the run, and the run summary lists where it appears.                        |
| `version-update.yml`, `package.yml`, `promote.yml` | By hand, or from a release pipeline                                                          | See [Releasing a version](#releasing-a-version)                                                                                                           |

The release workflows push branches and open PRs with the built-in Actions `GITHUB_TOKEN`. GitHub holds the `pull_request` workflows on a PR opened that way until someone with write access approves them. The workflows approve them with `.github/scripts/approve-pr-checks`. If that fails, the run warns, and you click **Approve workflows to run** on the PR before Promote Release or the merge. The organization secret `GH_TOKEN` is only used where a workflow reads other repos. The scheduled runs post failures to the `#docs-notifications` Slack channel through the `SLACK_WEBHOOK_DOCS` secret.

## Search

Site search uses Algolia DocSearch. The site's side of it is `themeConfig.algolia` in `docusaurus.config.ts`, which sets the application, the search-only API key, and the index. The crawler that fills the index is configured in the Algolia dashboard, not in this repo.

The crawler indexes only the latest release of each product. After a major or minor release, update the crawler's URL patterns to the new version.

`contextualSearch` is off on purpose. With it on, a search on an older version returns no results, because older versions are not indexed.

<!-- TODO: replace the test index name in `docusaurus.config.ts` with the production index, and remove the temporary `algolia-site-verification` tag from `headTags`, before cutover. Document who has access to the Algolia dashboard. -->

## Build outputs used by other systems

The build writes these files for other systems to read. Do not change their shape without checking with the consumer:

| File                            | Written by                    | Read by                                                                                                                                                                  |
| ------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/api/cloud.json`               | `plugins/cloud-console-index` | The Hazelcast Cloud console, for its in-product help links. Built from the `cloud_*` frontmatter keys on Cloud and tutorial pages.                                       |
| `/llms.txt`                     | `plugins/llms-txt`            | AI tools. It lists the title and `description` of each page in the latest release of each product, and links its Markdown copy. It also links the index of each version. |
| `/<product>/<version>/llms.txt` | `plugins/llms-txt`            | AI tools. It links the Markdown copies of the pages of one version, e.g. `/hazelcast/5.6/llms.txt`. Unversioned products have none.                                      |
| `/<page>.md`                    | `plugins/markdown-pages`      | AI tools. See [Markdown copies of pages](#markdown-copies-of-pages).                                                                                                     |

### Markdown copies of pages

After the build, `plugins/markdown-pages` writes a Markdown copy of each page next to its HTML, e.g. `/hazelcast/5.7/maps.md` next to `/hazelcast/5.7/maps.html`. It converts the built HTML, not the MDX source. Partials, imported examples, and variables are therefore already resolved. Every version in the build gets copies. Unlisted pages and archived versions do not.

AI tools reach the copies in three ways:
- `/llms.txt` links them.
- The **Markdown** menu above each page title copies or downloads the page's copy.
- The edge function described in [Deployment](#deployment) serves the copy at the page's own URL to a request that asks for Markdown.

Each copy starts with frontmatter for the page's URL, version, and page badges. The metadata is followed by a sentence that links to the index of the page's version, such as `/hazelcast/5.6/llms.txt`, and to `/llms.txt`. A page of an unversioned product links only to `/llms.txt`. Components become tags with an opening and a closing tag, such as `<Tabs>`, `<Tab label="Java">`, `<Note>`, and `<CodeCallouts>`. A table that has merged cells, or a code block in a cell, stays HTML. Markdown tables support neither.

The converter handles each component by the HTML it renders. If you add a component, or change the HTML an existing one renders, update `plugins/markdown-pages/convert.js` and its tests in `plugins/markdown-pages/test/convert.test.js`. Otherwise the component's markup, such as tooltip text or button labels, ends up in the copies as text. The dev server does not write the copies. Run `npm run build` to check them.

## External content

Some content is not stored in this repo. It is fetched from elsewhere, either by a plugin when the dev server starts or the site builds, or by the reader's browser when a page loads.

### Fetched when the server starts or the site builds

Each source is downloaded into a gitignored directory, and the pages read it from there:

| Content                                   | Plugin                      | Downloaded into       | Source                                                                             | Updates            | GitHub Token |
| ----------------------------------------- | --------------------------- | --------------------- | ---------------------------------------------------------------------------------- | ------------------ | ------------ |
| Tutorial code examples                    | `plugins/tutorial-examples` | `.tutorial-examples/` | Public `hazelcast-guides/*` repos, listed in `tutorials/examples.json`             | Pinned to a commit | Optional     |
| Operator tutorial code examples           | `plugins/tutorial-examples` | `.tutorial-examples/` | Public `hazelcast/hazelcast-code-samples` repo, listed in `operator/examples.json` | Pinned to a commit | Optional     |
| OpenAPI specs for the API reference pages | `plugins/openapi-specs`     | `.api-specs/`         | Private product repos, referenced by each page's `<ApiReference source>`           | Follows a branch   | Required     |

The code examples are pinned: each entry in an `examples.json` records a commit and a hash of the file's contents. A file already downloaded at its commit is never downloaded again. A failed download or a content mismatch stops both the dev server and the build.

The OpenAPI specs follow the branch each page names. The dev server downloads only specs that are missing. A build re-checks every spec against GitHub, because a build is what gets published. The dev server finds the specs when it starts. If you add an `<ApiReference>` to a page, or change an existing one, restart the dev server to load its spec.

#### GitHub token

Both plugins read a token from `GITHUB_TOKEN`, then `GH_TOKEN`. The specs plugin also accepts `GIT_CREDENTIALS` (`https://<token>@github.com`). The code-example repos are public. For those, a token only raises GitHub's rate limit. The spec repos are private. For those, the token needs read access. If you use the GitHub CLI:

```bash
GITHUB_TOKEN=$(gh auth token) npm run start
```

Without a token, the dev server uses whatever specs are already downloaded and logs that they were not checked. API pages whose spec was never downloaded do not render. A build without a token also skips the missing specs and warns which API pages do not render. It warns that the specs it did include were not checked. On Netlify, which publishes the site, a build without a token fails if any spec is missing. In CI, the default Actions `GITHUB_TOKEN` cannot read other repos. Use a token with read access to the spec repos.

#### Update a pinned code example

Each entry in `tutorials/examples.json` and `operator/examples.json` pins one file by commit and content hash. To move an example to a newer version of its source file:
1. Find the commit you want in the source repo.
2. Set the entry's `sha` to that commit.
3. Set the entry's `sha256` to the hash of the file at that commit:

   ```bash
   curl -sL https://raw.githubusercontent.com/<repo>/<sha>/<path> | shasum -a 256
   ```

4. Run `npm run start` or `npm run build`. The build fails if the hash does not match.

<!-- TODO: add a script that updates the pins, to replace these manual steps. -->

### Fetched from Wordpress

The reader's browser fetches these on page load, not at build time. The build does not depend on them:

| Content             | Loaded by                    | Source                                                                                                                                       |
| ------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Privacy policy text | `src/pages/privacy.tsx`      | hazelcast.com WordPress API. The endpoint only allows requests from docs.hazelcast.com. The page is empty on the dev server and on previews. |
| Promo banner        | `src/components/PromoBanner` | hazelcast.com WordPress API. Usually returns no banner, which is normal.                                                                     |

## Cookies and third-party services

The site uses Enzuzo for privacy management. The site loads these third-party services in the reader's browser:

| Service            | What it does                                                | Configured in                                   | Cookies and storage                                                                                                                              |
| ------------------ | ----------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Google Tag Manager | Loads Google Analytics and the Enzuzo cookie consent banner | `docusaurus.config.ts`                          | Set by the container's tags. Enzuzo writes `cookies-analytics=true` when the reader accepts analytics cookies.                                   |
| Algolia            | Site search                                                 | `themeConfig.algolia` in `docusaurus.config.ts` | No cookies. Recent searches are kept in the reader's local storage.                                                                              |
| Kapa               | The **Ask AI** assistant                                    | `src/clientModules/kapa.ts`                     | Sets `kapa_web_id` only if the reader has accepted analytics cookies, and deletes it if they withdraw consent.                                   |
| PushFeedback       | The page feedback form                                      | `src/components/FeedbackButton`                 | None. The widget is bundled with the site and contacts PushFeedback only when the reader submits feedback. It does not ask for an email address. |

Google Tag Manager runs only in production builds. There is no Enzuzo or Google Analytics code in this repo, because the Tag Manager container loads both. The Tag Manager container is also where analytics events are defined. The site pushes events to it, for example the Kapa usage events in `src/clientModules/kapaAnalytics.ts`.

To see which cookies are currently enabled, find the Enzuzo configuration panel link in the Privacy Policy (linked from the footer).

Before you add a service that runs in the reader's browser, check whether it sets cookies or stores an identifier, and make it wait for consent if it does. Prefer a bundled npm package to a script loaded from a CDN. Add the service to this table.

## Previous documentation repos

Before this repo, the site was built with Antora from separate repos. The content was converted, but its git history was not carried over. For the history of a page before the migration, or for older issues and pull requests, see:

| Repo                                                                                                        | Content                                                   |
| ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| [hazelcast/hazelcast-docs](https://github.com/hazelcast/hazelcast-docs)                                     | Site configuration, landing page, and the Antora playbook |
| [hazelcast/hazelcast-docs-ui](https://github.com/hazelcast/hazelcast-docs-ui)                               | Site theme                                                |
| [hazelcast/hz-docs](https://github.com/hazelcast/hz-docs)                                                   | Platform                                                  |
| [hazelcast/management-center-docs](https://github.com/hazelcast/management-center-docs)                     | Management Center                                         |
| [hazelcast/hazelcast-platform-operator-docs](https://github.com/hazelcast/hazelcast-platform-operator-docs) | Operator                                                  |
| [hazelcast/clc-docs](https://github.com/hazelcast/clc-docs)                                                 | CLC                                                       |
| [hazelcast/cloud-docs](https://github.com/hazelcast/cloud-docs)                                             | Cloud                                                     |
| `hazelcast-guides/*`                                                                                        | Tutorials, one repo per tutorial                          |

In the versioned repos, each released version has its own branch, e.g. `v/5.7` in `hz-docs`.

<!-- TODO: state that the repos are archived, once they are. -->
