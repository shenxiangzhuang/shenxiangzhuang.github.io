import { createSearchEngine } from './relevance.js'

const engineCache = new Map()
const loadingCache = new Map()

const resolveIndexUrl = (options) => {
  if (options?.indexUrl) return options.indexUrl
  if (options?.basePath) {
    const base = options.basePath.endsWith('/')
      ? options.basePath
      : `${options.basePath}/`
    return `${base}index.json`
  }
  return new URL('./index.json', import.meta.url).href
}

async function loadEngine(indexUrl) {
  const cached = engineCache.get(indexUrl)
  if (cached) return cached

  let promise = loadingCache.get(indexUrl)
  if (!promise) {
    promise = (async () => {
      const response = await fetch(indexUrl)
      if (!response.ok) {
        throw new Error(
          `Failed to load search index (${response.status}): ${indexUrl}`,
        )
      }
      const payload = await response.json()
      const engine = createSearchEngine(payload.docs ?? [])
      engineCache.set(indexUrl, engine)
      return engine
    })().finally(() => {
      loadingCache.delete(indexUrl)
    })
    loadingCache.set(indexUrl, promise)
  }
  return promise
}

export function createInstance(options = {}) {
  const indexUrl = resolveIndexUrl(options)

  return {
    init() {
      return loadEngine(indexUrl)
    },
    preload() {
      return loadEngine(indexUrl)
    },
    isReady() {
      return engineCache.has(indexUrl)
    },
    async filters() {
      await loadEngine(indexUrl)
      return {}
    },
    searchSync(query) {
      const engine = engineCache.get(indexUrl)
      return engine ? engine.search(query) : null
    },
    async search(query) {
      const engine = engineCache.get(indexUrl) ?? (await loadEngine(indexUrl))
      return engine.search(query)
    },
    async destroy() {},
  }
}
