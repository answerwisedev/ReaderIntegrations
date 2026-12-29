import assert from 'node:assert/strict'
import test from 'node:test'
import { emptySyncState, parseLocalBookMarkdown, renderBookMarkdown, runTwoWaySync } from '../dist/index.js'

class MemoryVault {
  constructor() {
    this.files = new Map()
  }
  async readFile(path) {
    return this.files.has(path) ? this.files.get(path) : null
  }
  async writeFile(path, content) {
    this.files.set(path, content)
  }
  async listMarkdownFiles() {
    return [...this.files.keys()].filter(k => k.endsWith('.md'))
  }
}

function makeBook(overrides = {}) {
  return {
    bookId: 'book-1',
    version: 1,
    title: 'The Pragmatic Programmer',
    authors: ['David Thomas', 'Andrew Hunt'],
    format: 'EPUB',
    tags: ['engineering'],
    shelfState: 'reading',
    favorite: false,
    stars: 4,
    deleted: false,
    updatedAt: 1000,
    ...overrides,
  }
}

function makeAnnotation(overrides = {}) {
  return {
    id: 'ann-1',
    version: 2,
    bookId: 'book-1',
    spineIndex: 1,
    spineHref: 'chap2.xhtml',
    style: 'Background',
    color: -256,
    selectedText: 'DRY: Every piece of knowledge must have a single representation.',
    note: 'Original note from iPhone',
    sharedBy: null,
    deleted: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  }
}

test('obsidian, logseq, and siyuan dialects preserve custom frontmatter and freeform reflections across syncs', async () => {
  for (const dialect of ['obsidian', 'logseq', 'siyuan']) {
    const book = makeBook()
    const ann = makeAnnotation()
    const first = renderBookMarkdown(book, [ann], dialect, null)

    // User adds custom frontmatter/properties + freeform reflections with [[wikilinks]]
    const edited = dialect === 'logseq'
      ? `custom-prop:: keep-me\n${first.replace('(Write your own reflections here — untouched by LeafRead Sync)', 'Linked to [[Clean Code]]')}`
      : first
          .replace('tags: ["engineering"]', 'tags: ["engineering"]\ncustom_field: "keep-me"')
          .replace('## My Reflections', '## My Reflections\n\nMy custom summary linking [[Clean Code]].')

    const second = renderBookMarkdown(
      makeBook({ version: 3, stars: 5 }),
      [makeAnnotation({ version: 4, note: 'Updated on iPad' })],
      dialect,
      edited,
    )

    assert.ok(second.includes('[[Clean Code]]'), `${dialect} must preserve user reflections`)
    assert.ok(second.includes(dialect === 'logseq' ? 'custom-prop:: keep-me' : 'custom_field: "keep-me"'), `${dialect} must preserve custom metadata`)
    assert.ok(second.includes('Updated on iPad'), `${dialect} must update synced note`)
    const parsed = parseLocalBookMarkdown(second)
    assert.equal(parsed.bookId, 'book-1')
    assert.equal(parsed.meta.stars, 5)
    assert.equal(parsed.notes['ann-1'].note, 'Updated on iPad')
  }
})

test('runTwoWaySync pushes local note & metadata edits, preserves dual-version conflicts, and never deletes on local removal', async () => {
  const vault = new MemoryVault()
  let serverBook = makeBook()
  let serverAnn = makeAnnotation()
  let serverCursor = 2
  const pushedPayloads = []

  const transport = {
    async pull(cursor) {
      if (cursor === 0) {
        return { cursor: serverCursor, hasMore: false, books: [serverBook], annotations: [serverAnn] }
      }
      if (cursor < serverCursor) {
        return { cursor: serverCursor, hasMore: false, books: [serverBook], annotations: [serverAnn] }
      }
      return { cursor: serverCursor, hasMore: false, books: [], annotations: [] }
    },
    async push(payload) {
      pushedPayloads.push(payload)
      const results = []
      for (const upd of payload.annotationUpdates) {
        if (upd.baseVersion !== serverAnn.version) {
          const merged = `${serverAnn.note}\n\n---\n[Sync Conflict · ${payload.source}]\n${upd.note}`
          serverAnn = { ...serverAnn, version: ++serverCursor, note: merged }
          results.push({ entityType: 'annotation', entityId: upd.annotationId, status: 'conflict_merged', version: serverAnn.version, resolvedNote: merged })
        } else {
          serverAnn = { ...serverAnn, version: ++serverCursor, note: upd.note ?? serverAnn.note }
          results.push({ entityType: 'annotation', entityId: upd.annotationId, status: 'applied', version: serverAnn.version, resolvedNote: serverAnn.note })
        }
      }
      for (const upd of payload.bookUpdates) {
        serverBook = { ...serverBook, version: ++serverCursor, stars: upd.stars ?? serverBook.stars, shelfState: upd.shelfState ?? serverBook.shelfState, favorite: upd.favorite ?? serverBook.favorite, tags: upd.tags ?? serverBook.tags }
        results.push({ entityType: 'book', entityId: upd.bookId, status: 'applied', version: serverBook.version })
      }
      return {
        cursor: serverCursor,
        appliedCount: results.length,
        conflictCount: results.filter(r => r.status === 'conflict_merged').length,
        rejectedCount: 0,
        results,
      }
    },
  }

  // 1. Initial pull writes Markdown file
  let res = await runTwoWaySync({ vault, transport, state: emptySyncState(), dialect: 'obsidian', sourceName: 'Obsidian' })
  assert.equal(res.report.writtenFiles, 1)
  const filePath = res.state.bookFiles['book-1']
  let md = await vault.readFile(filePath)
  assert.ok(md.includes('Original note from iPhone'))

  // 2. User edits note and rating locally in Obsidian
  md = md
    .replace('Original note from iPhone', 'Expanded in Obsidian with [[Architecture]]')
    .replace('rating: 4', 'rating: 5')
  await vault.writeFile(filePath, md)

  res = await runTwoWaySync({ vault, transport, state: res.state, dialect: 'obsidian', sourceName: 'Obsidian' })
  assert.equal(res.report.pushedAnnotations, 1)
  assert.equal(res.report.pushedBooks, 1)
  assert.equal(serverAnn.note, 'Expanded in Obsidian with [[Architecture]]')
  assert.equal(serverBook.stars, 5)

  // 3. Simulate concurrent edit: LeafRead changed note on phone AND Obsidian changed note offline
  serverAnn = { ...serverAnn, version: ++serverCursor, note: 'Phone edit on subway' }
  md = (await vault.readFile(filePath)).replace('Expanded in Obsidian with [[Architecture]]', 'Offline laptop edit')
  await vault.writeFile(filePath, md)

  res = await runTwoWaySync({ vault, transport, state: res.state, dialect: 'obsidian', sourceName: 'Obsidian' })
  assert.equal(res.report.conflictsMerged, 1)
  const mergedFile = await vault.readFile(filePath)
  assert.ok(mergedFile.includes('Phone edit on subway'))
  assert.ok(mergedFile.includes('Offline laptop edit'))
  assert.ok(mergedFile.includes('[Sync Conflict · Obsidian]'))

  // 4. Local deletion of file NEVER sends any delete to server
  vault.files.clear()
  const beforePushes = pushedPayloads.length
  res = await runTwoWaySync({ vault, transport, state: res.state, dialect: 'obsidian', sourceName: 'Obsidian' })
  assert.equal(pushedPayloads.length, beforePushes)
  assert.equal(serverAnn.deleted, false)
  assert.equal(serverBook.deleted, false)
})
