'use strict'

const path = require('node:path')
const fs = require('node:fs')

const { normalizeUrl } = require('@docusaurus/utils')
const { applyTrailingSlash } = require('@docusaurus/utils-common')

// Emits /llms.txt at build time (llmstxt.org): an H1, a blockquote summary, then one H2 per product listing
// `- [Title](absolute url): description` entries, all taken from the docs plugin's loaded content. Also emits
// <version root>/llms.txt for every version of each versioned product, linked from /llms.txt.
// Runs in postBuild because it needs props.plugins (every plugin's loaded content) and outDir together.

// A LoadedPlugin's name, not its package name.
const DOCS_PLUGIN_NAME = 'docusaurus-plugin-content-docs'
const OUT_PATH = 'llms.txt'

// Description is the page's `description` frontmatter or else its excerpt; capped to stay scannable.
const MAX_DESCRIPTION = 200

const oneLine = (text) => String(text || '').replace(/\s+/g, ' ').trim()

function summarise (text) {
  const line = oneLine(text)
  if (line.length <= MAX_DESCRIPTION) return line
  const cut = line.slice(0, MAX_DESCRIPTION)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut) + '…'
}

// 'management-center' -> 'Management Center'; only used for instances the navbar doesn't name.
const titleCase = (id) =>
  id.split(/[-_]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')

// Product display names from the navbar, so the index can't drift from the site (`hazelcast` is the URL
// segment, the product is "Platform"). Only `docSidebar` items name an instance; others fall back to their id.
function productLabels (siteConfig) {
  const items = siteConfig.themeConfig?.navbar?.items ?? []
  const labels = new Map()
  items.forEach((item, position) => {
    if (item.type === 'docSidebar' && item.docsPluginId) {
      labels.set(item.docsPluginId, { label: item.label, position })
    }
  })
  return labels
}

// The version indexed per component: `isLast`, which src/docsPlugins.ts sets to the newest release, so
// snapshots are excluded as in the sitemap and canonical. An unversioned component has one version.
function currentVersion (plugin) {
  const versions = plugin.content?.loadedVersions ?? []
  const version = versions.find((candidate) => candidate.isLast)
  if (!version) {
    throw new Error(`[llms-txt] docs instance '${plugin.options.id}' has no version marked isLast`)
  }
  return version
}

// URL segment the version is served under, or null if unversioned (versioned instances serve one segment
// below the component root, unversioned ones at the root).
function versionSegment (plugin, version, baseUrl) {
  const root = normalizeUrl([baseUrl, plugin.options.routeBasePath])
  const prefix = root.endsWith('/') ? root : `${root}/`
  return version.path.startsWith(prefix) ? version.path.slice(prefix.length) : null
}

// Keyed by id, as sidebar items are. Unlisted pages are omitted: they render noindex.
function publishedDocs (version) {
  return new Map(
    version.docs.filter((doc) => !doc.draft && !doc.unlisted).map((doc) => [doc.id, doc]),
  )
}

// Flattens a category depth-first in sidebar order; a doc `link` is its landing page and comes first.
// generated-index links and link/html items contribute nothing.
function collectCategory (category, byId, seen, out) {
  if (category.link?.type === 'doc') addDoc(category.link.id, byId, seen, out)
  for (const item of category.items) {
    if (item.type === 'category') collectCategory(item, byId, seen, out)
    else if (item.type === 'doc' || item.type === 'ref') addDoc(item.id, byId, seen, out)
  }
}

function addDoc (id, byId, seen, out) {
  if (seen.has(id)) return
  const doc = byId.get(id)
  if (!doc) return
  seen.add(id)
  out.push(doc)
}

// Splits sidebars into top-level pages, one group per top-level category, then pages the sidebars never reach.
// That last group stays: an unreachable page is still published, so the index must list it.
function sections (version, byId) {
  const seen = new Set()
  const loose = []
  const groups = []
  for (const sidebar of Object.values(version.sidebars ?? {})) {
    for (const item of sidebar) {
      if (item.type === 'category') {
        const entries = []
        collectCategory(item, byId, seen, entries)
        if (entries.length) groups.push({ label: item.label, entries })
      } else if (item.type === 'doc' || item.type === 'ref') {
        addDoc(item.id, byId, seen, loose)
      }
    }
  }
  const unreachable = [...byId.values()].filter((doc) => !seen.has(doc.id))
  return { loose, groups, unreachable }
}

// Links the page's Markdown copy, which plugins/markdown-pages writes for every page listed here (it skips drafts and
// unlisted pages too, and requires trailingSlash: false).
function entryLine (doc, siteConfig) {
  const url =
    siteConfig.url +
    applyTrailingSlash(doc.permalink, { trailingSlash: false, baseUrl: siteConfig.baseUrl }) +
    '.md'
  const description = summarise(doc.description)
  return `- [${oneLine(doc.title)}](${url})${description ? `: ${description}` : ''}`
}

// Loose pages, then one section per top-level category at heading level `h`, then pages the sidebars never reach.
function renderSections ({ loose, groups, unreachable }, siteConfig, lines, h) {
  for (const doc of loose) lines.push(entryLine(doc, siteConfig))
  if (loose.length) lines.push('')
  for (const group of groups) {
    lines.push(`${h} ${group.label}`, '')
    for (const doc of group.entries) lines.push(entryLine(doc, siteConfig))
    lines.push('')
  }
  if (unreachable.length) {
    lines.push(`${h} Other pages`, '')
    for (const doc of unreachable) lines.push(entryLine(doc, siteConfig))
    lines.push('')
  }
}

const versionName = (index) => (index.segment ? `${index.label} ${index.segment}` : index.label)
const versionFileUrl = (index, siteConfig) => `${siteConfig.url}${index.version.path}/llms.txt`
const finish = (lines) => lines.join('\n').replace(/\n+$/, '\n')

// The root index: a link to the index of every version of each versioned product, then each product's current release in full.
// Versions comes first because it is short and fetch tools may truncate the long product sections after it.
function render (products, siteConfig) {
  const lines = [`# ${siteConfig.title}`, '']
  if (siteConfig.tagline) lines.push(`> ${siteConfig.tagline}`, '')
  lines.push(
    'This index lists every page in the current release of each product. Each link is the Markdown copy of a ' +
      'page, and the same URL without `.md` is the page itself. The Versions section below links a separate index ' +
      'for each version of each product, including earlier releases and unreleased snapshot versions.',
    '',
  )
  const versioned = products.flatMap((product) => product.versions)
  if (versioned.length) {
    lines.push('## Versions', '')
    for (const index of versioned) {
      const note = index.snapshot ? ': Unreleased' : index === index.product.current ? ': Current release, listed below' : ''
      lines.push(`- [${versionName(index)}](${versionFileUrl(index, siteConfig)})${note}`)
    }
    lines.push('')
  }
  for (const product of products) {
    lines.push(`## ${versionName(product.current)}`, '')
    renderSections(product.current, siteConfig, lines, '###')
  }
  return finish(lines)
}

// One version's index, served at that version's root, e.g. /hazelcast/5.6/llms.txt. Its H1 names the product and version.
function renderVersion (index, siteConfig) {
  const lines = [`# ${versionName(index)}`, '']
  lines.push(`> Every page in ${versionName(index)} of the ${siteConfig.title}.`, '')
  if (index.snapshot) lines.push('This version is unreleased. Its pages can change before the release.', '')
  lines.push(
    'Each link is the Markdown copy of a page, and the same URL without `.md` is the page itself. For the other ' +
      `products and versions, see [llms.txt](${siteConfig.url}${siteConfig.baseUrl}llms.txt).`,
    '',
  )
  renderSections(index, siteConfig, lines, '##')
  return finish(lines)
}

const pageCount = (index) =>
  index.loose.length + index.unreachable.length + index.groups.reduce((n, g) => n + g.entries.length, 0)

module.exports = function llmsTxtPlugin () {
  return {
    name: 'llms-txt',

    // postBuild only: a published artifact written from the same build its URLs point at. No timestamp, so output is deterministic.
    async postBuild ({ outDir, siteConfig, plugins }) {
      const labels = productLabels(siteConfig)
      // Positions index every navbar item, not only the docSidebar ones.
      const afterNavbar = siteConfig.themeConfig?.navbar?.items?.length ?? 0
      const products = plugins
        .filter((plugin) => plugin.name === DOCS_PLUGIN_NAME)
        .map((plugin, index) => {
          const id = plugin.options.id
          const named = labels.get(id)
          const label = named?.label ?? titleCase(id)
          const last = currentVersion(plugin)
          const product = {
            // Instances the navbar doesn't name sort last, in config order.
            order: named?.position ?? afterNavbar + index,
          }
          const indexOf = (version) => ({
            product,
            version,
            label,
            segment: versionSegment(plugin, version, siteConfig.baseUrl),
            // Docusaurus names the docs folder's own version 'current'; unless it is the newest release, it is the snapshot.
            snapshot: !version.isLast && version.versionName === 'current',
            ...sections(version, publishedDocs(version)),
          })
          product.current = indexOf(last)
          // In loadedVersions order: the snapshot, then releases newest first. An unversioned product has no segment
          // and no index of its own, because the root index already lists all of it.
          product.versions = plugin.content.loadedVersions
            .map((version) => (version === last ? product.current : indexOf(version)))
            .filter((v) => v.segment)
          return product
        })
        .sort((a, b) => a.order - b.order)

      // Fail rather than publish an empty llms.txt.
      if (products.length === 0) {
        throw new Error(`[llms-txt] no '${DOCS_PLUGIN_NAME}' instances found — nothing to index`)
      }

      fs.writeFileSync(path.join(outDir, OUT_PATH), render(products, siteConfig), 'utf8')
      const pages = products.reduce((total, p) => total + pageCount(p.current), 0)
      console.log(`[llms-txt] Wrote ${OUT_PATH} (${pages} pages across ${products.length} products)`)

      const versions = products.flatMap((product) => product.versions)
      for (const index of versions) {
        // version.path includes baseUrl; outDir does not.
        const dir = path.join(outDir, index.version.path.slice(siteConfig.baseUrl.length))
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, OUT_PATH), renderVersion(index, siteConfig), 'utf8')
      }
      console.log(`[llms-txt] Wrote ${versions.length} version indexes`)
    },
  }
}
