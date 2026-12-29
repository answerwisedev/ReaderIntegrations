#!/usr/bin/env node

// packages/cli/src/cli.ts
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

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
var HttpNoteSyncTransport = class {
  constructor(serverOrigin, token, fetchImpl = globalThis.fetch) {
    this.serverOrigin = serverOrigin;
    this.token = token;
    this.fetchImpl = fetchImpl;
  }
  base() {
    return this.serverOrigin.replace(/\/+$/, "");
  }
  async pull(cursor, limit = 100) {
    const res = await this.fetchImpl(`${this.base()}/api/v1/notes-sync/pull?cursor=${cursor}&limit=${limit}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/json",
        "User-Agent": "LeafRead-NoteSync/1.0"
      }
    });
    const body = await res.json();
    if (!res.ok || body.code !== 0) {
      throw new Error(body.msg || `Pull failed (HTTP ${res.status})`);
    }
    return body.data;
  }
  async push(payload) {
    const res = await this.fetchImpl(`${this.base()}/api/v1/notes-sync/push`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "LeafRead-NoteSync/1.0"
      },
      body: JSON.stringify(payload)
    });
    const body = await res.json();
    if (!res.ok || body.code !== 0) {
      throw new Error(body.msg || `Push failed (HTTP ${res.status})`);
    }
    return body.data;
  }
};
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

// packages/cli/src/joplin.ts
var JoplinVaultAdapter = class {
  baseUrl;
  token;
  notebookTitle;
  fetchImpl;
  folderId = null;
  notesByFile = /* @__PURE__ */ new Map();
  loaded = false;
  constructor(options) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.token = options.token.trim();
    this.notebookTitle = options.notebookTitle?.trim() || "LeafRead";
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }
  url(path2, extraQuery = "") {
    const sep = path2.includes("?") ? "&" : "?";
    const suffix = extraQuery ? `&${extraQuery}` : "";
    return `${this.baseUrl}${path2}${sep}token=${encodeURIComponent(this.token)}${suffix}`;
  }
  async requestJson(path2, init, extraQuery = "") {
    const res = await this.fetchImpl(this.url(path2, extraQuery), {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...init?.headers ?? {}
      }
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Joplin Data API error (HTTP ${res.status}): ${text.slice(0, 200)}`);
    }
    return await res.json();
  }
  async ensureNotebook() {
    if (this.folderId) return this.folderId;
    let page = 1;
    while (page <= 20) {
      const res = await this.requestJson(
        "/folders",
        { method: "GET" },
        `fields=id,title&page=${page}&limit=100`
      );
      const hit = res.items.find((f) => f.title.trim().toLowerCase() === this.notebookTitle.toLowerCase());
      if (hit) {
        this.folderId = hit.id;
        return hit.id;
      }
      if (!res.has_more) break;
      page++;
    }
    const created = await this.requestJson("/folders", {
      method: "POST",
      body: JSON.stringify({ title: this.notebookTitle })
    });
    this.folderId = created.id;
    return created.id;
  }
  async loadNotes() {
    if (this.loaded) return;
    const folderId = await this.ensureNotebook();
    this.notesByFile.clear();
    let page = 1;
    while (page <= 50) {
      const res = await this.requestJson(
        `/folders/${encodeURIComponent(folderId)}/notes`,
        { method: "GET" },
        `fields=id,title,body&page=${page}&limit=100`
      );
      for (const note of res.items) {
        const key = `${note.title}.md`;
        this.notesByFile.set(key, note);
      }
      if (!res.has_more) break;
      page++;
    }
    this.loaded = true;
  }
  async listMarkdownFiles() {
    await this.loadNotes();
    return [...this.notesByFile.keys()];
  }
  async readFile(relativePath) {
    await this.loadNotes();
    return this.notesByFile.get(relativePath)?.body ?? null;
  }
  async writeFile(relativePath, content) {
    await this.loadNotes();
    const folderId = await this.ensureNotebook();
    const title = relativePath.replace(/\.md$/i, "");
    const existing = this.notesByFile.get(relativePath);
    if (existing) {
      const updated = await this.requestJson(`/notes/${encodeURIComponent(existing.id)}`, {
        method: "PUT",
        body: JSON.stringify({ title, body: content })
      });
      this.notesByFile.set(relativePath, { id: updated.id || existing.id, title, body: content });
    } else {
      const created = await this.requestJson("/notes", {
        method: "POST",
        body: JSON.stringify({ parent_id: folderId, title, body: content })
      });
      this.notesByFile.set(relativePath, { id: created.id, title, body: content });
    }
  }
};

// packages/cli/src/cli.ts
var CONFIG_FILE = ".leafread-sync.json";
var STATE_FILE = ".leafread-state.json";
var FsVaultAdapter = class {
  constructor(rootDir) {
    this.rootDir = rootDir;
  }
  async readFile(relativePath) {
    try {
      return await readFile(path.join(this.rootDir, relativePath), "utf8");
    } catch {
      return null;
    }
  }
  async writeFile(relativePath, content) {
    const full = path.join(this.rootDir, relativePath);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content, "utf8");
  }
  async listMarkdownFiles() {
    await mkdir(this.rootDir, { recursive: true });
    const entries = await readdir(this.rootDir, { withFileTypes: true });
    return entries.filter((e) => e.isFile() && e.name.endsWith(".md")).map((e) => e.name);
  }
};
async function mirrorToSiYuanKernel(cfg, vault, files) {
  if (!cfg.siyuanUrl || !cfg.siyuanToken) return 0;
  const base = cfg.siyuanUrl.replace(/\/+$/, "");
  let notebookId = cfg.siyuanNotebookId;
  if (!notebookId) {
    const nbRes = await fetch(`${base}/api/notebook/lsNotebooks`, {
      method: "POST",
      headers: { Authorization: `Token ${cfg.siyuanToken}`, "Content-Type": "application/json" },
      body: "{}"
    });
    const nbJson = await nbRes.json();
    notebookId = nbJson.data?.notebooks?.find((n) => !n.closed)?.id;
  }
  if (!notebookId) return 0;
  let pushed = 0;
  for (const file of files) {
    const md = await vault.readFile(file);
    if (!md) continue;
    const docPath = `/LeafRead/${file.replace(/\.md$/i, "")}`;
    const res = await fetch(`${base}/api/filetree/createDocWithMd`, {
      method: "POST",
      headers: { Authorization: `Token ${cfg.siyuanToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ notebook: notebookId, path: docPath, markdown: md })
    });
    if (res.ok) pushed++;
  }
  return pushed;
}
function parseFlags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out[key] = next;
        i++;
      } else {
        out[key] = "true";
      }
    }
  }
  return out;
}
async function loadConfig(dir) {
  const raw = await readFile(path.join(dir, CONFIG_FILE), "utf8");
  return JSON.parse(raw);
}
async function loadState(dir) {
  try {
    const raw = await readFile(path.join(dir, STATE_FILE), "utf8");
    return { ...emptySyncState(), ...JSON.parse(raw) };
  } catch {
    return emptySyncState();
  }
}
async function runOnce(dir, flags) {
  const cfg = await loadConfig(dir);
  if (flags["siyuan-url"]) cfg.siyuanUrl = flags["siyuan-url"];
  if (flags["siyuan-token"]) cfg.siyuanToken = flags["siyuan-token"];
  if (flags["siyuan-notebook"]) cfg.siyuanNotebookId = flags["siyuan-notebook"];
  if (flags["joplin-url"]) cfg.joplinUrl = flags["joplin-url"];
  if (flags["joplin-token"]) cfg.joplinToken = flags["joplin-token"];
  if (flags["joplin-notebook"]) cfg.joplinNotebook = flags["joplin-notebook"];
  const state = await loadState(dir);
  const isJoplin = cfg.dialect === "joplin";
  let vault;
  if (isJoplin) {
    if (!cfg.joplinToken) {
      throw new Error("Joplin dialect requires --joplin-token <TOKEN> (from Joplin Settings -> Web Clipper)");
    }
    vault = new JoplinVaultAdapter({
      baseUrl: cfg.joplinUrl || "http://127.0.0.1:41184",
      token: cfg.joplinToken,
      notebookTitle: cfg.joplinNotebook || "LeafRead"
    });
  } else {
    vault = new FsVaultAdapter(cfg.dir);
  }
  const transport = new HttpNoteSyncTransport(cfg.server, cfg.token);
  const sourceName = isJoplin ? "Joplin" : cfg.dialect === "logseq" ? "Logseq" : cfg.dialect === "siyuan" ? "SiYuan" : "Obsidian";
  const markdownDialect = isJoplin ? "siyuan" : cfg.dialect;
  const { state: nextState, report } = await runTwoWaySync({
    vault,
    transport,
    state,
    dialect: markdownDialect,
    sourceName
  });
  await writeFile(path.join(dir, STATE_FILE), JSON.stringify(nextState, null, 2), "utf8");
  let siyuanCount = 0;
  if (!isJoplin && cfg.siyuanUrl && cfg.siyuanToken && report.writtenFiles > 0) {
    siyuanCount = await mirrorToSiYuanKernel(cfg, vault, Object.values(nextState.bookFiles));
  }
  console.log(
    `[LeafRead Sync] OK | target: ${sourceName} | pushed: ${report.pushedAnnotations} notes, ${report.pushedBooks} books | pulled: ${report.pulledAnnotations} notes, ${report.pulledBooks} books | updated: ${report.writtenFiles} | conflicts preserved: ${report.conflictsMerged}${siyuanCount ? ` | SiYuan mirrored: ${siyuanCount}` : ""} | cursor: ${report.cursor}`
  );
}
async function main() {
  const [, , cmd, ...rest] = process.argv;
  const flags = parseFlags(rest);
  const dir = path.resolve(flags.dir || process.cwd());
  if (cmd === "init") {
    const server = flags.server || "https://api.leafread.app";
    const token = flags.token;
    const dialect = flags.dialect || "siyuan";
    if (!token) {
      console.error("Error: --token <lr_mcp_...> is required");
      process.exit(1);
    }
    if (!["obsidian", "logseq", "siyuan", "joplin"].includes(dialect)) {
      console.error("Error: --dialect must be obsidian, logseq, siyuan, or joplin");
      process.exit(1);
    }
    await mkdir(dir, { recursive: true });
    const cfg = {
      server,
      token,
      dir,
      dialect,
      siyuanUrl: flags["siyuan-url"],
      siyuanToken: flags["siyuan-token"],
      siyuanNotebookId: flags["siyuan-notebook"],
      joplinUrl: flags["joplin-url"] || (dialect === "joplin" ? "http://127.0.0.1:41184" : void 0),
      joplinToken: flags["joplin-token"],
      joplinNotebook: flags["joplin-notebook"] || (dialect === "joplin" ? "LeafRead" : void 0)
    };
    await writeFile(path.join(dir, CONFIG_FILE), JSON.stringify(cfg, null, 2), "utf8");
    console.log(`[LeafRead Sync] Initialized ${dialect} sync at ${dir} -> ${server}`);
    return;
  }
  if (cmd === "sync") {
    await runOnce(dir, flags);
    return;
  }
  if (cmd === "watch") {
    const intervalSec = Math.max(30, Number(flags.interval || 300));
    console.log(`[LeafRead Sync] Watching ${dir} every ${intervalSec}s\u2026`);
    await runOnce(dir, flags);
    setInterval(() => {
      runOnce(dir, flags).catch((err) => console.error("[LeafRead Sync] Error:", err.message));
    }, intervalSec * 1e3);
    return;
  }
  if (cmd === "status") {
    const cfg = await loadConfig(dir);
    const state = await loadState(dir);
    console.log(JSON.stringify({
      server: cfg.server,
      dir: cfg.dir,
      dialect: cfg.dialect,
      cursor: state.cursor,
      booksTracked: Object.keys(state.books).length,
      annotationsTracked: Object.keys(state.annotations).length,
      lastSyncAt: state.lastSyncAt ? new Date(state.lastSyncAt).toISOString() : null
    }, null, 2));
    return;
  }
  console.log(`Usage:
  leafread-notes-sync init --token <lr_mcp_...> [--server https://api.leafread.app] [--dir ./LeafRead] [--dialect obsidian|logseq|siyuan|joplin] [--joplin-token <TOKEN>]
  leafread-notes-sync sync [--dir ./LeafRead] [--siyuan-url http://127.0.0.1:6806 --siyuan-token <token>] [--joplin-url http://127.0.0.1:41184 --joplin-token <token>]
  leafread-notes-sync watch [--dir ./LeafRead] [--interval 300]
  leafread-notes-sync status [--dir ./LeafRead]`);
}
main().catch((err) => {
  console.error("[LeafRead Sync] Fatal:", err.message);
  process.exit(1);
});
