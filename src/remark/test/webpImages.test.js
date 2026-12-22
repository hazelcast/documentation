'use strict'

// Spec: a relative PNG or JPG Markdown image is bundled as a WebP copy; other image URLs are left alone.
// Tested against the real pipeline: the plugin runs before Docusaurus's transformImage, as in the build.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const sharp = require('sharp')
const transformImage = require('@docusaurus/mdx-loader/lib/remark/transformImage').default
const {loadTs} = require('../../../test/helpers/load-ts')

const {default: webpImages} = loadTs('src/remark/webpImages.ts')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'webp-images-'))
test.after(() => fs.rmSync(dir, {recursive: true}))
const vfile = {path: path.join(dir, 'docs', 'page.mdx'), data: {compilerName: 'client'}}

test.before(async () => {
  fs.mkdirSync(path.join(dir, 'docs', 'images'), {recursive: true})
  // A photo-like image, which lossy WebP always shrinks.
  const noise = Buffer.alloc(200 * 100 * 3).map(() => Math.floor(Math.random() * 256))
  await sharp(noise, {raw: {width: 200, height: 100, channels: 3}}).png().toFile(path.join(dir, 'docs', 'images', 'Diagram.png'))
})

async function transform (url) {
  const tree = {type: 'root', children: [{type: 'paragraph', children: [{type: 'image', url, alt: 'x'}]}]}
  await webpImages({siteDir: dir})(tree, vfile)
  const afterPlugin = tree.children[0].children[0].url
  await transformImage({siteDir: dir, staticDirs: [], onBrokenMarkdownImages: 'ignore'})(tree, vfile)
  return {afterPlugin, node: tree.children[0].children[0]}
}

test('a relative PNG is bundled as a WebP copy with the same dimensions', async () => {
  const {afterPlugin, node} = await transform('./images/Diagram.png')
  assert.match(afterPlugin, /^@site\/node_modules\/\.cache\/webp-images\/[0-9a-f]{16}\/Diagram\.webp$/)
  const attrs = Object.fromEntries(node.attributes.map((a) => [a.name, a.value]))
  assert.match(attrs.src.value, /Diagram\.webp/)
  assert.equal(attrs.width, '200')
  assert.equal(attrs.height, '100')
  const meta = await sharp(path.join(dir, afterPlugin.slice('@site/'.length))).metadata()
  assert.equal(meta.format, 'webp')
})

test('the same source reuses the cached copy', async () => {
  const first = (await transform('./images/Diagram.png')).afterPlugin
  const second = (await transform('images/Diagram.png')).afterPlugin
  assert.equal(second, first)
})

for (const url of ['/img/static.png', 'https://example.com/x.png', './images/Diagram.png?raw', './images/missing.png', './images/anim.gif']) {
  test(`leaves ${url} alone`, async () => {
    assert.equal((await transform(url)).afterPlugin, url)
  })
}
