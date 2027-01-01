# LeafRead Integrations & Remote MCP (`ReaderIntegrations`)

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![npm version](https://img.shields.io/npm/v/leafread-notes-sync.svg)](https://www.npmjs.com/package/leafread-notes-sync)
[![LeafRead MCP connector – tool definition quality and endpoint health on Glama](https://glama.ai/mcp/connectors/app.leafread.api/leaf-read/badges/score.svg)](https://glama.ai/mcp/connectors/app.leafread.api/leaf-read)

Official open-source integrations and Model Context Protocol (MCP) documentation for **[LeafRead](https://leafread.app)** ([App Store](https://apps.apple.com/us/app/leafread-epub-book-reader/id6852290525) · [Google Play](https://play.google.com/store/apps/details?id=ac.answer.reader)) / **[答案阅读](https://reader.answer.ac.cn)** — turning your distraction-free, C++20-powered e-book reader into an AI-native, second-brain-connected reading workflow.

> Looking for the open-source C++20 reading & typesetting engine? See **[ReaderCore](https://github.com/answerwisedev/ReaderCore)**.

---

## Remote Read-Write MCP Server (`https://api.leafread.app/mcp`)

Listed in the **[Official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=leafread)** (`io.github.answerwisedev/leafread`) and verified Healthy on **[Glama](https://glama.ai/mcp/connectors/app.leafread.api/leaf-read)** (`3.5/5 A`).

![LeafRead 37-tool Read-Write Remote MCP Demo](./docs/demos/leafread-mcp-demo.gif)

LeafRead hosts a standards-compliant **Streamable HTTP MCP server (`2025-03-26`)** with **37 read-write tools**, **4 resources**, and **4 prompts** across EPUB, Markdown, TXT, and client-indexed PDFs. Protocol discovery (`initialize`, `tools/list`, `resources/list`, `prompts/list`) works without credentials; tool execution supports **standard MCP OAuth 2.1** (RFC 9728, RFC 8414, RFC 7591 Dynamic Client Registration, mandatory S256 PKCE, rotating refresh tokens) as well as scoped `lr_mcp_...` Personal Access Tokens.

### Capabilities
- **Library & Full-Text Reading**: `list_books`, `get_book_detail`, `get_book_toc`, `read_chapter` (paginated), `search_in_book`, `search_library`, `import_markdown_book` (compiles AI reports directly into EPUB 3 on your shelf), `update_book_metadata`, `delete_cloud_book` (title-confirmed).
- **Annotations & Progress Write-Back**: `list_annotations`, `create_annotation`, `batch_create_annotations` (wire-compatible `BQA1` quote anchors synced to iOS, macOS, Android, HarmonyOS & Web), `update_annotation`, `delete_annotation`, `export_book_notes`, `get_reading_progress`, `update_reading_progress` (`BCR2`).
- **Offline-Image Web Clipper**: `clip_url_to_book`, `clip_html_to_book` (SSRF-hardened fetcher, offline image localization, EPUB 3 compilation).
- **Sharing, OPDS, Reading Groups & Stats**: temporary OPDS feeds, book share links, co-reading group annotations/replies/progress, reading session stats, and AI audiobook chapters.
- **Security & Privacy**: Standard OAuth 2.1 (`/.well-known/oauth-protected-resource`) + scoped `lr_mcp_` Bearer tokens (`read`, `write:notes`, `write:library`, `write:social`, `delete`), full audit log, and strict exclusion of private/locked books.

### Quick Connect (Claude / ChatGPT / Cursor / Windsurf / Antigravity)
- **Option A — 1-Click OAuth 2.1 (Claude Connectors / ChatGPT / Cursor / MCP Inspector)**: Simply enter the server URL `https://api.leafread.app/mcp` (CN: `https://readerapi.answer.ac.cn/mcp`) and sign in through the LeafRead consent screen — no manual token copy required.
- **Option B — Personal Access Token (Headless CLI / JSON Config)**:
  1. Sign in to **[leafread.app/library/mcp](https://leafread.app/library/mcp)** (CN: [reader.answer.ac.cn/library/mcp](https://reader.answer.ac.cn/library/mcp)) and generate a scoped Personal Access Token (`lr_mcp_...`).
  2. Add the Streamable HTTP endpoint to your MCP client configuration:

```json
{
  "mcpServers": {
    "leafread": {
      "url": "https://api.leafread.app/mcp",
      "headers": {
        "Authorization": "Bearer lr_mcp_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

---

## Open-Source Packages in This Repo

| Package | Description | Platforms |
|---|---|---|
| [`packages/obsidian-leafread`](./packages/obsidian-leafread) | **Official Obsidian Plugin (`LeafRead Sync`)** — live in the [Obsidian Community Directory](https://community.obsidian.md/plugins/leafread-sync). True two-way sync for highlights, notes, status, ratings & tags. | Obsidian Desktop, iOS & Android |
| [`packages/cli`](./packages/cli) | **Two-Way Sync CLI (`leafread-notes-sync`)** — zero-dependency CLI for **Logseq**, **SiYuan (思源笔记)**, **Joplin Desktop**, and local Markdown vaults. | Node.js 18+ (macOS / Linux / Windows) |
| [`packages/web-clipper`](./packages/web-clipper) | **Manifest V3 Browser Extension** — live on **[Chrome Web Store](https://chromewebstore.google.com/detail/leafread-web-clipper/mblppkadjfiilbjjijlnnalannmcplii)** and **[Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/fgjlfgbhhjhnpakcfempdjdhpkajaigb)**. Clip public or logged-in web articles (or selected passages) into offline-image **EPUB 3** ebooks on your LeafRead shelf. | Chrome, Edge, Brave, Arc, Firefox |
| [`packages/sync-core`](./packages/sync-core) | Zero-dependency TypeScript two-way Markdown sync engine shared by the Obsidian plugin and CLI. | Browser / Mobile / Node |

### Built-In Cloud Connectors (Zero Install)
- **Notion Two-Way Sync** & **Readwise Two-Way Bridge** run directly in the LeafRead cloud — connect in 1 click at [leafread.app/library/integrations](https://leafread.app/library/integrations) (or [reader.answer.ac.cn/library/integrations](https://reader.answer.ac.cn/library/integrations)).

---

## Two-Way Sync Guarantees

![LeafRead Two-Way Obsidian Sync Demo](./docs/demos/leafread-obsidian-sync-demo.gif)

1. **Freeform Zone Protected**: Custom YAML frontmatter/properties and your own reflections/summaries/`[[wikilinks]]` above the divider are **never overwritten**.
2. **Authoritative Anchors**: Original book quotes (`selectedText` + `BQA1` anchors) stay intact in LeafRead so highlights never drift on iPhone, iPad, Android, macOS, HarmonyOS, or Web.
3. **Dual-Version Conflict Preservation**: If you edit the same note in both LeafRead and Obsidian/Notion/Joplin offline, **both versions are preserved** under a `[Sync Conflict]` marker — never silently dropped.
4. **Deletion Safety**: Deleting a local Markdown file or note block never accidentally deletes your cloud books or highlights in LeafRead.
5. **Private Books Excluded**: Private/locked books are strictly isolated and never exposed to MCP or third-party note sync.

---

## Quick Start

### 1. Obsidian Plugin (`LeafRead Sync`)
Install directly inside Obsidian: **Settings → Community Plugins → Browse → search "LeafRead Sync"** (or open [community.obsidian.md/plugins/leafread-sync](https://community.obsidian.md/plugins/leafread-sync)).

### 2. Logseq / SiYuan / Joplin CLI (`npx leafread-notes-sync`)
Published on npm as [`leafread-notes-sync`](https://www.npmjs.com/package/leafread-notes-sync) (zero dependencies, Node.js 18+):
```bash
# Logseq
npx leafread-notes-sync init --server https://api.leafread.app --token lr_mcp_... --dir ~/Logseq/pages/LeafRead --dialect logseq
npx leafread-notes-sync sync --dir ~/Logseq/pages/LeafRead

# SiYuan (思源笔记) + optional Kernel API mirror
npx leafread-notes-sync init --server https://api.leafread.app --token lr_mcp_... --dir ~/SiYuan/LeafRead --dialect siyuan
npx leafread-notes-sync sync --dir ~/SiYuan/LeafRead --siyuan-url http://127.0.0.1:6806 --siyuan-token <SIYUAN_TOKEN>

# Joplin Desktop Data API (enable Web Clipper service in Joplin Settings)
npx leafread-notes-sync init --server https://api.leafread.app --token lr_mcp_... --dir ~/.leafread-joplin --dialect joplin --joplin-token <JOPLIN_TOKEN>
npx leafread-notes-sync sync --dir ~/.leafread-joplin
npx leafread-notes-sync watch --dir ~/.leafread-joplin --interval 300
```

### 3. Web Clipper Browser Extension (Chrome / Edge / Firefox)
1. Install directly from the **[Chrome Web Store](https://chromewebstore.google.com/detail/leafread-web-clipper/mblppkadjfiilbjjijlnnalannmcplii)** (Chrome / Brave / Arc) or **[Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/fgjlfgbhhjhnpakcfempdjdhpkajaigb)**, or load unpacked from `packages/web-clipper`.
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
