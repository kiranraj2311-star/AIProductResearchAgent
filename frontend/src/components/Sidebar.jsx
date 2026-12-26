import {
  IconBookmark,
  IconDatabase,
  IconFileText,
  IconLayout,
  IconLogOut,
  IconMessageSquare,
  IconScale,
  IconSparkles,
  IconX,
} from './Icons'

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: IconLayout },
  { id: 'compare', label: 'Smart Compare', icon: IconScale },
  { id: 'sentiment', label: 'Sentiment Analysis', icon: IconMessageSquare },
  { id: 'reports', label: 'Report Generator', icon: IconFileText },
  { id: 'saved', label: 'Saved Comparisons', icon: IconBookmark },
  { id: 'datasets', label: 'Data & Catalog', icon: IconDatabase },
]

export default function Sidebar({ activePage, onNavigate, user, onLogout, savedCount, open, onClose }) {
  const initials = (user?.name || 'U')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <>
      {open && <div className="sidebar-backdrop" onClick={onClose} />}
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-header">
          <button type="button" className="brand-btn" onClick={() => onNavigate('dashboard')}>
            <div className="brand-mark">
              <IconSparkles size={18} />
            </div>
            <div>
              <span className="brand-wordmark">
                Research<span>AI</span>
              </span>
              <span className="brand-sub-sm">Product Agent</span>
            </div>
          </button>
          <button type="button" className="mobile-close-btn" onClick={onClose} aria-label="Close navigation">
            <IconX size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          <span className="nav-section-label">Workspace</span>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = activePage === item.id
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  onNavigate(item.id)
                  onClose?.()
                }}
              >
                <Icon size={18} />
                <span>{item.label}</span>
                {item.id === 'saved' && savedCount > 0 && (
                  <span className="nav-badge">{savedCount}</span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="user-card">
            <div className="avatar">{initials}</div>
            <div className="user-meta">
              <strong>{user?.name || 'User'}</strong>
              <span>{user?.role || user?.email}</span>
            </div>
          </div>
          <button type="button" className="btn-logout" onClick={onLogout}>
            <IconLogOut size={16} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
    </>
  )
}
