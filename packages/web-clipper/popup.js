const $ = id => document.getElementById(id)

let capturedPage = null

async function loadSettings() {
  const stored = await chrome.storage.local.get(['serverUrl', 'token'])
  $('serverUrl').value = stored.serverUrl || 'https://api.leafread.app'
  $('token').value = stored.token || ''
  if (!stored.token) {
    $('settingsPanel').classList.remove('hidden')
  }
}

function setStatus(msg, kind = '') {
  const el = $('status')
  el.textContent = msg
  el.className = `status ${kind}`.trim()
}

/** Injected into the active tab so logged-in / paywalled DOM & user selections are captured cleanly. */
function captureActiveTabDom() {
  const meta = sel => document.querySelector(sel)?.getAttribute('content')?.trim() || ''
  const selection = window.getSelection()
  let selectionHtml = ''
  if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
    const wrap = document.createElement('div')
    for (let i = 0; i < selection.rangeCount; i++) {
      wrap.appendChild(selection.getRangeAt(i).cloneContents())
    }
    selectionHtml = wrap.innerHTML.trim()
  }
  // Clone documentElement HTML without scripts to keep payload compact & fast
  const clone = document.documentElement.cloneNode(true)
  clone.querySelectorAll('script, style, noscript, iframe').forEach(n => n.remove())
  return {
    sourceUrl: window.location.href,
    title: meta('meta[property="og:title"]') || document.querySelector('h1')?.textContent?.trim() || document.title || '',
    author: meta('meta[name="author"]') || meta('meta[property="article:author"]') || '',
    siteName: meta('meta[property="og:site_name"]') || window.location.hostname.replace(/^www\./, ''),
    publishedAt: meta('meta[property="article:published_time"]') || document.querySelector('time[datetime]')?.getAttribute('datetime') || '',
    coverImageUrl: meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]') || '',
    fullHtml: clone.outerHTML.slice(0, 4_500_000),
    selectionHtml,
  }
}

async function inspectTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id || !tab.url?.startsWith('http')) {
      setStatus('Open an http/https article page to clip.', 'err')
      $('clipBtn').disabled = true
      return
    }
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: captureActiveTabDom,
    })
    capturedPage = result
    $('title').value = result.title || tab.title || ''
    if (result.selectionHtml) {
      document.querySelector('input[name="clipMode"][value="selection"]').checked = true
      setStatus('Detected highlighted selection — ready to clip selection or switch to Full Article.')
    } else {
      setStatus('Ready to clip current article.')
    }
  } catch (err) {
    setStatus(`Cannot read page DOM: ${err.message}`, 'err')
  }
}

$('toggleSettings').addEventListener('click', () => {
  $('settingsPanel').classList.toggle('hidden')
})

$('saveSettings').addEventListener('click', async () => {
  const serverUrl = $('serverUrl').value.trim()
  const token = $('token').value.trim()
  await chrome.storage.local.set({ serverUrl, token })
  $('settingsPanel').classList.add('hidden')
  setStatus('Settings saved.', 'ok')
})

$('clipBtn').addEventListener('click', async () => {
  const stored = await chrome.storage.local.get(['serverUrl', 'token'])
  const serverUrl = (stored.serverUrl || $('serverUrl').value || 'https://api.leafread.app').replace(/\/+$/, '')
  const token = (stored.token || $('token').value || '').trim()
  if (!token) {
    $('settingsPanel').classList.remove('hidden')
    setStatus('Please enter your Clipper Token first (generate one at /library/clip).', 'err')
    return
  }
  if (!capturedPage) {
    setStatus('No readable page captured.', 'err')
    return
  }

  const mode = document.querySelector('input[name="clipMode"]:checked')?.value || 'page'
  const html = mode === 'selection' && capturedPage.selectionHtml
    ? `<article>${capturedPage.selectionHtml}</article>`
    : capturedPage.fullHtml
  const tags = $('tags').value.split(/[,，]/).map(s => s.trim()).filter(Boolean)

  $('clipBtn').disabled = true
  $('openLink').classList.add('hidden')
  setStatus('Extracting article, localizing images & compiling EPUB…')

  try {
    const resp = await fetch(`${serverUrl}/api/v1/clip/html`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sourceUrl: capturedPage.sourceUrl,
        html,
        title: $('title').value.trim() || capturedPage.title,
        author: capturedPage.author || undefined,
        siteName: capturedPage.siteName || undefined,
        publishedAt: capturedPage.publishedAt || undefined,
        coverImageUrl: capturedPage.coverImageUrl || undefined,
        format: $('format').value,
        tags,
        includeImages: $('includeImages').checked,
        dedupPolicy: $('dedupPolicy').value,
      }),
    })
    const body = await resp.json()
    if (!resp.ok || body.code !== 0) {
      throw new Error(body.msg || `HTTP ${resp.status}`)
    }
    const data = body.data
    setStatus(
      data.deduplicated
        ? `Already in your shelf: "${data.title}".`
        : `Clipped "${data.title}" (${data.format}, ${data.imageCount} offline images) to ${data.folderPath}!`,
      'ok',
    )
    if (data.readerUrl) {
      $('openLink').href = data.readerUrl
      $('openLink').classList.remove('hidden')
    }
  } catch (err) {
    setStatus(`Clip failed: ${err.message}`, 'err')
  } finally {
    $('clipBtn').disabled = false
  }
})

void loadSettings().then(inspectTab)
