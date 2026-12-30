'use strict'

// Spec: toMarkdown converts a built page's content root to Markdown in which no block runs into the next. Each
// container (tabs, admonitions, details, code callouts) has an opening and a closing tag; code keeps its lines,
// language, and title; component chrome is dropped. Fixtures are trimmed copies of the built HTML.

const test = require('node:test')
const assert = require('node:assert/strict')
const { toMarkdown } = require('../convert')

const page = (body) => `<html><body><article><div class="theme-doc-markdown markdown">${body}</div></article></body></html>`
const convert = (body, options) => toMarkdown(page(body), options)

const codeBlock = (lang, lines) =>
  `<div class="language-${lang} codeBlockContainer_Ckt0 theme-code-block"><div class=codeBlockContent_bxn0>` +
  `<div class=codeBlockHeader_i5dE><span class=codeBlockLanguage_WBf3>${lang}</span><button>Copy</button></div>` +
  `<pre tabindex=0 class="prism-code language-${lang}"><code class=codeBlockLines_p187>` +
  lines.map((line) => `<div class=token-line><span class="token plain">${line}</span><br></div>`).join('') +
  '</code></pre></div></div>'

test('returns null without a content root', async () => {
  assert.equal(await toMarkdown('<html><body><p>x</p></body></html>'), null)
})

test('drops heading permalinks, empty anchors, and React text separators', async () => {
  const md = await convert(
    '<h2 class=anchor id=maps>Maps<a href=#maps class=hash-link aria-label="Direct link to Maps">​</a></h2>' +
      '<span id=non-stop></span><p>Hazelcast <!-- -->Enterprise<!-- --> Edition</p>',
  )
  assert.equal(md, '## Maps\n\nHazelcast Enterprise Edition\n')
})

test('code block: one line per line, with language and title, and without the language label', async () => {
  const md = await convert(`<div class=codeBlockTitle_d3dP data-md-code-title>Member API</div>${codeBlock('java', ['a();', '  b();'])}`)
  assert.equal(md, '```java title="Member API"\na();\n  b();\n```\n')
})

test('code block: a conum stays on its line as (N)', async () => {
  const md = await convert(
    '<div class="language-xml theme-code-block"><pre><code><div class=token-line><span>&lt;url/&gt;</span> ' +
      '<i class=conum data-value=1></i><b>(<!-- -->1<!-- -->)</b><br></div></code></pre></div>',
  )
  assert.equal(md, '```xml\n<url/> (1)\n```\n')
})

test('tabs: every panel, labelled, between <Tabs> and </Tabs>', async () => {
  const md = await convert(
    '<div class="theme-tabs-container tabs-container"><ul role=tablist class=tabs>' +
      '<li role=tab aria-selected=true>XML</li><li role=tab aria-selected=false>Java</li></ul>' +
      `<div class=margin-top--md><div role=tabpanel>${codeBlock('xml', ['&lt;map/&gt;'])}</div>` +
      '<div role=tabpanel hidden><p>Use the API.</p></div></div></div><p>After the tabs.</p>',
  )
  assert.equal(
    md,
    '<Tabs>\n\n<Tab label="XML">\n\n```xml\n<map/>\n```\n\n</Tab>\n\n<Tab label="Java">\n\nUse the API.\n\n</Tab>\n\n</Tabs>\n\nAfter the tabs.\n',
  )
})

test('tabs: nested groups convert too', async () => {
  const group = (label, inner) =>
    `<div class=tabs-container><ul role=tablist><li role=tab>${label}</li></ul><div><div role=tabpanel>${inner}</div></div></div>`
  const md = await convert(group('Outer', group('Inner', '<p>Deep</p>')))
  assert.match(md, /<Tab label="Outer">\n\n<Tabs>\n\n<Tab label="Inner">\n\nDeep\n\n<\/Tab>\n\n<\/Tabs>\n\n<\/Tab>/)
})

test('admonition: a tag named for its type, with a custom title as an attribute', async () => {
  const admonition = (type, heading) =>
    `<div class="theme-admonition theme-admonition-${type} alert"><div class=admonitionHeading_Gvgb>` +
    `<span class=admonitionIcon_Rf37><svg aria-hidden></svg></span>${heading}</div>` +
    '<div class=admonitionContent_BuS1><p>Body.</p></div></div>'
  assert.equal(await convert(admonition('note', 'note')), '<Note>\n\nBody.\n\n</Note>\n')
  assert.equal(await convert(admonition('caution', 'Deprecated "API"')), '<Caution title="Deprecated &quot;API&quot;">\n\nBody.\n\n</Caution>\n')
})

test('details: summary with inline code, content unwrapped, closing tag', async () => {
  const md = await convert(
    '<details class=details_lb9f data-collapsed=true><summary>Adding to <code>Config</code></summary>' +
      '<div><div class=collapsibleContent_i85q><p>Inside.</p></div></div></details>',
  )
  assert.equal(md, '<details>\n<summary>Adding to `Config`</summary>\n\nInside.\n\n</details>\n')
})

test('code callouts: a numbered list between <CodeCallouts> tags', async () => {
  const md = await convert(
    '<div class=conum-list data-md-callouts><div class=conum-item><i class=conum data-value=1></i><b>1</b> <!-- -->Repository.</div>' +
      '<div class=conum-item><i class=conum data-value=2></i><b>2</b> Version.</div></div>',
  )
  assert.equal(md, '<CodeCallouts>\n\n1. Repository.\n2. Version.\n\n</CodeCallouts>\n')
})

test('tabs: a group whose panels cannot be found fails rather than losing them', async () => {
  await assert.rejects(
    convert('<div><ul role=tablist><li role=tab>XML</li><li role=tab>Java</li></ul><section><div><div role=tabpanel>x</div></div></section></div>'),
    /2 tabs but 0 panels: XML, Java/,
  )
})

test('inline badge: its label in brackets, without the tooltip', async () => {
  const md = await convert(
    '<p>Persistence<span class=badge_WFAO data-md-badge="Enterprise Edition"><span class="badge_wkXN trigger_fxE_" aria-label="Enterprise Edition: more information">' +
      '<svg aria-hidden></svg><span class=content_LbIf>Enterprise Edition</span></span>' +
      '<span role=note class=popover_Tx9d>This feature requires Hazelcast Enterprise.</span></span> stores data.</p>',
  )
  assert.equal(md, 'Persistence (Enterprise Edition) stores data.\n')
})

test('a numeric superscript becomes ^N; other superscripts keep their text', async () => {
  const md = await convert('<p>V99 = x10<sup>2</sup>, backup count<sup>[<a href="#_footnotedef_1">1</a>]</sup></p>')
  assert.equal(md, 'V99 = x10^2, backup count\\[[1](#_footnotedef_1)]\n')
})

test('icon: its aria-label', async () => {
  const md = await convert(
    '<table><thead><tr><th>Feature</th><th>Enterprise</th></tr></thead><tbody><tr><td>CP</td>' +
      '<td><div class=iconContainer_LQjW><svg role=img aria-label=Supported><path d=M0></path></svg></div></td></tr></tbody></table>',
  )
  assert.equal(md, '| Feature | Enterprise |\n| - | - |\n| CP | Supported |\n')
})

test('API reference placeholder: a link to the spec', async () => {
  const md = await convert('<div class=placeholder_x data-spec-url=/hazelcast/5.7/_attachments/swagger/api.yaml>Loading API reference…</div>', {
    siteUrl: 'https://docs.hazelcast.com',
  })
  assert.equal(md, 'The API reference on this page is generated from an OpenAPI specification: [api.yaml](https://docs.hazelcast.com/hazelcast/5.7/_attachments/swagger/api.yaml).\n')
})

test('a table with merged cells or code blocks gets HTML table tags, with Markdown in its cells', async () => {
  const md = await convert(
    '<table><colgroup><col></colgroup><thead><tr><th colspan=2 class=x>R&amp;D &lt;x&gt;</th></tr></thead>' +
      `<tbody><tr><td>${codeBlock('java', ['a();', '', 'b();'])}</td><td></td></tr></tbody></table>`,
  )
  assert.equal(
    md,
    '<table>\n<tr>\n<th colspan="2">R&amp;D &lt;x></th>\n</tr>\n<tr>\n<td>\n\n```java\na();\n\nb();\n```\n\n</td>\n<td></td>\n</tr>\n</table>\n',
  )
})

test('a table with a list or several paragraphs in a cell gets HTML table tags', async () => {
  const cell = (content) => convert(`<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>${content}</td></tr></tbody></table>`)
  const expected = (content) => `<table>\n<tr>\n<th>A</th>\n</tr>\n<tr>\n<td>\n\n${content}\n\n</td>\n</tr>\n</table>\n`
  assert.equal(await cell('<p>One of:</p><ul>\n<li><code>bash</code></li>\n<li>zsh</li></ul>'), expected('One of:\n\n- `bash`\n- zsh'))
  assert.equal(await cell('<p>One.</p><p>Two.</p>'), expected('One.\n\nTwo.'))
})

test('containers and links in an HTML table are written as on the rest of the page', async () => {
  const md = await convert(
    '<table><tbody><tr>' +
      '<td><div class="theme-admonition theme-admonition-note"><div>Before you start</div><div><p>See <a href=/hazelcast/5.7/maps>Maps</a>.</p></div></div></td>' +
      '<td><div><ul role=tablist><li role=tab>XML</li></ul><div><div role=tabpanel><p>X</p></div></div></div></td>' +
      '</tr></tbody></table>',
    { siteUrl: 'https://docs.hazelcast.com', markdownRoutes: new Set(['/hazelcast/5.7/maps']) },
  )
  assert.equal(
    md,
    '<table>\n<tr>\n<td>\n<Note title="Before you start">\n\nSee [Maps](https://docs.hazelcast.com/hazelcast/5.7/maps.md).\n\n</Note>\n</td>\n' +
      '<td>\n<Tabs>\n<Tab label="XML">\n\nX\n\n</Tab>\n</Tabs>\n</td>\n</tr>\n</table>\n',
  )
})

test('a line break in a Markdown table cell is kept as <br>', async () => {
  const md = await convert('<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>One.<br><br>Two.</td></tr></tbody></table>')
  assert.equal(md, '| A |\n| - |\n| One.<br><br>Two. |\n')
})

test('links: absolute, and to the .md copy when the target has one', async () => {
  const md = await convert('<p><a href=/hazelcast/5.7/maps#ttl>Maps</a>, <a href=/hazelcast/5.2/old>old</a>, <a href=#local>here</a>, <img src=/assets/a.png alt=Diagram></p>', {
    siteUrl: 'https://docs.hazelcast.com',
    markdownRoutes: new Set(['/hazelcast/5.7/maps']),
  })
  assert.equal(
    md,
    '[Maps](https://docs.hazelcast.com/hazelcast/5.7/maps.md#ttl), [old](https://docs.hazelcast.com/hazelcast/5.2/old), [here](#local), ![Diagram](https://docs.hazelcast.com/assets/a.png)\n',
  )
})

test('an inlined data: image links the HTML page that shows it', async () => {
  const md = await convert('<ol><li><p>Open the cluster.</p><p><img src="data:image/png;base64,iVBORw0KGgo=" alt="An active cluster in Management Center"></p></li></ol>', { pageUrl: 'https://docs.hazelcast.com/hazelcast/5.7/start' })
  assert.equal(md, '1. Open the cluster.\n\n   [Image: An active cluster in Management Center](https://docs.hazelcast.com/hazelcast/5.7/start)\n')
})
