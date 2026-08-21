import { useEffect, useState } from 'react'
import { ArrowUpRight, CalendarDays, ExternalLink, GitFork, Image, LockKeyhole, UploadCloud, Video } from 'lucide-react'
import { api, formatBytes, formatDate } from './api'

type ProfileData = { user: { login: string; name?: string | null; avatar_url: string; html_url: string; type?: string; created_at?: string; public_repos?: number; total_private_repos?: number }; repositories: { total: number; public: number; private: number }; mediaVault: { uploads: number; files: number; totalSize: number } }

type Props = { onAnalytics: () => void; onUpload: () => void }

export default function ProfileView({ onAnalytics, onUpload }: Props) {
  const [data, setData] = useState<ProfileData | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api<ProfileData>('/profile').then(setData).catch((err: Error) => setError(err.message)) }, [])
  if (error) return <InlineError message={error} />
  if (!data) return <ProfileSkeleton />
  const { user, repositories, mediaVault } = data
  return <div className="profile-view">
    <section className="profile-hero panel"><div className="profile-identity"><img className="profile-avatar" src={user.avatar_url} alt={`${user.login} avatar`} /><div><div className="connected-label"><span className="status-dot" /> Connected with GitHub</div><h2>{user.name || user.login}</h2><p>@{user.login} · {user.type || 'User'}</p><a href={user.html_url} target="_blank" rel="noreferrer"><ExternalLink size={14} /> View GitHub profile</a></div></div><div className="profile-meta"><span><CalendarDays size={15} /> Member since {formatDate(user.created_at)}</span><span><GitFork size={15} /> {repositories.public} public · {repositories.private} private repositories</span></div></section>
    <div className="profile-cards"><Metric icon={<GitFork />} label="Repositories" value={repositories.total.toString()} note="Accessible to this account" /><Metric icon={<Image />} label="Files managed" value={mediaVault.files.toString()} note="Successful MediaVault uploads" /><Metric icon={<LockKeyhole />} label="Media storage" value={formatBytes(mediaVault.totalSize)} note="Tracked upload bytes" /><Metric icon={<UploadCloud />} label="Uploads" value={mediaVault.uploads.toString()} note="All recorded upload attempts" /></div>
    <section className="profile-actions"><div><span className="eyebrow">QUICK ACTIONS</span><h2>Keep moving.</h2><p>Jump back into your workspace or inspect the activity behind it.</p></div><div className="action-buttons"><button className="upload-button" onClick={onAnalytics}><GitFork size={16} /> View Analytics <ArrowUpRight size={15} /></button><button className="outline-button" onClick={onUpload}><UploadCloud size={16} /> Upload media</button></div></section>
  </div>
}

function Metric({ icon, label, value, note }: { icon: React.ReactNode; label: string; value: string; note: string }) { return <div className="metric-card panel"><div className="metric-icon">{icon}</div><span>{label}</span><strong>{value}</strong><small>{note}</small></div> }
function ProfileSkeleton() { return <div className="profile-view"><div className="skeleton profile-skeleton" /><div className="profile-cards">{[1, 2, 3, 4].map((item) => <div className="skeleton metric-card" key={item} />)}</div></div> }
function InlineError({ message }: { message: string }) { return <div className="inline-error panel"><strong>Profile unavailable</strong><span>{message}</span></div> }
