import { notFound } from '../lib/not-found.js'

// A request for a Markdown copy that does not exist gets a Markdown 404 that links the site's indexes, instead of
// the HTML 404 page. Agents guess these URLs: each copy says that appending .md to a page's URL gives its Markdown.
// No Accept gate, unlike markdown-negotiation.js: an agent that requests a .md URL often sends */* or a browser's
// Accept header.
export default async function markdownNotFound (request, context) {
  const response = await context.next()
  if (response.status === 404 || response.status === 410) return notFound(new URL(request.url).origin)
  return response
}

export const config = {
  path: '/*.md',
  method: 'GET',
}
