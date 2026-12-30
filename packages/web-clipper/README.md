# LeafRead Web Clipper (Browser Extension + iOS/macOS Shortcuts)

## 1. Chrome / Edge / Brave / Arc (Manifest V3)

**Recommended (1-click install):**
- **Chrome / Brave / Arc**: Install from the [Chrome Web Store](https://chromewebstore.google.com/detail/leafread-web-clipper/mblppkadjfiilbjjijlnnalannmcplii)
- **Microsoft Edge**: Install from [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/fgjlfgbhhjhnpakcfempdjdhpkajaigb)

**Or load unpacked from source:**
1. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
2. Click **Load unpacked** and select this folder: `ReaderIntegrations/packages/web-clipper`.

**Configure & Clip:**
3. Click the **LeafRead Web Clipper** toolbar icon → **Settings**:
   - Server: `https://api.leafread.app` (Global) or `https://readerapi.answer.ac.cn` (China)
   - Token: Generate a `lr_mcp_...` token with `read` + `write:library` scopes at `/library/clip`.
4. Open any article (including paywalled / WeChat / Substack / Medium / Zhihu / logged-in pages), optionally highlight text to clip only the selection, and click **Clip to LeafRead**.

## 2. Firefox (Manifest V3)

1. Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select `manifest.json` (or zip this directory to submit to AMO).

## 3. iOS / macOS Share Sheet Shortcut

1. Open Apple **Shortcuts** → Create a new Shortcut named **Clip to LeafRead**.
2. Enable **Show in Share Sheet** → Accept **URLs**.
3. Add **Get Contents of URL**:
   - URL: `https://api.leafread.app/api/v1/clip/url` (or `https://readerapi.answer.ac.cn/api/v1/clip/url`)
   - Method: `POST`
   - Headers:
     - `Authorization`: `Bearer <YOUR_LR_MCP_TOKEN>`
     - `Content-Type`: `application/json`
   - Request Body (JSON):
     - `url`: Shortcut Input
     - `format`: `epub`
     - `includeImages`: `true`
4. Add **Show Notification**: `Clipped to LeafRead!`
