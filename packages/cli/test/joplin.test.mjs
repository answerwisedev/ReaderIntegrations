import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { emptySyncState, runTwoWaySync } from '../../sync-core/dist/index.js'
import { JoplinVaultAdapter } from '../dist/joplin.js'

test('JoplinVaultAdapter performs full two-way sync via Joplin Data API and preserves conflicts & freeform notes', async () => {
  const folders = []
  const notes = new Map()
  let seq = 1

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.searchParams.get('token') !== 'joplin-secret') {
      res.writeHead(403).end('Forbidden')
      return
    }
    const chunks = []
    req.on('data', c => chunks.push(c))
    req.on('end', () => {
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      res.setHeader('Content-Type', 'application/json')

      if (req.method === 'GET' && url.pathname === '/folders') {
        res.end(JSON.stringify({ items: folders, has_more: false }))
      } else if (req.method === 'POST' && url.pathname === '/folders') {
        const folder = { id: `folder-${seq++}`, title: body.title }
        folders.push(folder)
        res.end(JSON.stringify(folder))
      } else if (req.method === 'GET' && url.pathname.endsWith('/notes')) {
        const folderId = url.pathname.split('/')[2]
        const items = [...notes.values()].filter(n => n.parent_id === folderId)
        res.end(JSON.stringify({ items, has_more: false }))
      } else if (req.method === 'POST' && url.pathname === '/notes') {
        const note = { id: `note-${seq++}`, parent_id: body.parent_id, title: body.title, body: body.body }
        notes.set(note.id, note)
        res.end(JSON.stringify(note))
      } else if (req.method === 'PUT' && url.pathname.startsWith('/notes/')) {
        const id = url.pathname.split('/')[2]
        const existing = notes.get(id)
        const updated = { ...existing, title: body.title ?? existing.title, body: body.body ?? existing.body }
        notes.set(id, updated)
        res.end(JSON.stringify(updated))
      } else {
        res.writeHead(404).end('{}')
      }
    })
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const baseUrl = `http://127.0.0.1:${port}`

  try {
    let serverCursor = 2
    let serverBook = {
      bookId: 'book-jp-1',
      version: 1,
      title: 'Thinking in Systems',
      authors: ['Donella Meadows'],
      format: 'EPUB',
      tags: ['systems'],
      shelfState: 'reading',
      favorite: false,
      stars: 4,
      deleted: false,
      updatedAt: 1000,
    }
    let serverAnn = {
      id: 'ann-jp-1',
      version: 2,
      bookId: 'book-jp-1',
      spineIndex: 0,
      spineHref: 'ch1.xhtml',
      style: 'Background',
      color: -256,
      selectedText: 'A system is an interconnected set of elements coherently organized.',
      note: 'Initial highlight in LeafRead',
      sharedBy: null,
      deleted: false,
      createdAt: 1000,
      updatedAt: 1000,
    }

    const transport = {
      async pull(cursor) {
        if (cursor === 0 || cursor < serverCursor) {
          return { cursor: serverCursor, hasMore: false, books: [serverBook], annotations: [serverAnn] }
        }
        return { cursor: serverCursor, hasMore: false, books: [], annotations: [] }
      },
      async push(payload) {
        const results = []
        for (const u of payload.annotationUpdates) {
          if (u.baseVersion !== serverAnn.version) {
            const merged = `${serverAnn.note}\n\n---\n[Sync Conflict · ${payload.source}]\n${u.note}`
            serverAnn = { ...serverAnn, version: ++serverCursor, note: merged }
            results.push({ entityType: 'annotation', entityId: u.annotationId, status: 'conflict_merged', version: serverAnn.version, resolvedNote: merged })
          } else {
            serverAnn = { ...serverAnn, version: ++serverCursor, note: u.note ?? serverAnn.note }
            results.push({ entityType: 'annotation', entityId: u.annotationId, status: 'applied', version: serverAnn.version, resolvedNote: serverAnn.note })
          }
        }
        for (const u of payload.bookUpdates) {
          serverBook = { ...serverBook, version: ++serverCursor, stars: u.stars ?? serverBook.stars }
          results.push({ entityType: 'book', entityId: u.bookId, status: 'applied', version: serverBook.version })
        }
        return { cursor: serverCursor, appliedCount: results.length, conflictCount: results.filter(r => r.status === 'conflict_merged').length, rejectedCount: 0, results }
      },
    }

    // 1. Initial sync creates "LeafRead" notebook & note in Joplin
    let vault = new JoplinVaultAdapter({ baseUrl, token: 'joplin-secret', notebookTitle: 'LeafRead' })
    let res = await runTwoWaySync({ vault, transport, state: emptySyncState(), dialect: 'siyuan', sourceName: 'Joplin' })
    assert.equal(folders.length, 1)
    assert.equal(folders[0].title, 'LeafRead')
    assert.equal(notes.size, 1)
    const noteObj = [...notes.values()][0]
    assert.ok(noteObj.body.includes('Initial highlight in LeafRead'))

    // 2. User edits note inside Joplin (adds freeform summary + edits highlight note + sets rating: 5)
    noteObj.body = noteObj.body
      .replace('## My Reflections', '## My Reflections\n\nMy personal Joplin synthesis!')
      .replace('Initial highlight in LeafRead', 'Refined inside Joplin Desktop')
      .replace('rating: 4', 'rating: 5')

    vault = new JoplinVaultAdapter({ baseUrl, token: 'joplin-secret', notebookTitle: 'LeafRead' })
    res = await runTwoWaySync({ vault, transport, state: res.state, dialect: 'siyuan', sourceName: 'Joplin' })
    assert.equal(res.report.pushedAnnotations, 1)
    assert.equal(res.report.pushedBooks, 1)
    assert.equal(serverAnn.note, 'Refined inside Joplin Desktop')
    assert.equal(serverBook.stars, 5)
    assert.ok(notes.get(noteObj.id).body.includes('My personal Joplin synthesis!'))

    // 3. Simultaneous edit in LeafRead + Joplin preserves BOTH versions
    serverAnn = { ...serverAnn, version: ++serverCursor, note: 'Edited on iPhone' }
    notes.get(noteObj.id).body = notes.get(noteObj.id).body.replace('Refined inside Joplin Desktop', 'Edited offline in Joplin')
    vault = new JoplinVaultAdapter({ baseUrl, token: 'joplin-secret', notebookTitle: 'LeafRead' })
    res = await runTwoWaySync({ vault, transport, state: res.state, dialect: 'siyuan', sourceName: 'Joplin' })
    assert.equal(res.report.conflictsMerged, 1)
    const finalBody = notes.get(noteObj.id).body
    assert.ok(finalBody.includes('Edited on iPhone'))
    assert.ok(finalBody.includes('Edited offline in Joplin'))
    assert.ok(finalBody.includes('[Sync Conflict · Joplin]'))
  } finally {
    server.close()
  }
})
