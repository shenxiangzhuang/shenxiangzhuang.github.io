const normalize = (value) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\u200b/g, '')

// Keep continuous Chinese phrases intact; separate Latin words without splitting letters.
const queryTerms = (query) =>
  normalize(query).match(/\p{Script=Han}+|[^\p{Script=Han}\s\p{P}\p{S}]+/gu) ??
  []

export function withLiteralMatching(api) {
  return {
    ...api,
    async search(query, options) {
      if (query === null) return api.search(query, options)
      const terms = queryTerms(query)
      if (!terms.length) return { results: [], unfilteredResultCount: 0 }
      const response = await api.search(terms.join(' '), options)
      if (!response) return response

      // Pagefind falls back to shorter prefixes. Verify candidates against the actual text
      // before reporting counts, while its fragment cache avoids repeat downloads.
      const candidates = await Promise.all(
        response.results.map(async (result) => {
          const data = await result.data()
          const title = normalize(data.meta?.title ?? '')
          const text = `${title}\n${normalize(data.content ?? '')}`
          if (!terms.every((term) => text.includes(term))) return null
          return {
            result: { ...result, data: async () => data },
            titleMatch: terms.every((term) => title.includes(term)),
          }
        }),
      )
      const results = candidates
        .filter(Boolean)
        .sort((a, b) => Number(b.titleMatch) - Number(a.titleMatch))
        .map(({ result }) => result)
      return { ...response, results, unfilteredResultCount: results.length }
    },
  }
}
