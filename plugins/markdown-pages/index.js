'use strict'

const path = require('node:path')
const fs = require('node:fs')
const cheerio = require('cheerio')
const { applyTrailingSlash } = require('@docusaurus/utils-common')

// Writes a Markdown copy of each docs page next to its HTML (foo.html -> foo.md), for LLMs and agents.
// Converts the built HTML, not the MDX source, so partials, imported examples, and variables are already resolved.
// Runs in postBuild because it needs the HTML on disk and every docs plugin's loaded content.

// A LoadedPlugin's name, not its package name.
const DOCS_PLUGIN_NAME = 'docusaurus-plugin-content-docs'
// The rendered MDX body with its H1. Breadcrumbs, the version badge, the TOC, and pagination sit outside it.
const CONTENT_SELECTOR = '.theme-doc-markdown'

let processor

// unified and its plugins are ESM-only, so they load once, on first use.
async function getProcessor () {
  if (processor) return processor
  const [{ unified }, { default: rehypeParse }, { default: rehypeRemark }, { default: remarkGfm }, { default: remarkStringify }] =
    await Promise.all([
      import('unified'),
      import('rehype-parse'),
      import('rehype-remark'),
      import('remark-gfm'),
      import('remark-stringify'),
    ])
  processor = unified()
    .use(rehypeParse, { fragment: true })
    // Component handlers (rehype plugins) go here, before the HTML is converted.
    .use(rehypeRemark)
    .use(remarkGfm)
    .use(remarkStringify, { bullet: '-', emphasis: '_', fences: true, rule: '-' })
  return processor
}

// The page body as Markdown, or null if the page has no content root.
async function toMarkdown (html) {
  const root = cheerio.load(html)(CONTENT_SELECTOR).first()
  if (!root.length) return null
  return String(await (await getProcessor()).process(root.html()))
}

// JSON strings are valid YAML scalars, so values need no further escaping.
const frontmatter = (fields) =>
  ['---', ...Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `${k}: ${JSON.stringify(v)}`), '---', ''].join('\n')

// Every published page of every version. Unlisted pages are skipped: they render noindex, as in llms.txt.
function publishedDocs (plugins) {
  return plugins
    .filter((plugin) => plugin.name === DOCS_PLUGIN_NAME)
    .flatMap((plugin) => plugin.content?.loadedVersions ?? [])
    .flatMap((version) => version.docs)
    .filter((doc) => !doc.draft && !doc.unlisted)
}

module.exports = function markdownPagesPlugin () {
  return {
    name: 'markdown-pages',

    async postBuild ({ outDir, siteConfig, plugins }) {
      // A page's HTML is at <permalink>.html only without trailing slashes.
      if (siteConfig.trailingSlash !== false) {
        throw new Error('[markdown-pages] expects trailingSlash: false; HTML paths would be <permalink>/index.html')
      }
      const docs = publishedDocs(plugins)
      for (const doc of docs) {
        // A version's root doc has the permalink /hazelcast/6.0-snapshot/ but is written to 6.0-snapshot.html.
        const route = applyTrailingSlash(doc.permalink, { trailingSlash: false, baseUrl: siteConfig.baseUrl })
        const htmlPath = path.join(outDir, `${route}.html`)
        const body = await toMarkdown(fs.readFileSync(htmlPath, 'utf8'))
        if (body === null) {
          throw new Error(`[markdown-pages] no '${CONTENT_SELECTOR}' element in ${htmlPath}`)
        }
        const header = frontmatter({ title: doc.title, description: doc.description, url: siteConfig.url + route })
        fs.writeFileSync(htmlPath.replace(/\.html$/, '.md'), `${header}\n${body}`, 'utf8')
      }
      console.log(`[markdown-pages] Wrote ${docs.length} Markdown pages`)
    },
  }
}

module.exports.toMarkdown = toMarkdown
