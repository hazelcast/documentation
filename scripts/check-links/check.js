'use strict'

// Finds links in a docs page that are written in the wrong form, or that the build cannot check.
// The build reports links that are broken, so this does not. The correct forms are in CONTRIBUTING.md "Links and redirects".

const fs = require('node:fs')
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
  return {products, variables, versionedVariables, archived: load('src/archivedVersions.json'), pageFile: pageFinder(siteDir)}
}

// Finds the file of the page at a URL path, e.g. `/sql/sql-overview` in `hazelcast`. Reads a product folder when it is first asked about.
function pageFinder (siteDir) {
  const folders = new Map()
  const index = (folder) => new Map(fs.readdirSync(path.join(siteDir, folder), {recursive: true})
    .filter((file) => /\.mdx?$/.test(file) && !/(?:^|\/)_/.test(file))
    .flatMap((file) => {
      const slug = /^---\n(?:(?!---).*\n)*?slug:[ \t]*["']?(\/[^"'\s]*)/.exec(fs.readFileSync(path.join(siteDir, folder, file), 'utf8'))?.[1]
      return slug ? [[slug.replace(/\/$/, ''), `${folder}/${file}`]] : []
    }))
  return (folder, url) => {
    if (!folders.has(folder)) folders.set(folder, index(folder))
    return folders.get(folder).get(url.replace(/\/$/, ''))
  }
}

// Blanks out code and comments, keeping every offset.
function maskCode (text) {
  const blank = (s) => s.replace(/[^\n]/g, ' ')
  return text
    .replace(/^([ \t>]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t>]*\2[`~]*[ \t]*$/gm, blank)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
    .replace(/(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g, blank)
}

// `start` and `end` are the offsets of the whole link, and `urlStart` is the offset of its URL. `label` is what the reader sees.
// `label` is undefined if the link has parts that another kind of link cannot hold, such as a title or a class.
function findLinks (text) {
  const masked = maskCode(text)
  const links = []
  const add = (type, url, urlStart, start, end, label) =>
    links.push({type, url, urlStart, start, end, label, line: masked.slice(0, urlStart).split('\n').length})
  for (const m of masked.matchAll(/(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^)\s>]+)/dg)) {
    const close = /^>?\s*\)/.exec(masked.slice(m.index + m[0].length))
    const label = close && !m[1] ? text.slice(...m.indices[2]) : undefined
    add(m[1] ? 'image' : 'markdown', m[3], m.indices[3][0], m.index, m.index + m[0].length + (close?.[0].length ?? 0), label)
  }
  for (const m of masked.matchAll(/^[ \t]*\[[^\]^][^\]]*\]:[ \t]*<?([^\s>]+)/dgm)) add('markdown', m[1], m.indices[1][0], m.index, m.index + m[0].length)
  for (const m of masked.matchAll(/<(a|Variable)\s((?:[^>"']|"[^"]*"|'[^']*')*?\bhref=(?:"([^"\n]*)"|'([^'\n]*)')(?:[^>"']|"[^"]*"|'[^']*')*)>/dg)) {
    const tagEnd = m.index + m[0].length
    const attributes = text.slice(...m.indices[2])
    const extra = attributes.replace(m[1] === 'a' ? /\bhref=(?:"[^"]*"|'[^']*')/ : /\b(?:href|text)=(?:"[^"]*"|'[^']*')/g, '').replace(/\/$/, '').trim()
    const close = m[1] === 'a' ? masked.indexOf('</a>', tagEnd) : tagEnd
    const label = m[1] === 'a' ? text.slice(tagEnd, close) : /\btext=(?:"([^"]*)"|'([^']*)')/.exec(attributes)?.slice(1).find((v) => v !== undefined)
    add(m[1], m[3] ?? m[4], (m.indices[3] ?? m.indices[4])[0], m.index, m[1] === 'a' ? close + 4 : tagEnd, extra || close < 0 ? undefined : label)
  }
  return links.sort((a, b) => a.urlStart - b.urlStart)
}

// The edit that points a link at `url`: {start, end, text}. Undefined if it cannot be made without changing what the reader sees.
function fixLink (link, {url, variable = false, inPlace = false}) {
  const {type, label, start, end, urlStart} = link
  if (inPlace || (variable ? type === 'Variable' : type === 'markdown')) return {start: urlStart, end: urlStart + link.url.length, text: url}
  if (!label || type === 'image') return undefined
  if (variable) {
    if (/[{}]/.test(label)) return undefined
    const text = label.replace(/<Variable name="([\w-]+)"\s*\/>/g, '{$1}')
    return /[`*_<>"[\]\\&\n]/.test(text) ? undefined : {start, end, text: `<Variable href="${url}" text="${text}"/>`}
  }
  if (/[[\]\n]/.test(label) || (type === 'Variable' && /[`*_<>\\&]/.test(label))) return undefined
  return {start, end, text: `[${type === 'Variable' ? label.replace(/\{([\w-]+)\}/g, '<Variable name="$1"/>') : label}](${url})`}
}

// {message, to} for a link in the wrong form, or null. `to` is what to pass to fixLink, if there is one right answer.
function checkLink ({type, url: source, label}, {file, product, version: ownVersion, lookup}, site) {
  const names = [...source.matchAll(/(?<!\\)\{([A-Za-z0-9_][A-Za-z0-9_-]*)\}/g)].map((m) => m[1])
  if (type === 'Variable') {
    const unknown = names.find((name) => !Object.hasOwn(lookup, name))
    if (unknown) return {message: `\`{${unknown}}\` is not a variable for this version in src/variables.ts.`}
  } else {
    const name = names.find((n) => Object.hasOwn(lookup, n))
    if (name) {
      return {
        message: `Variables such as \`{${name}}\` do not work in ${type === 'a' ? 'an `<a>` tag' : 'a Markdown link'}. Use \`<Variable href="${source}" text="..."/>\`.`,
        to: {url: source, variable: true},
      }
    }
  }

  const url = substitute(source, lookup)
  if (OLD_MANUAL.test(url)) return {message: 'Do not link to the old manual on docs.hazelcast.org. Link to the page on this site that covers the same topic.'}

  const full = SITE_URL.test(url)
  const [, target, version, rest = ''] = /^\/([^/#?]+)(?:\/([^/#?]+))?(.*)$/.exec(url.replace(SITE_URL, '')) ?? []
  if (!Object.hasOwn(site.products, target)) {
    const relative = type === 'markdown' && !/^(?:[#?/]|[a-z][a-z\d+.-]*:)/i.test(url)
    if (!relative || path.extname(url.split(/[#?]/)[0])) return null
    const to = {url: url.replace(/\/?(?=[#?]|$)/, '.mdx')}
    return {message: `Add the file extension to the relative link: \`${to.url}\`.`, to}
  }

  const versions = site.products[target]
  const archived = Boolean(site.archived.versions[target]?.includes(version) || site.archived.redirects?.[target]?.[version])
  const supported = product === 'hazelcast' ? SUPPORTED[target] : undefined
  const useVariable = Boolean(versions?.includes(lookup[supported]))

  // The relative path to a page in the same product. A link to another version of it can be deliberate, so that has no path.
  const relativePath = () => {
    const ownSegment = ownVersion === 'current' ? versions?.[0] : ownVersion
    if (!version || (versions && version !== 'latest' && version !== ownSegment)) return undefined
    const [page, suffix] = /^([^#?]*)(.*)$/.exec(versions ? rest : `/${version}${rest}`).slice(1)
    const found = site.pageFile(ownVersion === 'current' ? product : `${product}_versioned_docs/version-${ownVersion}`, page)
    return found && path.posix.relative(path.posix.dirname(file), found).replace(/^(?!\.)/, './') + suffix
  }
  const wrong = (problem) => {
    if (useVariable) {
      const to = {url: `/${target}/{${supported}}${rest}`, variable: true}
      return {message: `${problem} Use \`<Variable href="${to.url}" text="..."/>\`.`, to}
    }
    const same = target === product
    const newUrl = same ? relativePath() : `/${[target, versions ? 'latest' : version].filter(Boolean).join('/')}${rest}`
    const form = same ? ` with the relative path to the page's file${newUrl ? ':' : ', e.g.'}` : ':'
    const hint = type === 'a' && label?.includes('<Variable') ? ' The link text can contain `<Variable name="..."/>`.' : ''
    return {message: `${problem} Use a Markdown link${form} \`[text](${newUrl ?? '../page.mdx'})\`.${hint}`, to: newUrl && {url: newUrl}}
  }

  if (archived) {
    if (full || type === 'Variable') return null
    const to = {url: `https://docs.hazelcast.com${url}`, inPlace: true}
    return {message: `${version} is an archived version. Use the full URL, \`${to.url}\`.`, to}
  }
  if (full) return wrong('Do not use the full URL to link to a page on this site.')
  if (type === 'a') return wrong('Do not use an `<a>` tag to link to a page on this site.')
  if (HARDCODED_VERSION_ALLOWED.test(rest)) return null
  // `/tutorials?product=cloud` filters a generated page, which has no file to link to.
  if (target === product && version) return wrong('The linked page is in the same product as this one.')
  if (!versions || !version) return null
  if (version === 'latest') {
    if (useVariable) return wrong('Do not use `latest` here. On a Platform page, you must link to the version that this Platform version supports.')
    return type === 'Variable' ? wrong('Do not use `<Variable href>` with `latest`.') : null
  }
  if (type === 'Variable' && source.split('/')[2].includes('{')) {
    return versions.includes(version) ? null
      : {message: `\`${source.split('/')[2]}\` is ${version} on this page, and there are no ${target} docs for version ${version}. Use a different variable.`}
  }
  return wrong('Do not hardcode a version number in a link.')
}

// [{line, url, message, edit}] for one file. A file outside the product folders has none. `edit` fixes the link, if there is one right answer.
function checkPage (file, text, site) {
  const [, product, version = 'current'] = PRODUCT_FILE.exec(file) ?? []
  if (!Object.hasOwn(site.products, product)) return []
  const lookup = {...site.variables, ...site.versionedVariables[product]?.[version]}
  return findLinks(text).flatMap((link) => {
    const found = checkLink(link, {file, product, version, lookup}, site)
    return found ? [{line: link.line, url: link.url, message: found.message, edit: found.to && fixLink(link, found.to)}] : []
  })
}

// [{line, before, after, messages}] for the lines of a file that can be fixed. `lines` limits it to those line numbers.
function suggestLines (file, text, site, lines) {
  const problems = checkPage(file, text, site)
  return text.split('\n').flatMap((before, i, all) => {
    const line = i + 1
    const here = problems.filter((p) => p.line === line)
    if (!here.length || (lines && !lines.has(line))) return []
    const offset = all.slice(0, i).reduce((sum, l) => sum + l.length + 1, 0)
    const fixed = here.filter(({edit}) => edit && edit.start >= offset && edit.end <= offset + before.length)
    if (!fixed.length) return []
    const after = fixed.toReversed().reduce((l, {edit}) => l.slice(0, edit.start - offset) + edit.text + l.slice(edit.end - offset), before)
    // The result must be right too. If it is not, a person has to look at the line.
    if (checkPage(file, after, site).length !== here.length - fixed.length) return []
    return [{line, before, after, messages: [...new Set(fixed.map(({message}) => message))]}]
  })
}

module.exports = {checkPage, findLinks, loadSite, suggestLines}
