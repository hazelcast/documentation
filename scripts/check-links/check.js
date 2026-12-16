'use strict'

// Finds links in a docs page that are written in the wrong form, or that the build cannot check.
// The build reports links that are broken, so this does not. The correct forms are in CONTRIBUTING.md "Links and redirects".

const path = require('node:path')
const substitute = require('../../plugins/lib/substitute-attributes')

// The variable in src/variables.ts that holds the version of each product that a Platform version supports.
const SUPPORTED = {
  'management-center': 'page-latest-supported-mc',
  'clc': 'page-latest-supported-clc',
  'operator': 'page-latest-supported-po',
}
const PRODUCT_FILE = /^([^/]+?)(?:_versioned_docs\/version-([^/]+))?\/.*\.mdx?$/
const OLD_MANUAL = /^https?:\/\/docs\.hazelcast\.org\/docs\/(?:management-center\/)?latest\/manual(?:\/|$)/
const SITE_URL = /^https?:\/\/docs\.hazelcast\.com(?=\/)/
// Release notes belong to one version, and attachments have no `latest` URL.
const HARDCODED_VERSION_ALLOWED = /\/(?:release-notes|_attachments)(?:[/#?]|$)/

// What the rules need to know about the site. `versions` is null for a product with no versions.
function loadSite (siteDir) {
  const load = (file) => require(path.join(siteDir, file))
  const current = load('src/currentVersions.json')
  const {variables, versionedVariables} = load('src/variables.ts')
  const products = {cloud: null, tutorials: null}
  for (const [product, {currentSeg}] of Object.entries(current)) products[product] = [currentSeg, ...load(`${product}_versions.json`)]
  return {products, variables, versionedVariables, archived: load('src/archivedVersions.json')}
}

// Blanks out code and comments, keeping every offset.
function maskCode (text) {
  const blank = (s) => s.replace(/[^\n]/g, ' ')
  return text
    .replace(/^([ \t>]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t>]*\2[`~]*[ \t]*$/gm, blank)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
    .replace(/(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g, blank)
}

function findLinks (text) {
  const masked = maskCode(text)
  const links = []
  const add = (type, url, end, variableText = false) => links.push({type, url, variableText, line: masked.slice(0, end).split('\n').length})
  for (const m of masked.matchAll(/(!?)\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*<?([^)\s>]+)/g)) {
    add(m[1] ? 'image' : 'markdown', m[2], m.index + m[0].length)
  }
  for (const m of masked.matchAll(/^[ \t]*\[[^\]^][^\]]*\]:[ \t]*<?([^\s>]+)/gm)) add('markdown', m[1], m.index + m[0].length)
  for (const m of masked.matchAll(/<(a|Variable)\s(?:[^>"']|"[^"]*"|'[^']*')*?\bhref=(?:"([^"\n]*)"|'([^'\n]*)')/g)) {
    const end = m.index + m[0].length
    add(m[1], m[2] ?? m[3], end, m[1] === 'a' && masked.slice(end).split('</a>')[0].includes('<Variable'))
  }
  return links.sort((a, b) => a.line - b.line)
}

function checkLink ({type, url: source, variableText}, {product, lookup}, site) {
  const names = [...source.matchAll(/(?<!\\)\{([A-Za-z0-9_][A-Za-z0-9_-]*)\}/g)].map((m) => m[1])
  if (type === 'Variable') {
    const unknown = names.find((name) => !Object.hasOwn(lookup, name))
    if (unknown) return `\`{${unknown}}\` is not a variable for this version in src/variables.ts.`
  } else {
    const name = names.find((n) => Object.hasOwn(lookup, n))
    if (name) return `Variables such as \`{${name}}\` do not work in ${type === 'a' ? 'an `<a>` tag' : 'a Markdown link'}. Use \`<Variable href="${source}" text="..."/>\`.`
  }

  const url = substitute(source, lookup)
  if (OLD_MANUAL.test(url)) return 'Do not link to the old manual on docs.hazelcast.org. Link to the page on this site that covers the same topic.'

  const full = SITE_URL.test(url)
  const [, target, version, rest = ''] = /^\/([^/#?]+)(?:\/([^/#?]+))?(.*)$/.exec(url.replace(SITE_URL, '')) ?? []
  if (!Object.hasOwn(site.products, target)) {
    const relative = type === 'markdown' && !/^(?:[#?/]|[a-z][a-z\d+.-]*:)/i.test(url)
    if (!relative || path.extname(url.split(/[#?]/)[0])) return null
    return `Add the file extension to the relative link: \`${url.replace(/\/?(?=[#?]|$)/, '.mdx')}\`.`
  }

  const versions = site.products[target]
  const archived = Boolean(site.archived.versions[target]?.includes(version) || site.archived.redirects?.[target]?.[version])
  const supported = product === 'hazelcast' ? SUPPORTED[target] : undefined
  const useVariable = Boolean(versions?.includes(lookup[supported]))
  const advice = () => {
    if (useVariable) return `Use \`<Variable href="/${target}/{${supported}}${rest}" text="..."/>\`.`
    const to = target === product ? 'the relative path to the page\'s file, e.g. `[text](../page.mdx)`'
      : `\`[text](/${[target, versions ? 'latest' : version].filter(Boolean).join('/')}${rest})\``
    return `Use a Markdown link${target === product ? ' with' : ':'} ${to}.${variableText ? ' The link text can contain `<Variable name="..."/>`.' : ''}`
  }

  if (archived) {
    if (full || type === 'Variable') return null
    return `${version} is an archived version. Use the full URL, \`https://docs.hazelcast.com${url}\`.`
  }
  if (full) return `Do not use the full URL to link to a page on this site. ${advice()}`
  if (type === 'a') return `Do not use an \`<a>\` tag to link to a page on this site. ${advice()}`
  if (HARDCODED_VERSION_ALLOWED.test(rest)) return null
  // `/tutorials?product=cloud` filters a generated page, which has no file to link to.
  if (target === product && version) return `The linked page is in the same product as this one. ${advice()}`
  if (!versions || !version) return null
  if (version === 'latest') {
    if (useVariable) return `Do not use \`latest\` here. On a Platform page, you must link to the version that this Platform version supports. ${advice()}`
    return type === 'Variable' ? `Do not use \`<Variable href>\` with \`latest\`. ${advice()}` : null
  }
  if (type === 'Variable' && source.split('/')[2].includes('{')) {
    return versions.includes(version) ? null : `\`${source.split('/')[2]}\` is ${version} on this page, and there are no ${target} docs for version ${version}. Use a different variable.`
  }
  return `Do not hardcode a version number in a link. ${advice()}`
}

// [{line, url, message}] for one file. A file outside the product folders has none.
function checkPage (file, text, site) {
  const [, product, version = 'current'] = PRODUCT_FILE.exec(file) ?? []
  if (!Object.hasOwn(site.products, product)) return []
  const lookup = {...site.variables, ...site.versionedVariables[product]?.[version]}
  return findLinks(text).flatMap((link) => {
    const message = checkLink(link, {product, lookup}, site)
    return message ? [{line: link.line, url: link.url, message}] : []
  })
}

module.exports = {checkPage, findLinks, loadSite}
