'use strict'

// Posts the fixes for a PR's links as review comments with a "Commit suggestion" button.

const {git} = require('./changed')

const body = ({after, messages}) => `${messages.join('\n\n')}\n\n\`\`\`suggestion\n${after}\n\`\`\``

// The review comments to add. CI checks the PR merged into main, where a line can have another number than in the PR's own
// commit, which is what a comment refers to. `readHead` returns a file's text in that commit.
function newComments (suggestions, existing, readHead) {
  const posted = new Set(existing.map((comment) => `${comment.path}\n${comment.body}`))
  return suggestions.flatMap((suggestion) => {
    const {file, line, before} = suggestion
    const comment = {path: file, side: 'RIGHT', body: body(suggestion)}
    if (before.includes('```') || posted.has(`${file}\n${comment.body}`)) return []
    const head = readHead(file).split('\n')
    const matches = head.flatMap((text, i) => text === before ? [i + 1] : [])
    const headLine = matches.includes(line) ? line : matches.length === 1 ? matches[0] : undefined
    return headLine ? [{...comment, line: headLine}] : []
  })
}

async function postSuggestions (siteDir, suggestions, {token, repo, pr}) {
  const call = async (route, options) => {
    const response = await fetch(`https://api.github.com/repos/${repo}/pulls/${pr}/${route}`, {
      ...options,
      headers: {'Authorization': `Bearer ${token}`, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'},
    })
    if (!response.ok) throw new Error(`GitHub returned ${response.status} for ${route}: ${await response.text()}`)
    return response.json()
  }
  const existing = []
  for (let page = 1, batch; !batch || batch.length === 100; page++) {
    batch = await call(`comments?per_page=100&page=${page}`)
    existing.push(...batch)
  }
  const head = git(siteDir, ['rev-parse', 'HEAD^2']).trim()
  const comments = newComments(suggestions, existing, (file) => git(siteDir, ['show', `${head}:${file}`]))
  // One review, so the author gets one notification.
  if (comments.length) {
    await call('reviews', {method: 'POST', body: JSON.stringify({
      commit_id: head,
      event: 'COMMENT',
      body: 'Some links are in the wrong form. Commit the suggestions to fix them. See "Links and redirects" in CONTRIBUTING.md.',
      comments,
    })})
  }
  return comments.length
}

module.exports = {newComments, postSuggestions}
