import { defineConfig } from 'astro/config'

import mdx from '@astrojs/mdx'
import sitemap from '@astrojs/sitemap'
import pagefind from 'astro-pagefind'

import { rehypeHeadingIds, unified } from '@astrojs/markdown-remark'
import rehypeCitation from 'rehype-citation'
import rehypeExpressiveCode from 'rehype-expressive-code'
import rehypeExternalLinks from 'rehype-external-links'
import rehypeMathjax from 'rehype-mathjax/svg'
import rehypeLatexAlgorithm from './src/plugins/rehype-latex-algorithm'
import rehypeShiki from '@shikijs/rehype'
import remarkEmoji from 'remark-emoji'
import remarkMath from 'remark-math'

import { pluginCollapsibleSections } from '@expressive-code/plugin-collapsible-sections'
import { pluginLineNumbers } from '@expressive-code/plugin-line-numbers'
import type { ExpressiveCodeTheme } from 'rehype-expressive-code'

import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  site: 'https://mathewshen.me',
  base: '/',
  compressHTML: true,
  integrations: [
    mdx(),
    sitemap(),
    pagefind({
      indexConfig: {
        forceLanguage: 'zh',
        rootSelector: 'body:not([data-pagefind-ignore])',
      },
    }),
  ],
  prefetch: {
    defaultStrategy: 'viewport',
  },
  vite: {
    plugins: [tailwindcss()],
  },
  server: {
    port: 1234,
    host: true,
  },
  devToolbar: {
    enabled: false,
  },
  markdown: {
    syntaxHighlight: false,
    processor: unified({
      rehypePlugins: [
        [
          rehypeCitation,
          {
            bibliography: 'src/content/references.bib',
            csl: 'src/content/chicago-fullnote-bibliography.csl',
            lang: 'en-US',
            suppressBibliography: true,
          },
        ],
        [
          rehypeExternalLinks,
          {
            target: '_blank',
            rel: ['nofollow', 'noreferrer', 'noopener'],
          },
        ],
        rehypeHeadingIds,
        rehypeLatexAlgorithm,
        [rehypeMathjax, { svg: { fontCache: 'none' }, tex: { tags: 'ams' } }],
        [
          rehypeExpressiveCode,
          {
            themes: ['github-light', 'github-dark'],
            customizeTheme: (theme: ExpressiveCodeTheme) => {
              const dark = theme.type === 'dark'
              const ink = dark ? '#d8d5cf' : '#34332f'
              theme.fg = ink
              theme.colors['editor.foreground'] = ink
              theme.settings = [
                {
                  scope: ['keyword', 'storage'],
                  settings: { foreground: ink, fontStyle: 'bold' },
                },
                {
                  scope: ['comment', 'punctuation.definition.comment'],
                  settings: {
                    foreground: dark ? '#999b90' : '#72766a',
                    fontStyle: 'italic',
                  },
                },
                {
                  scope: ['string'],
                  settings: { foreground: dark ? '#ceb47f' : '#86652d' },
                },
                {
                  scope: ['entity.name.function', 'entity.name.tag'],
                  settings: { foreground: dark ? '#db9690' : '#923c36' },
                },
                {
                  scope: ['constant.numeric', 'constant.language'],
                  settings: { foreground: dark ? '#93b8b4' : '#426e6b' },
                },
                {
                  scope: ['entity.name.type', 'support'],
                  settings: { foreground: dark ? '#b6a5c4' : '#705a82' },
                },
              ]
            },
            plugins: [pluginCollapsibleSections(), pluginLineNumbers()],
            useDarkModeMediaQuery: false,
            themeCssSelector: (theme: ExpressiveCodeTheme) =>
              `[data-theme="${theme.name.split('-')[1]}"]`,
            defaultProps: {
              wrap: true,
              frame: 'code',
              showLineNumbers: false,
              collapseStyle: 'collapsible-auto',
            },
            styleOverrides: {
              codeFontSize: '0.875rem',
              codeLineHeight: '1.65',
              codePaddingBlock: '1.1rem',
              codePaddingInline: '0.75rem',
              borderRadius: '0',
              borderWidth: '1px',
              borderColor: 'var(--border)',
              codeFontFamily: 'var(--font-mono)',
              codeBackground: 'var(--background)',
              frames: {
                editorActiveTabForeground: 'var(--muted-foreground)',
                editorActiveTabBackground:
                  'color-mix(in oklab, var(--muted) 25%, transparent)',
                editorActiveTabIndicatorBottomColor: 'transparent',
                editorActiveTabIndicatorTopColor: 'transparent',
                editorTabBorderRadius: '0',
                editorTabBarBackground: 'transparent',
                editorTabBarBorderBottomColor: 'transparent',
                frameBoxShadowCssValue: 'none',
                terminalBackground:
                  'color-mix(in oklab, var(--muted) 25%, transparent)',
                terminalTitlebarBackground: 'transparent',
                terminalTitlebarBorderBottomColor: 'transparent',
                terminalTitlebarForeground: 'var(--muted-foreground)',
              },
              lineNumbers: {
                foreground: 'var(--muted-foreground)',
              },
              uiFontFamily: 'var(--font-sans)',
            },
          },
        ],
        [
          rehypeShiki,
          {
            themes: {
              light: 'github-light',
              dark: 'github-dark',
            },
            inline: 'tailing-curly-colon',
          },
        ],
      ],
      remarkPlugins: [remarkMath, remarkEmoji],
    }),
  },
})
