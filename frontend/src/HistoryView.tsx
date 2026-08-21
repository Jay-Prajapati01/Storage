import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, FileArchive, FileImage, FileVideo, Folder, GitCommitHorizontal, GitFork, Image as ImageIcon, Loader2, UploadCloud, XCircle, AlertTriangle, RefreshCw } from 'lucide-react'
import { api, formatBytes, formatDate } from './api'

type EventRecord = { id: string; type: string; userId: number; owner: string; repository: string; destinationPath: string; fileName?: string; fileType?: string; fileSize?: number; storageStrategy?: string; commitSha?: string; failureReason?: string; failureCode?: string; timestamp: string }
type DayBucket = { date: string; events: EventRecord[] }
type HistoryResponse = { days: DayBucket[]; nextCursor: string | null; total: number }

const typeIcons: Record<string, React.ReactNode> = { upload: <UploadCloud size={15} />, skip: <Copy size={15} />, duplicate: <Copy size={15} />, failed: <XCircle size={15} />, rejected: <AlertTriangle size={15} />, repo_created: <GitFork size={15} />, folder_created: <Folder size={15} /> }
const typeLabels: Record<string, string> = { upload: 'Uploaded', skip: 'Skipped', duplicate: 'Duplicate', failed: 'Failed', rejected: 'Rejected', repo_created: 'Repository created', folder_created: 'Folder created' }
const typeColors: Record<string, string> = { upload: '#22c55e', skip: '#94a3b8', duplicate: '#f59e0b', failed: '#ef4444', rejected: '#f97316', repo_created: '#6366f1', folder_created: '#8b5cf6' }

function fileIcon(type?: string) {
  if (type === 'image') return <FileImage size={16} />
  if (type === 'video') return <FileVideo size={16} />
  if (type === 'other') return <FileArchive size={16} />
  return <ImageIcon size={16} />
}

function formatDayLabel(dateStr: string) {
  const date = new Date(dateStr + 'T00:00:00')
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const diff = Math.floor((today.getTime() - target.getTime()) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date)
}

function formatTime(ts: string) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(ts))
}

export default function HistoryView() {
  const [days, setDays] = useState<DayBucket[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [filterRepo, setFilterRepo] = useState('')
  const [filterType, setFilterType] = useState('')
  const [newCount, setNewCount] = useState(0)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const lastTimestampRef = useRef<string>('')

  const fetchHistory = useCallback(async (cursor?: string, reset = false) => {
    const params = new URLSearchParams({ limit: '50' })
    if (cursor) params.set('cursor', cursor)
    if (filterRepo) params.set('repository', filterRepo)
    if (filterType) params.set('type', filterType)
    const data = await api<HistoryResponse>(`/history?${params}`)
    if (reset) {
      setDays(data.days)
      if (data.days.length && data.days[0].events.length) lastTimestampRef.current = data.days[0].events[0].timestamp
    } else {
      setDays((prev) => [...prev, ...data.days])
    }
    setNextCursor(data.nextCursor)
  }, [filterRepo, filterType])

  useEffect(() => { setLoading(true); fetchHistory(undefined, true).finally(() => setLoading(false)) }, [fetchHistory])

  useEffect(() => {
    if (!sentinelRef.current) return
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && nextCursor && !loadingMore) {
        setLoadingMore(true)
        fetchHistory(nextCursor).finally(() => setLoadingMore(false))
      }
    }, { threshold: 0.1 })
    observer.observe(sentinelRef.current)
    return () => observer.disconnect()
  }, [nextCursor, loadingMore, fetchHistory])

  useEffect(() => {
    const interval = setInterval(async () => {
      if (!lastTimestampRef.current) return
      try {
        const params = new URLSearchParams({ since: lastTimestampRef.current, limit: '50' })
        if (filterRepo) params.set('repository', filterRepo)
        if (filterType) params.set('type', filterType)
        const data = await api<HistoryResponse>(`/history?${params}`)
        if (data.days.length && data.days[0].events.length) {
          const newEvents = data.days.flatMap((d) => d.events)
          if (newEvents.length > 0) {
            setNewCount((prev) => prev + newEvents.length)
            lastTimestampRef.current = newEvents[0].timestamp
          }
        }
      } catch { /* ignore polling errors */ }
    }, 15000)
    return () => clearInterval(interval)
  }, [filterRepo, filterType])

  const dismissNew = () => {
    setNewCount(0)
    fetchHistory(undefined, true)
  }

  return <div className="history-view">
    <div className="history-toolbar">
      <div className="history-filters">
        <select value={filterRepo} onChange={(e) => setFilterRepo(e.target.value)} className="history-select">
          <option value="">All repositories</option>
        </select>
        <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className="history-select">
          <option value="">All event types</option>
          <option value="upload">Uploads</option>
          <option value="skip">Skipped</option>
          <option value="failed">Failed</option>
          <option value="rejected">Rejected</option>
          <option value="repo_created">Repositories created</option>
        </select>
      </div>
    </div>

    {newCount > 0 && <button className="history-new-banner" onClick={dismissNew}><RefreshCw size={14} /> {newCount} new event{newCount > 1 ? 's' : ''} — click to refresh</button>}

    {loading && !days.length ? <div className="history-loading"><Loader2 size={20} className="spin" /> Loading history...</div> : null}

    {!loading && !days.length ? <div className="history-empty"><GitCommitHorizontal size={32} /><h3>No history yet</h3><p>Upload files, create repositories, or interact with MediaVault to see events here.</p></div> : null}

    {days.map((day) => <div className="history-day" key={day.date}>
      <div className="history-day-header"><span className="history-day-dot" /><h3>{formatDayLabel(day.date)}</h3><small>{day.events.length} event{day.events.length > 1 ? 's' : ''}</small></div>
      <div className="history-events">
        {day.events.map((event) => <div className="history-event" key={event.id}>
          <div className="history-event-icon" style={{ color: typeColors[event.type] ?? '#94a3b8' }}>{typeIcons[event.type] ?? <Check size={15} />}</div>
          <div className="history-event-body">
            <div className="history-event-top">
              <strong>{event.fileName || event.repository}</strong>
              <span className="history-event-type" style={{ color: typeColors[event.type] }}>{typeLabels[event.type] ?? event.type}</span>
            </div>
            <div className="history-event-meta">
              <span>{event.owner}/{event.repository}</span>
              {event.destinationPath && <span className="history-event-path"><Folder size={12} /> {event.destinationPath}</span>}
              {event.fileSize != null && <span>{formatBytes(event.fileSize)}</span>}
              {event.failureReason && <span className="history-event-reason">{event.failureReason}</span>}
            </div>
          </div>
          <time className="history-event-time">{formatTime(event.timestamp)}</time>
        </div>)}
      </div>
    </div>)}

    <div ref={sentinelRef} className="history-sentinel" />
    {loadingMore && <div className="history-loading"><Loader2 size={16} className="spin" /> Loading more...</div>}
  </div>
}
