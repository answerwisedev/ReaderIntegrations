import {
  App,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  TFolder,
  normalizePath,
  requestUrl,
} from 'obsidian'
import {
  emptySyncState,
  runTwoWaySync,
  type NoteSyncPullResponse,
  type NoteSyncPushResponse,
  type SyncState,
  type SyncTransport,
  type VaultAdapter,
} from '../../sync-core/src/index'

interface LeafReadSettings {
  serverUrl: string
  token: string
  targetFolder: string
  autoSyncMinutes: number
  syncOnStartup: boolean
  state: SyncState
}

const DEFAULT_SETTINGS: LeafReadSettings = {
  serverUrl: 'https://api.leafread.app',
  token: '',
  targetFolder: 'LeafRead',
  autoSyncMinutes: 15,
  syncOnStartup: true,
  state: emptySyncState(),
}

/** Uses Obsidian's native `requestUrl` so sync works cleanly on Desktop, iOS, and Android without CORS issues. */
class ObsidianSyncTransport implements SyncTransport {
  constructor(private readonly serverUrl: string, private readonly token: string) {}

  private base(): string {
    return this.serverUrl.replace(/\/+$/, '')
  }

  async pull(cursor: number, limit = 100): Promise<NoteSyncPullResponse> {
    const res = await requestUrl({
      url: `${this.base()}/api/v1/notes-sync/pull?cursor=${cursor}&limit=${limit}`,
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/json',
      },
      throw: false,
    })
    const body = res.json as { code: number; msg?: string; data: NoteSyncPullResponse }
    if (res.status >= 400 || body.code !== 0) {
      throw new Error(body?.msg || `Pull failed (HTTP ${res.status})`)
    }
    return body.data
  }

  async push(payload: {
    source: string
    annotationUpdates: Array<{ annotationId: string; baseVersion: number; note?: string; style?: string; color?: number }>
    bookUpdates: Array<{ bookId: string; baseVersion: number; shelfState?: string; tags?: string[]; stars?: number; favorite?: boolean }>
  }): Promise<NoteSyncPushResponse> {
    const res = await requestUrl({
      url: `${this.base()}/api/v1/notes-sync/push`,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      throw: false,
    })
    const body = res.json as { code: number; msg?: string; data: NoteSyncPushResponse }
    if (res.status >= 400 || body.code !== 0) {
      throw new Error(body?.msg || `Push failed (HTTP ${res.status})`)
    }
    return body.data
  }
}

class ObsidianVaultAdapter implements VaultAdapter {
  constructor(private readonly app: App, private readonly folder: string) {}

  private fullPath(relativePath: string): string {
    const cleanFolder = normalizePath(this.folder.trim() || 'LeafRead')
    return normalizePath(`${cleanFolder}/${relativePath}`)
  }

  private async ensureFolder(folderPath: string): Promise<void> {
    const clean = normalizePath(folderPath)
    if (!clean) return
    const existing = this.app.vault.getAbstractFileByPath(clean)
    if (existing instanceof TFolder) return
    await this.app.vault.createFolder(clean)
  }

  async readFile(relativePath: string): Promise<string | null> {
    const file = this.app.vault.getAbstractFileByPath(this.fullPath(relativePath))
    if (!(file instanceof TFile)) return null
    return await this.app.vault.read(file)
  }

  async writeFile(relativePath: string, content: string): Promise<void> {
    const target = this.fullPath(relativePath)
    const dir = target.includes('/') ? target.slice(0, target.lastIndexOf('/')) : ''
    if (dir) await this.ensureFolder(dir)
    const existing = this.app.vault.getAbstractFileByPath(target)
    if (existing instanceof TFile) {
      await this.app.vault.modify(existing, content)
    } else {
      await this.app.vault.create(target, content)
    }
  }

  async listMarkdownFiles(): Promise<string[]> {
    const cleanFolder = normalizePath(this.folder.trim() || 'LeafRead')
    const prefix = `${cleanFolder}/`
    return this.app.vault
      .getMarkdownFiles()
      .filter(f => f.path.startsWith(prefix))
      .map(f => f.path.slice(prefix.length))
  }
}

export default class LeafReadSyncPlugin extends Plugin {
  settings: LeafReadSettings = DEFAULT_SETTINGS
  private syncing = false
  private intervalId: number | null = null

  async onload(): Promise<void> {
    await this.loadSettings()

    this.addRibbonIcon('book-open', 'Sync LeafRead Notes', () => {
      void this.triggerSync(true)
    })

    this.addCommand({
      id: 'leafread-sync-now',
      name: 'Sync LeafRead notes now (two-way)',
      callback: () => {
        void this.triggerSync(true)
      },
    })

    this.addSettingTab(new LeafReadSettingTab(this.app, this))
    this.resetAutoSyncTimer()

    if (this.settings.syncOnStartup && this.settings.token.trim()) {
      window.setTimeout(() => { void this.triggerSync(false) }, 4000)
    }
  }

  onunload(): void {
    if (this.intervalId !== null) window.clearInterval(this.intervalId)
  }

  async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<LeafReadSettings> | null
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...saved,
      state: { ...emptySyncState(), ...(saved?.state ?? {}) },
    }
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings)
    this.resetAutoSyncTimer()
  }

  resetAutoSyncTimer(): void {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId)
      this.intervalId = null
    }
    const mins = Number(this.settings.autoSyncMinutes)
    if (mins > 0) {
      this.intervalId = window.setInterval(() => {
        if (this.settings.token.trim()) void this.triggerSync(false)
      }, mins * 60_000)
      this.registerInterval(this.intervalId)
    }
  }

  async triggerSync(verbose: boolean): Promise<void> {
    if (this.syncing) {
      if (verbose) new Notice('LeafRead Sync is already running…')
      return
    }
    if (!this.settings.token.trim()) {
      if (verbose) new Notice('Please configure your LeafRead Sync Token in plugin settings.')
      return
    }
    this.syncing = true
    if (verbose) new Notice('LeafRead: Starting two-way sync…')
    try {
      const vault = new ObsidianVaultAdapter(this.app, this.settings.targetFolder)
      const transport = new ObsidianSyncTransport(this.settings.serverUrl, this.settings.token.trim())
      const { state, report } = await runTwoWaySync({
        vault,
        transport,
        state: this.settings.state,
        dialect: 'obsidian',
        sourceName: 'Obsidian',
      })
      this.settings.state = state
      await this.saveData(this.settings)
      if (verbose || report.conflictsMerged > 0) {
        const msg = `LeafRead Sync OK: pushed ${report.pushedAnnotations} notes / ${report.pushedBooks} books, pulled ${report.pulledAnnotations} notes, updated ${report.writtenFiles} files${report.conflictsMerged ? ` (${report.conflictsMerged} conflicts preserved)` : ''}.`
        new Notice(msg, 6000)
      }
    } catch (error) {
      new Notice(`LeafRead Sync failed: ${(error as Error).message}`, 8000)
    } finally {
      this.syncing = false
    }
  }
}

class LeafReadSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: LeafReadSyncPlugin) {
    super(app, plugin)
  }

  display(): void {
    const { containerEl } = this
    containerEl.empty()
    containerEl.createEl('h2', { text: 'LeafRead / Answer Reader Two-Way Sync' })

    new Setting(containerEl)
      .setName('Server Preset')
      .setDesc('Choose LeafRead Global (api.leafread.app) or Answer Reader China (readerapi.answer.ac.cn).')
      .addDropdown(drop =>
        drop
          .addOption('https://api.leafread.app', 'LeafRead Global (api.leafread.app)')
          .addOption('https://readerapi.answer.ac.cn', '答案阅读国内 (readerapi.answer.ac.cn)')
          .setValue(this.plugin.settings.serverUrl)
          .onChange(async val => {
            this.plugin.settings.serverUrl = val
            await this.plugin.saveSettings()
          }),
      )

    new Setting(containerEl)
      .setName('Sync Token')
      .setDesc('Generate a token at leafread.app/library/integrations (starts with lr_mcp_).')
      .addText(text =>
        text
          .setPlaceholder('lr_mcp_...')
          .setValue(this.plugin.settings.token)
          .onChange(async val => {
            this.plugin.settings.token = val.trim()
            await this.plugin.saveSettings()
          }),
      )

    new Setting(containerEl)
      .setName('Target Vault Folder')
      .setDesc('Folder where synced book Markdown files live. Freeform reflections above the divider are never overwritten.')
      .addText(text =>
        text
          .setPlaceholder('LeafRead')
          .setValue(this.plugin.settings.targetFolder)
          .onChange(async val => {
            this.plugin.settings.targetFolder = val.trim() || 'LeafRead'
            await this.plugin.saveSettings()
          }),
      )

    new Setting(containerEl)
      .setName('Auto-Sync Interval (minutes)')
      .setDesc('Set 0 to disable background auto-sync.')
      .addText(text =>
        text
          .setValue(String(this.plugin.settings.autoSyncMinutes))
          .onChange(async val => {
            const parsed = Number(val)
            this.plugin.settings.autoSyncMinutes = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 15
            await this.plugin.saveSettings()
          }),
      )

    new Setting(containerEl)
      .setName('Sync on Startup')
      .addToggle(toggle =>
        toggle.setValue(this.plugin.settings.syncOnStartup).onChange(async val => {
          this.plugin.settings.syncOnStartup = val
          await this.plugin.saveSettings()
        }),
      )

    new Setting(containerEl)
      .setName('Manual Sync')
      .setDesc(`Cursor: ${this.plugin.settings.state.cursor} · Last synced: ${this.plugin.settings.state.lastSyncAt ? new Date(this.plugin.settings.state.lastSyncAt).toLocaleString() : 'Never'}`)
      .addButton(btn =>
        btn
          .setButtonText('Sync Now')
          .setCta()
          .onClick(() => { void this.plugin.triggerSync(true) }),
      )
  }
}
