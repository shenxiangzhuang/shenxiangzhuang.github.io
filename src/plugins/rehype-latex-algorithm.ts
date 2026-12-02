import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fromHtml } from 'hast-util-from-html'
import type { Element, Root } from 'hast'

// Reuse compilation during development without writing generated assets to disk.
const cache = new Map<string, string>()

function render(source: string) {
  const cached = cache.get(source)
  if (cached) return cached
  const box = /\\begin\{algorithm\}/.test(source) ? 'minipage' : 'varwidth'
  const document = String.raw`\documentclass[12pt,border=3pt,float=true]{standalone}
\usepackage{amsmath}
\usepackage[T1]{fontenc}
\usepackage{mathptmx}
\usepackage{algorithm}
\usepackage{algorithmic}
\usepackage{varwidth}
\begin{document}
\begin{${box}}{510pt}
${source}
\end{${box}}
\end{document}
`
  const temporary = mkdtempSync(join(tmpdir(), 'blog-algorithm-'))
  try {
    writeFileSync(join(temporary, 'algorithm.tex'), document)
    execFileSync(
      process.env.TECTONIC || 'tectonic',
      [
        '--untrusted',
        '--keep-logs',
        '--outdir',
        temporary,
        join(temporary, 'algorithm.tex'),
      ],
      { cwd: temporary, timeout: 120000, stdio: 'pipe' },
    )
    if (
      readFileSync(join(temporary, 'algorithm.log'), 'utf8').includes(
        'Overfull',
      )
    )
      throw new Error('LaTeX content overflows its box')
    execFileSync(
      process.env.PDFTOCAIRO || 'pdftocairo',
      [
        '-svg',
        join(temporary, 'algorithm.pdf'),
        join(temporary, 'algorithm.svg'),
      ],
      { timeout: 30000, stdio: 'pipe' },
    )
    const svg = readFileSync(join(temporary, 'algorithm.svg'), 'utf8')
    cache.set(source, svg)
    return svg
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

export default function rehypeLatexAlgorithm() {
  return (tree: Root, file: { path?: string }) => {
    const article = createHash('sha256')
      .update(file.path || JSON.stringify(tree))
      .digest('hex')
      .slice(0, 12)
    let occurrence = 0
    function transform(parent: Root | Element) {
      for (let index = 0; index < parent.children.length; index++) {
        const node = parent.children[index]
        if (node.type !== 'element') continue
        const code = node.tagName === 'pre' ? node.children[0] : undefined
        if (
          code?.type !== 'element' ||
          code.tagName !== 'code' ||
          !Array.isArray(code.properties.className) ||
          !code.properties.className.includes('language-latex-algorithm')
        ) {
          transform(node)
          continue
        }
        const source = code.children
          .map((n) => (n.type === 'text' ? n.value : ''))
          .join('')
          .replace(/\n$/, '')
        try {
          const parsed = fromHtml(render(source), { fragment: true })
          const svg = parsed.children.find(
            (n): n is Element => n.type === 'element' && n.tagName === 'svg',
          )
          if (!svg) throw new Error('Missing SVG output')
          const prefix = `algorithm-${article}-${occurrence++}`
          function namespace(element: Element) {
            for (const [key, value] of Object.entries(element.properties)) {
              if (typeof value !== 'string') continue
              if (key === 'id') element.properties[key] = `${prefix}-${value}`
              else if (
                (key === 'href' || key === 'xLinkHref') &&
                value.startsWith('#')
              )
                element.properties[key] = `#${prefix}-${value.slice(1)}`
              else
                element.properties[key] = value.replace(
                  /url\(#([^)]*)\)/g,
                  `url(#${prefix}-$1)`,
                )
            }
            for (const child of element.children)
              if (child.type === 'element') namespace(child)
          }
          namespace(svg)
          const box = String(svg.properties.viewBox).split(/\s+/).map(Number)
          if (box.length !== 4 || !box.every(Number.isFinite))
            throw new Error('Invalid SVG viewBox')
          svg.properties.width = `${(box[2] * 17) / 12}px`
          svg.properties.height = `${(box[3] * 17) / 12}px`
          svg.properties.role = 'img'
          svg.properties.ariaLabel = source
          svg.properties.focusable = 'false'
          parent.children[index] = {
            type: 'element',
            tagName: 'div',
            properties: {
              className: ['latex-algorithm'],
              role: 'region',
              tabIndex: 0,
              ariaLabel: 'Pseudocode',
            },
            children: [svg],
          }
        } catch (error) {
          throw new Error(
            `LaTeX algorithm failed in ${file.path || 'Markdown'} at line ${node.position?.start.line}. Check Tectonic and Poppler (TECTONIC/PDFTOCAIRO). ${String(error)}`,
            { cause: error },
          )
        }
      }
    }
    transform(tree)
  }
}
