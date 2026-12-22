import { notFound } from '../lib/not-found.js'

// Content negotiation: a request for a page that prefers text/markdown in its Accept header gets the page's
// Markdown copy (plugins/markdown-pages writes <route>.md next to each <route>.html) at the page's own URL.
// Agents such as Claude Code send that header; browsers never do, and they get the HTML as before.
// Netlify config redirects cannot match on a request header, hence an edge function. Netlify invokes it only when
// Accept mentions text/markdown (`config.header`); prefersMarkdown() then weighs the q-values.

// True when Accept rates text/markdown above zero and at least as high as text/html.
// A header without text/html (or with only */*) and with text/markdown counts as preferring Markdown.
export function prefersMarkdown (accept) {
  const q = {}
  for (const part of (accept || '').split(',')) {
    const [type, ...params] = part.trim().toLowerCase().split(';')
    const qParam = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
    const value = qParam ? Number(qParam.slice(2)) : 1
    q[type.trim()] = Number.isNaN(value) ? 0 : value
  }
  const markdown = q['text/markdown'] ?? 0
  return markdown > 0 && markdown >= (q['text/html'] ?? 0)
}

// What the URL serves without negotiation, marked as varying by Accept: this request asked for Markdown and got HTML.
// A missing page gets the Markdown 404 instead of the HTML one.
// The original request is passed again: after context.next() served the .md request, next() alone does not serve the
// original URL (on Netlify it returned a 404 for the home page).
async function fallback (request, context) {
  const response = await context.next(request)
  if (response.status === 404 || response.status === 410) return notFound(new URL(request.url).origin)
  response.headers.append('Vary', 'Accept')
  return response
}

export default async function markdownNegotiation (request, context) {
  // Returning nothing lets Netlify serve the request as if the function had not run.
  if (!prefersMarkdown(request.headers.get('accept'))) return undefined
  const url = new URL(request.url)
  // A version's root page is /hazelcast/5.7/ or /hazelcast/5.7, and its copy is /hazelcast/5.7.md.
  url.pathname = `${url.pathname.replace(/\/$/, '')}.md`
  // context.next() with the .md request serves the static file in this request chain. Netlify advises against
  // same-site fetch(), and a rewrite (returning a URL) cannot fall back to the HTML when the .md is missing. Pattern
  // from https://kittygiraudel.com/2026/04/20/content-negotiation-on-netlify/. Accept */* stops the inner request
  // negotiating again; redirect: 'manual' turns a redirected path into a fallback, and the HTML response redirects.
  const headers = new Headers(request.headers)
  headers.set('accept', '*/*')
  const markdown = await context.next(new Request(url, { headers, redirect: 'manual' }))
  // Not a docs page (the home page, a redirect stub, a missing page).
  if (!markdown.ok) return fallback(request, context)
  // The .md file's own headers include netlify.toml's noindex, which suits the Markdown at any URL.
  const responseHeaders = new Headers(markdown.headers)
  responseHeaders.set('Content-Type', 'text/markdown; charset=utf-8')
  responseHeaders.append('Vary', 'Accept')
  return new Response(markdown.body, { status: 200, headers: responseHeaders })
}

export const config = {
  path: '/*',
  method: 'GET',
  // A regex on the header's value, unanchored.
  header: { accept: 'text/markdown' },
  // In URLPattern, `*` also matches `/`, so these cover nested paths.
  excludedPath: ['/*.md', '/assets/*'],
}
