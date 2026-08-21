import { getApiUrl } from '../shared/constants'

getApiUrl()

// ---------------------------------------------------------------------------
// Queue helpers
// ---------------------------------------------------------------------------
async function getQueue(): Promise<Array<Record<string, unknown>>> {
  return new Promise((resolve) => chrome.storage.local.get('uploadQueue', (r) => resolve(r.uploadQueue ?? [])))
}

async function setQueue(queue: Array<Record<string, unknown>>): Promise<void> {
  return new Promise((resolve) => chrome.storage.local.set({ uploadQueue: queue }, resolve))
}

async function updateItem(itemId: string, patch: Partial<Record<string, unknown>>): Promise<Array<Record<string, unknown>>> {
  const queue = await getQueue()
  const next = queue.map((q) => (q.id === itemId ? { ...q, ...patch } : q))
  await setQueue(next)
  return next
}

async function updateBadge() {
  const queue = await getQueue()
  const uploading = queue.filter((q) => q.status === 'uploading').length
  chrome.action.setBadgeText({ text: uploading > 0 ? String(uploading) : '' })
  chrome.action.setBadgeBackgroundColor({ color: '#FF6B4A' })
}

function broadcast(msg: Record<string, unknown>) {
  chrome.runtime.sendMessage(msg).catch(() => {})
}

// Recover any items left in 'uploading' from a prior crash.
;(async () => {
  const queue = await getQueue()
  let changed = false
  const recovered = queue.map((q) => {
    if (q.status === 'uploading') {
      changed = true
      return { ...q, status: 'staged', progress: 0 }
    }
    return q
  })
  if (changed) await setQueue(recovered)
})()

// ---------------------------------------------------------------------------
// File cache (Cache API) — survives SW termination
// ---------------------------------------------------------------------------
const FILE_CACHE = 'mediavault-uploads'
const fileUrl = (itemId: string) => `https://mediavault.local/file/${encodeURIComponent(itemId)}`

async function stageFile(itemId: string, name: string, mimeType: string, buffer: ArrayBuffer): Promise<void> {
  const cache = await caches.open(FILE_CACHE)
  const response = new Response(new Blob([buffer], { type: mimeType }), {
    headers: { 'X-MediaVault-Name': name, 'X-MediaVault-Mime': mimeType },
  })
  await cache.put(new Request(fileUrl(itemId)), response)
}

async function unstageFile(itemId: string): Promise<void> {
  const cache = await caches.open(FILE_CACHE)
  await cache.delete(new Request(fileUrl(itemId)))
}

// NOTE: Chrome MV3 extension service workers don't support FetchEvent.
// The panel reads from the Cache API directly (see panel/uploader.ts).

// ---------------------------------------------------------------------------
// Message handlers
// ---------------------------------------------------------------------------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'STAGE_FILE' && msg?.itemId && msg?.buffer) {
    stageFile(msg.itemId, msg.name, msg.mimeType, msg.buffer)
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e.message }))
    return true
  }
  if (msg?.type === 'UNSTAGE_FILE' && msg?.itemId) {
    unstageFile(msg.itemId)
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e.message }))
    return true
  }
  if (msg?.type === 'UPLOAD_PROGRESS' || msg?.type === 'UPLOAD_DONE') {
    // Forward progress / completion from the panel back to any other panel
    // listeners and update the badge. The panel already updates storage
    // locally; this just keeps listeners in sync.
    broadcast(msg)
    if (msg?.type === 'UPLOAD_DONE' && msg.itemId && (msg.status === 'done' || msg.status === 'failed')) {
      unstageFile(msg.itemId).catch(() => {})
      updateBadge()
    }
    sendResponse({ ok: true })
    return false
  }
  // Offscreen doc requests the API URL (it cannot access chrome.storage)
  if (msg?.type === 'GET_API_URL') {
    getApiUrl().then((url) => sendResponse({ url }))
    return true
  }
  // Offscreen doc delegates storage updates here
  if (msg?.type === 'OFFSCREEN_PROGRESS') {
    const { itemId, status, progress, reason, commitSha } = msg
    if (itemId) {
      updateItem(itemId, { status, progress, ...(reason ? { reason } : {}), ...(commitSha ? { commitSha } : {}) }).then(() => {
        updateBadge()
      })
      broadcast(msg)
    }
    return false
  }
  if (msg?.type === 'OFFSCREEN_DONE') {
    const { itemId, status, reason } = msg
    if (itemId && (status === 'done' || status === 'failed')) {
      unstageFile(itemId).catch(() => {})
      updateBadge()
    }
    broadcast(msg)
    return false
  }
  return false
})

// ---------------------------------------------------------------------------
// Side panel / context menu / alarms
// ---------------------------------------------------------------------------
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'mediavault-send', title: 'Send to MediaVault', contexts: ['image', 'video'] })
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'mediavault-send' && (info.srcUrl || info.linkUrl) && tab?.id) {
    chrome.tabs.sendMessage(tab.id, { type: 'CONTEXT_MENU_MEDIA', url: info.srcUrl ?? info.linkUrl, mediaType: info.mediaType })
  }
})

chrome.alarms.create('token-check', { periodInMinutes: 30 })
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'token-check') {
    chrome.runtime.sendMessage({ type: 'CHECK_AUTH' }).catch(() => {})
  }
})
