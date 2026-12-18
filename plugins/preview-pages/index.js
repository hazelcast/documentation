'use strict'

// In Netlify deploy previews, comments on the PR with direct links to the pages it changes. The URLs come from
// the docs plugins' loaded content, so slugs and versions resolve exactly as the site serves them. Files with no
// page of their own, such as partials and images, are left out. A failure only logs a warning.
// Netlify sets CONTEXT, REVIEW_ID (the PR number), DEPLOY_PRIME_URL (the preview URL), and REPOSITORY_URL. The token needs write access to the repo's pull requests.

const DOCS_PLUGIN_NAME = 'docusaurus-plugin-content-docs'
const HEADING = '### Deploy Preview links'
const INTRO = 'Page in the preview build; published page (where possible); URL path.'
const SHOWN_LINKS = 8
const MAX_LINKS = 20

// A product's name and position in the navbar, as plugins/llms-txt reads them ('hazelcast' -> 'Platform').
// Tutorials has no navbar entry, so it takes its capitalized id and goes last.
function navbarProduct (siteConfig, id) {
  const items = siteConfig.themeConfig?.navbar?.items ?? []
  const position = items.findIndex((i) => i.type === 'docSidebar' && i.docsPluginId === id)
  if (position === -1) return { label: id.charAt(0).toUpperCase() + id.slice(1), position: items.length }
  return { label: items[position].label, position }
}

// Each doc's source file mapped to its section, title, URL, and path within its version, e.g.
// { "management-center/deploy-manage/phone-homes.mdx": { section: "Management Center 5.13-SNAPSHOT",
//   title: "Usage analytics", url: "/management-center/5.13-snapshot/deploy-manage/phone-homes",
//   path: "deploy-manage/phone-homes" } }. Sections follow navbar order, then version order (newest first).
function pageMap (plugins, siteConfig) {
  const map = {}
  const docsPlugins = plugins
    .filter((p) => p.name === DOCS_PLUGIN_NAME)
    .sort((a, b) => navbarProduct(siteConfig, a.options.id).position - navbarProduct(siteConfig, b.options.id).position)
  for (const plugin of docsPlugins) {
    const product = navbarProduct(siteConfig, plugin.options.id).label
    const versions = plugin.content?.loadedVersions ?? []
    for (const version of versions) {
      // An unversioned product has one version, served at the product root. Docusaurus labels a current version
      // with no label of its own "Next", so its URL segment stands in.
      const label = version.label === 'Next' ? version.path.split('/').pop() : version.label
      // Docusaurus normalizes routeBasePath to start with a slash, e.g. "/tutorials".
      const atRoot = version.path.replace(/\/$/, '') === plugin.options.routeBasePath.replace(/\/$/, '')
      const section = atRoot ? product : `${product} ${label}`
      for (const doc of version.docs) {
        map[doc.source.replace(/^@site\//, '')] = {
          section,
          title: doc.title,
          url: doc.permalink,
          path: doc.permalink.slice(version.path.length).replace(/^\//, ''),
        }
      }
    }
  }
  return map
}

// The comment text, or '' if no page changed: one list per product version. Each list shows SHOWN_LINKS links,
// puts the rest up to MAX_LINKS in a collapsed dropdown, and counts any beyond that. A page the PR modifies also
// links to its current version on the live site. New and renamed pages have none at the same URL.
function renderComment (changedFiles, pages, previewUrl, liveUrl) {
  const status = new Map(changedFiles.map((file) => [file.filename, file.status]))
  const sections = new Map()
  for (const [file, page] of Object.entries(pages)) {
    if (!status.has(file)) continue
    const list = sections.get(page.section) ?? []
    if (!list.some((p) => p.url === page.url)) list.push({ ...page, modified: status.get(file) === 'modified' })
    sections.set(page.section, list)
  }
  if (sections.size === 0) return ''
  const base = previewUrl.replace(/\/$/, '')
  const link = (page) => `- [${page.title}](${base}${page.url})${page.modified ? ` ([prod](${liveUrl}${page.url}))` : ''}${page.path ? ` \`${page.path}\`` : ''}`
  const lines = [HEADING, '', INTRO]
  for (const [section, list] of sections) {
    lines.push('', `**${section}**`, '', ...list.slice(0, SHOWN_LINKS).map(link))
    if (list.length <= SHOWN_LINKS) continue
    // GitHub renders Markdown inside <details> only after a blank line.
    lines.push('', '<details>', `<summary>${list.length - SHOWN_LINKS} more</summary>`, '', ...list.slice(SHOWN_LINKS, MAX_LINKS).map(link))
    if (list.length > MAX_LINKS) lines.push(`- ...and ${list.length - MAX_LINKS} more, too many to list`)
    lines.push('', '</details>')
  }
  return lines.join('\n') + '\n'
}

// 'owner/repo' from Netlify's REPOSITORY_URL, e.g. https://github.com/hazelcast/documentation or git@github.com:hazelcast/documentation.
// The repo is never assumed: a build of the private mirror must not comment on the public repo's PR with the same number.
function repoFromUrl (url) {
  const match = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url ?? '')
  if (!match) throw new Error(`cannot read the GitHub repo from REPOSITORY_URL "${url}"`)
  return match[1]
}

async function github (token, method, path, body) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    body: body && JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${method} ${path} returned ${res.status}`)
  return res.status === 204 ? null : res.json()
}

// Every item of a paginated GitHub list.
async function githubList (token, path) {
  const items = []
  for (let page = 1; ; page++) {
    const batch = await github(token, 'GET', `${path}?per_page=100&page=${page}`)
    items.push(...batch)
    if (batch.length < 100) return items
  }
}

// Posts the comment, or edits the one an earlier build posted. If no page changed, it deletes the earlier comment.
async function commentOnPr ({ token, repo, pr, previewUrl, liveUrl, pages }) {
  const files = await githubList(token, `/repos/${repo}/pulls/${pr}/files`)
  const body = renderComment(files, pages, previewUrl, liveUrl)
  const comments = await githubList(token, `/repos/${repo}/issues/${pr}/comments`)
  const earlier = comments.find((comment) => comment.body.startsWith(HEADING))
  if (!body) {
    if (earlier) await github(token, 'DELETE', `/repos/${repo}/issues/comments/${earlier.id}`)
    return
  }
  if (earlier) await github(token, 'PATCH', `/repos/${repo}/issues/comments/${earlier.id}`, { body })
  else await github(token, 'POST', `/repos/${repo}/issues/${pr}/comments`, { body })
}

module.exports = function previewPagesPlugin () {
  return {
    name: 'preview-pages',

    async postBuild ({ plugins, siteConfig }) {
      const { CONTEXT, REVIEW_ID, DEPLOY_PRIME_URL } = process.env
      if (CONTEXT !== 'deploy-preview') return
      try {
        await commentOnPr({
          token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || new URL(process.env.GIT_CREDENTIALS).username,
          repo: repoFromUrl(process.env.REPOSITORY_URL),
          pr: REVIEW_ID,
          previewUrl: DEPLOY_PRIME_URL,
          liveUrl: siteConfig.url,
          pages: pageMap(plugins, siteConfig),
        })
      } catch (err) {
        console.warn(`[preview-pages] Could not comment on PR ${REVIEW_ID}: ${err.message}`)
      }
    },
  }
}

Object.assign(module.exports, { pageMap, renderComment, commentOnPr, repoFromUrl })
