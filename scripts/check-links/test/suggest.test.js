'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {newComments} = require('../suggest')

const suggestion = {file: 'a.mdx', line: 3, before: 'bad', after: 'good', messages: ['Why.']}
const lines = (head, existing = [], changes = {}) =>
  newComments([{...suggestion, ...changes}], existing, () => head.join('\n')).map(({line}) => line)

test('a comment goes on the line as it is numbered in the PR\'s own commit', () => {
  assert.deepEqual(lines(['x', 'y', 'bad']), [3])
  assert.deepEqual(lines(['bad', 'y', 'bad']), [3])
  assert.deepEqual(lines(['bad', 'x']), [1])
  assert.deepEqual(lines(['bad', 'bad', 'x']), [])
})

test('a comment has the reason and the new line, and is not posted twice', () => {
  const [comment] = newComments([suggestion], [], () => 'x\ny\nbad')
  assert.match(comment.body, /^Why\.\n\n```suggestion\ngood\n```$/)
  assert.deepEqual(lines(['x', 'y', 'bad'], [comment]), [])
  assert.deepEqual(lines(['x', 'y', 'bad'], [comment], {after: 'better'}), [3])
})
