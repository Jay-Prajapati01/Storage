import { useEffect, useState, useCallback } from 'react'
import { getToken, setToken, removeToken, getCachedUser, setCachedUser, getPrefs, setPrefs } from '../shared/storage'
import { api } from '../shared/api'
import { getApiUrl } from '../shared/constants'
import { startUpload, pauseUpload } from './uploader'
import type { User, ProfileData, UploadConfig } from '../shared/types'
import BottomNav from './BottomNav'
import HomeView from './views/HomeView'
import RepositoriesView from './views/RepositoriesView'
import UploadMediaView from './views/UploadMediaView'
import UploadQueueView from './views/UploadQueueView'
import HistoryView from './views/HistoryView'
import AnalyticsView from './views/AnalyticsView'
import SettingsView from './views/SettingsView'

export type Screen = 'home' | 'repositories' | 'upload-media' | 'queue' | 'history' | 'analytics' | 'settings'

export default function App() {
  const [screen, setScreen] = useState<Screen>('home')
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [uploadConfig, setUploadConfig] = useState<UploadConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [queueCount, setQueueCount] = useState(0)
  const [prefs, setPrefsState] = useState(getPrefs)
  const [connectStatus, setConnectStatus] = useState<'idle' | 'connecting' | 'error'>('idle')
  const [connectError, setConnectError] = useState('')

  const navigate = useCallback((s: Screen) => setScreen(s), [])

  useEffect(() => {
    ;(async () => {
      await getApiUrl()
      const token = await getToken()
      if (!token) { setLoading(false); return }
      try {
        const me = await api<{ connected: boolean; user?: User }>('/auth/me')
        if (me.connected && me.user) {
          setUser(me.user)
          setCachedUser(me.user)
          const [p, c] = await Promise.all([api<ProfileData>('/profile'), api<UploadConfig>('/uploads/config')])
          setProfile(p)
          setUploadConfig(c)
        } else { await removeToken() }
      } catch {
        const cached = await getCachedUser()
        if (cached) setUser(cached as User)
      }
      setLoading(false)
    })()
  }, [])

  useEffect(() => {
    const interval = setInterval(async () => {
      return new Promise<void>((resolve) => {
        chrome.storage.local.get('uploadQueue', (r) => {
          const queue = r.uploadQueue ?? []
          const active = queue.filter((q: Record<string, unknown>) => q.status === 'uploading' || q.status === 'staged').length
          setQueueCount(active)
          resolve()
        })
      })
    }, 2000)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    const handler = (msg: Record<string, unknown>) => {
      if (msg.type === 'QUEUE_UPDATE' || msg.type === 'OFFSCREEN_DONE') {
        chrome.storage.local.get('uploadQueue', (r) => {
          const queue = r.uploadQueue ?? []
          const active = queue.filter((q: Record<string, unknown>) => q.status === 'uploading' || q.status === 'staged').length
          setQueueCount(active)
        })
      }
    }
    chrome.runtime.onMessage.addListener(handler)
    return () => chrome.runtime.onMessage.removeListener(handler)
  }, [])

  const handleConnect = async () => {
    setConnectStatus('connecting')
    setConnectError('')

    const apiUrl = await getApiUrl()

    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 3000)
      const health = await fetch(`${apiUrl}/health`, { signal: controller.signal })
      clearTimeout(timeout)
      if (!health.ok) throw new Error('unreachable')
    } catch {
      setConnectStatus('error')
      setConnectError("Couldn't reach the MediaVault server. Make sure it's running on " + apiUrl.replace(/\/api$/, '') + ' and try again.')
      return
    }

    const redirectUrl = chrome.identity.getRedirectURL()
    const flowId = crypto.randomUUID().replace(/-/g, '')
    const authUrl = `${apiUrl}/auth/github/extension-start?redirect_uri=${encodeURIComponent(redirectUrl)}&flow_id=${flowId}`

    chrome.identity.launchWebAuthFlow({ url: authUrl, interactive: true }, async (responseUrl) => {
      if (chrome.runtime.lastError) {
        setConnectStatus('error')
        setConnectError('Authorization page could not be loaded. Check your connection and try again.')
        return
      }
      if (!responseUrl) {
        setConnectStatus('error')
        setConnectError('No response from GitHub. Please try connecting again.')
        return
      }
      for (let attempt = 0; attempt < 20; attempt++) {
        await new Promise(r => setTimeout(r, 500))
        try {
          const resp = await fetch(`${apiUrl}/auth/extension/poll/${flowId}`)
          if (resp.status === 200) {
            const data = await resp.json() as { token: string }
            await setToken(data.token)
            const me = await api<{ connected: boolean; user?: User }>('/auth/me')
            if (me.connected && me.user) {
              setUser(me.user)
              setCachedUser(me.user)
              const [p, c] = await Promise.all([api<ProfileData>('/profile'), api<UploadConfig>('/uploads/config')])
              setProfile(p)
              setUploadConfig(c)
            }
            setConnectStatus('idle')
            return
          }
          if (resp.status === 404) {
            setConnectStatus('error')
            setConnectError('The sign-in session expired before it finished. Please try connecting again.')
            return
          }
        } catch {
          // server unreachable during poll — keep waiting, may be temporary
        }
      }
      setConnectStatus('error')
      setConnectError('Timed out waiting for GitHub authorization. Please try connecting again.')
    })
  }

  const handleDisconnect = async () => {
    await api('/auth/extension/revoke', { method: 'POST' }).catch(() => {})
    await removeToken()
    setUser(null)
    setProfile(null)
    setScreen('home')
  }

  const handleLogout = () => { setUser(null); setProfile(null); setScreen('home') }

  const handleStartUpload = useCallback((itemId: string) => {
    startUpload(itemId).catch((e) => console.error('[MediaVault] upload error', e))
  }, [])

  const handlePauseUpload = useCallback((itemId: string) => {
    pauseUpload(itemId)
  }, [])

  if (loading) return <div className="mv-loading"><div className="mv-spinner" /><p>Loading MediaVault...</p></div>

  if (!user) return <div className="mv-connect-screen">
    <div className="mv-connect-card">
      <img src="/mediavault-logo.png" alt="MediaVault" className="mv-connect-logo" />
      <h1>MediaVault</h1>
      <p>Upload your photos and videos straight to your own GitHub repositories.</p>
      <button
        className="mv-btn-primary"
        onClick={handleConnect}
        disabled={connectStatus === 'connecting'}
      >
        {connectStatus === 'connecting' ? (
          <>
            <span className="mv-spinner mv-spinner-sm" /> Connecting to GitHub…
          </>
        ) : connectStatus === 'error' ? (
          'Try again'
        ) : (
          <>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/></svg>
            Connect with GitHub
          </>
        )}
      </button>
      {connectStatus === 'error' && connectError && (
        <div className="mv-connect-error" role="alert">
          <strong>Couldn't connect.</strong>
          <span>{connectError}</span>
        </div>
      )}
      {connectStatus === 'connecting' && (
        <div className="mv-connect-hint">A sign-in window will open in a moment. Keep this popup open.</div>
      )}
      <div className="mv-connect-trust">
        <p><strong>Secure. Private. Yours.</strong></p>
        <p>Your data stays in your GitHub. MediaVault never stores your files.</p>
      </div>
    </div>
  </div>

  const commonProps = { user, profile, uploadConfig, navigate, setProfile }

  return <div className="mv-app">
    <div className="mv-screen">
      {screen === 'home' && <HomeView {...commonProps} />}
      {screen === 'repositories' && <RepositoriesView {...commonProps} onBack={() => navigate('home')} />}
      {screen === 'upload-media' && <UploadMediaView {...commonProps} onBack={() => navigate('home')} />}
      {screen === 'queue' && <UploadQueueView onBack={() => navigate('home')} onStart={handleStartUpload} onPause={handlePauseUpload} />}
      {screen === 'history' && <HistoryView onBack={() => navigate('home')} />}
      {screen === 'analytics' && <AnalyticsView onBack={() => navigate('home')} />}
      {screen === 'settings' && <SettingsView user={user} onDisconnect={handleDisconnect} onLogout={handleLogout} />}
    </div>
    <BottomNav current={screen} queueCount={queueCount} onNavigate={navigate} />
  </div>
}
