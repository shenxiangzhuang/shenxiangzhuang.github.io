export const normalize = (value) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\u200b/g, '')

// Keep continuous Chinese phrases intact; separate Latin words without splitting letters.
export const queryTerms = (query) =>
  normalize(query).match(/\p{Script=Han}+|[^\p{Script=Han}\s\p{P}\p{S}]+/gu) ??
  []

const ESCAPE_HTML = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

const escapeHtml = (value) =>
  value.replace(/[&<>"']/g, (char) => ESCAPE_HTML[char])

const countOccurrences = (haystack, needle, maxCount = 32) => {
  if (!needle) return 0
  let count = 0
  let pos = 0
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count++
    if (count >= maxCount) break
    pos += needle.length
  }
  return count
}

const isLatinWordChar = (char) => /[0-9A-Za-z_]/.test(char)

// Map each normalized character back to its original UTF-16 offset so NFKC/case-folded
// highlights line up with the original text even when NFKC expands characters.
function buildNormMap(raw) {
  let norm = ''
  const starts = []
  const ends = []
  let i = 0
  while (i < raw.length) {
    const code = raw.codePointAt(i)
    const step = code > 0xffff ? 2 : 1
    const rawChar = raw.slice(i, i + step)
    const folded = normalize(rawChar)
    for (let j = 0; j < folded.length; j++) {
      norm += folded[j]
      starts.push(i)
      ends.push(i + step)
    }
    i += step
  }
  return { norm, starts, ends }
}

function highlightSnippet(raw, terms) {
  if (!raw) return ''
  const { norm, starts, ends } = buildNormMap(raw)
  const ranges = []
  for (let t = 0; t < terms.length; t++) {
    const term = terms[t]
    if (!term) continue
    let pos = 0
    while ((pos = norm.indexOf(term, pos)) !== -1) {
      const start = starts[pos]
      const end = ends[pos + term.length - 1]
      if (start !== undefined && end !== undefined) {
        ranges.push([start, end])
      }
      pos += term.length
    }
  }
  if (!ranges.length) return escapeHtml(raw)

  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  const merged = [ranges[0]]
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1]
    const cur = ranges[i]
    if (cur[0] <= prev[1]) {
      if (cur[1] > prev[1]) prev[1] = cur[1]
    } else {
      merged.push(cur)
    }
  }

  let html = ''
  let cursor = 0
  for (let i = 0; i < merged.length; i++) {
    const [start, end] = merged[i]
    if (start > cursor) html += escapeHtml(raw.slice(cursor, start))
    html += `<mark>${escapeHtml(raw.slice(start, end))}</mark>`
    cursor = end
  }
  if (cursor < raw.length) html += escapeHtml(raw.slice(cursor))
  return html
}

function pickBestWindow(raw, normText, terms, maxLen = 130) {
  const flat = raw.replace(/\s+/g, ' ').trim()
  if (!flat) return ''
  if (flat.length <= maxLen) return flat

  // Locate earliest match for each term, and pick the anchor with the highest
  // count of distinct query terms inside a sliding window.
  const anchors = []
  for (let t = 0; t < terms.length; t++) {
    const idx = normText.indexOf(terms[t])
    if (idx !== -1) anchors.push(idx)
  }
  if (!anchors.length) {
    let end = maxLen
    while (end < flat.length && isLatinWordChar(flat[end])) end++
    return `${flat.slice(0, end).trimEnd()}...`
  }

  anchors.sort((a, b) => a - b)
  let bestAnchor = anchors[0]
  if (anchors.length > 1) {
    let bestHits = 1
    for (let i = 0; i < anchors.length; i++) {
      const windowEnd = anchors[i] + maxLen
      let hits = 0
      for (let j = i; j < anchors.length && anchors[j] <= windowEnd; j++) {
        hits++
      }
      if (hits > bestHits) {
        bestHits = hits
        bestAnchor = anchors[i]
      }
    }
  }

  // Approximate offset in `flat` using proportional mapping if lengths differ slightly.
  const ratio = normText.length > 0 ? flat.length / normText.length : 1
  const center = Math.min(flat.length, Math.round(bestAnchor * ratio))
  let start = Math.max(0, center - 32)
  let end = Math.min(flat.length, start + maxLen)
  if (end - start < maxLen) start = Math.max(0, end - maxLen)

  // Snap gently to word boundaries so Latin words aren't sliced mid-word.
  if (start > 0) {
    let adjusted = start
    while (
      adjusted > 0 &&
      adjusted > start - 16 &&
      isLatinWordChar(flat[adjusted - 1])
    ) {
      adjusted--
    }
    start = adjusted
  }
  if (end < flat.length) {
    let adjusted = end
    while (
      adjusted < flat.length &&
      adjusted < end + 16 &&
      isLatinWordChar(flat[adjusted])
    ) {
      adjusted++
    }
    end = adjusted
  }

  const prefix = start > 0 ? '...' : ''
  const suffix = end < flat.length ? '...' : ''
  return `${prefix}${flat.slice(start, end).trim()}${suffix}`
}

function buildExcerpt(raw, normText, terms) {
  const snippet = pickBestWindow(raw, normText, terms)
  return highlightSnippet(snippet, terms)
}

export function createSearchEngine(rawDocs) {
  const docs = rawDocs.map((raw) => {
    const url = raw.u
    const title = raw.t ?? ''
    const date = raw.d
    const normTitle = normalize(title)
    const sections = (raw.s ?? []).map(([id, heading, text]) => {
      const normHeading = normalize(heading)
      const normText = normalize(text)
      return {
        id,
        heading,
        text,
        normHeading,
        normText,
        normSection: normHeading ? `${normHeading}\n${normText}` : normText,
      }
    })
    const normBody = sections.map((s) => s.normSection).join('\n')
    const normFull = normBody ? `${normTitle}\n${normBody}` : normTitle
    return {
      url,
      title,
      date,
      normTitle,
      normBody,
      normFull,
      bodyLength: normBody.length,
      sections,
      contentCache: null,
    }
  })

  const getContent = (doc) => {
    if (doc.contentCache === null) {
      doc.contentCache = doc.sections
        .map((s) => (s.heading ? `${s.heading}\n${s.text}` : s.text))
        .filter(Boolean)
        .join('\n')
    }
    return doc.contentCache
  }

  const buildResultData = (doc, terms) => {
    const meta = { title: doc.title }
    if (doc.date) meta.date = doc.date

    const allSubResults = []
    let bestRootSection = null
    let bestRootHits = -1
    let bestRootCount = -1

    for (let i = 0; i < doc.sections.length; i++) {
      const section = doc.sections[i]
      let distinctHits = 0
      let totalCount = 0
      let headingHits = 0

      for (let t = 0; t < terms.length; t++) {
        const term = terms[t]
        const inHeading =
          section.normHeading.length > 0 && section.normHeading.includes(term)
        const bodyCount = countOccurrences(section.normText, term, 16)
        if (inHeading || bodyCount > 0) {
          distinctHits++
          totalCount += bodyCount + (inHeading ? 2 : 0)
          if (inHeading) headingHits++
        }
      }

      if (distinctHits > 0) {
        if (
          distinctHits > bestRootHits ||
          (distinctHits === bestRootHits && totalCount > bestRootCount)
        ) {
          bestRootHits = distinctHits
          bestRootCount = totalCount
          bestRootSection = section
        }

        if (section.id && section.heading) {
          allSubResults.push({
            index: allSubResults.length,
            section,
            distinctHits,
            weight: Math.max(1, totalCount + headingHits),
          })
        }
      }
    }

    // Prefer sections that contain all query terms when multi-term queries match within a section.
    const fullSectionMatches =
      terms.length > 1
        ? allSubResults.filter((sr) => sr.distinctHits === terms.length)
        : allSubResults
    const candidateSubs =
      fullSectionMatches.length > 0 ? fullSectionMatches : allSubResults

    // Only build excerpts for the top 3 sections that will be displayed (preserving section order).
    const topSubs =
      candidateSubs.length <= 3
        ? candidateSubs
        : [...candidateSubs]
            .sort((a, b) => b.weight - a.weight || a.index - b.index)
            .slice(0, 3)
            .sort((a, b) => a.index - b.index)

    const chosenSubResults = topSubs.map(({ section, weight }) => {
      const excerptSource = section.text || section.heading
      const excerptNorm = section.text ? section.normText : section.normHeading
      return {
        title: section.heading,
        url: `${doc.url}#${section.id}`,
        excerpt: buildExcerpt(excerptSource, excerptNorm, terms),
        locations: new Array(weight).fill(0),
      }
    })

    let excerpt = ''
    if (bestRootSection) {
      const source = bestRootSection.text || bestRootSection.heading
      const normSource = bestRootSection.text
        ? bestRootSection.normText
        : bestRootSection.normHeading
      excerpt = buildExcerpt(source, normSource, terms)
    } else if (doc.sections.length > 0) {
      const lead = doc.sections[0]
      const source = lead.text || lead.heading
      const normSource = lead.text ? lead.normText : lead.normHeading
      excerpt = buildExcerpt(source, normSource, terms)
    }

    return {
      url: doc.url,
      meta,
      content: getContent(doc),
      excerpt,
      sub_results: chosenSubResults,
    }
  }

  const search = (query) => {
    if (query === null || query === undefined) {
      const results = docs.map((doc) => {
        let cached = null
        const dataSync = () => (cached ??= buildResultData(doc, []))
        return {
          id: doc.url,
          dataSync,
          data: () => Promise.resolve(dataSync()),
        }
      })
      return { results, unfilteredResultCount: results.length }
    }

    const terms = queryTerms(String(query))
    if (!terms.length) {
      return { results: [], unfilteredResultCount: 0 }
    }

    const joinedQuery = terms.join(' ')
    const compactQuery = terms.join('')
    const matched = []

    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i]

      // Fast literal verification: every term must appear in title or body.
      let allMatch = true
      for (let t = 0; t < terms.length; t++) {
        if (!doc.normFull.includes(terms[t])) {
          allMatch = false
          break
        }
      }
      if (!allMatch) continue

      let titleHits = 0
      let titleCount = 0
      let bodyCount = 0
      for (let t = 0; t < terms.length; t++) {
        const term = terms[t]
        const tc = countOccurrences(doc.normTitle, term, 8)
        if (tc > 0) {
          titleHits++
          titleCount += tc
        }
        bodyCount += countOccurrences(doc.normBody, term, 32)
      }

      const allTermsInTitle = titleHits === terms.length
      let score = 0

      if (allTermsInTitle) {
        score += 10000
        if (doc.normTitle === joinedQuery || doc.normTitle === compactQuery) {
          score += 500
        }
        score += titleCount * 80
        // Prefer concise titles when query matches the title with equal frequency.
        score += 120 / Math.max(4, doc.normTitle.length)
      } else if (titleHits > 0) {
        score += titleHits * 120 + titleCount * 30
      }

      // Heading and co-occurrence boost across sections.
      let headingHits = 0
      let sameSectionBoost = 0
      for (let s = 0; s < doc.sections.length; s++) {
        const section = doc.sections[s]
        let secHits = 0
        for (let t = 0; t < terms.length; t++) {
          const term = terms[t]
          if (section.normHeading.includes(term)) headingHits++
          if (section.normSection.includes(term)) secHits++
        }
        if (terms.length > 1 && secHits === terms.length) {
          sameSectionBoost = 40
        }
      }

      score += Math.min(headingHits, 8) * 18
      score += sameSectionBoost
      // Mild length-normalized sublinear TF so focused articles rank cleanly.
      const lenNorm = Math.pow(Math.max(doc.bodyLength, 250), 0.15)
      score += (Math.log1p(bodyCount) * 28) / lenNorm

      matched.push({ doc, score })
    }

    matched.sort(
      (a, b) => b.score - a.score || a.doc.url.localeCompare(b.doc.url),
    )

    const results = matched.map(({ doc, score }) => {
      let cached = null
      const dataSync = () => (cached ??= buildResultData(doc, terms))
      return {
        id: doc.url,
        score,
        dataSync,
        data: () => Promise.resolve(dataSync()),
      }
    })

    return {
      results,
      unfilteredResultCount: results.length,
    }
  }

  return { search }
}
