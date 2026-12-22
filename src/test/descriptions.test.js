'use strict'

// Every docs page, in every version, should have a non-empty `description` in its frontmatter.
// Docusaurus's own file globs and frontmatter parser decide what a page is and what its frontmatter says.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {Globby, GlobExcludeDefault, DEFAULT_PARSE_FRONT_MATTER} = require('@docusaurus/utils')
const {site} = require('../../test/helpers/load-ts')
const {loadSiteConfig} = require('../../test/helpers/docs-plugins')

const config = loadSiteConfig()
const docsDirs = (config.default ?? config).plugins
  .filter((p) => Array.isArray(p) && p[0] === '@docusaurus/plugin-content-docs')
  .flatMap(([, {id, path: dir}]) => [dir, `${id}_versioned_docs`])
  .filter((dir) => fs.existsSync(path.join(site, dir)))

test('every docs page has a description', async () => {
  const missing = []
  let pages = 0
  for (const dir of docsDirs) {
    const files = await Globby('**/*.{md,mdx}', {cwd: path.join(site, dir), ignore: GlobExcludeDefault})
    for (const file of files) {
      pages++
      const rel = path.join(dir, file)
      const {frontMatter} = await DEFAULT_PARSE_FRONT_MATTER({fileContent: fs.readFileSync(path.join(site, rel), 'utf8'), filePath: rel})
      if (typeof frontMatter.description !== 'string' || frontMatter.description.trim() === '') missing.push(rel)
    }
  }
  assert.ok(pages > 0, 'found no docs pages')
  assert.deepEqual(missing, [], `Add a \`description\` to the frontmatter of these pages:\n${missing.join('\n')}`)
})
