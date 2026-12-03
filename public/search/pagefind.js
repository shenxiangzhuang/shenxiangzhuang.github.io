import { createInstance as createPagefindInstance } from '../pagefind/pagefind.js'

import { withLiteralMatching } from './relevance.js'

// Keep Chinese short terms intact while retaining the zh index and Chinese UI.
export function createInstance(options) {
  const html = document.documentElement
  const language = html.getAttribute('lang')
  try {
    html.setAttribute('lang', 'en')
    return withLiteralMatching(createPagefindInstance(options))
  } finally {
    if (language === null) html.removeAttribute('lang')
    else html.setAttribute('lang', language)
  }
}
