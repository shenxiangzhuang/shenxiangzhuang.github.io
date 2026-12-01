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
            plugins: [pluginCollapsibleSections(), pluginLineNumbers()],
            useDarkModeMediaQuery: false,
            themeCssSelector: (theme: ExpressiveCodeTheme) =>
              `[data-theme="${theme.name.split('-')[1]}"]`,
            defaultProps: {
              wrap: true,
              collapseStyle: 'collapsible-auto',
              overridesByLang: {
                'ansi,bat,bash,batch,cmd,console,powershell,ps,ps1,psd1,psm1,sh,shell,shellscript,shellsession,text,zsh':
                  {
                    showLineNumbers: false,
                  },
              },
            },
            styleOverrides: {
              codeFontSize: '0.75rem',
              borderColor: 'var(--border)',
              codeFontFamily: 'var(--font-mono)',
              codeBackground:
                'color-mix(in oklab, var(--muted) 25%, transparent)',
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
