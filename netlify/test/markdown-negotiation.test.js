'use strict'

// Spec: a request gets Markdown only when its Accept header rates text/markdown above zero and at least as high as
// text/html. Browser Accept headers never get it.

const test = require('node:test')
const assert = require('node:assert/strict')

test('prefersMarkdown', async () => {
  const { prefersMarkdown } = await import('../edge-functions/markdown-negotiation.js')
  assert.equal(prefersMarkdown('text/markdown'), true)
  assert.equal(prefersMarkdown('text/markdown, text/html, */*'), true)
  assert.equal(prefersMarkdown('text/html;q=0.9, text/markdown'), true)
  assert.equal(prefersMarkdown('text/markdown;q=0.5, */*;q=0.1'), true)
  assert.equal(prefersMarkdown('text/html, text/markdown;q=0.9'), false)
  assert.equal(prefersMarkdown('text/markdown;q=0'), false)
  assert.equal(prefersMarkdown('text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'), false)
  assert.equal(prefersMarkdown('*/*'), false)
  assert.equal(prefersMarkdown(null), false)
})
