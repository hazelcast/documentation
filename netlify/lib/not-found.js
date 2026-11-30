// Shared by the edge functions in netlify/edge-functions/. It is outside that folder because Netlify deploys each file
// there as a function.

// A short Markdown page for a URL with no page, which points the agent at the indexes.
export function notFound (origin) {
  const body = [
    '# Page not found',
    '',
    'There is no page at this URL in the Hazelcast documentation. To find the page you need, use one of these indexes:',
    `- [llms.txt](${origin}/llms.txt): every page in the current release of each product, and a link to the index of each version`,
    `- [Sitemap](${origin}/sitemap.xml): the URL of every page in the current release of each product, and of pages that exist only in an older release`,
    '',
  ].join('\n')
  return new Response(body, { status: 404, headers: { 'Content-Type': 'text/markdown; charset=utf-8', Vary: 'Accept' } })
}
