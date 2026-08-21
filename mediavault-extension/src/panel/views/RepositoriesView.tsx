import { useEffect, useState } from 'react'
import { ArrowLeft, RefreshCw, Search, Plus, Lock } from 'lucide-react'
import { api, formatRelativeTime } from '../../shared/api'
import type { Repository, UploadConfig } from '../../shared/types'
import type { Screen } from '../App'

type Props = { user: { login: string }; uploadConfig: UploadConfig | null; navigate: (s: Screen) => void; onBack: () => void; profile: unknown; setProfile: unknown }

export default function RepositoriesView({ navigate, onBack }: Props) {
  const [repos, setRepos] = useState<Repository[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')

  const load = () => { setLoading(true); api<Repository[]>('/repositories').then(setRepos).finally(() => setLoading(false)) }
  useEffect(() => { load() }, [])

  const filtered = repos.filter((r) => r.name.toLowerCase().includes(search.toLowerCase()))

  const create = async () => {
    if (!newName.trim()) return
    try {
      const created = await api<Repository>('/repositories', { method: 'POST', body: JSON.stringify({ name: newName.trim(), private: true }) })
      setRepos((c) => [created, ...c])
      setNewName(''); setCreating(false)
    } catch { /* handled by api */ }
  }

  return <div className="mv-view mv-repos">
    <div className="mv-header"><button className="mv-back" onClick={onBack}><ArrowLeft size={20} /></button><h2>Repositories</h2><button className="mv-icon-btn" onClick={load}><RefreshCw size={18} /></button></div>
    <div className="mv-search"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search repositories..." /></div>
    <div className="mv-repo-list">
      {loading ? <div className="mv-loading-inline">Loading...</div> : filtered.map((repo) => <button key={repo.id} className="mv-repo-row" onClick={() => navigate('upload-media')}>
        {repo.private ? <Lock size={14} className="mv-repo-lock" /> : <span className="mv-repo-dot" />}
        <div className="mv-repo-info"><strong>{repo.name}</strong><small>{repo.private ? 'Private' : 'Public'} · Updated {formatRelativeTime(repo.updated_at)}</small></div>
      </button>)}
      {!loading && !filtered.length && <p className="mv-empty">No repositories found.</p>}
    </div>
    {!creating ? <button className="mv-add-repo" onClick={() => setCreating(true)}><Plus size={16} /> Create private repository</button> : <div className="mv-create-repo"><input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Repository name" onKeyDown={(e) => e.key === 'Enter' && create()} /><button className="mv-btn-primary" onClick={create}>Create</button></div>}
  </div>
}
