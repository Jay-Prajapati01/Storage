import { useEffect, useState } from 'react'
import { ArrowLeft, Check, X, AlertTriangle, UploadCloud, Copy, GitFork, Folder, FileImage, FileVideo, FileArchive, Loader2 } from 'lucide-react'
import { api, formatBytes, formatDate } from '../../shared/api'

type UploadRecord = { id: string; type: string; fileName?: string; fileType?: string; fileSize?: number; repository: string; destinationPath: string; failureReason?: string; timestamp: string }
type HistoryResponse = { days: Array<{ date: string; events: UploadRecord[] }>; nextCursor: string | null; total: number }

const typeIcons: Record<string, React.ReactNode> = { upload: <UploadCloud size={14} />, skip: <Copy size={14} />, failed: <X size={14} />, rejected: <AlertTriangle size={14} />, repo_created: <GitFork size={14} /> }
const typeColors: Record<string, string> = { upload: '#22c55e', skip: '#94a3b8', failed: '#ef4444', rejected: '#f97316', repo_created: '#6366f1' }

function fileIcon(t?: string) { return t === 'image' ? <FileImage size={14} /> : t === 'video' ? <FileVideo size={14} /> : <FileArchive size={14} /> }

function dayLabel(d: string) {
  const date = new Date(d + 'T00:00:00')
  const now = new Date(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const diff = Math.floor((today.getTime() - target.getTime()) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date)
}

export default function HistoryView({ onBack }: { onBack: () => void }) {
  const [days, setDays] = useState<HistoryResponse['days']>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('')

  const load = async (c?: string) => {
    const params = new URLSearchParams({ limit: '50' })
    if (c) params.set('cursor', c)
    if (filter) params.set('type', filter)
    const data = await api<HistoryResponse>(`/history?${params}`)
    if (c) setDays((prev) => [...prev, ...data.days])
    else setDays(data.days)
    setCursor(data.nextCursor)
  }

  useEffect(() => { setLoading(true); load().finally(() => setLoading(false)) }, [filter])

  const loadMore = () => { if (cursor) load(cursor) }

  return <div className="mv-view mv-history">
    <div className="mv-header"><button className="mv-back" onClick={onBack}><ArrowLeft size={20} /></button><h2>History</h2></div>

    <div className="mv-filter-tabs">
      {['', 'image', 'video', 'other'].map((t) => <button key={t} className={`mv-filter-tab ${filter === t ? 'active' : ''}`} onClick={() => setFilter(t)}>{t === '' ? 'All' : t === 'image' ? 'Images' : t === 'video' ? 'Videos' : 'Documents'}</button>)}
    </div>

    {loading ? <div className="mv-loading-inline"><Loader2 size={16} className="spin" /> Loading...</div> : null}

    {days.map((day) => <div key={day.date} className="mv-history-day">
      <h3 className="mv-day-header">{dayLabel(day.date)}</h3>
      {day.events.map((evt) => <div key={evt.id} className="mv-history-item">
        <div className="mv-history-icon" style={{ color: typeColors[evt.type] ?? '#94a3b8' }}>{typeIcons[evt.type] ?? fileIcon(evt.fileType)}</div>
        <div className="mv-history-body"><strong>{evt.fileName || evt.repository}</strong><small>{evt.repository}/{evt.destinationPath}{evt.fileSize ? ` · ${formatBytes(evt.fileSize)}` : ''}</small>{evt.failureReason && <span className="mv-history-reason">{evt.failureReason}</span>}</div>
        <time>{new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(evt.timestamp))}</time>
      </div>)}
    </div>)}

    {!loading && !days.length && <p className="mv-empty">No history yet.</p>}
    {cursor && <button className="mv-load-more" onClick={loadMore}>Load more</button>}
  </div>
}
