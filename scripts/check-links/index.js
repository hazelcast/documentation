#!/usr/bin/env node
'use strict'

// Checks that links in the docs are written in the right form.
//   npm run check-links                     every page
//   npm run check-links -- --since <ref>    only the lines changed since the branch left <ref>
// Exit status: 0 when every link is fine, 1 when a link needs fixing, 2 when the check could not run.

const fs = require('node:fs')
const path = require('node:path')
const {parseArgs} = require('node:util')
const {allFiles, changedLines} = require('./changed')
const {checkPage, loadSite} = require('./check')

function main () {
  const {values: {since}} = parseArgs({options: {since: {type: 'string'}}})
  const siteDir = path.resolve(__dirname, '..', '..')
  const site = loadSite(siteDir)
  const changed = since === undefined ? null : changedLines(siteDir, since)
  let count = 0
  for (const file of changed ? changed.keys() : allFiles(siteDir)) {
    const abs = path.join(siteDir, file)
    if (!fs.existsSync(abs)) continue
    for (const {line, url, message} of checkPage(file, fs.readFileSync(abs, 'utf8'), site)) {
      if (changed && !changed.get(file).has(line)) continue
      count++
      console.log(`${file}:${line} ${url}\n  ${message}`)
      // Shows the message on the line in the PR. GitHub shows at most 10 per step; the log has them all.
      if (process.env.GITHUB_ACTIONS) console.log(`::error file=${file},line=${line},title=Link format::${`${url}: ${message}`.replace(/%/g, '%25')}`)
    }
  }
  console.log(count ? `\n${count} link(s) to fix. See "Links and redirects" in CONTRIBUTING.md.` : 'No link problems found.')
  if (count) process.exitCode = 1
}

try {
  main()
} catch (error) {
  console.error(`check-links: ${error.message}`)
  process.exitCode = 2
}
