# LeafRead Integrations (`ReaderIntegrations`)

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

Official open-source integrations for **[LeafRead](https://leafread.app)** / **[答案阅读](https://reader.answer.ac.cn)** — turning your distraction-free, C++20-powered e-book reader into an AI-native, second-brain-connected reading workflow.

> Looking for the open-source C++20 reading & typesetting engine? See **[ReaderCore](https://github.com/answerwisedev/ReaderCore)**.

---

## What's Inside

| Package | Description | Platforms |
|---|---|---|
| [`packages/obsidian-leafread`](./packages/obsidian-leafread) | **Official Obsidian Plugin (`LeafRead Sync`)** — true two-way sync for highlights, notes, reading status, star ratings & tags without ever overwriting your reflections or `[[wikilinks]]`. | Obsidian Desktop, iOS & Android |
| [`packages/cli`](./packages/cli) | **Two-Way Sync CLI (`leafread-notes-sync`)** — syncs with **Logseq**, **SiYuan (思源笔记)**, **Joplin Desktop Data API**, and any local Markdown vault. | Node.js 18+ (macOS / Linux / Windows) |
| [`packages/web-clipper`](./packages/web-clipper) | **Manifest V3 Browser Extension** — clip public, logged-in, or paywalled web articles (or selected passages) into offline-image **EPUB 3** ebooks on your LeafRead shelf. | Chrome, Edge, Brave, Arc, Firefox |
| [`packages/sync-core`](./packages/sync-core) | Zero-dependency TypeScript two-way Markdown sync engine shared by the Obsidian plugin and CLI. | Browser / Mobile / Node |

### Built-In Cloud Connectors (Zero Install)
- **Notion Two-Way Sync** & **Readwise Two-Way Bridge** run directly in the LeafRead cloud — connect in 1 click at [leafread.app/library/integrations](https://leafread.app/library/integrations) (or [reader.answer.ac.cn/library/integrations](https://reader.answer.ac.cn/library/integrations)).
- **Full Read-Write MCP Server (37 tools)** — connect Claude Desktop, Cursor, or Antigravity via Streamable HTTP at `https://api.leafread.app/mcp` (generate scoped tokens at `/library/mcp`).

---

## Two-Way Sync Guarantees

1. **Freeform Zone Protected**: Custom YAML frontmatter/properties and your own reflections/summaries/`[[wikilinks]]` above the divider are **never overwritten**.
2. **Authoritative Anchors**: Original book quotes (`selectedText` + `BQA1` anchors) stay intact in LeafRead so highlights never drift on iPhone, iPad, Android, macOS, HarmonyOS, or Web.
3. **Dual-Version Conflict Preservation**: If you edit the same note in both LeafRead and Obsidian/Notion/Joplin offline, **both versions are preserved** under a `[Sync Conflict]` marker — never silently dropped.
4. **Deletion Safety**: Deleting a local Markdown file or note block never accidentally deletes your cloud books or highlights in LeafRead.
5. **Private Books Excluded**: Private/locked books are strictly isolated and never exposed to MCP or third-party note sync.

---

## Quick Start

### 1. Obsidian Plugin (`LeafRead Sync`)
1. Copy `packages/obsidian-leafread/manifest.json` and `packages/obsidian-leafread/main.js` into `<YourVault>/.obsidian/plugins/leafread-sync/`.
2. Enable **LeafRead Sync** in Obsidian Settings → Community Plugins.
3. Generate a sync token (`lr_mcp_...`) at `https://leafread.app/library/integrations` (or `https://reader.answer.ac.cn/library/integrations`) and paste it in plugin settings.

### 2. Logseq / SiYuan / Joplin CLI
```bash
# Logseq
node packages/cli/dist/cli.mjs init --server https://api.leafread.app --token lr_mcp_... --dir ~/Logseq/pages/LeafRead --dialect logseq
node packages/cli/dist/cli.mjs sync --dir ~/Logseq/pages/LeafRead

# SiYuan (思源笔记) + optional Kernel API mirror
node packages/cli/dist/cli.mjs init --server https://api.leafread.app --token lr_mcp_... --dir ~/SiYuan/LeafRead --dialect siyuan
node packages/cli/dist/cli.mjs sync --dir ~/SiYuan/LeafRead --siyuan-url http://127.0.0.1:6806 --siyuan-token <SIYUAN_TOKEN>

# Joplin Desktop Data API (enable Web Clipper service in Joplin Settings)
node packages/cli/dist/cli.mjs init --server https://api.leafread.app --token lr_mcp_... --dir ~/.leafread-joplin --dialect joplin --joplin-token <JOPLIN_TOKEN>
node packages/cli/dist/cli.mjs sync --dir ~/.leafread-joplin
node packages/cli/dist/cli.mjs watch --dir ~/.leafread-joplin --interval 300
```

### 3. Web Clipper Browser Extension (Chrome / Edge / Firefox)
1. Open `chrome://extensions` (enable Developer Mode) → **Load unpacked** → select `packages/web-clipper`.
2. Open Settings in the popup, choose your server, and paste a clipper token generated at `/library/clip`.
3. See [`packages/web-clipper/README.md`](./packages/web-clipper/README.md) for Firefox and **iOS / macOS Share Sheet Shortcut** setup.

---

## Build & Test Locally

```bash
npm install
npm run build
npm test
```

## License

MIT © [AnswerWise / LeafRead](https://leafread.app)
