import { ChangeEvent, DragEvent, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowUpRight, Check, ChevronDown, CloudUpload, Copy, FileArchive, FileImage, FileVideo, Folder, GitFork, History, Image as ImageIcon, LogOut, Play, Plus, Search, Settings2, ShieldCheck, Sparkles, UploadCloud, X, Zap } from 'lucide-react'
import { api } from './api'
import ProfileView from './ProfileView'
import AnalyticsView from './AnalyticsView'
import HistoryView from './HistoryView'
import LandingPage from './LandingPage'

type User = { login: string; name?: string | null; avatar_url: string }
type Repository = { id: number; name: string; full_name: string; owner: { login: string }; private: boolean; permissions?: { push?: boolean }; size: number }
type Tree = { folders: string[]; files: Array<{ path: string; size: number }> }
type UploadItem = { id: number; file: File; status: 'ready' | 'uploading' | 'done' | 'duplicate' | 'skipped' | 'failed' | 'rejected'; progress: number; strategy: 'git' | 'lfs'; rejectReason?: string }
type UploadConfig = { normalGitThreshold: number; normalGitMax: number; lfsMax: number; batchMaxBytes: number }
type Modal = 'folder' | 'repository' | 'duplicates' | 'settings' | 'commit' | null
type UploadResultItem = { name: string; status: string; reason?: string; code?: string; commitSha?: string }
type UploadError = { message: string; files: Array<{ name: string; reason: string }>; destination: string }

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [repositories, setRepositories] = useState<Repository[]>([])
  const [repository, setRepository] = useState<Repository | null>(null)
  const [tree, setTree] = useState<Tree>({ folders: [], files: [] })
  const [queue, setQueue] = useState<UploadItem[]>([])
  const [folder, setFolder] = useState('')
  const [repositorySearch, setRepositorySearch] = useState('')
  const [newRepository, setNewRepository] = useState('')
  const [creatingRepository, setCreatingRepository] = useState(false)
  const [newFolder, setNewFolder] = useState('')
  const [duplicates, setDuplicates] = useState<string[]>([])
  const [modal, setModal] = useState<Modal>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [toast, setToast] = useState('')
  const [uploadError, setUploadError] = useState<UploadError | null>(null)
  const [loading, setLoading] = useState(true)
  const [uploadConfig, setUploadConfig] = useState<UploadConfig>({ normalGitThreshold: 50 * 1024 * 1024, normalGitMax: 100 * 1024 * 1024, lfsMax: 2 * 1024 * 1024 * 1024, batchMaxBytes: 1.8 * 1024 * 1024 * 1024 })
  const [section, setSection] = useState<'upload' | 'profile' | 'analytics' | 'history'>(() => window.location.pathname === '/profile' ? 'profile' : window.location.pathname === '/analytics' ? 'analytics' : window.location.pathname === '/history' ? 'history' : 'upload')
  const [accountOpen, setAccountOpen] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('mv-theme') as 'light' | 'dark') || 'light')
  const [commitMessage, setCommitMessage] = useState('')

  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); localStorage.setItem('mv-theme', theme) }, [theme])

  useEffect(() => { const authResult = new URLSearchParams(window.location.search).get('auth'); if (authResult === 'error') setToast('GitHub authorization was not completed. Please try again.'); if (authResult) window.history.replaceState({}, '', window.location.pathname); api<{ connected: boolean; user?: User }>('/auth/status').then(async (status) => { if (status.connected && status.user) { setUser(status.user); setRepositories(await api<Repository[]>('/repositories')) } }).catch(showError).finally(() => setLoading(false)) }, [])
  useEffect(() => { if (!repository) return; api<Tree>(`/repositories/${encodeURIComponent(repository.owner.login)}/${encodeURIComponent(repository.name)}/tree`).then(setTree).catch(showError) }, [repository])
  useEffect(() => { api<UploadConfig>('/uploads/config').then(setUploadConfig).catch(showError) }, [])
  useEffect(() => { const handlePopState = () => { const p = window.location.pathname; setSection(p === '/profile' ? 'profile' : p === '/analytics' ? 'analytics' : p === '/history' ? 'history' : 'upload') }; window.addEventListener('popstate', handlePopState); return () => window.removeEventListener('popstate', handlePopState) }, [])

  const filteredRepositories = useMemo(() => repositories.filter((item) => item.name.toLowerCase().includes(repositorySearch.toLowerCase())), [repositories, repositorySearch])
  const readyItems = queue.filter((item) => ['ready', 'duplicate', 'failed'].includes(item.status) && !item.rejectReason)
  const totalSize = queue.reduce((sum, item) => sum + item.file.size, 0) / 1024 / 1024
  const showError = (error: Error) => setToast(error.message)
  const navigateSection = (next: 'upload' | 'profile' | 'analytics' | 'history') => { setSection(next); window.history.pushState({}, '', next === 'upload' ? '/' : `/${next}`) }

  function addFiles(incoming: FileList | File[]) {
    const allFiles = Array.from(incoming)
    const ready: UploadItem[] = []
    const rejected: UploadItem[] = []
    let nextId = Date.now()
    for (const file of allFiles) {
      const isImageOrVideo = /^(image|video)\//.test(file.type)
      const isZip = /\.zip$/i.test(file.name)
      if (!isImageOrVideo && !isZip) {
        rejected.push({ id: nextId++, file, status: 'rejected', progress: 0, strategy: 'git', rejectReason: `File type not supported — only images, videos, and .zip allowed` })
      } else if (file.size > uploadConfig.lfsMax) {
        rejected.push({ id: nextId++, file, status: 'rejected', progress: 0, strategy: 'git', rejectReason: `File exceeds the ${Math.round(uploadConfig.lfsMax / 1024 / 1024 / 1024)} GB limit — this file is ${(file.size / 1024 / 1024 / 1024).toFixed(1)} GB` })
      } else {
        ready.push({ id: nextId++, file, status: 'ready', progress: 0, strategy: file.size > uploadConfig.normalGitThreshold ? 'lfs' : 'git' })
      }
    }
    if (ready.length) setQueue((current) => [...current, ...ready])
    if (rejected.length) setQueue((current) => [...current, ...rejected])
    if (rejected.length && !ready.length) setToast(`${rejected.length} file${rejected.length > 1 ? 's' : ''} rejected — see queue for details`)
    else if (rejected.length) setToast(`${ready.length} added, ${rejected.length} rejected`)
    else if (ready.length) setToast(`${ready.length} file${ready.length > 1 ? 's' : ''} added to your queue`)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) { event.preventDefault(); setIsDragging(false); addFiles(event.dataTransfer.files) }
  function handlePicker(event: ChangeEvent<HTMLInputElement>) { if (event.target.files) addFiles(event.target.files); event.target.value = '' }
  function connect() { window.location.href = '/api/auth/github' }
  async function disconnect() { await api('/auth/logout', { method: 'POST' }); setUser(null); setRepositories([]); setRepository(null); setQueue([]); setToast('GitHub disconnected') }

  async function createRepository() {
    if (!newRepository.trim()) return
    try { const created = await api<Repository>('/repositories', { method: 'POST', body: JSON.stringify({ name: newRepository.trim(), private: true }) }); setRepositories((current) => [created, ...current]); setRepository(created); setNewRepository(''); setCreatingRepository(false); setModal(null); setToast('Private repository created') } catch (error) { showError(error as Error) }
  }

  async function beginUpload() {
    if (!repository || !user) { setToast('Connect GitHub and choose a repository first.'); return }
    if (!readyItems.length || !folder.trim()) { setToast('Choose a destination folder and add at least one file.'); return }
    setCommitMessage('')
    setModal('commit')
  }

  async function confirmUpload() {
    setModal(null)
    setIsUploading(true); setQueue((current) => current.map((item) => readyItems.some((ready) => ready.id === item.id) ? { ...item, status: 'uploading' } : item))
    try {
      if (readyItems.some((item) => item.strategy === 'lfs')) { const lfs = await api<{ enabled: boolean; message?: string }>(`/repositories/${encodeURIComponent(repository!.owner.login)}/${encodeURIComponent(repository!.name)}/lfs`); if (!lfs.enabled) throw new Error(lfs.message ?? 'Git LFS is not available for this repository.') }
      const result = await api<{ duplicates: string[] }>(`/repositories/${encodeURIComponent(repository!.owner.login)}/${encodeURIComponent(repository!.name)}/check-duplicates`, { method: 'POST', body: JSON.stringify({ path: folder, names: readyItems.map((item) => item.file.name) }) })
      if (result.duplicates.length) { setDuplicates(result.duplicates); setQueue((current) => current.map((item) => result.duplicates.includes(item.file.name) ? { ...item, status: 'duplicate' } : item)); setModal('duplicates'); setIsUploading(false); return }
      await uploadItems(readyItems, false, [])
    } catch (error) { failUploading(error as Error) }
  }

  async function continueDuplicateUpload(replace: boolean) {
    setModal(null); setIsUploading(true)
    const items = readyItems
    try { await uploadItems(items, replace, duplicates) } catch (error) { failUploading(error as Error) }
  }

  async function uploadItems(items: UploadItem[], overwrite: boolean, duplicateNames: string[]) {
    if (!repository || !user) return
    const batches: UploadItem[][] = []
    for (const item of items) { const current = batches.at(-1); if (!current || current.reduce((sum, entry) => sum + entry.file.size, 0) + item.file.size > uploadConfig.batchMaxBytes) batches.push([item]); else current.push(item) }
    const allFailed: Array<{ name: string; reason: string }> = []
    for (const batch of batches) {
      try {
        const results = await uploadMultipart(batch, overwrite, (progress) => setQueue((current) => current.map((item) => batch.some((entry) => entry.id === item.id) ? { ...item, progress } : item)))
        const resultMap = new Map(results.map((r) => [r.name, r]))
        setQueue((current) => current.map((item) => {
          if (!batch.some((entry) => entry.id === item.id)) return item
          const result = resultMap.get(item.file.name)
          if (result?.status === 'uploaded') return { ...item, status: 'done', progress: 100 }
          if (result?.status === 'skipped') return { ...item, status: 'skipped', progress: 100 }
          if (result?.status === 'failed' || result?.status === 'rejected') return { ...item, status: 'failed', progress: 0, rejectReason: result.reason }
          return { ...item, status: 'done', progress: 100 }
        }))
        for (const r of results) { if (r.status === 'failed' || r.status === 'rejected') allFailed.push({ name: r.name, reason: r.reason ?? 'Upload failed' }) }
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Upload failed'
        for (const item of batch) allFailed.push({ name: item.file.name, reason: msg })
        setQueue((current) => current.map((item) => batch.some((entry) => entry.id === item.id) ? { ...item, status: 'failed', rejectReason: msg } : item))
      }
    }
    if (allFailed.length) setUploadError({ message: `${allFailed.length} file${allFailed.length > 1 ? 's' : ''} failed`, files: allFailed, destination: `${repository?.name} / ${folder}` })
    else setToast(`${items.length} uploaded in ${batches.length} batch${batches.length === 1 ? '' : 'es'}`)
    setIsUploading(false)
  }

  function uploadMultipart(items: UploadItem[], overwrite: boolean, onProgress: (progress: number) => void) {
    return new Promise<UploadResultItem[]>((resolve, reject) => { const form = new FormData(); form.append('owner', user?.login ?? ''); form.append('repository', repository?.name ?? ''); form.append('path', folder); form.append('overwrite', String(overwrite)); if (commitMessage.trim()) form.append('commitMessage', commitMessage.trim()); for (const item of items) form.append('files', item.file, item.file.name); const request = new XMLHttpRequest(); request.open('POST', '/api/uploads'); request.withCredentials = true; request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100)) }; request.onload = () => { if (request.status >= 200 && request.status < 300) { try { const body = JSON.parse(request.responseText); resolve(body.results ?? []) } catch { resolve([]) } } else { try { const body = JSON.parse(request.responseText); reject(new Error(body.message ?? 'GitHub upload failed.')) } catch { reject(new Error('Network error — could not reach the server.')) } } }; request.onerror = () => reject(new Error('Network error — could not reach the server.')); request.send(form) })
  }

  function failUploading(error: Error) { const failedFiles = queue.filter((item) => item.status === 'uploading' || item.status === 'ready' || item.status === 'duplicate').map((item) => ({ name: item.file.name, reason: item.rejectReason ?? error.message })); setQueue((current) => current.map((item) => item.status === 'uploading' ? { ...item, status: 'failed' } : item)); setIsUploading(false); setUploadError({ message: error.message, files: failedFiles, destination: `${repository?.name ?? 'Selected repository'} / ${folder || 'no selected folder'}` }) }
  function selectFolder(value: string) { setFolder(value); setModal(null) }

  if (loading) return <div className="auth-screen"><Brand tagline /><p>Checking your secure session...</p></div>
  if (!user) return <LandingPage onConnect={connect} />

  return <div className="app-shell">
    <aside className="sidebar"><Brand /><nav className="main-nav"><button className={`nav-item ${section === 'upload' ? 'active' : ''}`} onClick={() => navigateSection('upload')}><UploadCloud size={18} /> Upload</button><button className={`nav-item ${section === 'history' ? 'active' : ''}`} onClick={() => navigateSection('history')}><History size={18} /> History</button><button className={`nav-item ${section === 'profile' ? 'active' : ''}`} onClick={() => navigateSection('profile')}><Sparkles size={18} /> Profile</button><button className={`nav-item ${section === 'analytics' ? 'active' : ''}`} onClick={() => navigateSection('analytics')}><Zap size={18} /> Analytics</button></nav><div className="sidebar-bottom"><button className="nav-item" onClick={() => setModal('settings')}><Settings2 size={18} /> Settings</button><div className="user-chip"><img className="avatar-image" src={user.avatar_url} alt="" /><div><strong>{user.name || user.login}</strong><small>@{user.login}</small></div><button className="logout-inline" onClick={disconnect} aria-label="Disconnect GitHub"><LogOut size={15} /></button></div></div></aside>
    <main className="main-content"><header className="topbar"><div className="breadcrumb"><span>Workspace</span><ChevronDown size={14} /><strong>Upload media</strong></div><div className="topbar-actions"><span className="secure"><ShieldCheck size={15} /> GitHub session active</span><button className="icon-button" onClick={disconnect} aria-label="Disconnect GitHub"><LogOut size={17} /></button></div></header>
      <div className="page-content"><div className="page-heading"><div><div className="eyebrow"><Zap size={14} /> {section === 'upload' ? `${user.login.toUpperCase()}'S MEDIA WORKSPACE` : section === 'history' ? 'ACTIVITY LOG' : section.toUpperCase()}</div><h1>{section === 'upload' ? <>Bring your moments <em>home.</em></> : section === 'history' ? <>Every action, <em>tracked.</em></> : section === 'profile' ? <>Your account, <em>at a glance.</em></> : <>See your media <em>clearly.</em></>}</h1><p>{section === 'upload' ? 'Upload directly to a repository you can write to, beautifully organized and entirely yours.' : section === 'history' ? 'Every upload, skip, failure, and repository creation — grouped by day.' : section === 'profile' ? 'Your authenticated GitHub identity and MediaVault activity in one place.' : 'Real GitHub repository data and MediaVault upload activity, kept distinct.'}</p></div><div className="account-area"><button className="connected-badge account-trigger" onClick={() => setAccountOpen(!accountOpen)}><img className="mini-avatar" src={user.avatar_url} alt="" /><span>{user.login}</span><ChevronDown size={15} /></button>{accountOpen && <div className="account-menu"><img src={user.avatar_url} alt="" /><strong>{user.name || user.login}</strong><small>@{user.login}</small><span className="menu-status"><span className="status-dot" /> GitHub connected</span><button onClick={() => { navigateSection('profile'); setAccountOpen(false) }}>View Profile</button><button onClick={() => { navigateSection('analytics'); setAccountOpen(false) }}>Analytics</button><button onClick={() => { navigateSection('history'); setAccountOpen(false) }}>History</button><button className="menu-disconnect" onClick={disconnect}><LogOut size={14} /> Disconnect GitHub</button></div>}</div></div>
        {section === 'profile' && <ProfileView onAnalytics={() => setSection('analytics')} onUpload={() => setSection('upload')} />}
        {section === 'analytics' && <AnalyticsView />}
        {section === 'history' && <HistoryView />}
        {section === 'upload' && <>
        <div className="analytics-strip"><div><strong>{repositories.length}</strong><span>Writable repositories</span></div><div><strong>{tree.files.length}</strong><span>Files in destination</span></div><div><strong>{queue.length}</strong><span>Files in queue</span></div><div><strong>{totalSize.toFixed(1)} MB</strong><span>Pending transfer</span></div></div><section className="workspace-grid"><div className="upload-panel panel"><div className="panel-heading"><div><h2>New upload</h2><p>Choose a destination, then drop your files below.</p></div><span className="step-pill">LIVE GITHUB</span></div>
          <div className="destination-row"><div className="field-group"><label>Repository</label><div className="select-wrap"><button className="select-button" onClick={() => setModal('repository')} disabled={!repositories.length}><span className="repo-dot coral" /><span>{repository?.name ?? 'Select repository'}</span><small>{repository ? (repository.private ? 'Private' : 'Public') : `${repositories.length} available`}</small><ChevronDown size={16} /></button></div></div><div className="field-group"><label>Folder path</label><div className="path-input"><Folder size={16} /><input value={folder} onChange={(event) => setFolder(event.target.value)} placeholder="e.g. 2025 / Summer trips" /><button aria-label="Choose folder" onClick={() => setModal('folder')}><ChevronDown size={15} /></button></div></div></div>
          <label className="overwrite-toggle"><input type="checkbox" checked={false} readOnly /> Duplicate files will ask before replacing</label>
          <div className={`dropzone ${isDragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setIsDragging(true) }} onDragLeave={() => setIsDragging(false)} onDrop={handleDrop}><div className="drop-icon"><CloudUpload size={25} /></div><h3>Drop your files here</h3><p>or choose files from your device</p><label className="browse-button"><ImageIcon size={16} /> Browse files<input type="file" multiple accept="image/*,video/*" onChange={handlePicker} /></label><span className="file-types">JPG, PNG, HEIC, MP4, MOV, ZIP · Git LFS for files over {Math.round(uploadConfig.normalGitThreshold / 1024 / 1024)} MB · max {Math.round(uploadConfig.lfsMax / 1024 / 1024 / 1024)} GB</span></div>
          <div className="queue-header"><div><h3>Upload queue <span>{queue.length}</span></h3><p>{queue.filter((item) => item.status === 'done').length} completed · {tree.files.length} files already in this folder</p></div><button className="clear-button" onClick={() => setQueue([])} disabled={!queue.length}>Clear all</button></div>
          <div className="file-list">{queue.map((item) => <div className="file-row" key={item.id}><div className={`file-preview ${item.file.type.startsWith('video') ? 'video' : /\.zip$/i.test(item.file.name) ? 'archive' : 'image'}`}>{item.file.type.startsWith('video') ? <><FileVideo size={21} /><span className="play-dot"><Play size={9} fill="currentColor" /></span></> : /\.zip$/i.test(item.file.name) ? <FileArchive size={21} /> : <FileImage size={21} />}</div><div className="file-details"><strong>{item.file.name}</strong><span>{(item.file.size / 1024 / 1024).toFixed(1)} MB · {item.file.type.startsWith('video') ? 'Video' : /\.zip$/i.test(item.file.name) ? 'Archive' : 'Image'}</span>{item.status === 'rejected' && item.rejectReason && <span className="reject-reason">{item.rejectReason}</span>}{item.status === 'uploading' && <div className="mini-progress"><span style={{ width: '72%' }} /></div>}</div><div className={`file-status ${item.status}`}>{item.status === 'ready' && 'Ready'}{item.status === 'uploading' && 'Uploading'}{item.status === 'done' && <><Check size={13} /> Uploaded</>}{item.status === 'duplicate' && <><Copy size={13} /> Duplicate</>}{item.status === 'skipped' && 'Skipped'}{item.status === 'failed' && <><AlertTriangle size={13} /> Failed</>}{item.status === 'rejected' && <><AlertTriangle size={13} /> Rejected</>}</div>{item.status !== 'done' && item.status !== 'skipped' && <button className="remove-button" onClick={() => setQueue((current) => current.filter((file) => file.id !== item.id))} aria-label={`Remove ${item.file.name}`}><X size={16} /></button>}</div>)}</div>
          <div className="upload-footer"><div className="upload-summary"><strong>{totalSize.toFixed(1)} MB</strong><span> across {queue.length} file{queue.length === 1 ? '' : 's'}</span></div><button className="upload-button" onClick={beginUpload} disabled={isUploading || !repository || !folder.trim()}>{isUploading ? 'Uploading to GitHub...' : <><CloudUpload size={17} /> Upload to GitHub <ArrowUpRight size={16} /></>}</button></div>
        </div><aside className="right-column"><div className="insight-card panel"><div className="insight-art"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit-core"><GitFork size={22} /></div></div><div className="insight-copy"><span className="eyebrow">CONNECTED ACCOUNT</span><h2>{user.login}'s cabinet.</h2><p>Only repositories where this GitHub account has write access appear here.</p><div className="privacy-line"><ShieldCheck size={16} /><span>Protected by your GitHub session</span></div></div></div><div className="history-panel panel"><div className="panel-heading compact"><div><h2>Destination folders</h2><p>{repository ? `${tree.folders.length} folders · ${tree.files.length} files` : 'Select a repository'}</p></div><Folder size={17} color="#FF6B4A" /></div><div className="history-list">{tree.folders.map((item) => <button className="folder-row" key={item} onClick={() => setFolder(item)}><Folder size={16} /><span>{item}</span><ArrowUpRight size={14} /></button>)}{repository && !tree.folders.length && <p className="empty-copy">No folders yet. Type a new path to create one when you upload.</p>}</div></div></aside></section></>}
        <footer className="app-footer"><Brand /><span className="footer-tagline">Your memories, your GitHub.</span></footer>{toast && <Toast message={toast} clear={() => setToast('')} />}</div>
    </main>
    {modal === 'repository' && <ModalShell title="Choose repository" close={() => setModal(null)}><div className="modal-search"><Search size={15} /><input autoFocus value={repositorySearch} onChange={(event) => setRepositorySearch(event.target.value)} placeholder="Find a writable repository" /></div><div className="modal-list">{filteredRepositories.map((item) => <button className="modal-option" key={item.id} onClick={() => { setRepository(item); setFolder(''); setModal(null) }}><span className="repo-dot coral" /><span><strong>{item.name}</strong><small>{item.private ? 'Private' : 'Public'} · {item.size} KB</small></span>{item.id === repository?.id && <Check size={15} />}</button>)}</div><button className="modal-secondary" onClick={() => { setCreatingRepository(true); setNewRepository('') }}><Plus size={15} /> Create private repository</button>{creatingRepository && <div className="modal-create"><input autoFocus value={newRepository} onChange={(event) => setNewRepository(event.target.value)} placeholder="Repository name" /><button className="upload-button" onClick={createRepository}>Create</button></div>}</ModalShell>}
    {modal === 'folder' && <ModalShell title="Choose destination folder" close={() => setModal(null)}><div className="folder-tree">{tree.folders.length ? tree.folders.map((item) => <button className={`folder-option ${folder === item ? 'selected' : ''}`} key={item} onClick={() => selectFolder(item)}><Folder size={16} />{item}</button>) : <div className="modal-empty"><img src="/mediavault-logo.png" alt="" /><strong>No folders yet</strong><span>Create a destination path below and GitHub will create it with your upload.</span></div>}</div><div className="modal-create"><input value={newFolder} onChange={(event) => setNewFolder(event.target.value)} placeholder="New folder path, e.g. 2025 / Travel" /><button className="upload-button" onClick={() => newFolder.trim() && selectFolder(newFolder.trim())}>Use path</button></div><div className="modal-actions"><button className="modal-secondary" onClick={() => setModal(null)}>Cancel</button></div></ModalShell>}
    {modal === 'duplicates' && <ModalShell title="Files already exist" close={() => setModal(null)}><p className="modal-lead">These files already exist in <strong>{folder}</strong>.</p><ul className="duplicate-list">{duplicates.map((name) => <li key={name}>{name}</li>)}</ul><p className="modal-question">What would you like to do?</p><div className="choice-list"><label><input type="radio" name="duplicate-choice" defaultChecked /> Skip existing files</label><label><input type="radio" name="duplicate-choice" /> Replace existing files</label></div><div className="modal-actions"><button className="modal-secondary" onClick={() => { setModal(null); setIsUploading(false) }}>Cancel</button><button className="upload-button" onClick={() => continueDuplicateUpload(false)}>Skip and upload</button><button className="upload-button replace-button" onClick={() => continueDuplicateUpload(true)}>Replace and upload</button></div></ModalShell>}
    {modal === 'settings' && <ModalShell title="Settings" close={() => setModal(null)}><div className="settings-section"><h3 className="settings-label">Appearance</h3><p className="settings-desc">Choose how MediaVault looks on your device.</p><div className="theme-grid"><button className={`theme-card ${theme === 'light' ? 'active' : ''}`} onClick={() => setTheme('light')}><div className="theme-swatch-group"><span className="theme-swatch" style={{ background: '#f6f3ee' }} /><span className="theme-swatch" style={{ background: '#fff' }} /><span className="theme-swatch" style={{ background: '#FF6B4A' }} /></div><span className="theme-card-label">Light</span></button><button className={`theme-card ${theme === 'dark' ? 'active' : ''}`} onClick={() => setTheme('dark')}><div className="theme-swatch-group"><span className="theme-swatch" style={{ background: '#081416' }} /><span className="theme-swatch" style={{ background: '#0d1f22' }} /><span className="theme-swatch" style={{ background: '#FF6B4A' }} /></div><span className="theme-card-label">Dark</span></button></div></div></ModalShell>}
    {modal === 'commit' && <ModalShell title="Commit message" close={() => setModal(null)}><p className="modal-lead">Describe what you are uploading to <strong>{repository?.name}</strong> / <strong>{folder}</strong>.</p><div className="commit-input-wrap"><input autoFocus className="commit-input" value={commitMessage} onChange={(e) => setCommitMessage(e.target.value)} placeholder={`e.g. Add summer photos from July 2025`} onKeyDown={(e) => { if (e.key === 'Enter') confirmUpload() }} /><span className="commit-hint">{commitMessage.trim() ? `${commitMessage.trim().length} characters` : 'Leave empty for auto-generated message'}</span></div><div className="modal-actions"><button className="modal-secondary" onClick={() => setModal(null)}>Cancel</button><button className="upload-button" onClick={confirmUpload}><CloudUpload size={17} /> Upload {readyItems.length} file{readyItems.length === 1 ? '' : 's'}</button></div></ModalShell>}
    {uploadError && <UploadErrorModal error={uploadError} close={() => setUploadError(null)} retry={() => { setUploadError(null); void beginUpload() }} />}
  </div>
}

function ModalShell({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) { return <div className="modal-backdrop" role="presentation"><div className="modal" role="dialog" aria-modal="true" aria-label={title}><div className="modal-header"><h2>{title}</h2><button onClick={close} aria-label="Close"><X size={17} /></button></div>{children}</div></div> }
function Brand({ tagline = false }: { tagline?: boolean }) { return <div className={tagline ? 'brand-lockup with-tagline' : 'brand-lockup'}><div className="brand"><img className="brand-icon" src="/mediavault-logo.png" alt="" /><span className="wordmark"><span className="wordmark-media">Media</span><span className="wordmark-vault">Vault</span></span></div>{tagline && <span className="tagline">Your memories, your GitHub.</span>}</div> }
function Toast({ message, clear }: { message: string; clear: () => void }) { return <div className="toast"><Check size={16} /><span>{message}</span><button onClick={clear}><X size={14} /></button></div> }
function UploadErrorModal({ error, close, retry }: { error: UploadError; close: () => void; retry: () => void }) { return <div className="modal-backdrop" role="presentation"><div className="modal upload-error-modal" role="dialog" aria-modal="true" aria-label="Upload failed"><div className="modal-header"><h2><AlertTriangle size={18} /> Upload failed</h2><button onClick={close} aria-label="Close"><X size={17} /></button></div><div className="upload-error-icon"><AlertTriangle size={23} /></div><p className="modal-lead">{error.message}</p><div className="error-context"><span><b>Destination</b>{error.destination}</span></div>{error.files.length > 0 && <div className="error-file-list"><strong>Failed files</strong><ul>{error.files.map((f, i) => <li key={i}><span className="error-file-name">{f.name}</span><span className="error-file-reason">{f.reason}</span></li>)}</ul></div>}<div className="modal-actions"><button className="modal-secondary" onClick={close}>Close</button><button className="upload-button" onClick={retry}><RefreshIcon /> Retry failed files</button></div></div></div> }
function RefreshIcon() { return <span className="retry-icon">↻</span> }

export default App
