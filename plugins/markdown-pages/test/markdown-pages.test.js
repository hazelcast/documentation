'use strict'

// Spec: each published docs page gets a .md file next to its .html, holding YAML frontmatter (url, version, page
// badges), a one-paragraph pointer to the page's version index (if versioned) and the root llms.txt, and the page body converted from the built HTML, H1 included. Page chrome outside the content root is left out.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const markdownPages = require('..')

const SITE = {
  url: 'https://docs.hazelcast.com',
  baseUrl: '/',
  trailingSlash: false,
  themeConfig: { navbar: { items: [{ type: 'docSidebar', docsPluginId: 'hazelcast', label: 'Platform' }] } },
}

// Minified like a real build: unquoted attributes, chrome around the content root.
const page = (body) =>
  `<html><body><nav class=breadcrumbs>Docs</nav><article><div class="theme-doc-markdown markdown">${body}</div>` +
  `<nav class=pagination-nav>Next</nav></article></body></html>`

const doc = (permalink, extra = {}) => ({ id: permalink, title: 'Maps', description: 'About maps.', permalink, ...extra })
const plugin = (docs, version = { path: '/hazelcast/5.7' }, id = 'hazelcast') => ({
  name: 'docusaurus-plugin-content-docs',
  options: { id, routeBasePath: id },
  content: { loadedVersions: [{ ...version, docs }] },
})

const tmpDirs = []
test.after(() => tmpDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })))

function site (files) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'markdown-pages-'))
  tmpDirs.push(outDir)
  for (const [file, html] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(outDir, file)), { recursive: true })
    fs.writeFileSync(path.join(outDir, file), html)
  }
  return outDir
}

async function run (outDir, docs, siteConfig = SITE, docsPlugin = plugin(docs)) {
  const log = console.log
  console.log = () => {}
  try {
    await markdownPages().postBuild({ outDir, siteConfig, plugins: [docsPlugin] })
  } finally {
    console.log = log
  }
}

test('writes frontmatter and the converted body next to the HTML', async () => {
  const outDir = site({ 'hazelcast/5.7/maps.html': page('<header><h1>Maps</h1></header><p>A <code>map</code> stores <a href=/hazelcast/5.7/keys>keys</a>.</p>') })
  await run(outDir, [doc('/hazelcast/5.7/maps')])
  const md = fs.readFileSync(path.join(outDir, 'hazelcast/5.7/maps.md'), 'utf8')
  assert.equal(
    md,
    '---\nurl: "https://docs.hazelcast.com/hazelcast/5.7/maps"\n---\n\n' +
      'For an index of every page in Platform 5.7, see [the Platform 5.7 index](https://docs.hazelcast.com/hazelcast/5.7/llms.txt). ' +
      'For the other products and versions, see [llms.txt](https://docs.hazelcast.com/llms.txt). ' +
      'Any page in these docs is available as Markdown by appending `.md` to its URL.\n\n' +
      '# Maps\n\nA `map` stores [keys](https://docs.hazelcast.com/hazelcast/5.7/keys).\n',
  )
})

test('states the version and page badges in frontmatter, and links sibling pages to their .md copies', async () => {
  const outDir = site({
    'hazelcast/5.7/maps.html': page('<p>See <a href=/hazelcast/5.7/keys>keys</a>.</p>'),
    'hazelcast/5.7/keys.html': page('<p>Keys</p>'),
  })
  const docs = [doc('/hazelcast/5.7/maps', { frontMatter: { enterprise: true, beta: false } }), doc('/hazelcast/5.7/keys')]
  const log = console.log
  console.log = () => {}
  try {
    await markdownPages().postBuild({ outDir, siteConfig: SITE, plugins: [plugin(docs, { path: '/hazelcast/5.7', label: '5.7' })] })
  } finally {
    console.log = log
  }
  const md = fs.readFileSync(path.join(outDir, 'hazelcast/5.7/maps.md'), 'utf8')
  assert.match(md, /\nversion: "5.7"\nenterprise: true\n---/)
  assert.doesNotMatch(md, /beta/)
  assert.match(md, /\[keys\]\(https:\/\/docs.hazelcast.com\/hazelcast\/5.7\/keys.md\)/)
})

test('a page of an unversioned product links only the root llms.txt', async () => {
  const outDir = site({ 'cloud/overview.html': page('<p>Cloud</p>') })
  await run(outDir, [doc('/cloud/overview')], SITE, plugin([doc('/cloud/overview')], { path: '/cloud' }, 'cloud'))
  const md = fs.readFileSync(path.join(outDir, 'cloud/overview.md'), 'utf8')
  assert.match(md, /\nFor an index of every page in the current release of each product, see \[llms\.txt\]\(https:\/\/docs\.hazelcast\.com\/llms\.txt\)\. Any page/)
  assert.doesNotMatch(md, /index\]\(/)
})

test('writes a version root page, whose permalink ends in a slash, next to its HTML', async () => {
  const outDir = site({ 'hazelcast/6.0-snapshot.html': page('<p>Root</p>') })
  await run(outDir, [doc('/hazelcast/6.0-snapshot/')])
  const md = fs.readFileSync(path.join(outDir, 'hazelcast/6.0-snapshot.md'), 'utf8')
  assert.match(md, /url: "https:\/\/docs.hazelcast.com\/hazelcast\/6.0-snapshot"/)
})

test('leaves out chrome outside the content root', async () => {
  const outDir = site({ 'a.html': page('<p>Body</p>') })
  await run(outDir, [doc('/a')])
  const md = fs.readFileSync(path.join(outDir, 'a.md'), 'utf8')
  assert.doesNotMatch(md, /Docs|Next/)
})

test('skips unlisted and draft pages', async () => {
  const outDir = site({ 'a.html': page('<p>A</p>'), 'b.html': page('<p>B</p>') })
  await run(outDir, [doc('/a', { unlisted: true }), doc('/b', { draft: true })])
  assert.ok(!fs.existsSync(path.join(outDir, 'a.md')))
  assert.ok(!fs.existsSync(path.join(outDir, 'b.md')))
})

test('fails on a page without a content root', async () => {
  const outDir = site({ 'a.html': '<html><body><p>No article</p></body></html>' })
  await assert.rejects(run(outDir, [doc('/a')]), /no content root/)
})

test('fails unless trailingSlash is false', async () => {
  await assert.rejects(run(site({}), [], { ...SITE, trailingSlash: undefined }), /expects trailingSlash: false/)
})
