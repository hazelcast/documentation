'use strict'

// Spec: CONTRIBUTING.md "Links and redirects", for the mistakes the build does not report. A fixture site keeps the
// tests independent of the real versions.

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const {checkPage, loadSite, suggestLines} = require('../check')

const site = {
  products: {
    'hazelcast': ['6.0-snapshot', '5.7', '5.5'],
    'management-center': ['5.13-snapshot', '5.12'],
    'operator': ['latest-snapshot', '5.20'],
    'clc': ['5.7.1'],
    'cloud': null,
    'tutorials': null,
  },
  variables: {'page-cloud-console': 'https://cloud.example.com/'},
  versionedVariables: {
    'hazelcast': {
      'current': {'page-latest-supported-mc': '5.12', 'page-latest-supported-clc': '5.5.0', 'os-version': '6.0'},
      '5.5': {'page-latest-supported-mc': '5.3', 'bad-version': '9.9'},
    },
  },
  archived: {
    versions: {'hazelcast': ['5.2'], 'management-center': ['5.3'], 'clc': ['5.5.0'], 'imdg': ['4.2']},
    redirects: {'management-center': {'4.0': 'https://example.com'}},
  },
  pageFile: (folder, url) => url === '/found' ? `${folder}/b/found.mdx` : undefined,
}
const PLATFORM = 'hazelcast/a/page.mdx'
const PLATFORM_55 = 'hazelcast_versioned_docs/version-5.5/a/page.mdx'
const OPERATOR = 'operator/a/page.mdx'

const messages = (file, text) => checkPage(file, text, site).map(({message}) => message)
const passes = (file, ...links) => links.forEach((link) => assert.deepEqual(messages(file, link), [], link))
function fails (file, link, expected) {
  const got = messages(file, link)
  assert.equal(got.length, 1, `${link}: ${JSON.stringify(got)}`)
  assert.match(got[0], expected)
}

test('correct links pass', () => {
  passes(PLATFORM,
    '[a](../b.mdx#c)', '[a](#c)', '![a](./images/a.png)', '[a](https://example.com)', '[a](mailto:a@example.com)',
    '[a](/cloud/overview)', '[a](/privacy)', '<a href="https://example.com">a</a>',
    '<Variable href="/management-center/{page-latest-supported-mc}/a" text="a"/>',
    '<Variable href="{page-cloud-console}" text="a"/>',
    '<Variable href="https://docs.hazelcast.org/docs/{os-version}/javadoc/A.html" text="a"/>')
  passes(OPERATOR, '[a](/hazelcast/latest/a)')
})

test('a full URL to a live page fails, and one to an archived version passes', () => {
  fails(PLATFORM, '[a](https://docs.hazelcast.com/hazelcast/latest/a)', /Do not use the full URL.*relative path/)
  fails(OPERATOR, '[a](https://docs.hazelcast.com/hazelcast/5.7/a#b)', /`\[text\]\(\/hazelcast\/latest\/a#b\)`/)
  fails(OPERATOR, '[a](https://docs.hazelcast.com/cloud/overview)', /`\[text\]\(\/cloud\/overview\)`/)
  passes(PLATFORM, '[a](https://docs.hazelcast.com/imdg/4.2/a)', '[a](https://docs.hazelcast.com/hazelcast/5.2/a)',
    '[a](https://docs.hazelcast.com/management-center/4.0/a)')
  fails(PLATFORM, '[a](/hazelcast/5.2/a)', /archived.*`https:\/\/docs\.hazelcast\.com\/hazelcast\/5\.2\/a`/)
})

test('the old manual URLs that redirect to the site fail', () => {
  fails(PLATFORM, '[a](http://docs.hazelcast.org/docs/latest/manual/html-single/#a)', /old manual/)
  fails(PLATFORM, '[a](https://docs.hazelcast.org/docs/management-center/latest/manual/html/index.html)', /old manual/)
  passes(PLATFORM, '[a](https://docs.hazelcast.org/docs/4.1/manual/html-single/index.html)')
})

test('a link in the same product is a relative path with a file extension', () => {
  fails(PLATFORM, '[a](/hazelcast/latest/a)', /same product.*relative path/)
  fails('cloud/a.mdx', '[a](/cloud/overview)', /same product/)
  fails(PLATFORM, '[a](../b#c)', /file extension.*`\.\.\/b\.mdx#c`/)
  passes('tutorials/a.mdx', '[a](/tutorials?product=cloud)')
})

test('a hardcoded version fails, except in release notes and attachments', () => {
  fails(OPERATOR, '[a](/hazelcast/5.7/a)', /hardcode a version.*`\[text\]\(\/hazelcast\/latest\/a\)`/)
  fails(PLATFORM, '<Variable href="/management-center/5.12/a" text="{os-version}"/>', /hardcode a version/)
  passes(PLATFORM, '[a](/management-center/5.12/release-notes/release-notes)', '[a](/hazelcast/5.7/a/_attachments/b.txt)')
})

test('a Platform page uses the variable when it holds a live version', () => {
  fails(PLATFORM, '[a](/management-center/latest/a)', /`<Variable href="\/management-center\/\{page-latest-supported-mc\}\/a"/)
  passes(PLATFORM, '[a](/clc/latest/a)', '[a](/operator/latest/a)')
  passes(PLATFORM_55, '[a](/management-center/latest/a)')
})

test('a Variable link needs a known variable and a version that exists', () => {
  fails(PLATFORM, '<Variable href="/clc/{page-latest-suported-clc}/a" text="a"/>', /not a variable/)
  fails(PLATFORM, '<Variable text="a > b" href="https://example.com/{nope}"/>', /not a variable/)
  fails(PLATFORM_55, '<Variable href="/clc/{bad-version}/a" text="a"/>', /`\{bad-version\}` is 9\.9.*no clc docs/)
  fails(PLATFORM, '<Variable href="/clc/latest/a" text="a"/>', /with `latest`/)
  passes(PLATFORM, '<Variable href="/clc/{page-latest-supported-clc}/a" text="a"/>')
  fails(PLATFORM, '[a](https://example.com/{os-version})', /do not work in a Markdown link/)
})

test('a raw <a> to a page on the site fails', () => {
  fails(PLATFORM, '<a href="/cloud/overview">a</a>', /Do not use an `<a>` tag.*`\[text\]\(\/cloud\/overview\)`/)
  fails(PLATFORM, '<a href="/cloud/overview">a</a> <Variable name="version"/>', /overview\)`\.$/)
  fails(PLATFORM, '<a href="/cloud/overview"><Variable name="version"/></a>', /link text can contain/)
  fails('cloud/a.mdx', "<a class=\"b\" href='/cloud/overview'>a</a>", /relative path/)
})

const fix = (file, text) => suggestLines(file, text, site).map(({line, after}) => [line, after])

test('a link with one right answer gets a fix', () => {
  const cases = [
    [PLATFORM, '[a](https://docs.hazelcast.com/cloud/overview#b)', '[a](/cloud/overview#b)'],
    [PLATFORM, '[a](/management-center/5.12/a)', '<Variable href="/management-center/{page-latest-supported-mc}/a" text="a"/>'],
    [PLATFORM, '<a href="/cloud/a">The <Variable name="version"/> `b`</a>', '[The <Variable name="version"/> `b`](/cloud/a)'],
    [PLATFORM, '<Variable text="a {os-version}" href="/clc/latest/a"/>', '[a <Variable name="os-version"/>](/clc/latest/a)'],
    [PLATFORM, '[a](/hazelcast/5.2/a)', '[a](https://docs.hazelcast.com/hazelcast/5.2/a)'],
    [PLATFORM, '[a](../b#c)', '[a](../b.mdx#c)'],
    [PLATFORM, '[a](/hazelcast/latest/found#c)', '[a](../b/found.mdx#c)'],
    [PLATFORM_55, '[a](/hazelcast/5.5/found)', '[a](../b/found.mdx)'],
    ['cloud/a.mdx', '[a](/cloud/found)', '[a](./b/found.mdx)'],
    [OPERATOR, '![a](/hazelcast/latest/a) [a](/hazelcast/5.7/a "T") and [b](/hazelcast/5.7/b)', '![a](/hazelcast/latest/a) [a](/hazelcast/latest/a "T") and [b](/hazelcast/latest/b)'],
  ]
  for (const [file, before, after] of cases) assert.deepEqual(fix(file, `x\n${before}`), [[2, after]], before)
})

test('a link that needs a person gets no fix', () => {
  for (const link of [
    '[a](/hazelcast/latest/not-found)', '[a](/hazelcast/5.5/found)', '[`a`](/management-center/latest/a)', '[a](/management-center/latest/a "Title")',
    '<a class="b" href="/cloud/a">a</a>', '<a href="/cloud/a">a\nb</a>', '<Variable href="/clc/{nope}/a" text="a"/>',
  ]) assert.deepEqual([messages(PLATFORM, link).length, fix(PLATFORM, link)], [1, []], link)
})

test('links in code and comments are ignored, and the line number is the link\'s', () => {
  const bad = '[a](/hazelcast/latest/a)'
  const text = ['```md', bad, '```', `\`${bad}\``, `{/* ${bad} */}`, '- `x` text', '', `See [\`x\`](/hazelcast/latest/a).`].join('\n')
  assert.deepEqual(checkPage(PLATFORM, text, site).map(({line}) => line), [8])
})

test('files outside the product folders are ignored', () => {
  passes('CONTRIBUTING.md', '[a](https://docs.hazelcast.com/hazelcast/latest/a)')
  passes('src/pages/privacy.mdx', '[a](/hazelcast/5.7/a)')
})

test('the real site data loads', () => {
  const {products, variables, versionedVariables, archived, pageFile} = loadSite(path.resolve(__dirname, '..', '..', '..'))
  assert.ok(products.hazelcast.length > 1)
  assert.ok(variables && versionedVariables.hazelcast.current && archived.versions.hazelcast)
  assert.match(pageFile('cloud', '/overview'), /^cloud\/.*overview\.mdx$/)
})
