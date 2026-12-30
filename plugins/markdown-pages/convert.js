'use strict'

const cheerio = require('cheerio')

// Converts a built docs page to Markdown. Two passes:
// 1. cheerio rewrites Docusaurus and Hazelcast components into plain HTML or `md-*` placeholder elements.
// 2. unified converts that to Markdown; the `md-*` handlers emit the explicit start and end tags.
// Format rule: no block may run into the next one, so every container (tabs, admonitions, details, code callouts)
// gets an opening and a closing tag, with a blank line inside each so the Markdown between them still parses.
// Selectors use functional markup: ARIA roles, Docusaurus's published ThemeClassNames
// (theme-*), and data-md-* attributes on our own components. Where Docusaurus offers none of these, the element's
// position in Docusaurus's own component is used.

// The rendered MDX body with its H1. Breadcrumbs, the version badge, the TOC, and pagination sit outside it.
const CONTENT_SELECTOR = '.theme-doc-markdown'

// Escapes a string for a double-quoted tag attribute.
const attr = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')

// The text of an element, with inline code kept as backticks, for attributes and summaries.
function inlineText ($, el) {
  const copy = $(el).clone()
  copy.find('code').each((_, code) => $(code).replaceWith(`\`${$(code).text()}\``))
  return copy.text().replace(/\s+/g, ' ').trim()
}

// Nodes with no content for a reader: heading permalinks, empty <Anchor> targets, buttons, decorative icons, and the
// <!-- --> separators React puts between adjacent text nodes.
function stripChrome ($, root) {
  root.find('h1, h2, h3, h4, h5, h6').each((_, h) => { $(h).children(`a[href="#${$(h).attr('id')}"]`).remove() })
  root.find('button, svg[aria-hidden], span[id]:empty').remove()
  root.find('*').addBack().contents().filter((_, node) => node.type === 'comment').remove()
}

// A code block becomes <pre data-lang data-title> with the code as text. It must stay a <pre>: rehype-remark
// collapses whitespace everywhere else. Prism renders each line as a
// .token-line div; joining their text avoids a blank line after every line. A conum (callout number) stays in its
// line as the text "(1)", which the <CodeCallouts> list after the block refers to.
function codeBlocks ($, root) {
  root.find('.theme-code-block').each((_, block) => {
    const lang = (/\blanguage-(\S+)/.exec($(block).attr('class')) || [])[1]
    const titleEl = $(block).prev('[data-md-code-title]')
    const title = titleEl.text().trim()
    titleEl.remove()
    const lines = $(block).find('.token-line')
    const code = lines.length ? lines.map((_, line) => $(line).text()).get().join('\n') : $(block).find('pre').text()
    const el = $('<pre></pre>').text(code.replace(/\n+$/, ''))
    if (lang) el.attr('data-lang', lang)
    if (title) el.attr('data-title', title)
    $(block).replaceWith(el)
  })
}

// Tabs keep every panel, labelled. A group is the parent of a [role=tablist]; labels and panels pair by position.
// Children are moved, not re-parsed, so nested tabs still convert.
function tabs ($, root) {
  root.find('[role=tablist]').each((_, tablist) => {
    const container = $(tablist).parent()
    const labels = $(tablist).children('[role=tab]').map((_, tab) => $(tab).text().trim()).get()
    const panels = container.children().children('[role=tabpanel]')
    if (panels.length !== labels.length) {
      throw new Error(`[markdown-pages] tab group with ${labels.length} tabs but ${panels.length} panels: ${labels.join(', ')}`)
    }
    const group = $('<md-tabs></md-tabs>')
    panels.each((i, panel) => {
      group.append($('<md-tab></md-tab>').attr('label', labels[i]).append($(panel).contents()))
    })
    $(container).replaceWith(group)
  })
}

// An admonition's heading is its type ("note") unless the page gave it a title. Docusaurus's AdmonitionLayout renders
// an optional heading div, then the content div.
function admonitions ($, root) {
  root.find('.theme-admonition').each((_, admonition) => {
    const type = (/\btheme-admonition-(\w+)/.exec($(admonition).attr('class')) || [])[1] || 'note'
    const parts = $(admonition).children('div')
    const heading = parts.length > 1 ? parts.first().text().trim() : ''
    const el = $('<md-admonition></md-admonition>').attr('type', type)
    if (heading && heading.toLowerCase() !== type) el.attr('title', heading)
    el.append(parts.last().contents())
    $(admonition).replaceWith(el)
  })
}

// <details> stays HTML. Docusaurus's Details renders the content in two divs after the summary: Collapsible's wrapper,
// then the content div. Last first, so nested details convert inside out.
function details ($, root) {
  root.find('details').get().reverse().forEach((d) => {
    const summary = inlineText($, $(d).children('summary'))
    const el = $('<md-details></md-details>').attr('summary', summary)
    el.append($(d).children('div').children('div').first().contents())
    $(d).replaceWith(el)
  })
}

// <CodeCallouts> renders divs with a number badge; back to a numbered list inside <md-callouts>.
function codeCallouts ($, root) {
  root.find('[data-md-callouts]').each((_, list) => {
    const ol = $('<ol></ol>')
    $(list).children().each((_, item) => {
      $(item).children('i').remove()
      $(item).children('b').first().remove()
      ol.append($('<li></li>').append($(item).contents()))
    })
    $(list).replaceWith($('<md-callouts></md-callouts>').append(ol))
  })
}

// Inline <Badge>: the visible label in brackets. Its tooltip text is in the DOM and would otherwise run into the sentence.
function badges ($, root) {
  root.find('[data-md-badge]').each((_, badge) => {
    $(badge).replaceWith(` (${$(badge).attr('data-md-badge')})`)
  })
}

// Markdown has no superscript, and as plain text an exponent runs into its base: x10<sup>2</sup> would read "x102".
// Other superscripts, such as footnote references, keep their text.
function superscripts ($, root) {
  root.find('sup').each((_, sup) => {
    const text = $(sup).text().trim()
    if (/^\d+$/.test(text)) $(sup).replaceWith(`^${text}`)
  })
}

// <Icon> (feature matrix ticks and crosses) is an SVG whose aria-label carries the meaning.
function icons ($, root) {
  root.find('svg[role=img][aria-label]').each((_, svg) => $(svg).replaceWith($(svg).attr('aria-label')))
  root.find('svg').remove()
}

// <ApiReference> renders in the browser only; the server HTML has a placeholder carrying the spec's URL.
function apiReferences ($, root) {
  root.find('[data-spec-url]').each((_, el) => {
    const url = $(el).attr('data-spec-url')
    const file = url.split('/').pop()
    $(el).replaceWith(`<p>The API reference on this page is generated from an OpenAPI specification: <a href="${attr(url)}">${file}</a>.</p>`)
  })
}

// A GFM table cell holds one line of inline content, and cannot merge cells. A table that needs more gets HTML table
// tags, with Markdown inside the cells.
const HTML_TABLE_CONTENT = '[rowspan], [colspan], pre, ul, ol, dl, p + p, md-tabs, md-admonition, md-details, md-callouts'

function htmlTables ($, root) {
  root.find(`table:has(${HTML_TABLE_CONTENT})`).each((_, table) => {
    const el = $('<md-table></md-table>')
    $(table).find('tr').each((_, tr) => {
      const row = $('<md-row></md-row>')
      $(tr).children('td, th').each((_, cell) => {
        const spans = ['rowspan', 'colspan'].filter((name) => $(cell).attr(name)).map((name) => ` ${name}="${attr($(cell).attr(name))}"`)
        row.append($('<md-cell></md-cell>').attr('tag', cell.name).attr('spans', spans.join('')).append($(cell).contents()))
      })
      el.append(row)
    })
    $(table).replaceWith(el)
  })
  // remark-stringify writes a line break in a Markdown table cell as a space.
  root.find('td br, th br').replaceWith('<md-br></md-br>')
}

// Site-relative links and images become absolute, so a page pasted elsewhere still resolves. A link to a page that
// has a Markdown copy points at the copy; other links (assets, archived versions) keep their target.
function links ($, root, { siteUrl, markdownRoutes, pageUrl }) {
  root.find('a[href^="/"]').each((_, a) => {
    const [pathname, hash] = $(a).attr('href').split('#')
    const target = markdownRoutes.has(pathname) ? `${pathname}.md` : pathname
    $(a).attr('href', siteUrl + target + (hash ? `#${hash}` : ''))
  })
  root.find('img[src^="/"]').each((_, img) => { $(img).attr('src', siteUrl + $(img).attr('src')) })
  // Webpack inlines small images as data URIs, which have no file to link.
  // The Markdown has a link to the HTML page that shows the image, rather than an image.
  root.find('img[src^="data:"]').each((_, img) => {
    $(img).replaceWith($('<a></a>').attr('href', pageUrl).text(`Image: ${$(img).attr('alt') || ''}`))
  })
}

// Inline replacements run first, so tab labels, admonition titles, and summaries read clean text.
const TRANSFORMS = [stripChrome, badges, superscripts, icons, apiReferences, codeBlocks, tabs, admonitions, details, codeCallouts, htmlTables, links]

// mdast HTML node; at block level remark-stringify puts a blank line on each side.
const html = (value) => ({ type: 'html', value })
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1)

// rehype-remark handlers for the placeholders. state.toFlow wraps loose inline content in paragraphs.
const HANDLERS = {
  // Only the <pre> elements codeBlocks() wrote exist by now; their only child is text.
  pre: (state, node) => {
    const { dataLang, dataTitle } = node.properties
    return { type: 'code', lang: dataLang || null, meta: dataTitle ? `title="${attr(dataTitle)}"` : null, value: node.children.map((c) => c.value).join('') }
  },
  'md-tabs': (state, node) => [html('<Tabs>'), ...state.all(node), html('</Tabs>')],
  'md-tab': (state, node) => [html(`<Tab label="${attr(node.properties.label)}">`), ...state.toFlow(state.all(node)), html('</Tab>')],
  'md-admonition': (state, node) => {
    const tag = capitalize(node.properties.type)
    const title = node.properties.title ? ` title="${attr(node.properties.title)}"` : ''
    return [html(`<${tag}${title}>`), ...state.toFlow(state.all(node)), html(`</${tag}>`)]
  },
  'md-details': (state, node) => [html(`<details>\n<summary>${node.properties.summary}</summary>`), ...state.toFlow(state.all(node)), html('</details>')],
  // A blank line ends an HTML block, so the content between the tags parses as Markdown. Tags with no content between
  // them share one HTML node, to avoid a blank line after each.
  'md-table': (state, node) => {
    const nodes = []
    for (const next of [html('<table>'), ...state.all(node), html('</table>')]) {
      const last = nodes.at(-1)
      if (next.type === 'html' && last?.type === 'html') last.value += `\n${next.value}`
      else nodes.push(next)
    }
    return nodes
  },
  'md-row': (state, node) => [html('<tr>'), ...state.all(node), html('</tr>')],
  'md-cell': (state, node) => {
    const { tag, spans } = node.properties
    const content = state.toFlow(state.all(node))
    // A cell with only plain text, or nothing, stays on one line.
    const inline = content.flatMap((block) => block.type === 'paragraph' ? block.children : [block])
    if (content.length < 2 && inline.every((child) => child.type === 'text')) {
      const text = inline.map((child) => child.value).join('').trim()
      return html(`<${tag}${spans}>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</${tag}>`)
    }
    return [html(`<${tag}${spans}>`), ...content, html(`</${tag}>`)]
  },
  'md-br': () => html('<br>'),
  'md-callouts': (state, node) => [html('<CodeCallouts>'), ...state.all(node), html('</CodeCallouts>')],
}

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
    .use(rehypeRemark, { handlers: HANDLERS })
    // Unaligned pipes: padding every cell to its column's width costs tokens and helps no reader.
    .use(remarkGfm, { tablePipeAlign: false })
    .use(remarkStringify, { bullet: '-', emphasis: '_', fences: true, rule: '-' })
  return processor
}

// The page body as Markdown, or null if the page has no content root.
// `siteUrl` makes links absolute; `markdownRoutes` is the set of routes that have a Markdown copy; `pageUrl` is the
// page's own HTML URL.
async function toMarkdown (pageHtml, { siteUrl = '', markdownRoutes = new Set(), pageUrl = '' } = {}) {
  const $ = cheerio.load(pageHtml)
  const root = $(CONTENT_SELECTOR).first()
  if (!root.length) return null
  for (const transform of TRANSFORMS) transform($, root, { siteUrl, markdownRoutes, pageUrl })
  return String(await (await getProcessor()).process(root.html()))
}

module.exports = { toMarkdown }
