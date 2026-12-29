import type { MarkdownDialect, NoteSyncAnnotationItem, NoteSyncBookItem } from './types.js'

const VALID_STATES = new Set(['unread', 'want', 'reading', 'finished'])

export function normalizeText(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()
}

/** Simple deterministic 64-bit FNV-1a hex hash that runs identically in Node, Electron, iOS, and Android. */
export function stableHash(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  const norm = normalizeText(input)
  for (let i = 0; i < norm.length; i++) {
    const ch = norm.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch + (i & 255)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'))
}

export function hashBookMeta(book: Pick<NoteSyncBookItem, 'shelfState' | 'stars' | 'favorite' | 'tags'>): string {
  return stableHash(`${book.shelfState}|${book.stars}|${book.favorite}|${[...book.tags].sort().join(',')}`)
}

export function sanitizeFileName(title: string, bookId: string): string {
  const cleaned = title
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return `${cleaned || bookId}.md`
}

function marker(dialect: MarkdownDialect, body: string): string {
  return dialect === 'obsidian' ? `%% ${body} %%` : `<!-- ${body} -->`
}

const HIGHLIGHTS_START_RE = /^(?:%%|<!--)\s*leafread:highlights-start\s*(?:%%|-->)\s*$/m
const ANN_START_RE = /(?:%%|<!--)\s*leafread:ann:([A-Za-z0-9_-]+):v(\d+)\s*(?:%%|-->)/g
const ANN_END_RE = (id: string) => new RegExp(`(?:%%|<!--)\\s*/leafread:ann:${id}\\s*(?:%%|-->)`)
const NOTE_START_RE = /(?:%%|<!--)\s*leafread:note-start\s*(?:%%|-->)/
const NOTE_END_RE = /(?:%%|<!--)\s*leafread:note-end\s*(?:%%|-->)/

export interface ParsedLocalBookFile {
  bookId: string | null
  meta: {
    shelfState?: string
    stars?: number
    favorite?: boolean
    tags?: string[]
  }
  notes: Record<string, { version: number; note: string }>
}

/**
 * Parses a local Markdown file (Obsidian / Logseq / SiYuan) to extract:
 * - leafread_book_id & editable metadata (status, rating, favorite, tags)
 * - edited note text for each anchored annotation block
 * Never touches or depends on the user's freeform reflections.
 */
export function parseLocalBookMarkdown(content: string): ParsedLocalBookFile {
  const normalized = content.replace(/\r\n/g, '\n')
  let bookId: string | null = null
  const meta: ParsedLocalBookFile['meta'] = {}

  // 1. Parse YAML frontmatter (Obsidian / SiYuan / standard)
  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---\n/)
  if (fmMatch) {
    const fm = fmMatch[1]!
    const getScalar = (key: string): string | undefined => {
      const m = fm.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))
      return m ? m[1]!.trim().replace(/^["']|["']$/g, '') : undefined
    }
    bookId = getScalar('leafread_book_id') ?? null
    const st = getScalar('status')?.toLowerCase()
    if (st && VALID_STATES.has(st)) meta.shelfState = st
    const ratingRaw = getScalar('rating')
    if (ratingRaw !== undefined && /^\d+$/.test(ratingRaw)) {
      meta.stars = Math.max(0, Math.min(5, Number(ratingRaw)))
    }
    const favRaw = getScalar('favorite')?.toLowerCase()
    if (favRaw === 'true' || favRaw === 'false') meta.favorite = favRaw === 'true'

    const inlineTags = fm.match(/^tags:\s*\[([^\]]*)\]\s*$/m)
    if (inlineTags) {
      meta.tags = inlineTags[1]!
        .split(',')
        .map(s => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean)
    } else {
      const listTags = fm.match(/^tags:\s*\n((?:\s*-\s+.+\n?)+)/m)
      if (listTags) {
        meta.tags = listTags[1]!
          .split('\n')
          .map(line => line.replace(/^\s*-\s+/, '').trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean)
      }
    }
  } else {
    // Logseq page properties (`key:: value`)
    const getProp = (key: string): string | undefined => {
      const m = normalized.match(new RegExp(`^${key}::\\s*(.+)$`, 'm'))
      return m ? m[1]!.trim() : undefined
    }
    bookId = getProp('leafread-book-id') ?? null
    const st = getProp('status')?.toLowerCase()
    if (st && VALID_STATES.has(st)) meta.shelfState = st
    const ratingRaw = getProp('rating')
    if (ratingRaw !== undefined && /^\d+$/.test(ratingRaw)) {
      meta.stars = Math.max(0, Math.min(5, Number(ratingRaw)))
    }
    const favRaw = getProp('favorite')?.toLowerCase()
    if (favRaw === 'true' || favRaw === 'false') meta.favorite = favRaw === 'true'
    const tagsRaw = getProp('tags')
    if (tagsRaw !== undefined) {
      meta.tags = tagsRaw
        .split(',')
        .map(s => s.trim().replace(/^#/, '').replace(/^\[\[|\]\]$/g, ''))
        .filter(Boolean)
    }
  }

  // 2. Parse each anchored annotation block's editable note section
  const notes: Record<string, { version: number; note: string }> = {}
  ANN_START_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = ANN_START_RE.exec(normalized)) !== null) {
    const id = match[1]!
    const version = Number(match[2]!)
    const afterStart = normalized.slice(match.index + match[0].length)
    const endMatch = ANN_END_RE(id).exec(afterStart)
    if (!endMatch) continue
    const blockBody = afterStart.slice(0, endMatch.index)
    const ns = NOTE_START_RE.exec(blockBody)
    const ne = NOTE_END_RE.exec(blockBody)
    if (ns && ne && ne.index >= ns.index + ns[0].length) {
      let rawNote = blockBody.slice(ns.index + ns[0].length, ne.index)
      // Unwrap Logseq bullet indentation if present
      rawNote = rawNote
        .split('\n')
        .map(line => line.replace(/^\s*-\s+\*\*Note\*\*:\s*/, '').replace(/^\s{2,}/, ''))
        .join('\n')
      notes[id] = { version, note: normalizeText(rawNote) }
    }
  }

  return { bookId, meta, notes }
}

/**
 * Renders a book's Markdown file while strictly preserving:
 * 1) Any custom YAML frontmatter fields added by the user.
 * 2) Everything in the user's freeform reflections section above `leafread:highlights-start`.
 */
export function renderBookMarkdown(
  book: NoteSyncBookItem,
  annotations: NoteSyncAnnotationItem[],
  dialect: MarkdownDialect,
  existingContent: string | null,
): string {
  const freeform = extractFreeformSection(existingContent, book, dialect)
  const sorted = [...annotations]
    .filter(a => !a.deleted)
    .sort((a, b) => a.spineIndex - b.spineIndex || a.createdAt - b.createdAt)

  const header = dialect === 'logseq'
    ? renderLogseqHeader(book, existingContent)
    : renderYamlFrontmatter(book, existingContent)

  const highlightsBody = sorted.length === 0
    ? '_No highlights synced yet._'
    : sorted.map(ann => renderAnnotationBlock(ann, dialect)).join('\n\n')

  return [
    header,
    freeform.trimEnd(),
    '',
    marker(dialect, 'leafread:highlights-start'),
    dialect === 'logseq' ? '- ## Synced Highlights & Notes' : '## Synced Highlights & Notes',
    '',
    highlightsBody,
    '',
  ].join('\n')
}

function renderYamlFrontmatter(book: NoteSyncBookItem, existing: string | null): string {
  const preservedLines: string[] = []
  const managedKeys = new Set(['leafread_book_id', 'title', 'authors', 'format', 'status', 'rating', 'favorite', 'tags'])
  if (existing) {
    const fmMatch = existing.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n/)
    if (fmMatch) {
      let skipList = false
      for (const line of fmMatch[1]!.split('\n')) {
        const keyMatch = line.match(/^([A-Za-z0-9_-]+):/)
        if (keyMatch) {
          skipList = managedKeys.has(keyMatch[1]!)
          if (!skipList) preservedLines.push(line)
        } else if (!skipList) {
          preservedLines.push(line)
        }
      }
    }
  }
  const yamlQuote = (s: string) => JSON.stringify(s)
  const lines = [
    '---',
    `leafread_book_id: ${yamlQuote(book.bookId)}`,
    `title: ${yamlQuote(book.title)}`,
    `authors: [${book.authors.map(yamlQuote).join(', ')}]`,
    `format: ${yamlQuote(book.format)}`,
    `status: ${book.shelfState}`,
    `rating: ${book.stars}`,
    `favorite: ${book.favorite}`,
    `tags: [${book.tags.map(yamlQuote).join(', ')}]`,
    ...preservedLines,
    '---',
    '',
  ]
  return lines.join('\n')
}

function renderLogseqHeader(book: NoteSyncBookItem, existing: string | null): string {
  const managed = new Set(['leafread-book-id', 'title', 'authors', 'format', 'status', 'rating', 'favorite', 'tags'])
  const extraProps: string[] = []
  if (existing) {
    for (const line of existing.replace(/\r\n/g, '\n').split('\n')) {
      const m = line.match(/^([A-Za-z0-9_-]+)::\s*(.*)$/)
      if (!m) break
      if (!managed.has(m[1]!)) extraProps.push(line)
    }
  }
  return [
    `leafread-book-id:: ${book.bookId}`,
    `title:: ${book.title}`,
    `authors:: ${book.authors.join(', ')}`,
    `format:: ${book.format}`,
    `status:: ${book.shelfState}`,
    `rating:: ${book.stars}`,
    `favorite:: ${book.favorite}`,
    `tags:: ${book.tags.join(', ')}`,
    ...extraProps,
    '',
  ].join('\n')
}

function extractFreeformSection(existing: string | null, book: NoteSyncBookItem, dialect: MarkdownDialect): string {
  if (!existing) {
    const authorsLine = book.authors.length ? `_${book.authors.join(', ')}_\n\n` : ''
    return dialect === 'logseq'
      ? `- # ${book.title}\n  - ## My Reflections\n    - (Write your own reflections here — untouched by LeafRead Sync)`
      : `# ${book.title}\n\n${authorsLine}## My Reflections\n\n<!-- Write your own summaries, [[wikilinks]], and thoughts here. LeafRead Sync will never overwrite this section. -->\n`
  }
  const normalized = existing.replace(/\r\n/g, '\n')
  const withoutHeader = dialect === 'logseq'
    ? normalized.replace(/^(?:[A-Za-z0-9_-]+::.*\n)+\n?/, '')
    : normalized.replace(/^---\n[\s\S]*?\n---\n\n?/, '')
  const split = HIGHLIGHTS_START_RE.exec(withoutHeader)
  return split ? withoutHeader.slice(0, split.index) : withoutHeader
}

function renderAnnotationBlock(ann: NoteSyncAnnotationItem, dialect: MarkdownDialect): string {
  const startMark = marker(dialect, `leafread:ann:${ann.id}:v${ann.version}`)
  const endMark = marker(dialect, `/leafread:ann:${ann.id}`)
  const noteStart = marker(dialect, 'leafread:note-start')
  const noteEnd = marker(dialect, 'leafread:note-end')
  const quoteText = ann.selectedText.trim() || `[Bookmark · Chapter ${ann.spineIndex + 1}]`
  const noteText = normalizeText(ann.note ?? '')
  const sharedBadge = ann.sharedBy ? ` · Shared by ${ann.sharedBy} (read-only)` : ''

  if (dialect === 'logseq') {
    const quoted = quoteText.split('\n').map(l => `  > ${l}`).join('\n')
    return [
      `- ${startMark}`,
      `  **Chapter ${ann.spineIndex + 1}** · \`${ann.style}\`${sharedBadge}`,
      quoted,
      `  - ${noteStart}`,
      `    ${noteText}`,
      `    ${noteEnd}`,
      `  ${endMark}`,
    ].join('\n')
  }

  const quoted = quoteText.split('\n').map(l => `> ${l}`).join('\n')
  return [
    startMark,
    `### Chapter ${ann.spineIndex + 1} · \`${ann.style}\`${sharedBadge}`,
    quoted,
    '',
    noteStart,
    noteText,
    noteEnd,
    endMark,
  ].join('\n')
}
