import { getToken, getQueue, setQueue } from '../shared/storage'
import { API_URL } from '../shared/constants'

type QueueItem = Record<string, unknown>

async function patchItem(itemId: string, patch: Partial<QueueItem>): Promise<QueueItem | null> {
  const queue = await getQueue()
  let target: QueueItem | null = null
  const next = queue.map((q) => {
    if (q.id === itemId) {
      target = { ...q, ...patch }
      return target
    }
    return q
  })
  await setQueue(next)
  return target
}

const activeXhrs = new Map<string, XMLHttpRequest>()

export function pauseUpload(itemId: string) {
  const xhr = activeXhrs.get(itemId)
  if (xhr) { xhr.abort(); activeXhrs.delete(itemId) }
  patchItem(itemId, { status: 'paused', progress: 0 })
  chrome.runtime.sendMessage({ type: 'UPLOAD_DONE', itemId, status: 'paused' }).catch(() => {})
}

export async function startUpload(itemId: string): Promise<void> {
  const queue = await getQueue()
  const item = queue.find((q) => q.id === itemId)
  if (!item) throw new Error('Item not found in queue')
  const token = await getToken()
  if (!token) throw new Error('Not authenticated. Connect to GitHub first.')

  // Read the staged file directly from the Cache API.
  // (Chrome MV3 extension service workers don't support FetchEvent, so the
  // synthetic-URL intercept in service-worker.ts doesn't fire. Extension
  // pages *can* access the Cache API directly.)
  const FILE_CACHE = 'mediavault-uploads'
  const cacheUrl = `https://mediavault.local/file/${encodeURIComponent(itemId)}`
  const cache = await caches.open(FILE_CACHE)
  const cachedResp = await cache.match(cacheUrl)
  if (!cachedResp) throw new Error('File data not available. Re-stage the file from Upload Media.')
  const fileBlob: Blob = await cachedResp.blob()

  // Recover the file name from the queue (the blob itself doesn't carry it).
  const fileName = (item.name as string) ?? 'file'
  const commitMessage = (item.commitMessage as string) ?? ''

  await patchItem(itemId, { status: 'uploading', progress: 0, reason: undefined })
  chrome.runtime.sendMessage({ type: 'UPLOAD_PROGRESS', itemId, status: 'uploading', progress: 0 }).catch(() => {})

  const form = new FormData()
  form.append('owner', String(item.owner ?? ''))
  form.append('repository', String(item.repository ?? ''))
  form.append('path', String(item.folder ?? ''))
  form.append('overwrite', 'false')
  if (commitMessage) form.append('commitMessage', commitMessage)
  form.append('files', fileBlob, fileName)

  const apiUrl = API_URL
  const xhr = new XMLHttpRequest()
  activeXhrs.set(itemId, xhr)
  xhr.open('POST', `${apiUrl}/uploads`)
  xhr.setRequestHeader('Authorization', `Bearer ${token}`)
  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const pct = Math.round((e.loaded / e.total) * 100)
      patchItem(itemId, { status: 'uploading', progress: pct }).catch(() => {})
      chrome.runtime.sendMessage({ type: 'UPLOAD_PROGRESS', itemId, status: 'uploading', progress: pct }).catch(() => {})
    }
  }
  xhr.onload = () => {
    activeXhrs.delete(itemId)
    if (xhr.status >= 200 && xhr.status < 300) {
      try {
        const body = JSON.parse(xhr.responseText) as { results?: Array<{ name: string; commitSha?: string }> }
        const myResult = (body.results ?? []).find((r) => r.name === fileName)
        patchItem(itemId, { status: 'done', progress: 100, reason: undefined, commitSha: myResult?.commitSha }).catch(() => {})
        chrome.runtime.sendMessage({ type: 'UPLOAD_DONE', itemId, status: 'done', commitSha: myResult?.commitSha }).catch(() => {})
      } catch {
        patchItem(itemId, { status: 'done', progress: 100 }).catch(() => {})
        chrome.runtime.sendMessage({ type: 'UPLOAD_DONE', itemId, status: 'done' }).catch(() => {})
      }
    } else {
      let reason = 'Upload failed.'
      try {
        const body = JSON.parse(xhr.responseText) as { message?: string }
        if (body?.message) reason = body.message
      } catch { reason = `Server returned ${xhr.status}.` }
      patchItem(itemId, { status: 'failed', progress: 0, reason }).catch(() => {})
      chrome.runtime.sendMessage({ type: 'UPLOAD_DONE', itemId, status: 'failed', reason }).catch(() => {})
    }
  }
  xhr.onerror = () => {
    activeXhrs.delete(itemId)
    patchItem(itemId, { status: 'failed', progress: 0, reason: 'Network error — could not reach the server.' }).catch(() => {})
    chrome.runtime.sendMessage({ type: 'UPLOAD_DONE', itemId, status: 'failed', reason: 'Network error — could not reach the server.' }).catch(() => {})
  }
  xhr.onabort = () => {
    activeXhrs.delete(itemId)
    // already handled by pauseUpload
  }
  xhr.send(form)
}
