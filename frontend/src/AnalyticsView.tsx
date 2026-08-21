import { useEffect, useState } from 'react'
import { Activity, BarChart3, CheckCircle2, ChevronRight, Database, FileImage, FileVideo, Folder, GitCommitHorizontal, HardDrive, RefreshCw, UploadCloud } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, PieChart, Pie, Cell, CartesianGrid } from 'recharts'
import { api, formatBytes, formatDate } from './api'

type RepositoryMetric = { id: number; name: string; owner: string; private: boolean; defaultBranch: string; createdAt?: string; updatedAt?: string; pushedAt?: string; files: Array<{ path: string; size?: number }>; commits: Array<{ sha: string; message: string; date: string }>; folders: string[] }
type StorageInfo = { owner: string; repository: string; mediaBytes: number; totalBytes: number; mediaFileCount: number; totalFileCount: number }
type Overview = {
  generatedAt: string; repositories: RepositoryMetric[]
  totals: { repositories: number; files: number; storage: number; mediaFiles: number; mediaStorage: number; commits: number }
  media: { image: { count: number; size: number }; video: { count: number; size: number }; codeOther: { count: number; size: number } }
  uploads: { total: number; uploaded: number; today: number; week: number; month: number; size: number; recent: Array<{ id: string; repository: string; fileName: string; fileType: string; fileSize: number; destinationPath: string; timestamp: string; replaced: boolean }> }
  activity: Array<{ date: string; uploads: number; commits: number }>
  limitation: string
}

const COLORS = { image: '#FF6B4A', video: '#6366f1', codeOther: '#94a3b8' }
const PIE_COLORS = ['#FF6B4A', '#6366f1', '#cbd5e1']

export default function AnalyticsView() {
  const [data, setData] = useState<Overview | null>(null)
  const [storage, setStorage] = useState<StorageInfo[]>([])
  const [error, setError] = useState('')
  const [range, setRange] = useState(30)
  const [selectedRepository, setSelectedRepository] = useState<RepositoryMetric | null>(null)

  useEffect(() => {
    api<Overview>('/analytics/overview').then(setData).catch((err: Error) => setError(err.message))
    api<{ storage: StorageInfo[] }>('/analytics/storage').then((d) => setStorage(d.storage)).catch(() => {})
  }, [])

  if (error) return <div className="inline-error panel"><strong>Analytics unavailable</strong><span>{error}</span></div>
  if (!data) return <AnalyticsSkeleton />

  const recentActivity = data.activity.filter((item) => Date.now() - new Date(item.date).getTime() <= range * 86400000)
  const mediaTotal = data.media.image.count + data.media.video.count
  const allTotal = mediaTotal + data.media.codeOther.count
  const mostActive = [...data.repositories].sort((a, b) => b.commits.length - a.commits.length)[0]

  const pieData = [
    { name: 'Images', value: data.media.image.count, color: COLORS.image },
    { name: 'Videos', value: data.media.video.count, color: COLORS.video },
    { name: 'Code & other', value: data.media.codeOther.count, color: COLORS.codeOther },
  ].filter((d) => d.value > 0)

  return <div className="analytics-view">
    <div className="analytics-toolbar"><div><span className="eyebrow">DATA FROM GITHUB + MEDIAVAULT</span><p>Generated {formatDate(data.generatedAt)} · {data.limitation}</p></div><div className="range-switcher">{[7, 30, 90, 365].map((value) => <button className={range === value ? 'selected' : ''} onClick={() => setRange(value)} key={value}>{value === 365 ? '1Y' : `${value}D`}</button>)}</div></div>

    <div className="analytics-cards">
      <Metric label="Repositories" value={data.totals.repositories.toString()} icon={<Database />} />
      <Metric label="Media files" value={data.totals.mediaFiles.toString()} icon={<FileImage />} />
      <Metric label="Media storage" value={formatBytes(data.totals.mediaStorage)} icon={<HardDrive />} />
      <Metric label="Total files" value={data.totals.files.toString()} icon={<Folder />} />
      <Metric label="GitHub commits" value={data.totals.commits.toString()} icon={<GitCommitHorizontal />} />
      <Metric label="MediaVault uploads" value={data.uploads.uploaded.toString()} icon={<UploadCloud />} />
    </div>

    <div className="analytics-grid">
      <section className="chart-panel panel">
        <div className="section-head"><div><h2>Activity</h2><p>Uploads and GitHub commits over time.</p></div><Activity size={18} /></div>
        {recentActivity.length ? <div className="recharts-wrapper"><ResponsiveContainer width="100%" height={280}><BarChart data={recentActivity} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(d) => d.slice(5)} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip contentStyle={{ background: 'var(--bg-card)', border: '1px solid var(--line)', borderRadius: 8, fontSize: 13 }} /><Legend wrapperStyle={{ fontSize: 12 }} /><Bar dataKey="uploads" fill="#FF6B4A" radius={[4, 4, 0, 0]} name="Uploads" /><Bar dataKey="commits" fill="#6366f1" radius={[4, 4, 0, 0]} name="Commits" /></BarChart></ResponsiveContainer></div> : <Empty text="No activity found for this period." />}
      </section>

      <section className="chart-panel panel">
        <div className="section-head"><div><h2>Media breakdown</h2><p>Only image and video files — code and configs shown separately.</p></div><BarChart3 size={18} /></div>
        {mediaTotal > 0 || data.media.codeOther.count > 0 ? <>
          <div className="recharts-wrapper donut-wrapper"><ResponsiveContainer width="100%" height={200}><PieChart><Pie data={pieData} cx="50%" cy="50%" innerRadius={55} outerRadius={85} dataKey="value" strokeWidth={0}>{pieData.map((entry, index) => <Cell key={index} fill={entry.color} />)}</Pie><Tooltip contentStyle={{ background: 'var(--bg-card)', border: '1px solid var(--line)', borderRadius: 8, fontSize: 13 }} formatter={(value: number, name: string) => [`${value} files`, name]} /></PieChart></ResponsiveContainer></div>
          <div className="media-legend">
            <MediaRow icon={<FileImage />} label="Images" count={data.media.image.count} size={data.media.image.size} total={allTotal} color={COLORS.image} />
            <MediaRow icon={<FileVideo />} label="Videos" count={data.media.video.count} size={data.media.video.size} total={allTotal} color={COLORS.video} />
            <MediaRow icon={<Folder />} label="Code & other files" count={data.media.codeOther.count} size={data.media.codeOther.size} total={allTotal} color={COLORS.codeOther} />
          </div>
        </> : <Empty text="No files detected yet." />}
      </section>
    </div>

    <div className="analytics-grid">
      <section className="table-panel panel">
        <div className="section-head"><div><h2>Repository storage</h2><p>Media vs total storage per repository — never collapsed into one number.</p></div><Database size={18} /></div>
        <div className="repo-table">{storage.length ? storage.map((repo) => <div className="repo-storage-row" key={`${repo.owner}/${repo.repository}`}>
          <div className="repo-storage-name"><strong>{repo.repository}</strong><small>{repo.owner}</small></div>
          <div className="repo-storage-bars">
            <div className="storage-bar-group"><span className="storage-label">Media</span><div className="storage-bar"><span style={{ width: repo.totalBytes ? `${(repo.mediaBytes / repo.totalBytes) * 100}%` : '0%' }} className="storage-fill media" /></div><span className="storage-value">{formatBytes(repo.mediaBytes)} <small>{repo.mediaFileCount} files</small></span></div>
            <div className="storage-bar-group"><span className="storage-label">Total</span><div className="storage-bar"><span style={{ width: '100%' }} className="storage-fill total" /></div><span className="storage-value">{formatBytes(repo.totalBytes)} <small>{repo.totalFileCount} files</small></span></div>
          </div>
        </div>) : <Empty text="No repositories available." />}</div>
      </section>

      <section className="table-panel panel">
        <div className="section-head"><div><h2>MediaVault uploads</h2><p>Persisted successful uploads for this user.</p></div><UploadCloud size={18} /></div>
        <div className="upload-stats"><span><strong>{data.uploads.today}</strong> today</span><span><strong>{data.uploads.week}</strong> this week</span><span><strong>{data.uploads.month}</strong> this month</span></div>
        <div className="recent-uploads">{data.uploads.recent.length ? data.uploads.recent.slice(0, 6).map((upload) => <div className="recent-upload" key={upload.id}><CheckCircle2 size={15} /><div><strong>{upload.fileName}</strong><small>{upload.repository} · {upload.destinationPath}</small></div><time>{formatDate(upload.timestamp)}</time></div>) : <Empty text="Your MediaVault activity will appear here after your first upload." />}</div>
      </section>
    </div>

    {selectedRepository && <RepositoryDetail repository={selectedRepository} close={() => setSelectedRepository(null)} />}
  </div>
}

function RepositoryDetail({ repository, close }: { repository: RepositoryMetric; close: () => void }) {
  const folders = Object.entries(repository.folders.reduce<Record<string, number>>((r, f) => { r[f] = (r[f] ?? 0) + 1; return r }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8)
  const mediaFiles = repository.files.filter((f) => { const ext = f.path.split('.').pop()?.toLowerCase() ?? ''; return ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'avif', 'mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext) })
  return <div className="detail-drawer"><button onClick={close}>Close</button><span className="eyebrow">REPOSITORY DETAIL</span><h2>{repository.name}</h2><p>{repository.owner} · {repository.private ? 'Private' : 'Public'}</p><div className="detail-stats"><span><b>{mediaFiles.length}</b> media</span><span><b>{formatBytes(mediaFiles.reduce((s, f) => s + (f.size ?? 0), 0))}</b> media storage</span><span><b>{repository.files.length}</b> total files</span><span><b>{formatBytes(repository.files.reduce((s, f) => s + (f.size ?? 0), 0))}</b> total storage</span></div><h3>Top folders</h3>{folders.map(([name, count]) => <div className="folder-stat" key={name}><Folder size={14} /><span>{name}</span><b>{count}</b></div>)}<h3>Recent commits</h3>{repository.commits.slice(0, 5).map((commit) => <div className="commit-row" key={commit.sha}><GitCommitHorizontal size={14} /><span>{commit.message}</span><time>{formatDate(commit.date)}</time></div>)}</div>
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) { return <div className="metric-card panel"><div className="metric-icon">{icon}</div><span>{label}</span><strong>{value}</strong></div> }

function MediaRow({ icon, label, count, size, total, color }: { icon: React.ReactNode; label: string; count: number; size: number; total: number; color: string }) {
  const pct = total ? Math.round(count / total * 100) : 0
  return <div className="media-row"><div className="media-row-label"><span className="media-dot" style={{ background: color }} />{icon}<span>{label}</span><strong>{pct}%</strong></div><div className="media-track"><span style={{ width: `${pct}%`, background: color }} /></div><small>{count} files · {formatBytes(size)}</small></div>
}

function Empty({ text }: { text: string }) { return <div className="analytics-empty">{text}</div> }
function AnalyticsSkeleton() { return <div className="analytics-view"><div className="skeleton analytics-skeleton" /><div className="analytics-cards">{[1, 2, 3, 4].map((item) => <div className="skeleton metric-card" key={item} />)}</div><div className="analytics-grid"><div className="skeleton chart-panel" /><div className="skeleton chart-panel" /></div></div> }
