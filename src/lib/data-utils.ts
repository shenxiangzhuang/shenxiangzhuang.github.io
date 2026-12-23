import {
  getCollection,
  getEntries,
  render,
  type CollectionEntry,
} from 'astro:content'
import { readingTime, calculateWordCountFromHtml } from '@/lib/utils'

export async function getAllAuthors(): Promise<CollectionEntry<'authors'>[]> {
  return await getCollection('authors')
}

export async function getAllPosts(): Promise<CollectionEntry<'blog'>[]> {
  const posts = await getCollection('blog')
  return posts
    .filter((post) => !post.data.draft && !isSubpost(post.id))
    .sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf())
}

export async function getAllPostsAndSubposts(): Promise<
  CollectionEntry<'blog'>[]
> {
  const posts = await getCollection('blog')
  return posts
    .filter((post) => !post.data.draft)
    .sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf())
}

export async function getPostChains(): Promise<
  Map<string, CollectionEntry<'blog'>[]>
> {
  const posts = await getAllPosts()
  const chains = new Map<string, CollectionEntry<'blog'>[]>()

  for (const post of posts) {
    chains.set(post.id, [post, ...(await getSubpostsForParent(post.id))])
  }

  return chains
}

export async function getAllProjects(): Promise<CollectionEntry<'projects'>[]> {
  const projects = await getCollection('projects')
  return projects.sort((a, b) => {
    const dateA = a.data.startDate?.getTime() || 0
    const dateB = b.data.startDate?.getTime() || 0
    return dateB - dateA
  })
}

export async function getAllTags(): Promise<Map<string, number>> {
  const chains = await getPostChains()
  const tags = new Map<string, number>()

  for (const chain of chains.values()) {
    const chainTags = new Set(chain.flatMap((post) => post.data.tags ?? []))
    for (const tag of chainTags) {
      tags.set(tag, (tags.get(tag) || 0) + 1)
    }
  }

  return tags
}

export async function getAdjacentPosts(currentId: string): Promise<{
  newer: CollectionEntry<'blog'> | null
  older: CollectionEntry<'blog'> | null
  parent: CollectionEntry<'blog'> | null
}> {
  const allPosts = await getAllPosts()

  if (isSubpost(currentId)) {
    const parentId = getParentId(currentId)
    const allPosts = await getAllPosts()
    const parent = allPosts.find((post) => post.id === parentId) || null

    const posts = await getCollection('blog')
    const subposts = posts
      .filter(
        (post) =>
          isSubpost(post.id) &&
          getParentId(post.id) === parentId &&
          !post.data.draft,
      )
      .sort((a, b) => {
        const dateDiff = a.data.date.valueOf() - b.data.date.valueOf()
        if (dateDiff !== 0) return dateDiff

        const orderA = a.data.order ?? 0
        const orderB = b.data.order ?? 0
        return orderA - orderB
      })

    const currentIndex = subposts.findIndex((post) => post.id === currentId)
    if (currentIndex === -1) {
      return { newer: null, older: null, parent }
    }

    return {
      newer:
        currentIndex < subposts.length - 1 ? subposts[currentIndex + 1] : null,
      older: currentIndex > 0 ? subposts[currentIndex - 1] : null,
      parent,
    }
  }

  const parentPosts = allPosts.filter((post) => !isSubpost(post.id))
  const currentIndex = parentPosts.findIndex((post) => post.id === currentId)

  if (currentIndex === -1) {
    return { newer: null, older: null, parent: null }
  }

  return {
    newer: currentIndex > 0 ? parentPosts[currentIndex - 1] : null,
    older:
      currentIndex < parentPosts.length - 1
        ? parentPosts[currentIndex + 1]
        : null,
    parent: null,
  }
}

export async function getPostsByAuthor(
  authorId: string,
): Promise<CollectionEntry<'blog'>[]> {
  const posts = await getAllPosts()
  return posts.filter((post) =>
    post.data.authors.some((author) => author.id === authorId),
  )
}

export function getTagHref(tag: string): string {
  return `/tags/${encodeURIComponent(tag)}`
}

export type TagPostMatch = {
  post: CollectionEntry<'blog'>
  directMatch: boolean
  matchedSubposts: CollectionEntry<'blog'>[]
}

export type TagOverviewPost = {
  id: string
  href: string
  title: string
  description: string
  date: string
  year: number
  tags: string[]
  directMatch: boolean
  matchedSubposts: {
    id: string
    href: string
    title: string
    date: string
  }[]
}

export type TagOverview = {
  tag: string
  count: number
  href: string
  yearSpan: string
  posts: TagOverviewPost[]
  relatedTags: {
    tag: string
    count: number
    href: string
  }[]
}

function formatCompactDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}.${month}.${day}`
}

export function formatYearSpan(dates: Date[]): string {
  if (dates.length === 0) return ''
  const years = dates.map((d) => d.getFullYear())
  const minYear = Math.min(...years)
  const maxYear = Math.max(...years)
  return minYear === maxYear ? `${maxYear}` : `${minYear} – ${maxYear}`
}

export async function getTagPostMatches(tag: string): Promise<TagPostMatch[]> {
  const chains = await getPostChains()
  const matches: TagPostMatch[] = []

  for (const chain of chains.values()) {
    const parent = chain[0]
    const directMatch = Boolean(parent.data.tags?.includes(tag))
    const matchedSubposts = chain
      .slice(1)
      .filter((subpost) => subpost.data.tags?.includes(tag))

    if (directMatch || matchedSubposts.length > 0) {
      matches.push({
        post: parent,
        directMatch,
        matchedSubposts,
      })
    }
  }

  return matches
}

export async function getPostsByTag(
  tag: string,
): Promise<CollectionEntry<'blog'>[]> {
  const matches = await getTagPostMatches(tag)
  return matches.map((match) => match.post)
}

export async function getTagOverviews(): Promise<TagOverview[]> {
  const chains = await getPostChains()
  const sortedTags = await getSortedTags()
  const tagCounts = new Map(sortedTags.map(({ tag, count }) => [tag, count]))

  const chainEntries = [...chains.values()].map((chain) => {
    const parent = chain[0]
    const chainTags = new Set(chain.flatMap((post) => post.data.tags ?? []))
    return { parent, chain, chainTags }
  })

  return sortedTags.map(({ tag, count }) => {
    const coCounts = new Map<string, number>()
    const posts: TagOverviewPost[] = []
    const dates: Date[] = []

    for (const { parent, chain, chainTags } of chainEntries) {
      if (!chainTags.has(tag)) continue

      dates.push(parent.data.date)

      for (const otherTag of chainTags) {
        if (otherTag === tag) continue
        coCounts.set(otherTag, (coCounts.get(otherTag) || 0) + 1)
      }

      const directMatch = Boolean(parent.data.tags?.includes(tag))
      const matchedSubposts = chain
        .slice(1)
        .filter((subpost) => subpost.data.tags?.includes(tag))
        .map((subpost) => ({
          id: subpost.id,
          href: `/blog/${subpost.id}`,
          title: subpost.data.title,
          date: formatCompactDate(subpost.data.date),
        }))

      const allPostTags = Array.from(
        new Set([
          ...(parent.data.tags ?? []),
          ...chain.slice(1).flatMap((subpost) => subpost.data.tags ?? []),
        ]),
      )

      posts.push({
        id: parent.id,
        href: `/blog/${parent.id}`,
        title: parent.data.title,
        description: parent.data.description,
        date: formatCompactDate(parent.data.date),
        year: parent.data.date.getFullYear(),
        tags: allPostTags,
        directMatch,
        matchedSubposts,
      })
    }

    const relatedTags = [...coCounts.entries()]
      .sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1]
        return (tagCounts.get(b[0]) || 0) - (tagCounts.get(a[0]) || 0)
      })
      .slice(0, 3)
      .map(([relatedTag, coCount]) => ({
        tag: relatedTag,
        count: coCount,
        href: getTagHref(relatedTag),
      }))

    return {
      tag,
      count,
      href: getTagHref(tag),
      yearSpan: formatYearSpan(dates),
      posts,
      relatedTags,
    }
  })
}

export async function getRecentPosts(
  count: number,
): Promise<CollectionEntry<'blog'>[]> {
  const posts = await getAllPosts()
  return posts.slice(0, count)
}

export async function getSortedTags(): Promise<
  { tag: string; count: number }[]
> {
  const tagCounts = await getAllTags()
  return [...tagCounts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => {
      const countDiff = b.count - a.count
      return countDiff !== 0 ? countDiff : a.tag.localeCompare(b.tag)
    })
}

const YEAR_SEGMENT = /^\d{4}$/

export function getParentId(subpostId: string): string {
  const segments = subpostId.split('/').filter(Boolean)
  if (segments.length <= 1) return subpostId

  // Handle yyyy/slug/... format (e.g., 2024/ai-town/index.md)
  if (YEAR_SEGMENT.test(segments[0])) {
    return segments.slice(0, 2).join('/')
  }

  return segments[0]
}

export function getSubpostAnchor(subpostId: string): string {
  const segments = subpostId.split('/').filter(Boolean)
  const slug = segments[segments.length - 1] ?? subpostId
  return slug.replace(/[^A-Za-z0-9_-]+/g, '-')
}

export async function getSubpostsForParent(
  parentId: string,
): Promise<CollectionEntry<'blog'>[]> {
  const posts = await getCollection('blog')
  return posts
    .filter(
      (post) =>
        !post.data.draft &&
        isSubpost(post.id) &&
        getParentId(post.id) === parentId,
    )
    .sort((a, b) => {
      const dateDiff = a.data.date.valueOf() - b.data.date.valueOf()
      if (dateDiff !== 0) return dateDiff

      const orderA = a.data.order ?? 0
      const orderB = b.data.order ?? 0
      return orderA - orderB
    })
}

export function groupPostsByYear(
  posts: CollectionEntry<'blog'>[],
): Record<string, CollectionEntry<'blog'>[]> {
  return posts.reduce(
    (acc: Record<string, CollectionEntry<'blog'>[]>, post) => {
      const year = post.data.date.getFullYear().toString()
      ;(acc[year] ??= []).push(post)
      return acc
    },
    {},
  )
}

export async function hasSubposts(postId: string): Promise<boolean> {
  const subposts = await getSubpostsForParent(postId)
  return subposts.length > 0
}

export function isSubpost(postId: string): boolean {
  const segments = postId.split('/').filter(Boolean)
  if (segments.length <= 1) return false

  // Handle yyyy/slug format as parent (not subpost)
  // e.g., 2024/ai-town/index.md has segments ['2024', 'ai-town', 'index.md']
  // This is a parent post, not a subpost
  if (YEAR_SEGMENT.test(segments[0])) {
    // If there are only 2 segments (year + slug) or 3 with index.md, it's a parent
    // Subposts would have more segments: 2024/ai-town/part-1/index.md
    return (
      segments.length > 3 ||
      (segments.length === 3 &&
        segments[2] !== 'index.md' &&
        segments[2] !== 'index.mdx')
    )
  }

  return true
}

export async function getParentPost(
  subpostId: string,
): Promise<CollectionEntry<'blog'> | null> {
  if (!isSubpost(subpostId)) {
    return null
  }

  const parentId = getParentId(subpostId)
  const allPosts = await getAllPosts()
  return allPosts.find((post) => post.id === parentId) || null
}

type BlogAuthorReference = CollectionEntry<'blog'>['data']['authors'][number]

export async function parseAuthors(authorRefs: BlogAuthorReference[]) {
  const authors = await getEntries(authorRefs)

  return authors.map((author) => {
    return {
      id: author.id,
      name: author.data.name,
      avatar: author.data.avatar,
      isRegistered: true,
    }
  })
}

export async function getPostById(
  postId: string,
): Promise<CollectionEntry<'blog'> | null> {
  const allPosts = await getAllPostsAndSubposts()
  return allPosts.find((post) => post.id === postId) || null
}

export async function getSubpostCount(parentId: string): Promise<number> {
  const subposts = await getSubpostsForParent(parentId)
  return subposts.length
}

export async function getCombinedReadingTime(postId: string): Promise<string> {
  const post = await getPostById(postId)
  if (!post) return readingTime(0)

  let totalWords = calculateWordCountFromHtml(post.body)

  if (!isSubpost(postId)) {
    const subposts = await getSubpostsForParent(postId)
    for (const subpost of subposts) {
      totalWords += calculateWordCountFromHtml(subpost.body)
    }
  }

  return readingTime(totalWords)
}

export async function getPostReadingTime(postId: string): Promise<string> {
  const post = await getPostById(postId)
  if (!post) return readingTime(0)

  const wordCount = calculateWordCountFromHtml(post.body)
  return readingTime(wordCount)
}

export type TOCHeading = {
  slug: string
  text: string
  depth: number
  isSubpostTitle?: boolean
}

export type TOCSection = {
  type: 'parent' | 'subpost'
  title: string
  headings: TOCHeading[]
  subpostId?: string
  anchor?: string
}

export async function getTOCSections(postId: string): Promise<TOCSection[]> {
  const post = await getPostById(postId)
  if (!post) return []

  const parentId = isSubpost(postId) ? getParentId(postId) : postId
  const parentPost = isSubpost(postId) ? await getPostById(parentId) : post

  if (!parentPost) return []

  const sections: TOCSection[] = []

  const { headings: rawParentHeadings } = await render(parentPost)
  const parentHeadings = rawParentHeadings.filter(
    (heading) => heading.slug !== 'footnote-label',
  )
  if (parentHeadings.length > 0) {
    sections.push({
      type: 'parent',
      title: 'Overview',
      headings: parentHeadings.map((heading) => ({
        slug: heading.slug,
        text: heading.text,
        depth: heading.depth,
      })),
    })
  }

  const subposts = await getSubpostsForParent(parentId)
  for (const subpost of subposts) {
    const { headings: rawSubpostHeadings } = await render(subpost)
    const subpostHeadings = rawSubpostHeadings.filter(
      (heading) => heading.slug !== 'footnote-label',
    )
    const anchor = getSubpostAnchor(subpost.id)
    if (subpostHeadings.length > 0) {
      sections.push({
        type: 'subpost',
        title: subpost.data.title,
        headings: subpostHeadings.map((heading, index) => ({
          slug: `${anchor}-${heading.slug}`,
          text: heading.text,
          depth: heading.depth,
          isSubpostTitle: index === 0,
        })),
        subpostId: subpost.id,
        anchor,
      })
    } else {
      sections.push({
        type: 'subpost',
        title: subpost.data.title,
        headings: [],
        subpostId: subpost.id,
        anchor,
      })
    }
  }

  return sections
}
