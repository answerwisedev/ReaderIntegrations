#!/usr/bin/env node
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  emptySyncState,
  HttpNoteSyncTransport,
  runTwoWaySync,
  type MarkdownDialect,
  type SyncState,
  type VaultAdapter,
} from '../../sync-core/src/index.js'
import { JoplinVaultAdapter } from './joplin.js'

type CliDialect = MarkdownDialect | 'joplin'

interface CliConfig {
  server: string
  token: string
  dir: string
  dialect: CliDialect
  siyuanUrl?: string
  siyuanToken?: string
  siyuanNotebookId?: string
  joplinUrl?: string
  joplinToken?: string
  joplinNotebook?: string
}

const CONFIG_FILE = '.leafread-sync.json'
const STATE_FILE = '.leafread-state.json'

class FsVaultAdapter implements VaultAdapter {
  constructor(private readonly rootDir: string) {}

  async readFile(relativePath: string): Promise<string | null> {
    try {
      return await readFile(path.join(this.rootDir, relativePath), 'utf8')
    } catch {
      return null
    }
  }

  async writeFile(relativePath: string, content: string): Promise<void> {
    const full = path.join(this.rootDir, relativePath)
    await mkdir(path.dirname(full), { recursive: true })
    await writeFile(full, content, 'utf8')
  }

  async listMarkdownFiles(): Promise<string[]> {
    await mkdir(this.rootDir, { recursive: true })
    const entries = await readdir(this.rootDir, { withFileTypes: true })
    return entries.filter(e => e.isFile() && e.name.endsWith('.md')).map(e => e.name)
  }
}

async function mirrorToSiYuanKernel(cfg: CliConfig, vault: FsVaultAdapter, files: string[]): Promise<number> {
  if (!cfg.siyuanUrl || !cfg.siyuanToken) return 0
  const base = cfg.siyuanUrl.replace(/\/+$/, '')
  let notebookId = cfg.siyuanNotebookId
  if (!notebookId) {
    const nbRes = await fetch(`${base}/api/notebook/lsNotebooks`, {
      method: 'POST',
      headers: { Authorization: `Token ${cfg.siyuanToken}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
    const nbJson = (await nbRes.json()) as { data?: { notebooks?: Array<{ id: string; closed?: boolean }> } }
    notebookId = nbJson.data?.notebooks?.find(n => !n.closed)?.id
  }
  if (!notebookId) return 0
  let pushed = 0
  for (const file of files) {
    const md = await vault.readFile(file)
    if (!md) continue
    const docPath = `/LeafRead/${file.replace(/\.md$/i, '')}`
    const res = await fetch(`${base}/api/filetree/createDocWithMd`, {
      method: 'POST',
      headers: { Authorization: `Token ${cfg.siyuanToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ notebook: notebookId, path: docPath, markdown: md }),
    })
    if (res.ok) pushed++
  }
  return pushed
}

function parseFlags(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const next = argv[i + 1]
      if (next && !next.startsWith('--')) {
        out[key] = next
        i++
      } else {
        out[key] = 'true'
      }
    }
  }
  return out
}

async function loadConfig(dir: string): Promise<CliConfig> {
  const raw = await readFile(path.join(dir, CONFIG_FILE), 'utf8')
  return JSON.parse(raw) as CliConfig
}

async function loadState(dir: string): Promise<SyncState> {
  try {
    const raw = await readFile(path.join(dir, STATE_FILE), 'utf8')
    return { ...emptySyncState(), ...(JSON.parse(raw) as Partial<SyncState>) }
  } catch {
    return emptySyncState()
  }
}

async function runOnce(dir: string, flags: Record<string, string>): Promise<void> {
  const cfg = await loadConfig(dir)
  if (flags['siyuan-url']) cfg.siyuanUrl = flags['siyuan-url']
  if (flags['siyuan-token']) cfg.siyuanToken = flags['siyuan-token']
  if (flags['siyuan-notebook']) cfg.siyuanNotebookId = flags['siyuan-notebook']
  if (flags['joplin-url']) cfg.joplinUrl = flags['joplin-url']
  if (flags['joplin-token']) cfg.joplinToken = flags['joplin-token']
  if (flags['joplin-notebook']) cfg.joplinNotebook = flags['joplin-notebook']

  const state = await loadState(dir)
  const isJoplin = cfg.dialect === 'joplin'
  let vault: VaultAdapter
  if (isJoplin) {
    if (!cfg.joplinToken) {
      throw new Error('Joplin dialect requires --joplin-token <TOKEN> (from Joplin Settings -> Web Clipper)')
    }
    vault = new JoplinVaultAdapter({
      baseUrl: cfg.joplinUrl || 'http://127.0.0.1:41184',
      token: cfg.joplinToken,
      notebookTitle: cfg.joplinNotebook || 'LeafRead',
    })
  } else {
    vault = new FsVaultAdapter(cfg.dir)
  }

  const transport = new HttpNoteSyncTransport(cfg.server, cfg.token)
  const sourceName = isJoplin ? 'Joplin' : cfg.dialect === 'logseq' ? 'Logseq' : cfg.dialect === 'siyuan' ? 'SiYuan' : 'Obsidian'
  const markdownDialect: MarkdownDialect = isJoplin ? 'siyuan' : cfg.dialect

  const { state: nextState, report } = await runTwoWaySync({
    vault,
    transport,
    state,
    dialect: markdownDialect,
    sourceName,
  })
  await writeFile(path.join(dir, STATE_FILE), JSON.stringify(nextState, null, 2), 'utf8')
  let siyuanCount = 0
  if (!isJoplin && cfg.siyuanUrl && cfg.siyuanToken && report.writtenFiles > 0) {
    siyuanCount = await mirrorToSiYuanKernel(cfg, vault as FsVaultAdapter, Object.values(nextState.bookFiles))
  }
  console.log(
    `[LeafRead Sync] OK | target: ${sourceName} | pushed: ${report.pushedAnnotations} notes, ${report.pushedBooks} books | pulled: ${report.pulledAnnotations} notes, ${report.pulledBooks} books | updated: ${report.writtenFiles} | conflicts preserved: ${report.conflictsMerged}${siyuanCount ? ` | SiYuan mirrored: ${siyuanCount}` : ''} | cursor: ${report.cursor}`,
  )
}

async function main(): Promise<void> {
  const [, , cmd, ...rest] = process.argv
  const flags = parseFlags(rest)
  const dir = path.resolve(flags.dir || process.cwd())

  if (cmd === 'init') {
    const server = flags.server || 'https://api.leafread.app'
    const token = flags.token
    const dialect = (flags.dialect || 'siyuan') as CliDialect
    if (!token) {
      console.error('Error: --token <lr_mcp_...> is required')
      process.exit(1)
    }
    if (!['obsidian', 'logseq', 'siyuan', 'joplin'].includes(dialect)) {
      console.error('Error: --dialect must be obsidian, logseq, siyuan, or joplin')
      process.exit(1)
    }
    await mkdir(dir, { recursive: true })
    const cfg: CliConfig = {
      server,
      token,
      dir,
      dialect,
      siyuanUrl: flags['siyuan-url'],
      siyuanToken: flags['siyuan-token'],
      siyuanNotebookId: flags['siyuan-notebook'],
      joplinUrl: flags['joplin-url'] || (dialect === 'joplin' ? 'http://127.0.0.1:41184' : undefined),
      joplinToken: flags['joplin-token'],
      joplinNotebook: flags['joplin-notebook'] || (dialect === 'joplin' ? 'LeafRead' : undefined),
    }
    await writeFile(path.join(dir, CONFIG_FILE), JSON.stringify(cfg, null, 2), 'utf8')
    console.log(`[LeafRead Sync] Initialized ${dialect} sync at ${dir} -> ${server}`)
    return
  }

  if (cmd === 'sync') {
    await runOnce(dir, flags)
    return
  }

  if (cmd === 'watch') {
    const intervalSec = Math.max(30, Number(flags.interval || 300))
    console.log(`[LeafRead Sync] Watching ${dir} every ${intervalSec}s…`)
    await runOnce(dir, flags)
    setInterval(() => {
      runOnce(dir, flags).catch(err => console.error('[LeafRead Sync] Error:', (err as Error).message))
    }, intervalSec * 1000)
    return
  }

  if (cmd === 'status') {
    const cfg = await loadConfig(dir)
    const state = await loadState(dir)
    console.log(JSON.stringify({
      server: cfg.server,
      dir: cfg.dir,
      dialect: cfg.dialect,
      cursor: state.cursor,
      booksTracked: Object.keys(state.books).length,
      annotationsTracked: Object.keys(state.annotations).length,
      lastSyncAt: state.lastSyncAt ? new Date(state.lastSyncAt).toISOString() : null,
    }, null, 2))
    return
  }

  console.log(`Usage:
  leafread-notes-sync init --token <lr_mcp_...> [--server https://api.leafread.app] [--dir ./LeafRead] [--dialect obsidian|logseq|siyuan|joplin] [--joplin-token <TOKEN>]
  leafread-notes-sync sync [--dir ./LeafRead] [--siyuan-url http://127.0.0.1:6806 --siyuan-token <token>] [--joplin-url http://127.0.0.1:41184 --joplin-token <token>]
  leafread-notes-sync watch [--dir ./LeafRead] [--interval 300]
  leafread-notes-sync status [--dir ./LeafRead]`)
}

main().catch(err => {
  console.error('[LeafRead Sync] Fatal:', (err as Error).message)
  process.exit(1)
})
