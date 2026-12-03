'use strict'

// Names and URLs of the per-version llms.txt indexes. plugins/llms-txt writes them, and plugins/markdown-pages links
// each page's Markdown copy to its version's index, so both take the names and URLs from here.

const { normalizeUrl } = require('@docusaurus/utils')

// 'management-center' -> 'Management Center'; only used for instances without a docSidebar navbar item.
const titleCase = (id) =>
  id.split(/[-_]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')

// Product display names and navbar positions, so the indexes can't drift from the site (`hazelcast` is the URL
// segment, the product is "Platform"). Only `docSidebar` items name an instance; others fall back to their id.
function productLabels (siteConfig) {
  const items = siteConfig.themeConfig?.navbar?.items ?? []
  const labels = new Map()
  items.forEach((item, position) => {
    if (item.type === 'docSidebar' && item.docsPluginId) {
      labels.set(item.docsPluginId, { label: item.label, position })
    }
  })
  return labels
}

const productLabel = (labels, id) => labels.get(id)?.label ?? titleCase(id)

// URL segment the version is served under, or null if unversioned (versioned instances serve one segment
// below the component root, unversioned ones at the root).
function versionSegment (plugin, version, baseUrl) {
  const root = normalizeUrl([baseUrl, plugin.options.routeBasePath])
  const prefix = root.endsWith('/') ? root : `${root}/`
  return version.path.startsWith(prefix) ? version.path.slice(prefix.length) : null
}

// The version's index, e.g. { name: 'Platform 5.6', url: 'https://docs.hazelcast.com/hazelcast/5.6/llms.txt' },
// or null for an unversioned product, which has no index of its own: the root llms.txt lists all of it.
function versionIndex (plugin, version, siteConfig, labels = productLabels(siteConfig)) {
  const segment = versionSegment(plugin, version, siteConfig.baseUrl)
  if (!segment) return null
  return {
    name: `${productLabel(labels, plugin.options.id)} ${segment}`,
    url: `${siteConfig.url}${version.path}/llms.txt`,
  }
}

module.exports = { productLabels, productLabel, versionSegment, versionIndex }
