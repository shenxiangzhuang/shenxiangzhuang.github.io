import type { AstroIntegration } from 'astro'
import type { Element, ElementContent, Root, RootContent } from 'hast'
import { fromHtml } from 'hast-util-from-html'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export type SearchSection = [id: string, heading: string, text: string]

export interface SearchDocument {
  u: string
  t: string
  d?: string
  s: SearchSection[]
}

export interface SearchIndexPayload {
  v: 1
  docs: SearchDocument[]
}

const SKIP_TAGS = new Set([
  'script',
  'style',
  'svg',
  'noscript',
  'template',
  'button',
])

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
])

const HEADING_TAG = /^h[1-6]$/

const hasClass = (node: Element, name: string): boolean => {
  const className = node.properties?.className
  if (Array.isArray(className)) return className.includes(name)
  if (typeof className === 'string')
    return className.split(/\s+/).includes(name)
  return false
}

const isIgnored = (node: Element): boolean => {
  const props = node.properties
  if (!props) return false
  return (
    props.dataPagefindIgnore !== undefined ||
    props.ariaHidden === 'true' ||
    hasClass(node, 'copy') ||
    hasClass(node, 'sr-only')
  )
}

const normalizeWhitespace = (value: string): string =>
  value
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/ *\n+ */g, '\n')
    .trim()

const extractInlineText = (node: Root | RootContent): string => {
  if (node.type === 'text') return node.value
  if (node.type === 'element') {
    if (SKIP_TAGS.has(node.tagName) || isIgnored(node)) return ''
    return node.children.map(extractInlineText).join('')
  }
  if ('children' in node) {
    return node.children.map(extractInlineText).join('')
  }
  return ''
}

export function extractSearchDocument(
  html: string,
  url: string,
): SearchDocument | null {
  const tree = fromHtml(html)
  let bodyIgnored = false
  let title = ''
  let date = ''
  const sections: SearchSection[] = []
  let current = { id: '', heading: '', parts: [] as string[] }

  const flushSection = () => {
    const text = normalizeWhitespace(current.parts.join(''))
    if (current.heading || text) {
      sections.push([current.id, current.heading, text])
    }
  }

  const walkBody = (node: ElementContent) => {
    if (node.type === 'text') {
      if (node.value) current.parts.push(node.value)
      return
    }
    if (node.type !== 'element') return
    if (SKIP_TAGS.has(node.tagName) || isIgnored(node)) return

    const id = node.properties?.id
    if (HEADING_TAG.test(node.tagName) && typeof id === 'string' && id) {
      flushSection()
      const heading = extractInlineText(node).replace(/\s+/g, ' ').trim()
      current = { id, heading, parts: [] }
      return
    }

    const isBlock = BLOCK_TAGS.has(node.tagName)
    if (isBlock) current.parts.push('\n')
    for (const child of node.children) walkBody(child)
    if (isBlock) current.parts.push('\n')
  }

  const walk = (node: Root | RootContent) => {
    if (bodyIgnored) return
    if (node.type === 'element') {
      const props = node.properties ?? {}
      if (node.tagName === 'body' && props.dataPagefindIgnore !== undefined) {
        bodyIgnored = true
        return
      }
      if (props.dataPagefindIgnore !== undefined) return
      if (props.dataPagefindMeta === 'title' && !title) {
        title = extractInlineText(node).replace(/\s+/g, ' ').trim()
      }
      if (props.dataPagefindMeta === 'date' && !date) {
        date = extractInlineText(node).replace(/\s+/g, ' ').trim()
      }
      if (props.dataPagefindBody !== undefined) {
        walkBody(node)
        return
      }
      for (const child of node.children) walk(child)
      return
    }
    if ('children' in node) {
      for (const child of node.children) walk(child)
    }
  }

  walk(tree)
  if (bodyIgnored) return null
  flushSection()
  if (!title && sections.length === 0) return null

  const doc: SearchDocument = { u: url, t: title, s: sections }
  if (date) doc.d = date
  return doc
}

async function collectHtmlFiles(
  dir: string,
  rootDir: string,
): Promise<Array<{ filePath: string; url: string }>> {
  const entries = await readdir(dir, { withFileTypes: true })
  const results: Array<{ filePath: string; url: string }> = []
  for (const entry of entries) {
    if (entry.name === '_astro' || entry.name === 'pagefind') continue
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...(await collectHtmlFiles(fullPath, rootDir)))
    } else if (entry.name.endsWith('.html')) {
      const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/')
      const url =
        rel === 'index.html'
          ? '/'
          : rel.endsWith('/index.html')
            ? `/${rel.slice(0, -'index.html'.length)}`
            : `/${rel}`
      results.push({ filePath: fullPath, url })
    }
  }
  return results
}

export default function searchIndex(): AstroIntegration {
  return {
    name: 'search-index',
    hooks: {
      'astro:server:setup': ({ server }) => {
        const indexPath = path.join(
          server.config.root,
          server.config.build.outDir,
          'search',
          'index.json',
        )
        server.middlewares.use(async (req, res, next) => {
          const pathname = req.url?.split('?')[0]
          if (pathname !== '/search/index.json') {
            next()
            return
          }
          try {
            const payload = await readFile(indexPath)
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.setHeader('Cache-Control', 'no-cache')
            res.end(payload)
          } catch {
            res.statusCode = 404
            res.end(JSON.stringify({ v: 1, docs: [] }))
          }
        })
      },
      'astro:build:done': async ({ dir, logger }) => {
        const outDir = fileURLToPath(dir)
        const files = await collectHtmlFiles(outDir, outDir)
        const docs: SearchDocument[] = []

        for (const { filePath, url } of files) {
          const html = await readFile(filePath, 'utf8')
          const doc = extractSearchDocument(html, url)
          if (doc) docs.push(doc)
        }

        docs.sort((a, b) => a.u.localeCompare(b.u))
        const payload: SearchIndexPayload = { v: 1, docs }
        const json = JSON.stringify(payload)
        const targetDir = path.join(outDir, 'search')
        await mkdir(targetDir, { recursive: true })
        await writeFile(path.join(targetDir, 'index.json'), json, 'utf8')
        logger.info(
          `Built search index: ${docs.length} pages (${(Buffer.byteLength(json) / 1024).toFixed(1)} KB)`,
        )
      },
    },
  }
}
