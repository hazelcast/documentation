'use strict'

const cheerio = require('cheerio')

// Converts a built docs page to Markdown. Two passes:
// 1. cheerio rewrites Docusaurus and Hazelcast components into plain HTML or `md-*` placeholder elements.
// 2. unified converts that to Markdown; the `md-*` handlers emit the explicit start and end tags.
// Format rule: no block may run into the next one, so every container (tabs, admonitions, details, code callouts)
// gets an opening and a closing tag, with a blank line inside each so the Markdown between them still parses.

// The rendered MDX body with its H1. Breadcrumbs, the version badge, the TOC, and pagination sit outside it.
const CONTENT_SELECTOR = '.theme-doc-markdown'

// Docusaurus appends a hash to CSS-module class names (codeBlockTitle_d3dP), so those are matched by prefix.
const byPrefix = (name) => `[class^="${name}_"], [class*=" ${name}_"]`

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
  root.find('.hash-link, button, svg[aria-hidden], span[id]:empty').remove()
  root.find('*').addBack().contents().filter((_, node) => node.type === 'comment').remove()
}

// A code block becomes <pre data-lang data-title> with the code as text. It must stay a <pre>: rehype-remark
// collapses whitespace everywhere else. Prism renders each line as a
// .token-line div; joining their text avoids a blank line after every line. A conum (callout number) stays in its
// line as the text "(1)", which the <CodeCallouts> list after the block refers to.
function codeBlocks ($, root) {
  root.find('.theme-code-block').each((_, block) => {
    const lang = (/\blanguage-(\S+)/.exec($(block).attr('class')) || [])[1]
    const titleEl = $(block).prev(byPrefix('codeBlockTitle'))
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

// Tabs keep every panel, labelled. Labels and panels pair by position. Children are moved, not re-parsed, so nested
// tabs still convert.
function tabs ($, root) {
  root.find('.tabs-container').each((_, container) => {
    const labels = $(container).children('[role=tablist]').children('[role=tab]').map((_, tab) => $(tab).text().trim()).get()
    const panels = $(container).children().children('[role=tabpanel]')
    const group = $('<md-tabs></md-tabs>')
    panels.each((i, panel) => {
      group.append($('<md-tab></md-tab>').attr('label', labels[i] ?? `Tab ${i + 1}`).append($(panel).contents()))
    })
    $(container).replaceWith(group)
  })
}

// An admonition's heading is its type ("note") unless the page gave it a title.
function admonitions ($, root) {
  root.find('.theme-admonition').each((_, admonition) => {
    const type = (/\btheme-admonition-(\w+)/.exec($(admonition).attr('class')) || [])[1] || 'note'
    const heading = $(admonition).children(byPrefix('admonitionHeading')).text().trim()
    const el = $('<md-admonition></md-admonition>').attr('type', type)
    if (heading && heading.toLowerCase() !== type) el.attr('title', heading)
    el.append($(admonition).children(byPrefix('admonitionContent')).contents())
    $(admonition).replaceWith(el)
  })
}

// <details> stays HTML. Its content is unwrapped from Docusaurus's collapsible divs.
function details ($, root) {
  root.find('details').each((_, d) => {
    const summary = inlineText($, $(d).children('summary'))
    const el = $('<md-details></md-details>').attr('summary', summary)
    el.append($(d).find(byPrefix('collapsibleContent')).first().contents())
    $(d).replaceWith(el)
  })
}

// <CodeCallouts> renders divs with a number badge; back to a numbered list inside <md-callouts>.
function codeCallouts ($, root) {
  root.find('.conum-list').each((_, list) => {
    const ol = $('<ol></ol>')
    $(list).children('.conum-item').each((_, item) => {
      $(item).children('i.conum').remove()
      $(item).children('b').first().remove()
      ol.append($('<li></li>').append($(item).contents()))
    })
    $(list).replaceWith($('<md-callouts></md-callouts>').append(ol))
  })
}

// Inline <Badge>: the visible label in brackets. Its tooltip text is in the DOM and would otherwise run into the sentence.
function badges ($, root) {
  root.find('span:has(> [role=note])').each((_, badge) => {
    $(badge).replaceWith(` (${$(badge).find(byPrefix('content')).text().trim()})`)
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

// A GFM table cell holds one line, and cannot merge cells. A table with merged cells or a code block (by now a <pre>,
// from codeBlocks) stays HTML, minus TableCodeBreaks' <span>/<wbr> line-break hints.
// It is carried in a <pre data-raw>, because rehype-remark would collapse the newlines in its code anywhere else.
// Blank lines in its code are dropped: a blank line ends an HTML block, and Markdown parsers would read the rest of the
// table as Markdown.
function htmlTables ($, root) {
  root.find('table:has([rowspan], [colspan], pre)').each((_, table) => {
    $(table).find('colgroup, wbr').remove()
    $(table).find('span').each((_, span) => { $(span).replaceWith($(span).contents()) })
    $(table).find('*').removeAttr('class').removeAttr('style')
    $(table).find('pre').each((_, pre) => {
      const code = $('<code></code>').text($(pre).text().replace(/\n\s*(?=\n)/g, ''))
      if ($(pre).attr('data-lang')) code.addClass(`language-${$(pre).attr('data-lang')}`)
      $(pre).replaceWith($('<pre></pre>').append(code))
    })
    $(table).replaceWith($('<pre data-raw></pre>').text($.html(table)))
  })
}

// Site-relative links and images become absolute, so a page pasted elsewhere still resolves. A link to a page that
// has a Markdown copy points at the copy; other links (assets, archived versions) keep their target.
function links ($, root, { siteUrl, markdownRoutes }) {
  root.find('a[href^="/"]').each((_, a) => {
    const [pathname, hash] = $(a).attr('href').split('#')
    const target = markdownRoutes.has(pathname) ? `${pathname}.md` : pathname
    $(a).attr('href', siteUrl + target + (hash ? `#${hash}` : ''))
  })
  root.find('img[src^="/"]').each((_, img) => { $(img).attr('src', siteUrl + $(img).attr('src')) })
}

// Inline replacements run first, so tab labels, admonition titles, and summaries read clean text.
const TRANSFORMS = [stripChrome, badges, icons, apiReferences, codeBlocks, tabs, admonitions, details, codeCallouts, htmlTables, links]

// mdast HTML node; at block level remark-stringify puts a blank line on each side.
const html = (value) => ({ type: 'html', value })
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1)

// rehype-remark handlers for the placeholders. state.toFlow wraps loose inline content in paragraphs.
const HANDLERS = {
  // Only the <pre> elements codeBlocks() and htmlTables() wrote exist by now; their only child is text.
  pre: (state, node) => {
    const { dataLang, dataTitle, dataRaw } = node.properties
    if (dataRaw !== undefined) return html(node.children.map((c) => c.value).join(''))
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
// `siteUrl` makes links absolute; `markdownRoutes` is the set of routes that have a Markdown copy.
async function toMarkdown (pageHtml, { siteUrl = '', markdownRoutes = new Set() } = {}) {
  const $ = cheerio.load(pageHtml)
  const root = $(CONTENT_SELECTOR).first()
  if (!root.length) return null
  for (const transform of TRANSFORMS) transform($, root, { siteUrl, markdownRoutes })
  return String(await (await getProcessor()).process(root.html()))
}

module.exports = { toMarkdown }
