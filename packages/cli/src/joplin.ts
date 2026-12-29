import type { VaultAdapter } from '../../sync-core/src/index.js'

export interface JoplinAdapterOptions {
  baseUrl: string
  token: string
  notebookTitle?: string
  fetchImpl?: typeof fetch
}

interface JoplinFolder {
  id: string
  title: string
}

interface JoplinNote {
  id: string
  title: string
  body: string
}

/**
 * Full two-way VaultAdapter speaking directly to Joplin Desktop's official Data API
 * (default http://127.0.0.1:41184, enabled in Joplin Settings -> Web Clipper).
 *
 * Works seamlessly with `runTwoWaySync`:
 * - Creates or reuses a dedicated Joplin notebook (default "LeafRead")
 * - Reads live note bodies from Joplin so edits made in Joplin sync back to LeafRead
 * - Updates notes in place via PUT /notes/:id while preserving user freeform reflections
 */
export class JoplinVaultAdapter implements VaultAdapter {
  private readonly baseUrl: string
  private readonly token: string
  private readonly notebookTitle: string
  private readonly fetchImpl: typeof fetch
  private folderId: string | null = null
  private readonly notesByFile = new Map<string, JoplinNote>()
  private loaded = false

  constructor(options: JoplinAdapterOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '')
    this.token = options.token.trim()
    this.notebookTitle = options.notebookTitle?.trim() || 'LeafRead'
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
  }

  private url(path: string, extraQuery = ''): string {
    const sep = path.includes('?') ? '&' : '?'
    const suffix = extraQuery ? `&${extraQuery}` : ''
    return `${this.baseUrl}${path}${sep}token=${encodeURIComponent(this.token)}${suffix}`
  }

  private async requestJson<T>(path: string, init?: RequestInit, extraQuery = ''): Promise<T> {
    const res = await this.fetchImpl(this.url(path, extraQuery), {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(init?.headers ?? {}),
      },
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Joplin Data API error (HTTP ${res.status}): ${text.slice(0, 200)}`)
    }
    return (await res.json()) as T
  }

  async ensureNotebook(): Promise<string> {
    if (this.folderId) return this.folderId
    let page = 1
    while (page <= 20) {
      const res = await this.requestJson<{ items: JoplinFolder[]; has_more?: boolean }>(
        '/folders',
        { method: 'GET' },
        `fields=id,title&page=${page}&limit=100`,
      )
      const hit = res.items.find(f => f.title.trim().toLowerCase() === this.notebookTitle.toLowerCase())
      if (hit) {
        this.folderId = hit.id
        return hit.id
      }
      if (!res.has_more) break
      page++
    }
    const created = await this.requestJson<JoplinFolder>('/folders', {
      method: 'POST',
      body: JSON.stringify({ title: this.notebookTitle }),
    })
    this.folderId = created.id
    return created.id
  }

  private async loadNotes(): Promise<void> {
    if (this.loaded) return
    const folderId = await this.ensureNotebook()
    this.notesByFile.clear()
    let page = 1
    while (page <= 50) {
      const res = await this.requestJson<{ items: JoplinNote[]; has_more?: boolean }>(
        `/folders/${encodeURIComponent(folderId)}/notes`,
        { method: 'GET' },
        `fields=id,title,body&page=${page}&limit=100`,
      )
      for (const note of res.items) {
        const key = `${note.title}.md`
        this.notesByFile.set(key, note)
      }
      if (!res.has_more) break
      page++
    }
    this.loaded = true
  }

  async listMarkdownFiles(): Promise<string[]> {
    await this.loadNotes()
    return [...this.notesByFile.keys()]
  }

  async readFile(relativePath: string): Promise<string | null> {
    await this.loadNotes()
    return this.notesByFile.get(relativePath)?.body ?? null
  }

  async writeFile(relativePath: string, content: string): Promise<void> {
    await this.loadNotes()
    const folderId = await this.ensureNotebook()
    const title = relativePath.replace(/\.md$/i, '')
    const existing = this.notesByFile.get(relativePath)
    if (existing) {
      const updated = await this.requestJson<JoplinNote>(`/notes/${encodeURIComponent(existing.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ title, body: content }),
      })
      this.notesByFile.set(relativePath, { id: updated.id || existing.id, title, body: content })
    } else {
      const created = await this.requestJson<JoplinNote>('/notes', {
        method: 'POST',
        body: JSON.stringify({ parent_id: folderId, title, body: content }),
      })
      this.notesByFile.set(relativePath, { id: created.id, title, body: content })
    }
  }
}
