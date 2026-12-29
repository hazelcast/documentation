'use strict'

// Loads src/docsPlugins.ts or the whole docusaurus.config.ts as the build evaluates them, except that no sidebar stubs
// are written. Test files run in parallel processes, which would delete each other's stubs.

const fs = require('node:fs')
const path = require('node:path')
const {site, loadTs} = require('./load-ts')

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(site, rel), 'utf8'))

globalThis.__hzSkipSidebarStubs = true

// Not in the package's exports map, so loaded by path.
const {getVersionBanner} = require(path.join(site, 'node_modules/@docusaurus/plugin-content-docs/lib/versions/version.js'))

// docsPlugins, each versioned component's plugin options keyed by id, and `versionsOf(id)`: every version of a
// component with its URL segment and the banner Docusaurus gives it ('unreleased', 'unmaintained', or null).
function loadDocsPlugins () {
  const docsPlugins = loadTs('src/docsPlugins.ts')
  const ids = Object.keys(readJson('src/currentVersions.json'))
  const configs = Object.fromEntries(ids.map((id) => [id, docsPlugins.versionedDocs(id)[1]]))
  // Docusaurus lists `current` first, then the releases in <id>_versions.json order.
  const versionsOf = (id) => {
    const config = configs[id]
    const versionNames = ['current', ...readJson(`${id}_versions.json`)]
    return versionNames.map((versionName) => ({
      versionName,
      seg: config.versions[versionName].path,
      banner: getVersionBanner({versionName, versionNames, lastVersionName: config.lastVersion, options: config}),
    }))
  }
  return {docsPlugins, ids, configs, versionsOf}
}

function loadSiteConfig () {
  return loadTs('docusaurus.config.ts')
}

module.exports = {loadDocsPlugins, loadSiteConfig, readJson}
