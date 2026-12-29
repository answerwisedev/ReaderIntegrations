var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// packages/obsidian-leafread/src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => LeafReadSyncPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian = require("obsidian");

// packages/sync-core/src/markdown.ts
var VALID_STATES = /* @__PURE__ */ new Set(["unread", "want", "reading", "finished"]);
function normalizeText(text) {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}
function stableHash(input) {
  let h1 = 2166136261;
  let h2 = 16777619;
  const norm = normalizeText(input);
  for (let i = 0; i < norm.length; i++) {
    const ch = norm.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 ^= ch + (i & 255);
    h2 = Math.imul(h2, 2246822507);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
function hashBookMeta(book) {
  return stableHash(`${book.shelfState}|${book.stars}|${book.favorite}|${[...book.tags].sort().join(",")}`);
}
function sanitizeFileName(title, bookId) {
  const cleaned = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return `${cleaned || bookId}.md`;
}
function marker(dialect, body) {
  return dialect === "obsidian" ? `%% ${body} %%` : `<!-- ${body} -->`;
}
var HIGHLIGHTS_START_RE = /^(?:%%|<!--)\s*leafread:highlights-start\s*(?:%%|-->)\s*$/m;
var ANN_START_RE = /(?:%%|<!--)\s*leafread:ann:([A-Za-z0-9_-]+):v(\d+)\s*(?:%%|-->)/g;
var ANN_END_RE = (id) => new RegExp(`(?:%%|<!--)\\s*/leafread:ann:${id}\\s*(?:%%|-->)`);
var NOTE_START_RE = /(?:%%|<!--)\s*leafread:note-start\s*(?:%%|-->)/;
var NOTE_END_RE = /(?:%%|<!--)\s*leafread:note-end\s*(?:%%|-->)/;
function parseLocalBookMarkdown(content) {
  const normalized = content.replace(/\r\n/g, "\n");
  let bookId = null;
  const meta = {};
  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---\n/);
  if (fmMatch) {
    const fm = fmMatch[1];
    const getScalar = (key) => {
      const m = fm.match(new RegExp(`^${key}:\\s*(.+)$`, "m"));
      return m ? m[1].trim().replace(/^["']|["']$/g, "") : void 0;
    };
    bookId = getScalar("leafread_book_id") ?? null;
    const st = getScalar("status")?.toLowerCase();
    if (st && VALID_STATES.has(st)) meta.shelfState = st;
    const ratingRaw = getScalar("rating");
    if (ratingRaw !== void 0 && /^\d+$/.test(ratingRaw)) {
      meta.stars = Math.max(0, Math.min(5, Number(ratingRaw)));
    }
    const favRaw = getScalar("favorite")?.toLowerCase();
    if (favRaw === "true" || favRaw === "false") meta.favorite = favRaw === "true";
    const inlineTags = fm.match(/^tags:\s*\[([^\]]*)\]\s*$/m);
    if (inlineTags) {
      meta.tags = inlineTags[1].split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    } else {
      const listTags = fm.match(/^tags:\s*\n((?:\s*-\s+.+\n?)+)/m);
      if (listTags) {
        meta.tags = listTags[1].split("\n").map((line) => line.replace(/^\s*-\s+/, "").trim().replace(/^["']|["']$/g, "")).filter(Boolean);
      }
    }
  } else {
    const getProp = (key) => {
      const m = normalized.match(new RegExp(`^${key}::\\s*(.+)$`, "m"));
      return m ? m[1].trim() : void 0;
    };
    bookId = getProp("leafread-book-id") ?? null;
    const st = getProp("status")?.toLowerCase();
    if (st && VALID_STATES.has(st)) meta.shelfState = st;
    const ratingRaw = getProp("rating");
    if (ratingRaw !== void 0 && /^\d+$/.test(ratingRaw)) {
      meta.stars = Math.max(0, Math.min(5, Number(ratingRaw)));
    }
    const favRaw = getProp("favorite")?.toLowerCase();
    if (favRaw === "true" || favRaw === "false") meta.favorite = favRaw === "true";
    const tagsRaw = getProp("tags");
    if (tagsRaw !== void 0) {
      meta.tags = tagsRaw.split(",").map((s) => s.trim().replace(/^#/, "").replace(/^\[\[|\]\]$/g, "")).filter(Boolean);
    }
  }
  const notes = {};
  ANN_START_RE.lastIndex = 0;
  let match;
  while ((match = ANN_START_RE.exec(normalized)) !== null) {
    const id = match[1];
    const version = Number(match[2]);
    const afterStart = normalized.slice(match.index + match[0].length);
    const endMatch = ANN_END_RE(id).exec(afterStart);
    if (!endMatch) continue;
    const blockBody = afterStart.slice(0, endMatch.index);
    const ns = NOTE_START_RE.exec(blockBody);
    const ne = NOTE_END_RE.exec(blockBody);
    if (ns && ne && ne.index >= ns.index + ns[0].length) {
      let rawNote = blockBody.slice(ns.index + ns[0].length, ne.index);
      rawNote = rawNote.split("\n").map((line) => line.replace(/^\s*-\s+\*\*Note\*\*:\s*/, "").replace(/^\s{2,}/, "")).join("\n");
      notes[id] = { version, note: normalizeText(rawNote) };
    }
  }
  return { bookId, meta, notes };
}
function renderBookMarkdown(book, annotations, dialect, existingContent) {
  const freeform = extractFreeformSection(existingContent, book, dialect);
  const sorted = [...annotations].filter((a) => !a.deleted).sort((a, b) => a.spineIndex - b.spineIndex || a.createdAt - b.createdAt);
  const header = dialect === "logseq" ? renderLogseqHeader(book, existingContent) : renderYamlFrontmatter(book, existingContent);
  const highlightsBody = sorted.length === 0 ? "_No highlights synced yet._" : sorted.map((ann) => renderAnnotationBlock(ann, dialect)).join("\n\n");
  return [
    header,
    freeform.trimEnd(),
    "",
    marker(dialect, "leafread:highlights-start"),
    dialect === "logseq" ? "- ## Synced Highlights & Notes" : "## Synced Highlights & Notes",
    "",
    highlightsBody,
    ""
  ].join("\n");
}
function renderYamlFrontmatter(book, existing) {
  const preservedLines = [];
  const managedKeys = /* @__PURE__ */ new Set(["leafread_book_id", "title", "authors", "format", "status", "rating", "favorite", "tags"]);
  if (existing) {
    const fmMatch = existing.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n/);
    if (fmMatch) {
      let skipList = false;
      for (const line of fmMatch[1].split("\n")) {
        const keyMatch = line.match(/^([A-Za-z0-9_-]+):/);
        if (keyMatch) {
          skipList = managedKeys.has(keyMatch[1]);
          if (!skipList) preservedLines.push(line);
        } else if (!skipList) {
          preservedLines.push(line);
        }
      }
    }
  }
  const yamlQuote = (s) => JSON.stringify(s);
  const lines = [
    "---",
    `leafread_book_id: ${yamlQuote(book.bookId)}`,
    `title: ${yamlQuote(book.title)}`,
    `authors: [${book.authors.map(yamlQuote).join(", ")}]`,
    `format: ${yamlQuote(book.format)}`,
    `status: ${book.shelfState}`,
    `rating: ${book.stars}`,
    `favorite: ${book.favorite}`,
    `tags: [${book.tags.map(yamlQuote).join(", ")}]`,
    ...preservedLines,
    "---",
    ""
  ];
  return lines.join("\n");
}
function renderLogseqHeader(book, existing) {
  const managed = /* @__PURE__ */ new Set(["leafread-book-id", "title", "authors", "format", "status", "rating", "favorite", "tags"]);
  const extraProps = [];
  if (existing) {
    for (const line of existing.replace(/\r\n/g, "\n").split("\n")) {
      const m = line.match(/^([A-Za-z0-9_-]+)::\s*(.*)$/);
      if (!m) break;
      if (!managed.has(m[1])) extraProps.push(line);
    }
  }
  return [
    `leafread-book-id:: ${book.bookId}`,
    `title:: ${book.title}`,
    `authors:: ${book.authors.join(", ")}`,
    `format:: ${book.format}`,
    `status:: ${book.shelfState}`,
    `rating:: ${book.stars}`,
    `favorite:: ${book.favorite}`,
    `tags:: ${book.tags.join(", ")}`,
    ...extraProps,
    ""
  ].join("\n");
}
function extractFreeformSection(existing, book, dialect) {
  if (!existing) {
    const authorsLine = book.authors.length ? `_${book.authors.join(", ")}_

` : "";
    return dialect === "logseq" ? `- # ${book.title}
  - ## My Reflections
    - (Write your own reflections here \u2014 untouched by LeafRead Sync)` : `# ${book.title}

${authorsLine}## My Reflections

<!-- Write your own summaries, [[wikilinks]], and thoughts here. LeafRead Sync will never overwrite this section. -->
`;
  }
  const normalized = existing.replace(/\r\n/g, "\n");
  const withoutHeader = dialect === "logseq" ? normalized.replace(/^(?:[A-Za-z0-9_-]+::.*\n)+\n?/, "") : normalized.replace(/^---\n[\s\S]*?\n---\n\n?/, "");
  const split = HIGHLIGHTS_START_RE.exec(withoutHeader);
  return split ? withoutHeader.slice(0, split.index) : withoutHeader;
}
function renderAnnotationBlock(ann, dialect) {
  const startMark = marker(dialect, `leafread:ann:${ann.id}:v${ann.version}`);
  const endMark = marker(dialect, `/leafread:ann:${ann.id}`);
  const noteStart = marker(dialect, "leafread:note-start");
  const noteEnd = marker(dialect, "leafread:note-end");
  const quoteText = ann.selectedText.trim() || `[Bookmark \xB7 Chapter ${ann.spineIndex + 1}]`;
  const noteText = normalizeText(ann.note ?? "");
  const sharedBadge = ann.sharedBy ? ` \xB7 Shared by ${ann.sharedBy} (read-only)` : "";
  if (dialect === "logseq") {
    const quoted2 = quoteText.split("\n").map((l) => `  > ${l}`).join("\n");
    return [
      `- ${startMark}`,
      `  **Chapter ${ann.spineIndex + 1}** \xB7 \`${ann.style}\`${sharedBadge}`,
      quoted2,
      `  - ${noteStart}`,
      `    ${noteText}`,
      `    ${noteEnd}`,
      `  ${endMark}`
    ].join("\n");
  }
  const quoted = quoteText.split("\n").map((l) => `> ${l}`).join("\n");
  return [
    startMark,
    `### Chapter ${ann.spineIndex + 1} \xB7 \`${ann.style}\`${sharedBadge}`,
    quoted,
    "",
    noteStart,
    noteText,
    noteEnd,
    endMark
  ].join("\n");
}

// packages/sync-core/src/engine.ts
function emptySyncState() {
  return {
    cursor: 0,
    books: {},
    annotations: {},
    bookFiles: {},
    bookMetaHashes: {},
    annotationNoteHashes: {},
    lastSyncAt: 0
  };
}
async function runTwoWaySync(options) {
  const { vault, transport, dialect, sourceName } = options;
  const state = JSON.parse(JSON.stringify(options.state));
  const annotationUpdates = [];
  const bookUpdates = [];
  const localNoteTextById = /* @__PURE__ */ new Map();
  const files = await vault.listMarkdownFiles();
  for (const file of files) {
    const content = await vault.readFile(file);
    if (!content) continue;
    const parsed = parseLocalBookMarkdown(content);
    if (!parsed.bookId) continue;
    state.bookFiles[parsed.bookId] = file;
    const knownBook = state.books[parsed.bookId];
    if (knownBook && !knownBook.deleted) {
      const candidate = {
        shelfState: parsed.meta.shelfState ?? knownBook.shelfState,
        stars: parsed.meta.stars ?? knownBook.stars,
        favorite: parsed.meta.favorite ?? knownBook.favorite,
        tags: parsed.meta.tags ?? knownBook.tags
      };
      const localMetaHash = hashBookMeta(candidate);
      const syncedMetaHash = state.bookMetaHashes[parsed.bookId];
      if (syncedMetaHash && localMetaHash !== syncedMetaHash) {
        bookUpdates.push({
          bookId: parsed.bookId,
          baseVersion: knownBook.version,
          shelfState: candidate.shelfState,
          stars: candidate.stars,
          favorite: candidate.favorite,
          tags: candidate.tags
        });
      }
    }
    for (const [annId, entry] of Object.entries(parsed.notes)) {
      const knownAnn = state.annotations[annId];
      if (!knownAnn || knownAnn.deleted || knownAnn.sharedBy) continue;
      const localHash = stableHash(entry.note);
      const syncedHash = state.annotationNoteHashes[annId];
      if (syncedHash !== void 0 && localHash !== syncedHash) {
        annotationUpdates.push({
          annotationId: annId,
          baseVersion: entry.version || knownAnn.version,
          note: entry.note
        });
        localNoteTextById.set(annId, entry.note);
      }
    }
  }
  let pushedAnnotations = 0;
  let pushedBooks = 0;
  let conflictsMerged = 0;
  const dirtyBooks = /* @__PURE__ */ new Set();
  if (annotationUpdates.length || bookUpdates.length) {
    const pushRes = await transport.push({
      source: sourceName,
      annotationUpdates: annotationUpdates.slice(0, 80),
      bookUpdates: bookUpdates.slice(0, 20)
    });
    for (const item of pushRes.results) {
      if (item.entityType === "annotation") {
        const ann = state.annotations[item.entityId];
        if (!ann) continue;
        if (item.status === "applied" || item.status === "conflict_merged") {
          pushedAnnotations++;
          if (item.status === "conflict_merged") conflictsMerged++;
          const finalNote = item.resolvedNote ?? localNoteTextById.get(item.entityId) ?? ann.note ?? "";
          ann.version = item.version;
          ann.note = finalNote;
          state.annotationNoteHashes[ann.id] = stableHash(finalNote);
          dirtyBooks.add(ann.bookId);
        }
      } else if (item.entityType === "book") {
        const book = state.books[item.entityId];
        if (!book) continue;
        if (item.status === "applied" || item.status === "conflict_merged") {
          pushedBooks++;
          book.version = item.version;
          dirtyBooks.add(book.bookId);
        }
      }
    }
  }
  let pulledBooks = 0;
  let pulledAnnotations = 0;
  let rounds = 0;
  while (rounds < 20) {
    rounds++;
    const delta = await transport.pull(state.cursor, 100);
    for (const book of delta.books) {
      state.books[book.bookId] = book;
      state.bookMetaHashes[book.bookId] = hashBookMeta(book);
      pulledBooks++;
      if (!book.deleted) dirtyBooks.add(book.bookId);
    }
    for (const ann of delta.annotations) {
      state.annotations[ann.id] = ann;
      state.annotationNoteHashes[ann.id] = stableHash(normalizeText(ann.note ?? ""));
      pulledAnnotations++;
      dirtyBooks.add(ann.bookId);
    }
    state.cursor = delta.cursor;
    if (!delta.hasMore) break;
  }
  let writtenFiles = 0;
  for (const bookId of dirtyBooks) {
    const book = state.books[bookId];
    if (!book || book.deleted) continue;
    const file = state.bookFiles[bookId] || sanitizeFileName(book.title, bookId);
    const existing = await vault.readFile(file);
    const bookAnnotations = Object.values(state.annotations).filter((a) => a.bookId === bookId && !a.deleted);
    const rendered = renderBookMarkdown(book, bookAnnotations, dialect, existing);
    if (rendered !== existing) {
      await vault.writeFile(file, rendered);
      writtenFiles++;
    }
    state.bookFiles[bookId] = file;
    state.bookMetaHashes[bookId] = hashBookMeta(book);
    for (const ann of bookAnnotations) {
      state.annotationNoteHashes[ann.id] = stableHash(normalizeText(ann.note ?? ""));
    }
  }
  state.lastSyncAt = Date.now();
  return {
    state,
    report: {
      pushedAnnotations,
      pushedBooks,
      conflictsMerged,
      pulledBooks,
      pulledAnnotations,
      writtenFiles,
      cursor: state.cursor
    }
  };
}

// packages/obsidian-leafread/src/main.ts
var DEFAULT_SETTINGS = {
  serverUrl: "https://api.leafread.app",
  token: "",
  targetFolder: "LeafRead",
  autoSyncMinutes: 15,
  syncOnStartup: true,
  state: emptySyncState()
};
var ObsidianSyncTransport = class {
  constructor(serverUrl, token) {
    this.serverUrl = serverUrl;
    this.token = token;
  }
  base() {
    return this.serverUrl.replace(/\/+$/, "");
  }
  async pull(cursor, limit = 100) {
    const res = await (0, import_obsidian.requestUrl)({
      url: `${this.base()}/api/v1/notes-sync/pull?cursor=${cursor}&limit=${limit}`,
      method: "GET",
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/json"
      },
      throw: false
    });
    const body = res.json;
    if (res.status >= 400 || body.code !== 0) {
      throw new Error(body?.msg || `Pull failed (HTTP ${res.status})`);
    }
    return body.data;
  }
  async push(payload) {
    const res = await (0, import_obsidian.requestUrl)({
      url: `${this.base()}/api/v1/notes-sync/push`,
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify(payload),
      throw: false
    });
    const body = res.json;
    if (res.status >= 400 || body.code !== 0) {
      throw new Error(body?.msg || `Push failed (HTTP ${res.status})`);
    }
    return body.data;
  }
};
var ObsidianVaultAdapter = class {
  constructor(app, folder) {
    this.app = app;
    this.folder = folder;
  }
  fullPath(relativePath) {
    const cleanFolder = (0, import_obsidian.normalizePath)(this.folder.trim() || "LeafRead");
    return (0, import_obsidian.normalizePath)(`${cleanFolder}/${relativePath}`);
  }
  async ensureFolder(folderPath) {
    const clean = (0, import_obsidian.normalizePath)(folderPath);
    if (!clean) return;
    const existing = this.app.vault.getAbstractFileByPath(clean);
    if (existing instanceof import_obsidian.TFolder) return;
    await this.app.vault.createFolder(clean);
  }
  async readFile(relativePath) {
    const file = this.app.vault.getAbstractFileByPath(this.fullPath(relativePath));
    if (!(file instanceof import_obsidian.TFile)) return null;
    return await this.app.vault.read(file);
  }
  async writeFile(relativePath, content) {
    const target = this.fullPath(relativePath);
    const dir = target.includes("/") ? target.slice(0, target.lastIndexOf("/")) : "";
    if (dir) await this.ensureFolder(dir);
    const existing = this.app.vault.getAbstractFileByPath(target);
    if (existing instanceof import_obsidian.TFile) {
      await this.app.vault.modify(existing, content);
    } else {
      await this.app.vault.create(target, content);
    }
  }
  async listMarkdownFiles() {
    const cleanFolder = (0, import_obsidian.normalizePath)(this.folder.trim() || "LeafRead");
    const prefix = `${cleanFolder}/`;
    return this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(prefix)).map((f) => f.path.slice(prefix.length));
  }
};
var LeafReadSyncPlugin = class extends import_obsidian.Plugin {
  constructor() {
    super(...arguments);
    __publicField(this, "settings", DEFAULT_SETTINGS);
    __publicField(this, "syncing", false);
    __publicField(this, "intervalId", null);
  }
  async onload() {
    await this.loadSettings();
    this.addRibbonIcon("book-open", "Sync LeafRead Notes", () => {
      void this.triggerSync(true);
    });
    this.addCommand({
      id: "leafread-sync-now",
      name: "Sync LeafRead notes now (two-way)",
      callback: () => {
        void this.triggerSync(true);
      }
    });
    this.addSettingTab(new LeafReadSettingTab(this.app, this));
    this.resetAutoSyncTimer();
    if (this.settings.syncOnStartup && this.settings.token.trim()) {
      window.setTimeout(() => {
        void this.triggerSync(false);
      }, 4e3);
    }
  }
  onunload() {
    if (this.intervalId !== null) window.clearInterval(this.intervalId);
  }
  async loadSettings() {
    const saved = await this.loadData();
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...saved,
      state: { ...emptySyncState(), ...saved?.state ?? {} }
    };
  }
  async saveSettings() {
    await this.saveData(this.settings);
    this.resetAutoSyncTimer();
  }
  resetAutoSyncTimer() {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    const mins = Number(this.settings.autoSyncMinutes);
    if (mins > 0) {
      this.intervalId = window.setInterval(() => {
        if (this.settings.token.trim()) void this.triggerSync(false);
      }, mins * 6e4);
      this.registerInterval(this.intervalId);
    }
  }
  async triggerSync(verbose) {
    if (this.syncing) {
      if (verbose) new import_obsidian.Notice("LeafRead Sync is already running\u2026");
      return;
    }
    if (!this.settings.token.trim()) {
      if (verbose) new import_obsidian.Notice("Please configure your LeafRead Sync Token in plugin settings.");
      return;
    }
    this.syncing = true;
    if (verbose) new import_obsidian.Notice("LeafRead: Starting two-way sync\u2026");
    try {
      const vault = new ObsidianVaultAdapter(this.app, this.settings.targetFolder);
      const transport = new ObsidianSyncTransport(this.settings.serverUrl, this.settings.token.trim());
      const { state, report } = await runTwoWaySync({
        vault,
        transport,
        state: this.settings.state,
        dialect: "obsidian",
        sourceName: "Obsidian"
      });
      this.settings.state = state;
      await this.saveData(this.settings);
      if (verbose || report.conflictsMerged > 0) {
        const msg = `LeafRead Sync OK: pushed ${report.pushedAnnotations} notes / ${report.pushedBooks} books, pulled ${report.pulledAnnotations} notes, updated ${report.writtenFiles} files${report.conflictsMerged ? ` (${report.conflictsMerged} conflicts preserved)` : ""}.`;
        new import_obsidian.Notice(msg, 6e3);
      }
    } catch (error) {
      new import_obsidian.Notice(`LeafRead Sync failed: ${error.message}`, 8e3);
    } finally {
      this.syncing = false;
    }
  }
};
var LeafReadSettingTab = class extends import_obsidian.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "LeafRead / Answer Reader Two-Way Sync" });
    new import_obsidian.Setting(containerEl).setName("Server Preset").setDesc("Choose LeafRead Global (api.leafread.app) or Answer Reader China (readerapi.answer.ac.cn).").addDropdown(
      (drop) => drop.addOption("https://api.leafread.app", "LeafRead Global (api.leafread.app)").addOption("https://readerapi.answer.ac.cn", "\u7B54\u6848\u9605\u8BFB\u56FD\u5185 (readerapi.answer.ac.cn)").setValue(this.plugin.settings.serverUrl).onChange(async (val) => {
        this.plugin.settings.serverUrl = val;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Sync Token").setDesc("Generate a token at leafread.app/library/integrations (starts with lr_mcp_).").addText(
      (text) => text.setPlaceholder("lr_mcp_...").setValue(this.plugin.settings.token).onChange(async (val) => {
        this.plugin.settings.token = val.trim();
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Target Vault Folder").setDesc("Folder where synced book Markdown files live. Freeform reflections above the divider are never overwritten.").addText(
      (text) => text.setPlaceholder("LeafRead").setValue(this.plugin.settings.targetFolder).onChange(async (val) => {
        this.plugin.settings.targetFolder = val.trim() || "LeafRead";
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Auto-Sync Interval (minutes)").setDesc("Set 0 to disable background auto-sync.").addText(
      (text) => text.setValue(String(this.plugin.settings.autoSyncMinutes)).onChange(async (val) => {
        const parsed = Number(val);
        this.plugin.settings.autoSyncMinutes = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 15;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Sync on Startup").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.syncOnStartup).onChange(async (val) => {
        this.plugin.settings.syncOnStartup = val;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Manual Sync").setDesc(`Cursor: ${this.plugin.settings.state.cursor} \xB7 Last synced: ${this.plugin.settings.state.lastSyncAt ? new Date(this.plugin.settings.state.lastSyncAt).toLocaleString() : "Never"}`).addButton(
      (btn) => btn.setButtonText("Sync Now").setCta().onClick(() => {
        void this.plugin.triggerSync(true);
      })
    );
  }
};
