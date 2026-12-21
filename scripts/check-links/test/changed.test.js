'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {execFileSync} = require('node:child_process')
const {changedLines} = require('../changed')

test('only lines added or edited since the branch left the base are returned', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-links-'))
  t.after(() => fs.rmSync(dir, {recursive: true}))
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {stdio: 'pipe'})
  const write = (file, ...lines) => fs.writeFileSync(path.join(dir, file), lines.join('\n') + '\n')
  const commit = () => { git('add', '-A'); git('commit', '-m', 'x') }
  const long = ['1', '2', '3', '4', '5', '6', '7', '8']

  git('init', '-b', 'main')
  write('a.mdx', ...long)
  write('moved.mdx', ...long.map((n) => `moved ${n}`))
  write('gone.mdx', 'x')
  write('untouched.mdx', 'x')
  write('only-deletes.mdx', 'x', 'y')
  commit()
  git('checkout', '-b', 'pr')
  write('a.mdx', '1', 'two', '3', '4', '5', '6', '7', '8', '9', '10')
  write('b c.mdx', 'new', 'page')
  write('code.js', 'x')
  write('only-deletes.mdx', 'x')
  git('mv', 'moved.mdx', 'new-name.mdx')
  git('rm', '-q', 'gone.mdx')
  commit()
  git('checkout', 'main')
  write('untouched.mdx', 'changed on main')
  commit()
  git('checkout', 'pr')

  const got = Object.fromEntries([...changedLines(dir, 'main')].map(([file, lines]) => [file, [...lines]]))
  assert.deepEqual(got, {'a.mdx': [2, 9, 10], 'b c.mdx': [1, 2], 'only-deletes.mdx': []})
})
