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
const {checkPage, loadSite, suggestLines} = require('./check')
const {postSuggestions} = require('./suggest')

async function main () {
  const {values: {since}} = parseArgs({options: {since: {type: 'string'}}})
  const siteDir = path.resolve(__dirname, '..', '..')
  const site = loadSite(siteDir)
  const changed = since === undefined ? null : changedLines(siteDir, since)
  const problems = []
  const suggestions = []
  for (const file of changed ? changed.keys() : allFiles(siteDir)) {
    const abs = path.join(siteDir, file)
    if (!fs.existsSync(abs)) continue
    const text = fs.readFileSync(abs, 'utf8')
    const lines = changed?.get(file)
    for (const problem of checkPage(file, text, site)) if (!lines || lines.has(problem.line)) problems.push({file, ...problem})
    if (process.env.PR_NUMBER) suggestions.push(...suggestLines(file, text, site, lines).map((suggestion) => ({file, ...suggestion})))
  }
  for (const {file, line, url, message} of problems) console.log(`${file}:${line} ${url}\n  ${message}`)
  console.log(problems.length ? `\n${problems.length} link(s) to fix. See "Links and redirects" in CONTRIBUTING.md.` : 'No link problems found.')
  if (problems.length) process.exitCode = 1

  let shown = []
  if (suggestions.length) {
    const {GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, PR_NUMBER: pr} = process.env
    try {
      shown = await postSuggestions(siteDir, suggestions, {token, repo, pr})
    } catch (error) {
      // Every problem then gets an error below, so this does not change the result.
      console.log(`::warning title=Link format::Could not add suggestions to the PR. ${error.message.replace(/%/g, '%25').replace(/\r?\n/g, ' ')}`)
    }
  }
  if (process.env.GITHUB_ACTIONS) {
    // Shows each message on its line in the PR, unless a suggestion there already does. GitHub shows at most 10 per step.
    for (const {file, line, url, message} of problems) {
      if (shown.some((s) => s.file === file && s.line === line && s.messages.includes(message))) continue
      console.log(`::error file=${file},line=${line},title=Link format::${`${url}: ${message}`.replace(/%/g, '%25')}`)
    }
  }
}

main().catch((error) => {
  console.error(`check-links: ${error.message}`)
  process.exitCode = 2
})
