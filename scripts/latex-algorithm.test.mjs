import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createMarkdownProcessor } from '@astrojs/markdown-remark'
import rehypeLatexAlgorithm from '../src/plugins/rehype-latex-algorithm.ts'

const processor = await createMarkdownProcessor({
  syntaxHighlight: false,
  rehypePlugins: [rehypeLatexAlgorithm],
})
const source =
  '```latex-algorithm\n\\begin{algorithmic}\n\\STATE Sample $x \\sim p$.\n\\end{algorithmic}\n```'
const temporaryFiles = () =>
  readdirSync(tmpdir())
    .filter((n) => n.startsWith('blog-algorithm-'))
    .sort()

test('compiles inline SVGs, namespaces repeated glyphs, and cleans temporary files', async () => {
  const before = temporaryFiles()
  const { code } = await processor.render(source + '\n\n' + source)
  assert.equal((code.match(/class="latex-algorithm"/g) || []).length, 2)
  assert.equal((code.match(/<svg /g) || []).length, 2)
  assert.doesNotMatch(code, /<img|<pre/)
  const ids = [...code.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])
  assert.equal(new Set(ids).size, ids.length)
  const refs = [...code.matchAll(/(?:xlink:href|href)="#([^"]+)"/g)].map(
    (m) => m[1],
  )
  assert.ok(refs.length > 0)
  assert.ok(refs.every((id) => ids.includes(id)))
  assert.deepEqual(temporaryFiles(), before)
  const previous = process.env.TECTONIC
  process.env.TECTONIC = '/missing/tectonic'
  try {
    assert.match((await processor.render(source)).code, /<svg/)
    await assert.rejects(
      processor.render(source.replace('Sample', 'Uncached')),
      /LaTeX algorithm failed/,
    )
    assert.deepEqual(temporaryFiles(), before)
  } finally {
    if (previous === undefined) delete process.env.TECTONIC
    else process.env.TECTONIC = previous
  }
})
