'use strict'

const {execFileSync} = require('node:child_process')

const git = (siteDir, args) => execFileSync('git', ['-C', siteDir, '-c', 'core.quotePath=false', ...args], {encoding: 'utf8', maxBuffer: 1 << 30})

// Map of each Markdown file to the set of lines added or edited since the branch left `ref`.
function changedLines (siteDir, ref) {
  const diff = git(siteDir, ['diff', '--merge-base', '--unified=0', '--no-color', '--no-ext-diff', '--find-renames', '--diff-filter=d',
    '--src-prefix=a/', '--dst-prefix=b/', ref, '--', '*.md', '*.mdx'])
  const changed = new Map()
  let lines
  for (const row of diff.split('\n')) {
    if (row.startsWith('+++ b/')) changed.set(row.slice(6).replace(/\t$/, ''), lines = new Set())
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(row)
    if (hunk) for (let i = 0; i < Number(hunk[2] ?? 1); i++) lines.add(Number(hunk[1]) + i)
  }
  return changed
}

const allFiles = (siteDir) => git(siteDir, ['ls-files', '-z', '--', '*.md', '*.mdx']).split('\0').filter(Boolean)

module.exports = {allFiles, changedLines, git}
