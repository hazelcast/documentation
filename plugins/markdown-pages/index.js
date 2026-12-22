'use strict'

const path = require('node:path')
const fs = require('node:fs')
const { applyTrailingSlash } = require('@docusaurus/utils-common')
const { toMarkdown } = require('./convert')
const { productLabels, versionIndex } = require('../lib/version-index')

// Writes a Markdown copy of each docs page next to its HTML (foo.html -> foo.md), for LLMs and agents.
// Converts the built HTML, not the MDX source, so partials, imported examples, and variables are already resolved.
// Runs in postBuild because it needs the HTML on disk and every docs plugin's loaded content.

// A LoadedPlugin's name, not its package name.
const DOCS_PLUGIN_NAME = 'docusaurus-plugin-content-docs'

// Page-level badges, from frontmatter. They render outside the content root, so the Markdown states them here.
const BADGE_KEYS = ['enterprise', 'beta', 'experimental']

// JSON strings are valid YAML scalars, so values need no further escaping.
const frontmatter = (fields) =>
  ['---', ...Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `${k}: ${JSON.stringify(v)}`), '---', ''].join('\n')

// A Markdown page has no site navigation, so it points to the index. Body text, not frontmatter: fetch tools that
// summarize a page keep visible text more reliably. Neutral wording, because a page that commands the reader reads
// as prompt injection. No `>`: the body uses it only for real quotations. A versioned page links its version's index
// first, because the next page an agent needs is usually in the same version.
const preamble = (siteUrl, index) =>
  (index
    ? `For an index of every page in ${index.name}, see [the ${index.name} index](${index.url}). ` +
      `For the other products and versions, see [llms.txt](${siteUrl}/llms.txt). `
    : `For an index of every page in the current release of each product, see [llms.txt](${siteUrl}/llms.txt). `) +
  'Any page in these docs is available as Markdown by appending `.md` to its URL.'

// Every published page of every version, with its version label and index. Unlisted pages are skipped: they render
// noindex, as in llms.txt.
function publishedDocs (plugins, siteConfig) {
  const labels = productLabels(siteConfig)
  return plugins
    .filter((plugin) => plugin.name === DOCS_PLUGIN_NAME)
    .flatMap((plugin) =>
      (plugin.content?.loadedVersions ?? []).flatMap((version) => {
        const index = versionIndex(plugin, version, siteConfig, labels)
        return version.docs.map((doc) => ({ doc, versionLabel: version.label, index }))
      }),
    )
    .filter(({ doc }) => !doc.draft && !doc.unlisted)
}

module.exports = function markdownPagesPlugin () {
  return {
    name: 'markdown-pages',

    async postBuild ({ outDir, siteConfig, plugins }) {
      // A page's HTML is at <route>.html only without trailing slashes.
      if (siteConfig.trailingSlash !== false) {
        throw new Error('[markdown-pages] expects trailingSlash: false; HTML paths would be <permalink>/index.html')
      }
      // A version's root doc has the permalink /hazelcast/6.0-snapshot/ but is written to 6.0-snapshot.html.
      const pages = publishedDocs(plugins, siteConfig).map((page) => ({
        ...page,
        route: applyTrailingSlash(page.doc.permalink, { trailingSlash: false, baseUrl: siteConfig.baseUrl }),
      }))
      const markdownRoutes = new Set(pages.map((page) => page.route))
      for (const { doc, versionLabel, index, route } of pages) {
        const htmlPath = path.join(outDir, `${route}.html`)
        const body = await toMarkdown(fs.readFileSync(htmlPath, 'utf8'), { siteUrl: siteConfig.url, markdownRoutes, pageUrl: siteConfig.url + route })
        if (body === null) {
          throw new Error(`[markdown-pages] no content root in ${htmlPath}`)
        }
        const badges = Object.fromEntries(BADGE_KEYS.map((key) => [key, doc.frontMatter?.[key] === true]))
        // No title: the body's H1 carries it. No description: it helps a reader decide whether to open a page, and an
        // agent reading this copy has already opened it. llms.txt lists the descriptions.
        const header = frontmatter({
          url: siteConfig.url + route,
          version: versionLabel,
          ...badges,
        })
        fs.writeFileSync(htmlPath.replace(/\.html$/, '.md'), `${header}\n${preamble(siteConfig.url, index)}\n\n${body}`, 'utf8')
      }
      console.log(`[markdown-pages] Wrote ${pages.length} Markdown pages`)
    },
  }
}
