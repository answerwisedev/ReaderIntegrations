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
  url(path, extraQuery = "") {
    const sep = path.includes("?") ? "&" : "?";
    const suffix = extraQuery ? `&${extraQuery}` : "";
    return `${this.baseUrl}${path}${sep}token=${encodeURIComponent(this.token)}${suffix}`;
  }
  async requestJson(path, init, extraQuery = "") {
    const res = await this.fetchImpl(this.url(path, extraQuery), {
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
export {
  JoplinVaultAdapter
};
