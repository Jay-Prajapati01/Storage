import { useEffect, useState, useRef } from 'react'
import { ArrowLeft, Folder, ChevronDown, CloudUpload, X } from 'lucide-react'
import { api } from '../../shared/api'
import { getQueue, setQueue } from '../../shared/storage'
import { startUpload } from '../uploader'
import type { Repository, Tree, UploadConfig } from '../../shared/types'
import type { Screen } from '../App'

type Props = { user: { login: string }; uploadConfig: UploadConfig | null; navigate: (s: Screen) => void; onBack: () => void; profile: unknown; setProfile: unknown }

export default function UploadMediaView({ user, uploadConfig, navigate, onBack }: Props) {
  const [repos, setRepos] = useState<Repository[]>([])
  const [selectedRepo, setSelectedRepo] = useState<Repository | null>(null)
  const [tree, setTree] = useState<Tree>({ folders: [], files: [] })
  const [folder, setFolder] = useState('')
  const [stagedFiles, setStagedFiles] = useState<File[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const [config, setConfig] = useState<UploadConfig | null>(uploadConfig)
  const [showCommitDialog, setShowCommitDialog] = useState(false)
  const [commitMessage, setCommitMessage] = useState('')
  const [sameMessageForAll, setSameMessageForAll] = useState(true)
  const [perFileMessages, setPerFileMessages] = useState<Record<number, string>>({})
  const [uploading, setUploading] = useState(false)
  const dropRef = useRef<HTMLDivElement>(null)

  useEffect(() => { api<Repository[]>('/repositories').then(setRepos).catch(() => {}) }, [])
  useEffect(() => { if (!config) api<UploadConfig>('/uploads/config').then(setConfig).catch(() => {}) }, [])
  useEffect(() => { if (selectedRepo) api<Tree>(`/repositories/${encodeURIComponent(selectedRepo.owner.login)}/${encodeURIComponent(selectedRepo.name)}/tree`).then(setTree).catch(() => {}) }, [selectedRepo])

  const addFiles = (incoming: FileList | File[]) => {
    const arr = Array.from(incoming)
    const valid = arr.filter((f) => (/^(image|video)\//.test(f.type) || /\.zip$/i.test(f.name)) && (!config || f.size <= config.lfsMax))
    setStagedFiles((c) => [...c, ...valid])
  }

  const openCommitDialog = () => {
    if (!selectedRepo || !folder.trim() || !stagedFiles.length) return
    const total = stagedFiles.length
    const defaultMsg = total === 1
      ? `Upload ${stagedFiles[0].name} via MediaVault`
      : `Upload ${total} files via MediaVault`
    setCommitMessage(defaultMsg)
    setSameMessageForAll(true)
    const initial: Record<number, string> = {}
    stagedFiles.forEach((f, i) => { initial[i] = defaultMsg })
    setPerFileMessages(initial)
    setShowCommitDialog(true)
  }

  const cancelCommitDialog = () => {
    setShowCommitDialog(false)
    setCommitMessage('')
    setPerFileMessages({})
  }

  const startUpload = async () => {
    if (!selectedRepo || !folder.trim() || !stagedFiles.length) return
    if (uploading) return
    setUploading(true)
    try {
      const queue = await getQueue()
      const newItems = stagedFiles.map((f, i) => {
        const perFile = sameMessageForAll ? commitMessage : (perFileMessages[i] ?? '').trim()
        const finalMessage = perFile || `Upload ${f.name} via MediaVault`
        return {
          id: crypto.randomUUID(),
          name: f.name,
          size: f.size,
          fileType: f.type,
          status: 'staged' as const,
          progress: 0,
          strategy: (config && f.size > config.normalGitThreshold ? 'lfs' : 'git') as 'git' | 'lfs',
          repository: selectedRepo.name,
          owner: user.login,
          folder: folder.trim(),
          commitMessage: finalMessage,
        }
      })

      // Hand each file to the service worker (which stores it in the
      // Cache API so it survives any panel/SW restart). The panel then
      // drives the actual upload itself (XHR + progress) — see uploader.ts.
      for (let i = 0; i < stagedFiles.length; i++) {
        const f = stagedFiles[i]
        const buffer = await f.arrayBuffer()
        const itemId = newItems[i].id
        await new Promise<void>((resolve, reject) => {
          chrome.runtime.sendMessage(
            { type: 'STAGE_FILE', itemId, name: f.name, mimeType: f.type || 'application/octet-stream', buffer },
            (resp) => {
              if (resp?.ok) resolve()
              else reject(new Error(resp?.error ?? 'Failed to stage file.'))
            },
          )
        })
      }

      await setQueue([...queue, ...newItems])
      setStagedFiles([])
      setShowCommitDialog(false)
      setCommitMessage('')
      setPerFileMessages({})
      navigate('queue')
      for (const item of newItems) {
        startUploadItem(item.id)
      }
    } finally {
      setUploading(false)
    }
  }

  const startUploadItem = (itemId: string) => {
    startUpload(itemId).catch((e) => console.error('[MediaVault] upload error', e))
  }

  return <div className="mv-view mv-upload">
    <div className="mv-header"><button className="mv-back" onClick={onBack}><ArrowLeft size={20} /></button><h2>Upload Media</h2></div>

    <div className="mv-field"><label>Repository</label>
      <select className="mv-select" value={selectedRepo?.id ?? ''} onChange={(e) => { const r = repos.find((r) => r.id === Number(e.target.value)); setSelectedRepo(r ?? null) }}>
        <option value="">Select repository</option>
        {repos.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
    </div>

    <div className="mv-field"><label>Destination folder</label>
      <div className="mv-folder-input"><Folder size={14} /><input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="e.g. 2025 / Summer" /></div>
      {tree.folders.length > 0 && <div className="mv-folder-list">{tree.folders.slice(0, 8).map((f) => <button key={f} className={`mv-folder-chip ${folder === f ? 'active' : ''}`} onClick={() => setFolder(f)}>{f}</button>)}</div>}
    </div>

    <div ref={dropRef} className={`mv-dropzone ${isDragging ? 'dragging' : ''}`} onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }} onDragLeave={() => setIsDragging(false)} onDrop={(e) => { e.preventDefault(); setIsDragging(false); addFiles(e.dataTransfer.files) }}>
      <CloudUpload size={28} />
      <h3>Drop files here</h3>
      <p>or click to select</p>
      <label className="mv-browse-btn">Browse files<input type="file" multiple accept="image/*,video/*,.zip" onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = '' }} /></label>
      {config && <span className="mv-file-types">Max {Math.round(config.lfsMax / 1024 / 1024 / 1024)} GB per file</span>}
    </div>

    {stagedFiles.length > 0 && <div className="mv-staged">
      <h3>{stagedFiles.length} file{stagedFiles.length > 1 ? 's' : ''} staged</h3>
      <div className="mv-staged-list">{stagedFiles.map((f, i) => <div key={i} className="mv-staged-item"><span>{f.name}</span><small>{(f.size / 1024 / 1024).toFixed(1)} MB</small><button onClick={() => setStagedFiles((c) => c.filter((_, j) => j !== i))}><X size={14} /></button></div>)}</div>
      <button className="mv-btn-primary mv-upload-btn" onClick={openCommitDialog} disabled={!selectedRepo || !folder.trim() || uploading}>Upload {stagedFiles.length} file{stagedFiles.length > 1 ? 's' : ''}</button>
    </div>}

    {showCommitDialog && <div className="mv-modal-backdrop" onClick={cancelCommitDialog}>
      <div className="mv-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mv-modal-header">
          <h3>Customize commit message</h3>
          <button className="mv-icon-btn" onClick={cancelCommitDialog} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="mv-modal-body">
          <div className="mv-modal-summary">
            <div><strong>{stagedFiles.length}</strong> file{stagedFiles.length > 1 ? 's' : ''}</div>
            <div className="mv-modal-path">{selectedRepo?.name} / {folder.trim()}</div>
          </div>

          <div className="mv-mode-toggle">
            <button className={`mv-mode-btn ${sameMessageForAll ? 'active' : ''}`} onClick={() => setSameMessageForAll(true)}>Same for all</button>
            <button className={`mv-mode-btn ${!sameMessageForAll ? 'active' : ''}`} onClick={() => setSameMessageForAll(false)}>Per file</button>
          </div>

          {sameMessageForAll ? (
            <div className="mv-field">
              <label>Commit message</label>
              <textarea
                className="mv-textarea"
                rows={3}
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                placeholder="Upload files via MediaVault"
                maxLength={200}
              />
              <div className="mv-char-count">{commitMessage.length}/200</div>
            </div>
          ) : (
            <div className="mv-per-file-list">
              {stagedFiles.map((f, i) => (
                <div key={i} className="mv-field">
                  <label className="mv-per-file-name">{f.name}</label>
                  <input
                    className="mv-text-input"
                    type="text"
                    value={perFileMessages[i] ?? ''}
                    onChange={(e) => setPerFileMessages((prev) => ({ ...prev, [i]: e.target.value }))}
                    placeholder={`Upload ${f.name}`}
                    maxLength={200}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mv-modal-footer">
          <button className="mv-btn-secondary" onClick={cancelCommitDialog} disabled={uploading}>Cancel</button>
          <button className="mv-btn-primary" onClick={startUpload} disabled={uploading || (sameMessageForAll && !commitMessage.trim())}>
            {uploading ? 'Starting…' : `Start upload (${stagedFiles.length})`}
          </button>
        </div>
      </div>
    </div>}
  </div>
}
