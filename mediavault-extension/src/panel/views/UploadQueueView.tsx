import { useEffect, useState } from 'react'
import { ArrowLeft, Pause, Play, RotateCcw, Check, X, Trash2 } from 'lucide-react'
import { getQueue, setQueue } from '../../shared/storage'
import { formatBytes } from '../../shared/api'

type QueueItem = { id: string; name: string; size: number; status: string; progress: number; reason?: string; repository?: string; folder?: string }
type Tab = 'uploading' | 'completed' | 'failed'

type Props = {
  onBack: () => void
  onStart: (itemId: string) => void
  onPause: (itemId: string) => void
}

export default function UploadQueueView({ onBack, onStart, onPause }: Props) {
  const [queue, setQueueState] = useState<QueueItem[]>([])
  const [tab, setTab] = useState<Tab>('uploading')

  const load = () => {
    chrome.storage.local.get('uploadQueue', (r) => setQueueState(r.uploadQueue ?? []))
  }
  useEffect(() => { load(); const i = setInterval(load, 1500); return () => clearInterval(i) }, [])

  // Also refresh immediately when the SW reports upload progress.
  useEffect(() => {
    const handler = (msg: Record<string, unknown>) => {
      if (msg?.type === 'UPLOAD_PROGRESS' || msg?.type === 'UPLOAD_DONE') load()
    }
    chrome.runtime.onMessage.addListener(handler)
    return () => chrome.runtime.onMessage.removeListener(handler)
  }, [])

  const uploading = queue.filter((q) => q.status === 'uploading' || q.status === 'staged')
  const completed = queue.filter((q) => q.status === 'done')
  const failed = queue.filter((q) => q.status === 'failed' || q.status === 'paused')

  const items = tab === 'uploading' ? uploading : tab === 'completed' ? completed : failed

  const clearCompleted = async () => {
    const toRemove = queue.filter((q) => q.status === 'done')
    const newQueue = queue.filter((q) => q.status !== 'done')
    await setQueue(newQueue)
    setQueueState(newQueue)
    for (const item of toRemove) {
      chrome.runtime.sendMessage({ type: 'UNSTAGE_FILE', itemId: item.id })
    }
  }

  const startStaged = (id: string) => onStart(id)
  const resume = (id: string) => onStart(id)
  const retry = (id: string) => onStart(id)
  const pause = (id: string) => onPause(id)
  const removeItem = async (id: string) => {
    const newQueue = queue.filter((q) => q.id !== id)
    await setQueue(newQueue)
    setQueueState(newQueue)
    chrome.runtime.sendMessage({ type: 'UNSTAGE_FILE', itemId: id })
  }

  return <div className="mv-view mv-queue">
    <div className="mv-header"><button className="mv-back" onClick={onBack}><ArrowLeft size={20} /></button><h2>Upload Queue</h2>{tab === 'completed' && completed.length > 0 && <button className="mv-icon-btn" onClick={clearCompleted}><Trash2 size={18} /></button>}</div>

    <div className="mv-tabs">
      <button className={`mv-tab ${tab === 'uploading' ? 'active' : ''}`} onClick={() => setTab('uploading')}>Uploading {uploading.length > 0 && <span className="mv-tab-badge">{uploading.length}</span>}</button>
      <button className={`mv-tab ${tab === 'completed' ? 'active' : ''}`} onClick={() => setTab('completed')}>Completed</button>
      <button className={`mv-tab ${tab === 'failed' ? 'active' : ''}`} onClick={() => setTab('failed')}>Failed</button>
    </div>

    <div className="mv-queue-list">
      {items.length === 0 && <p className="mv-empty">{tab === 'uploading' ? 'No active uploads.' : tab === 'completed' ? 'No completed uploads yet.' : 'No failed uploads.'}</p>}
      {items.map((item) => <div key={item.id} className="mv-queue-item">
        <div className="mv-queue-info">
          <strong>{item.name}</strong>
          <small>{formatBytes(item.size)} · {item.repository}/{item.folder}</small>
          {item.status === 'uploading' && <div className="mv-progress-bar"><div className="mv-progress-fill" style={{ width: `${item.progress}%` }} /><span>{item.progress}%</span></div>}
          {item.status === 'staged' && <span className="mv-status-paused">Ready to upload</span>}
          {item.status === 'paused' && <span className="mv-status-paused">Paused — will restart from 0% on resume</span>}
          {item.status === 'failed' && <span className="mv-status-failed">{item.reason ?? 'Upload failed'}</span>}
          {item.status === 'done' && <span className="mv-status-done"><Check size={12} /> Uploaded</span>}
        </div>
        <div className="mv-queue-actions">
          {item.status === 'uploading' && <button className="mv-icon-btn" title="Pause" onClick={() => pause(item.id)}><Pause size={16} /></button>}
          {item.status === 'staged' && <button className="mv-icon-btn" title="Start" onClick={() => startStaged(item.id)}><Play size={16} /></button>}
          {item.status === 'paused' && <button className="mv-icon-btn" title="Resume" onClick={() => resume(item.id)}><Play size={16} /></button>}
          {item.status === 'failed' && <button className="mv-icon-btn" title="Retry" onClick={() => retry(item.id)}><RotateCcw size={16} /></button>}
          {item.status !== 'done' && <button className="mv-icon-btn" title="Remove" onClick={() => removeItem(item.id)}><X size={16} /></button>}
        </div>
      </div>)}
    </div>
  </div>
}
