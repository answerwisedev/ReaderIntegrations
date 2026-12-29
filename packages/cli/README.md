# `leafread-notes-sync`

Zero-dependency two-way sync CLI for **[LeafRead](https://leafread.app)** / **[答案阅读](https://reader.answer.ac.cn)** — syncs your ebook highlights, notes, reading status, star ratings, and tags bidirectionally with **Logseq**, **SiYuan (思源笔记)**, **Joplin Desktop**, or any local **Markdown** folder.

## Features
- **True Two-Way Sync**: Edit notes, reading status, tags, or star ratings in Logseq / SiYuan / Joplin / Markdown and push them straight back to LeafRead across iOS, macOS, Android, HarmonyOS, and Web.
- **Freeform Zone Protected**: Your own summaries, reflections, and `[[wikilinks]]` above the managed divider are never overwritten.
- **Dual-Version Conflict Preservation**: Simultaneous offline edits preserve both versions under `[Sync Conflict]` instead of silently discarding data.
- **Private Book Isolation**: Private/locked shelf books are strictly excluded.

## Quick Start (`npx leafread-notes-sync`)

First generate a scoped sync token (`lr_mcp_...`) at [leafread.app/library/integrations](https://leafread.app/library/integrations) (or `https://reader.answer.ac.cn/library/integrations`), then run directly via `npx` (Node.js 18+, zero dependencies):

### Logseq
```bash
npx leafread-notes-sync init --server https://api.leafread.app --token lr_mcp_... --dir ~/Logseq/pages/LeafRead --dialect logseq
npx leafread-notes-sync sync --dir ~/Logseq/pages/LeafRead
```

### SiYuan (思源笔记)
```bash
npx leafread-notes-sync init --server https://api.leafread.app --token lr_mcp_... --dir ~/SiYuan/LeafRead --dialect siyuan
npx leafread-notes-sync sync --dir ~/SiYuan/LeafRead --siyuan-url http://127.0.0.1:6806 --siyuan-token <SIYUAN_TOKEN>
```

### Joplin Desktop (Data API)
Enable the Web Clipper service in Joplin Settings → Web Clipper, then run:
```bash
npx leafread-notes-sync init --server https://api.leafread.app --token lr_mcp_... --dir ~/.leafread-joplin --dialect joplin --joplin-token <JOPLIN_TOKEN>
npx leafread-notes-sync sync --dir ~/.leafread-joplin
npx leafread-notes-sync watch --dir ~/.leafread-joplin --interval 300
```

### Plain Markdown Folder
```bash
npx leafread-notes-sync init --server https://api.leafread.app --token lr_mcp_... --dir ~/Notes/LeafRead --dialect markdown
npx leafread-notes-sync sync --dir ~/Notes/LeafRead
```

## Links
- Website: https://leafread.app
- Source & Obsidian Plugin & Web Clipper: https://github.com/answerwisedev/ReaderIntegrations
- Obsidian Community Plugin: https://community.obsidian.md/plugins/leafread-sync

## License
MIT
