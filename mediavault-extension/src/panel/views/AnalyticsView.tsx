import { useEffect, useState } from 'react'
import { ArrowLeft, HardDrive, FileImage, FileVideo, Folder, RefreshCw } from 'lucide-react'
import { api, formatBytes } from '../../shared/api'
import type { Overview } from '../../shared/types'

export default function AnalyticsView({ onBack }: { onBack: () => void }) {
  const [data, setData] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(true)

  const load = () => { setLoading(true); api<Overview>('/analytics/overview').then(setData).finally(() => setLoading(false)) }
  useEffect(() => { load() }, [])

  if (loading) return <div className="mv-view mv-analytics"><div className="mv-header"><button className="mv-back" onClick={onBack}><ArrowLeft size={20} /></button><h2>Analytics</h2></div><div className="mv-loading-inline">Loading...</div></div>
  if (!data) return <div className="mv-view mv-analytics"><div className="mv-header"><button className="mv-back" onClick={onBack}><ArrowLeft size={20} /></button><h2>Analytics</h2></div><p className="mv-empty">Failed to load.</p></div>

  const recent = data.activity.slice(-7)
  const maxA = Math.max(...recent.map((a) => a.uploads + a.commits), 1)

  return <div className="mv-view mv-analytics">
    <div className="mv-header"><button className="mv-back" onClick={onBack}><ArrowLeft size={20} /></button><h2>Analytics</h2><button className="mv-icon-btn" onClick={load}><RefreshCw size={18} /></button></div>
    <div className="mv-stat-grid">
      <div className="mv-stat-card"><Folder size={16} /><span>Total files</span><strong>{data.totals.files}</strong></div>
      <div className="mv-stat-card"><HardDrive size={16} /><span>Media storage</span><strong>{formatBytes(data.totals.mediaStorage)}</strong></div>
      <div className="mv-stat-card"><FileImage size={16} /><span>Images</span><strong>{data.media.image.count}</strong></div>
      <div className="mv-stat-card"><FileVideo size={16} /><span>Videos</span><strong>{data.media.video.count}</strong></div>
    </div>
    <section className="mv-chart-section">
      <h3>Upload Activity (Last 7 Days)</h3>
      {recent.length ? <div className="mv-bar-chart">{recent.map((a) => <div key={a.date} className="mv-bar-col">
        <div className="mv-bar-stack">
          <div className="mv-bar uploads" style={{ height: Math.max(8, (a.uploads / maxA) * 100) + '%' }} title={a.uploads + ' uploads'} />
          <div className="mv-bar commits" style={{ height: Math.max(0, (a.commits / maxA) * 100) + '%' }} title={a.commits + ' commits'} />
        </div>
        <small>{a.date.slice(5)}</small>
      </div>)}</div> : <p className="mv-empty">No activity in this period.</p>}
      <div className="mv-bar-legend"><span><span className="mv-dot uploads" /> Uploads</span><span><span className="mv-dot commits" /> Commits</span></div>
    </section>
    <section className="mv-upload-stats">
      <h3>Upload Summary</h3>
      <div className="mv-stats-row"><span><strong>{data.uploads.uploaded}</strong> total uploads</span><span><strong>{data.uploads.today}</strong> today</span><span><strong>{data.uploads.week}</strong> this week</span></div>
      <span className="mv-storage-note">Total upload size: {formatBytes(data.uploads.size)}</span>
    </section>
  </div>
}
