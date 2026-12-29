import { hashBookMeta, normalizeText, parseLocalBookMarkdown, renderBookMarkdown, sanitizeFileName, stableHash } from './markdown.js'
import type {
  MarkdownDialect,
  NoteSyncAnnotationUpdate,
  NoteSyncBookUpdate,
  NoteSyncPullResponse,
  NoteSyncPushResponse,
  SyncState,
  SyncTransport,
  TwoWaySyncReport,
  VaultAdapter,
} from './types.js'

export function emptySyncState(): SyncState {
  return {
    cursor: 0,
    books: {},
    annotations: {},
    bookFiles: {},
    bookMetaHashes: {},
    annotationNoteHashes: {},
    lastSyncAt: 0,
  }
}

export class HttpNoteSyncTransport implements SyncTransport {
  constructor(
    private readonly serverOrigin: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {}

  private base(): string {
    return this.serverOrigin.replace(/\/+$/, '')
  }

  async pull(cursor: number, limit = 100): Promise<NoteSyncPullResponse> {
    const res = await this.fetchImpl(`${this.base()}/api/v1/notes-sync/pull?cursor=${cursor}&limit=${limit}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/json',
        'User-Agent': 'LeafRead-NoteSync/1.0',
      },
    })
    const body = (await res.json()) as { code: number; msg?: string; data: NoteSyncPullResponse }
    if (!res.ok || body.code !== 0) {
      throw new Error(body.msg || `Pull failed (HTTP ${res.status})`)
    }
    return body.data
  }

  async push(payload: {
    source: string
    annotationUpdates: NoteSyncAnnotationUpdate[]
    bookUpdates: NoteSyncBookUpdate[]
  }): Promise<NoteSyncPushResponse> {
    const res = await this.fetchImpl(`${this.base()}/api/v1/notes-sync/push`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'LeafRead-NoteSync/1.0',
      },
      body: JSON.stringify(payload),
    })
    const body = (await res.json()) as { code: number; msg?: string; data: NoteSyncPushResponse }
    if (!res.ok || body.code !== 0) {
      throw new Error(body.msg || `Push failed (HTTP ${res.status})`)
    }
    return body.data
  }
}

/**
 * Executes a full two-way sync pass between a local Markdown vault (Obsidian / Logseq / SiYuan)
 * and LeafRead / Answer Reader server:
 * 1) Detects local edits to notes and book metadata (status/rating/favorite/tags) and pushes them safely.
 * 2) Pulls remote deltas and re-renders changed books while keeping user freeform zones untouched.
 * 3) Never deletes LeafRead books or annotations if the user deletes a local Markdown file or block.
 */
export async function runTwoWaySync(options: {
  vault: VaultAdapter
  transport: SyncTransport
  state: SyncState
  dialect: MarkdownDialect
  sourceName: string
}): Promise<{ state: SyncState; report: TwoWaySyncReport }> {
  const { vault, transport, dialect, sourceName } = options
  const state: SyncState = JSON.parse(JSON.stringify(options.state))

  const annotationUpdates: NoteSyncAnnotationUpdate[] = []
  const bookUpdates: NoteSyncBookUpdate[] = []
  const localNoteTextById = new Map<string, string>()

  // === PHASE 1: SCAN LOCAL VAULT FOR EDITS ===
  const files = await vault.listMarkdownFiles()
  for (const file of files) {
    const content = await vault.readFile(file)
    if (!content) continue
    const parsed = parseLocalBookMarkdown(content)
    if (!parsed.bookId) continue

    state.bookFiles[parsed.bookId] = file
    const knownBook = state.books[parsed.bookId]
    if (knownBook && !knownBook.deleted) {
      const candidate = {
        shelfState: parsed.meta.shelfState ?? knownBook.shelfState,
        stars: parsed.meta.stars ?? knownBook.stars,
        favorite: parsed.meta.favorite ?? knownBook.favorite,
        tags: parsed.meta.tags ?? knownBook.tags,
      }
      const localMetaHash = hashBookMeta(candidate)
      const syncedMetaHash = state.bookMetaHashes[parsed.bookId]
      if (syncedMetaHash && localMetaHash !== syncedMetaHash) {
        bookUpdates.push({
          bookId: parsed.bookId,
          baseVersion: knownBook.version,
          shelfState: candidate.shelfState,
          stars: candidate.stars,
          favorite: candidate.favorite,
          tags: candidate.tags,
        })
      }
    }

    for (const [annId, entry] of Object.entries(parsed.notes)) {
      const knownAnn = state.annotations[annId]
      if (!knownAnn || knownAnn.deleted || knownAnn.sharedBy) continue
      const localHash = stableHash(entry.note)
      const syncedHash = state.annotationNoteHashes[annId]
      if (syncedHash !== undefined && localHash !== syncedHash) {
        annotationUpdates.push({
          annotationId: annId,
          baseVersion: entry.version || knownAnn.version,
          note: entry.note,
        })
        localNoteTextById.set(annId, entry.note)
      }
    }
  }

  let pushedAnnotations = 0
  let pushedBooks = 0
  let conflictsMerged = 0
  const dirtyBooks = new Set<string>()

  // === PHASE 2: PUSH LOCAL EDITS TO LEAFREAD ===
  if (annotationUpdates.length || bookUpdates.length) {
    const pushRes = await transport.push({
      source: sourceName,
      annotationUpdates: annotationUpdates.slice(0, 80),
      bookUpdates: bookUpdates.slice(0, 20),
    })
    for (const item of pushRes.results) {
      if (item.entityType === 'annotation') {
        const ann = state.annotations[item.entityId]
        if (!ann) continue
        if (item.status === 'applied' || item.status === 'conflict_merged') {
          pushedAnnotations++
          if (item.status === 'conflict_merged') conflictsMerged++
          const finalNote = item.resolvedNote ?? localNoteTextById.get(item.entityId) ?? ann.note ?? ''
          ann.version = item.version
          ann.note = finalNote
          state.annotationNoteHashes[ann.id] = stableHash(finalNote)
          dirtyBooks.add(ann.bookId)
        }
      } else if (item.entityType === 'book') {
        const book = state.books[item.entityId]
        if (!book) continue
        if (item.status === 'applied' || item.status === 'conflict_merged') {
          pushedBooks++
          book.version = item.version
          dirtyBooks.add(book.bookId)
        }
      }
    }
  }

  // === PHASE 3: PULL REMOTE DELTAS ===
  let pulledBooks = 0
  let pulledAnnotations = 0
  let rounds = 0
  while (rounds < 20) {
    rounds++
    const delta = await transport.pull(state.cursor, 100)
    for (const book of delta.books) {
      state.books[book.bookId] = book
      state.bookMetaHashes[book.bookId] = hashBookMeta(book)
      pulledBooks++
      if (!book.deleted) dirtyBooks.add(book.bookId)
    }
    for (const ann of delta.annotations) {
      state.annotations[ann.id] = ann
      state.annotationNoteHashes[ann.id] = stableHash(normalizeText(ann.note ?? ''))
      pulledAnnotations++
      dirtyBooks.add(ann.bookId)
    }
    state.cursor = delta.cursor
    if (!delta.hasMore) break
  }

  // === PHASE 4: WRITE UPDATED BOOK MARKDOWN FILES (PRESERVING FREEFORM ZONES) ===
  let writtenFiles = 0
  for (const bookId of dirtyBooks) {
    const book = state.books[bookId]
    if (!book || book.deleted) continue
    const file = state.bookFiles[bookId] || sanitizeFileName(book.title, bookId)
    const existing = await vault.readFile(file)
    const bookAnnotations = Object.values(state.annotations).filter(a => a.bookId === bookId && !a.deleted)
    const rendered = renderBookMarkdown(book, bookAnnotations, dialect, existing)
    if (rendered !== existing) {
      await vault.writeFile(file, rendered)
      writtenFiles++
    }
    state.bookFiles[bookId] = file
    state.bookMetaHashes[bookId] = hashBookMeta(book)
    for (const ann of bookAnnotations) {
      state.annotationNoteHashes[ann.id] = stableHash(normalizeText(ann.note ?? ''))
    }
  }

  state.lastSyncAt = Date.now()
  return {
    state,
    report: {
      pushedAnnotations,
      pushedBooks,
      conflictsMerged,
      pulledBooks,
      pulledAnnotations,
      writtenFiles,
      cursor: state.cursor,
    },
  }
}
