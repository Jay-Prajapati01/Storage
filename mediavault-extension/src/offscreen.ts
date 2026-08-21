// Offscreen documents do NOT have access to chrome.storage.
// All storage operations are delegated to the service worker via messaging.
// File data arrives as an ArrayBuffer (Blobs cannot be serialized through
// chrome.runtime.sendMessage) and is reconstructed into a Blob here.

let API_URL = 'http://localhost:4000/api'

const activeXhrs = new Map<string, XMLHttpRequest>()

// Ask the service worker for the current API URL on startup.
chrome.runtime.sendMessage({ type: 'GET_API_URL' }, (response) => {
  if (response?.url) API_URL = response.url
})

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'OFFSCREEN_START') {
    const { itemId, token, owner, repository, folder, commitMessage, fileBuffer, fileMimeType, fileName } = msg as {
      itemId: string; token: string; owner: string; repository: string; folder: string;
      commitMessage?: string; fileBuffer?: ArrayBuffer; fileMimeType?: string; fileName?: string
    }
    if (!fileBuffer) {
      notifyServiceWorker(itemId, 'failed', 0, 'File data not received.')
      return
    }
    // Reconstruct Blob from the transferred ArrayBuffer
    const blob = new Blob([fileBuffer], { type: fileMimeType || 'application/octet-stream' })
    startUpload(itemId, token, owner, repository, folder, commitMessage ?? '', blob, fileName ?? 'file')
  }
  if (msg.type === 'DO_PAUSE') {
    const xhr = activeXhrs.get(msg.itemId)
    if (xhr) { xhr.abort(); activeXhrs.delete(msg.itemId) }
    notifyServiceWorker(msg.itemId, 'paused', 0)
  }
})

async function startUpload(itemId: string, token: string, owner: string, repository: string, folder: string, commitMessage: string, fileBlob: Blob, fileName: string) {
  notifyServiceWorker(itemId, 'uploading', 0)

  const form = new FormData()
  form.append('owner', owner)
  form.append('repository', repository)
  form.append('path', folder)
  form.append('overwrite', 'false')
  if (commitMessage) form.append('commitMessage', commitMessage)
  form.append('files', fileBlob, fileName)

  const xhr = new XMLHttpRequest()
  activeXhrs.set(itemId, xhr)
  xhr.open('POST', `${API_URL}/uploads`)
  xhr.setRequestHeader('Authorization', `Bearer ${token}`)
  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const pct = Math.round(e.loaded / e.total * 100)
      notifyServiceWorker(itemId, 'uploading', pct)
    }
  }
  xhr.onload = () => {
    activeXhrs.delete(itemId)
    if (xhr.status >= 200 && xhr.status < 300) {
      try {
        const body = JSON.parse(xhr.responseText)
        const results = body.results ?? []
        const myResult = results.find((r: Record<string, unknown>) => r.name === fileName)
        notifyServiceWorker(itemId, 'done', 100, undefined, myResult?.commitSha)
      } catch { notifyServiceWorker(itemId, 'done', 100) }
    } else {
      try {
        const body = JSON.parse(xhr.responseText)
        notifyServiceWorker(itemId, 'failed', 0, body.message ?? 'Upload failed')
      } catch { notifyServiceWorker(itemId, 'failed', 0, 'Network error — could not reach the server.') }
    }
  }
  xhr.onerror = () => {
    activeXhrs.delete(itemId)
    notifyServiceWorker(itemId, 'failed', 0, 'Network error — could not reach the server.')
  }
  xhr.send(form)
}

/**
 * Notify the service worker of upload progress/completion.
 * The service worker handles updating chrome.storage.local on our behalf.
 */
function notifyServiceWorker(itemId: string, status: string, progress: number, reason?: string, commitSha?: string) {
  chrome.runtime.sendMessage({
    type: 'OFFSCREEN_PROGRESS',
    itemId, status, progress, reason, commitSha
  }).catch(() => {})
  if (status === 'done' || status === 'failed') {
    chrome.runtime.sendMessage({
      type: 'OFFSCREEN_DONE',
      itemId, status, reason
    }).catch(() => {})
  }
}
