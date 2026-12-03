import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { withLiteralMatching } from '../public/search/relevance.js'

// Run against the built blog and its real Pagefind WASM index, not a mocked search API.
let server
let search
before(async () => {
  const { createInstance } = await import('../dist/pagefind/pagefind.js')
  server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url, 'http://localhost').pathname
      response.end(await readFile(new URL(`../dist${path}`, import.meta.url)))
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  search = withLiteralMatching(
    createInstance({
      basePath: `http://127.0.0.1:${server.address().port}/pagefind/`,
      noWorker: true,
    }),
  )
})
after(async () => {
  await search?.destroy()
  if (server) await new Promise((resolve) => server.close(resolve))
})
const titles = async (query) => {
  const response = await search.search(query)
  return Promise.all(
    response.results.map(async (result) => (await result.data()).meta.title),
  )
}

test('Chinese short term ranks its matching title first', async () => {
  assert.equal((await titles('无双'))[0], '寻找无双')
})
test('long Chinese terms match complete phrases, not a shorter prefix', async () => {
  assert.equal(
    (await titles('最大似然估计'))[0],
    '最大似然估计与经验风险最小化',
  )
  const results = await titles('统计学习')
  assert.ok(results.includes('最大似然估计与经验风险最小化'))
  assert.ok(!results.includes('考研杂记'))
})
test('mixed Chinese and English work with and without spaces', async () => {
  for (const query of ['Python 中文', '中文Python', 'PYTHON中文']) {
    assert.equal((await titles(query))[0], 'zhplot: 让 Python 中文做图变得简单')
  }
})
test('unknown Chinese, English, and mixed terms return no results', async () => {
  for (const query of [
    '好家伙',
    '无双不存在词',
    'Pythonzznonexistent',
    'Python 火星量子锅铲',
  ]) {
    assert.deepEqual(await titles(query), [], query)
  }
})
test('ordinary English search remains useful', async () => {
  assert.equal(
    (await titles('Python'))[0],
    'Rust ♥️ Python: Rust 做底层实现的高效 Python 库',
  )
})
test('empty queries do not become match-all searches', async () => {
  assert.deepEqual(await titles('   '), [])
})

test('all Chinese phrase matches contain the complete phrase', async () => {
  const response = await search.search('机器学习')
  assert.ok(response.results.length > 0)
  for (const result of response.results) {
    const data = await result.data()
    assert.ok(
      `${data.meta.title}\n${data.content}`.includes('机器学习'),
      data.meta.title,
    )
  }
  assert.equal(response.unfilteredResultCount, response.results.length)
})
