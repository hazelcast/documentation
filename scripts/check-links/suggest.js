'use strict'

// Posts the fixes for a PR's links as review comments with a "Commit suggestion" button.

const {git} = require('./changed')

// Only GraphQL says whether a thread is resolved.
const THREADS = `query ($owner: String!, $name: String!, $pr: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      reviewThreads(first: 100, after: $after) {
        nodes { path isOutdated isResolved comments(first: 1) { nodes { body } } }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`
const body = ({after, messages}) => `${messages.join('\n\n')}\n\n\`\`\`suggestion\n${after}\n\`\`\``

// {comments, shown}: the review comments to add, and the suggestions that the PR then shows.
// CI checks the PR merged into main, where a line can have another number than in the PR's own commit, which is what a comment
// refers to. `readHead` returns a file's text in that commit.
function newComments (suggestions, threads, readHead) {
  // GitHub hides a thread when its line has changed since, so that suggestion can be posted again.
  const current = threads.filter(({isOutdated}) => !isOutdated)
  const comments = []
  const shown = suggestions.filter((suggestion) => {
    const {file, line, before} = suggestion
    const comment = {path: file, side: 'RIGHT', body: body(suggestion)}
    const posted = current.filter((thread) => thread.path === file && thread.body === comment.body)
    // Someone who resolved the thread does not want it again, but the link is still wrong, so its error has to show.
    if (posted.length) return posted.some(({isResolved}) => !isResolved)
    if (before.includes('```')) return false
    const head = readHead(file).split('\n')
    const matches = head.flatMap((text, i) => text === before ? [i + 1] : [])
    const headLine = matches.includes(line) ? line : matches.length === 1 ? matches[0] : undefined
    if (headLine) comments.push({...comment, line: headLine})
    return Boolean(headLine)
  })
  return {comments, shown}
}

// Returns the suggestions that the PR shows.
async function postSuggestions (siteDir, suggestions, {token, repo, pr}) {
  const call = async (route, body) => {
    const response = await fetch(`https://api.github.com/${route}`, {
      method: 'POST',
      headers: {'Authorization': `Bearer ${token}`, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'},
      body: JSON.stringify(body),
    })
    const result = await response.json()
    if (!response.ok || result.errors) throw new Error(`GitHub returned ${response.status} for ${route}: ${JSON.stringify(result)}`)
    return result
  }
  const [owner, name] = repo.split('/')
  const threads = []
  for (let page = {hasNextPage: true, endCursor: null}; page.hasNextPage;) {
    const {data} = await call('graphql', {query: THREADS, variables: {owner, name, pr: Number(pr), after: page.endCursor}})
    const {nodes, pageInfo} = data.repository.pullRequest.reviewThreads
    threads.push(...nodes.map(({comments, ...thread}) => ({...thread, body: comments.nodes[0]?.body})))
    page = pageInfo
  }
  const head = git(siteDir, ['rev-parse', 'HEAD^2']).trim()
  const {comments, shown} = newComments(suggestions, threads, (file) => git(siteDir, ['show', `${head}:${file}`]))
  // One review, so the author gets one notification.
  if (comments.length) {
    await call(`repos/${repo}/pulls/${pr}/reviews`, {
      commit_id: head,
      event: 'COMMENT',
      body: 'Some links have the wrong formatting. Commit the suggestions in the **Files changed** tab to fix them.',
      comments,
    })
  }
  console.log(`Added ${comments.length} new suggestion(s) to the PR.`)
  return shown
}

module.exports = {newComments, postSuggestions}
