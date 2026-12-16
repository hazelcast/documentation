'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {newComments} = require('../suggest')

const suggestion = {file: 'a.mdx', line: 3, before: 'bad', after: 'good', messages: ['Why.']}
const place = (head, threads = [], changes = {}) => {
  const {comments, shown} = newComments([{...suggestion, ...changes}], threads, () => head.join('\n'))
  return {lines: comments.map(({line}) => line), shown: shown.length === 1, comments}
}

test('a comment goes on the line as it is numbered in the PR\'s own commit', () => {
  assert.deepEqual(place(['x', 'y', 'bad']).lines, [3])
  assert.deepEqual(place(['bad', 'y', 'bad']).lines, [3])
  assert.deepEqual(place(['bad', 'x']).lines, [1])
})

test('a suggestion with no certain place is not shown, so its error stays', () => {
  const {lines, shown} = place(['bad', 'bad', 'x'])
  assert.deepEqual([lines, shown], [[], false])
})

test('a comment has the reason and the new line, and is not posted again while it shows', () => {
  const head = ['x', 'y', 'bad']
  const {comments: [comment], shown} = place(head)
  assert.equal(shown, true)
  assert.match(comment.body, /^Why\.\n\n```suggestion\ngood\n```$/)
  const thread = {path: 'a.mdx', body: comment.body, isOutdated: false, isResolved: false}
  const again = place(head, [thread])
  assert.deepEqual([again.lines, again.shown], [[], true])
  assert.deepEqual(place(head, [{...thread, isOutdated: true}]).lines, [3])
  assert.deepEqual(place(head, [thread], {after: 'better'}).lines, [3])
})

test('a suggestion that was resolved without a fix is not posted again, and its error shows', () => {
  const head = ['x', 'y', 'bad']
  const [{body}] = place(head).comments
  const {lines, shown} = place(head, [{path: 'a.mdx', body, isOutdated: false, isResolved: true}])
  assert.deepEqual([lines, shown], [[], false])
})
