# Chrome Web Store Submission Pack (`leafread-web-clipper-1.0.0.zip`)

## 1. Ready-to-Upload Archive
- File: `dist/leafread-web-clipper-1.0.0.zip`

## 2. Store Listing Copy
- **Name**: `LeafRead Web Clipper`
- **Short Summary (≤132 chars)**: `Clip web articles or selections—including logged-in pages—into offline-image EPUB 3 ebooks on LeafRead / Answer Reader.`
- **Category**: `Productivity`
- **Language**: `English` (plus optional Simplified Chinese)
- **Official Website**: `https://leafread.app`
- **Support URL**: `https://api.leafread.app/api/v1/legal/pub/support/view?lang=en`
- **Privacy Policy URL**: `https://api.leafread.app/api/v1/legal/pub/privacy-policy/view?lang=en`

### Detailed Description
```text
Turn any web article into a clean, offline-ready EPUB 3 ebook on LeafRead / Answer Reader.

Key Features:
• Clip Full Articles or Highlighted Selections: Works on public blogs, news sites, technical docs, AND logged-in or paywalled pages (Substack, Medium, internal wikis, WeChat, Zhihu) by capturing the rendered DOM right from your active browser tab.
• Offline Images & Cover Embedding: Automatically localizes article images and cover art inside the EPUB 3 package so your saved articles never suffer from broken links or hotlink protection.
• Smart Organization & Deduplication: Automatically tags clippings with `web-clip`, files them under your `Clippings` shelf folder, and detects duplicate URLs.
• Cross-Platform Sync & Two-Way Note Workflows: Read and highlight clipped EPUBs with native C++20 typography across Android, iPhone, iPad, macOS, HarmonyOS, and Web, and sync your highlights both ways with Obsidian, Notion, Joplin, Logseq, SiYuan, or Readwise.

How to Use:
1. Sign in at https://leafread.app/library/clip and generate a scoped Clipper Token (`lr_mcp_...`).
2. Open the LeafRead Web Clipper popup → Settings → paste your token.
3. Visit any article (or select a passage) and click "Clip to LeafRead".
```

## 3. Chrome Web Store Privacy & Permission Justifications (Copy-Paste Ready)
- **Single Purpose Description**:
  `Clips the user's currently open web article or selected text into an EPUB 3 or Markdown book in their personal LeafRead / Answer Reader cloud library.`
- **`activeTab`**:
  `Required only when the user clicks the extension icon to read the active tab's URL, title, and DOM/selection for clipping.`
- **`scripting`**:
  `Required to inject a one-shot DOM capture function into the active tab upon user click to extract article HTML, metadata, and any highlighted text selection.`
- **`storage`**:
  `Stores the user's chosen LeafRead server URL and scoped personal access token locally in chrome.storage.local.`
- **`host_permissions` (`https://api.leafread.app/*`, `https://readerapi.answer.ac.cn/*`)**:
  `Required to POST the user-initiated clipped article HTML and metadata to the user's authenticated LeafRead / Answer Reader cloud endpoint.`
- **Remote Code**: `No, I am not using remote code.`
- **Data Usage Disclosures**:
  - Website content (only user-initiated clipped page HTML sent strictly to the user's own LeafRead library)
  - Certify all 3 checkboxes: not sold to third parties, not used for unrelated purposes, not used for creditworthiness/lending.
