import { useState, useEffect } from 'react'
import { ArrowLeft, LogOut, Trash2, Moon, Sun } from 'lucide-react'
import { api } from '../../shared/api'
import { getPrefs, setPrefs, clearCache } from '../../shared/storage'
import type { User } from '../../shared/types'
import type { Prefs } from '../../shared/storage'

type Props = { user: User; onDisconnect: () => void; onLogout: () => void }

export default function SettingsView({ user, onDisconnect }: Props) {
  const [prefs, setPrefsState] = useState<Prefs | null>(null)
  const [profileData, setProfileData] = useState<{ created_at?: string; public?: number; private?: number } | null>(null)

  useEffect(() => { getPrefs().then(setPrefsState); api<{ repositories: { public: number; private: number }; user: { created_at?: string } }>('/profile').then((d) => setProfileData({ created_at: d.user.created_at, public: d.repositories.public, private: d.repositories.private })).catch(() => {}) }, [])

  const toggle = async (key: keyof Prefs) => {
    if (!prefs) return
    const updated = { ...prefs, [key]: !prefs[key] }
    setPrefsState(updated)
    await setPrefs({ [key]: updated[key] })
  }

  const handleDisconnect = () => { onDisconnect() }

  const handleClearCache = async () => { await clearCache(); alert('Cache cleared.') }

  return <div className="mv-view mv-settings">
    <div className="mv-header"><h2>Settings</h2></div>

    <section className="mv-settings-card">
      <h3>GitHub Connection</h3>
      <div className="mv-gh-profile">
        <img src={user.avatar_url} alt="" className="mv-gh-avatar" />
        <div className="mv-gh-info">
          <strong>{user.name || user.login}</strong>
          <small>@{user.login}</small>
          {profileData?.created_at && <small>Member since {new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(new Date(profileData.created_at))}</small>}
          {profileData && <small>{profileData.public} public · {profileData.private} private repos</small>}
        </div>
      </div>
      <button className="mv-btn-danger" onClick={handleDisconnect}><LogOut size={16} /> Disconnect GitHub</button>
    </section>

    <section className="mv-settings-card">
      <h3>Upload Preferences</h3>
      <div className="mv-toggle-row"><span>Use Git LFS for large files</span><button className={`mv-toggle ${prefs?.useGitLfs ? 'on' : ''}`} onClick={() => toggle('useGitLfs')}><span className="mv-toggle-knob" /></button></div>
      <div className="mv-toggle-row"><span>Auto-create folders</span><button className={`mv-toggle ${prefs?.autoCreateFolders ? 'on' : ''}`} onClick={() => toggle('autoCreateFolders')}><span className="mv-toggle-knob" /></button></div>
      <div className="mv-toggle-row"><span>Duplicate file check</span><button className={`mv-toggle ${prefs?.checkDuplicates ? 'on' : ''}`} onClick={() => toggle('checkDuplicates')}><span className="mv-toggle-knob" /></button></div>
    </section>

    <section className="mv-settings-card">
      <h3>Appearance</h3>
      <div className="mv-theme-toggle">
        <button className={`mv-theme-btn ${prefs?.theme === 'light' ? 'active' : ''}`} onClick={() => { setPrefsState((p) => p ? { ...p, theme: 'light' } : p); setPrefs({ theme: 'light' }) }}><Sun size={16} /> Light</button>
        <button className={`mv-theme-btn ${prefs?.theme === 'dark' ? 'active' : ''}`} onClick={() => { setPrefsState((p) => p ? { ...p, theme: 'dark' } : p); setPrefs({ theme: 'dark' }) }}><Moon size={16} /> Dark</button>
      </div>
    </section>

    <section className="mv-settings-card">
      <h3>Advanced</h3>
      <button className="mv-btn-secondary" onClick={handleClearCache}><Trash2 size={16} /> Clear Cache</button>
    </section>
  </div>
}
