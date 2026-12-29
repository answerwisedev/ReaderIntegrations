export type MarkdownDialect = 'obsidian' | 'logseq' | 'siyuan'

export interface NoteSyncBookItem {
  bookId: string
  version: number
  title: string
  authors: string[]
  format: string
  tags: string[]
  shelfState: string
  favorite: boolean
  stars: number
  deleted: boolean
  updatedAt: number
}

export interface NoteSyncAnnotationItem {
  id: string
  version: number
  bookId: string
  spineIndex: number
  spineHref: string
  style: string
  color: number
  selectedText: string
  note: string | null
  sharedBy: string | null
  deleted: boolean
  createdAt: number
  updatedAt: number
}

export interface NoteSyncPullResponse {
  cursor: number
  hasMore: boolean
  books: NoteSyncBookItem[]
  annotations: NoteSyncAnnotationItem[]
}

export interface NoteSyncAnnotationUpdate {
  annotationId: string
  baseVersion: number
  note?: string
  style?: string
  color?: number
}

export interface NoteSyncBookUpdate {
  bookId: string
  baseVersion: number
  shelfState?: string
  tags?: string[]
  stars?: number
  favorite?: boolean
}

export interface NoteSyncItemResult {
  entityType: 'annotation' | 'book'
  entityId: string
  status: 'applied' | 'noop' | 'conflict_merged' | 'rejected'
  version: number
  resolvedNote?: string
  message?: string
}

export interface NoteSyncPushResponse {
  cursor: number
  appliedCount: number
  conflictCount: number
  rejectedCount: number
  results: NoteSyncItemResult[]
}

export interface SyncState {
  cursor: number
  books: Record<string, NoteSyncBookItem>
  annotations: Record<string, NoteSyncAnnotationItem>
  bookFiles: Record<string, string>
  bookMetaHashes: Record<string, string>
  annotationNoteHashes: Record<string, string>
  lastSyncAt: number
}

export interface VaultAdapter {
  readFile(relativePath: string): Promise<string | null>
  writeFile(relativePath: string, content: string): Promise<void>
  listMarkdownFiles(): Promise<string[]>
}

export interface SyncTransport {
  pull(cursor: number, limit?: number): Promise<NoteSyncPullResponse>
  push(payload: {
    source: string
    annotationUpdates: NoteSyncAnnotationUpdate[]
    bookUpdates: NoteSyncBookUpdate[]
  }): Promise<NoteSyncPushResponse>
}

export interface TwoWaySyncReport {
  pushedAnnotations: number
  pushedBooks: number
  conflictsMerged: number
  pulledBooks: number
  pulledAnnotations: number
  writtenFiles: number
  cursor: number
}
