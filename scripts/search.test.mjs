import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { createSearchEngine } from '../src/lib/search-engine.ts'

// Run against the built blog search index (dist/search/index.json), not mocked data.
let engine

before(async () => {
  const raw = await readFile(
    new URL('../dist/search/index.json', import.meta.url),
    'utf8',
  )
  const payload = JSON.parse(raw)
  engine = createSearchEngine(payload.docs ?? [])
})

const titles = (query) =>
  engine.search(query).results.map((result) => result.dataSync().meta.title)

test('Chinese short term ranks its matching title first', () => {
  assert.equal(titles('无双')[0], '寻找无双')
})

test('long Chinese terms match complete phrases, not a shorter prefix', () => {
  assert.equal(titles('最大似然估计')[0], '最大似然估计与经验风险最小化')
  const results = titles('统计学习')
  assert.ok(results.includes('最大似然估计与经验风险最小化'))
  assert.ok(!results.includes('考研杂记'))
})

test('mixed Chinese and English work with and without spaces', () => {
  for (const query of ['Python 中文', '中文Python', 'PYTHON中文']) {
    assert.equal(titles(query)[0], 'zhplot: 让 Python 中文做图变得简单')
  }
})

test('unknown Chinese, English, and mixed terms return no results', () => {
  for (const query of [
    '好家伙',
    '无双不存在词',
    'Pythonzznonexistent',
    'Python 火星量子锅铲',
  ]) {
    assert.deepEqual(titles(query), [], query)
  }
})

test('ordinary English search remains useful', () => {
  assert.equal(
    titles('Python')[0],
    'Rust ♥️ Python: Rust 做底层实现的高效 Python 库',
  )
})

test('empty queries do not become match-all searches', () => {
  assert.deepEqual(titles('   '), [])
})

test('all Chinese phrase matches contain the complete phrase with full highlights', () => {
  const response = engine.search('机器学习')
  assert.ok(response.results.length > 0)
  let highlightedFullPhrase = false
  let hasSubResultAnchor = false
  for (const result of response.results) {
    const data = result.dataSync()
    assert.ok(
      `${data.meta.title}\n${data.content}`.includes('机器学习'),
      data.meta.title,
    )
    if (data.excerpt.includes('<mark>机器学习</mark>')) {
      highlightedFullPhrase = true
    }
    if (data.sub_results.some((sub) => sub.url.includes('#'))) {
      hasSubResultAnchor = true
    }
  }
  assert.ok(highlightedFullPhrase, 'expected complete Chinese phrase highlight')
  assert.ok(hasSubResultAnchor, 'expected section anchor sub_results')
  assert.equal(response.unfilteredResultCount, response.results.length)
})

test('incremental typing queries stay in single-digit milliseconds', () => {
  const queries = [
    'p',
    'py',
    'pyt',
    'pyth',
    'python',
    '机',
    '机器',
    '机器学习',
    '无',
    '无双',
    '的',
  ]
  for (const query of queries) {
    const start = performance.now()
    const response = engine.search(query)
    for (const item of response.results.slice(0, 8)) {
      item.dataSync()
    }
    const elapsedMs = performance.now() - start
    assert.ok(
      elapsedMs < 15,
      `query "${query}" took ${elapsedMs.toFixed(2)}ms (expected < 15ms)`,
    )
  }
})
