import { Home, Clock, Settings, ListChecks } from 'lucide-react'
import type { Screen } from './App'

type Props = { current: Screen; queueCount: number; onNavigate: (s: Screen) => void }

const tabs: Array<{ id: Screen; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'queue', label: 'Queue', icon: ListChecks },
  { id: 'history', label: 'History', icon: Clock },
  { id: 'settings', label: 'Settings', icon: Settings },
]

export default function BottomNav({ current, queueCount, onNavigate }: Props) {
  const isActive = (id: Screen) => {
    if (id === current) return true
    if (id === 'home' && ['repositories', 'upload-media', 'analytics'].includes(current)) return true
    return false
  }

  return <nav className="mv-bottom-nav">
    {tabs.map((tab) => <button key={tab.id} className={`mv-nav-item ${isActive(tab.id) ? 'active' : ''}`} onClick={() => onNavigate(tab.id)}>
      <div className="mv-nav-icon-wrap">
        <tab.icon size={20} />
        {tab.id === 'queue' && queueCount > 0 && <span className="mv-nav-badge">{queueCount}</span>}
      </div>
      <span>{tab.label}</span>
    </button>)}
  </nav>
}
