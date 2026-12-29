'use strict'

// Spec: a request gets Markdown only when its Accept header rates text/markdown above zero and at least as high as
// text/html. Browser Accept headers never get it. A missing page, or a missing .md URL whatever the Accept header, gets a Markdown 404 that links the site's indexes.

const test = require('node:test')
const assert = require('node:assert/strict')

test('prefersMarkdown: text/markdown rated above zero and at least as high as text/html', async () => {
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

// A context whose next() serves `files` by path, like Netlify's static origin: next() alone serves the requested URL.
function context (requestUrl, files) {
  const serve = (url) => {
    const path = new URL(url).pathname
    return path in files ? new Response(files[path].body, { status: files[path].status ?? 200 }) : new Response('<h1>Page Not Found</h1>', { status: 404 })
  }
  // Like Netlify: once next() has served another request, next() without one no longer serves the original URL.
  let served = false
  return {
    next: async (request) => {
      if (!request && served) return new Response('', { status: 404 })
      served = true
      return serve(request ? request.url : requestUrl)
    },
  }
}

async function negotiate (path, files, accept = 'text/markdown') {
  const { default: handler } = await import('../edge-functions/markdown-negotiation.js')
  const url = `https://docs.hazelcast.com${path}`
  return handler(new Request(url, { headers: { accept } }), context(url, files))
}

test('a page with a Markdown copy: the copy, as text/markdown', async () => {
  const res = await negotiate('/hazelcast/5.7/', { '/hazelcast/5.7.md': { body: '# Overview' } })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'text/markdown; charset=utf-8')
  assert.equal(res.headers.get('vary'), 'Accept')
  assert.equal(await res.text(), '# Overview')
})

test('a page without a Markdown copy: its HTML', async () => {
  const res = await negotiate('/', { '/': { body: '<h1>Home</h1>' } })
  assert.equal(res.status, 200)
  assert.equal(await res.text(), '<h1>Home</h1>')
  assert.equal(res.headers.get('vary'), 'Accept')
})

test('a missing page: a Markdown 404 that links the indexes on the same origin', async () => {
  const res = await negotiate('/hazelcast/5.7/no-such-page', {})
  assert.equal(res.status, 404)
  assert.equal(res.headers.get('content-type'), 'text/markdown; charset=utf-8')
  const body = await res.text()
  assert.match(body, /^# Page not found\n/)
  assert.match(body, /\(https:\/\/docs\.hazelcast\.com\/llms\.txt\)/)
})

test('a request that prefers HTML: nothing, so Netlify serves the page as usual', async () => {
  assert.equal(await negotiate('/hazelcast/5.7/maps', {}, 'text/html, text/markdown;q=0.5'), undefined)
})

test('a missing .md URL, whatever the Accept header: the Markdown 404', async () => {
  const { default: handler } = await import('../edge-functions/markdown-not-found.js')
  const url = 'https://docs.hazelcast.com/hazelcast/5.7/no-such-page.md'
  const res = await handler(new Request(url, { headers: { accept: '*/*' } }), context(url, {}))
  assert.equal(res.status, 404)
  assert.match(await res.text(), /^# Page not found\n/)
})

test('an existing .md URL: the file, unchanged', async () => {
  const { default: handler } = await import('../edge-functions/markdown-not-found.js')
  const url = 'https://docs.hazelcast.com/hazelcast/5.7/maps.md'
  const res = await handler(new Request(url), context(url, { '/hazelcast/5.7/maps.md': { body: '# Maps' } }))
  assert.equal(res.status, 200)
  assert.equal(await res.text(), '# Maps')
})
