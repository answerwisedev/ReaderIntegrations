# Firefox Add-ons (AMO) & Microsoft Edge Add-ons Submission Guide

Both Firefox Add-ons (AMO) and Microsoft Edge Add-ons accept our Manifest V3 extension directly with zero code changes!

## 1. Ready-to-Upload Packages (`ReaderIntegrations/dist/`)
- **Edge & Chrome MV3 Zip**: `dist/leafread-web-clipper-1.0.0.zip`
- **Firefox AMO MV3 Zip**: `dist/leafread-web-clipper-firefox-1.0.0.zip` (includes `browser_specific_settings.gecko.id = "web-clipper@leafread.app"` and `strict_min_version = "109.0"`, zero minified/obfuscated code so AMO reviewers can read `popup.js` directly without a separate source tarball!)
- **Store Icon (128×128 PNG)**: `dist/chrome-store-icon-128.png`
- **Screenshot (1280×800 JPEG)**: `dist/chrome-store-screenshot-1280x800.jpg`

## 2. Microsoft Edge Add-ons (`partner.microsoft.com/dashboard/microsoftedge`)
1. Free developer registration (no $5 fee — free Microsoft Partner Center account!).
2. Upload `dist/leafread-web-clipper-1.0.0.zip`.
3. Paste the exact clean brand-list-free description from `CHROME_WEB_STORE.md`:
   - Category: `Productivity`
   - Privacy Policy URL: `https://api.leafread.app/api/v1/legal/pub/privacy-policy/view?lang=en`
   - Website URL: `https://leafread.app`
   - Support Contact: `support@leafread.app`

## 3. Mozilla Firefox Add-ons (`addons.mozilla.org/developers/addon/submit/agreement`)
1. Free Mozilla developer account.
2. Choose **"On this site"** (public listing).
3. Upload `dist/leafread-web-clipper-firefox-1.0.0.zip` (note: Firefox Android can also be unchecked/checked; desktop Firefox is primary).
4. **Source code question**: Select **"No"** (all JS/HTML/CSS in `packages/web-clipper` is plain, unminified, human-readable source code!).
5. Fill listing details:
   - Name: `LeafRead Web Clipper`
   - Summary: `Clip web articles or selections into offline-image EPUB 3 ebooks on LeafRead / Answer Reader.`
   - License: `MIT License`
   - Privacy Policy: `https://api.leafread.app/api/v1/legal/pub/privacy-policy/view?lang=en`
   - Homepage: `https://leafread.app`
   - Support Email: `support@leafread.app`
