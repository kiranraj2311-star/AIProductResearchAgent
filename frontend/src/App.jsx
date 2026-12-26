import { useEffect, useState } from 'react'
import './App.css'
import AuthPage from './components/AuthPage'
import CompareWorkbench from './components/CompareWorkbench'
import DashboardHome from './components/DashboardHome'
import DatasetManager from './components/DatasetManager'
import { IconMenu, IconSparkles } from './components/Icons'
import ReportsHub from './components/ReportsHub'
import SavedComparisons from './components/SavedComparisons'
import SentimentAnalysis from './components/SentimentAnalysis'
import Sidebar from './components/Sidebar'
import {
  api,
  clearAuthSession,
  getStoredToken,
  getStoredUser,
} from './services/api'

const VALID_PAGES = ['dashboard', 'compare', 'sentiment', 'reports', 'saved', 'datasets']

function getPageFromHash() {
  const hash = window.location.hash.replace(/^#\/?/, '').trim()
  return VALID_PAGES.includes(hash) ? hash : 'dashboard'
}

export default function App() {
  const [user, setUser] = useState(() => getStoredUser())
  const [checkingAuth, setCheckingAuth] = useState(Boolean(getStoredToken()))
  const [activePage, setActivePage] = useState(() => getPageFromHash())
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [savedCount, setSavedCount] = useState(0)
  const [compareSeed, setCompareSeed] = useState(null)
  const [compareKey, setCompareKey] = useState(0)
  const [toast, setToast] = useState('')

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 3200)
  }

  // Sync URL hash with active page
  const navigate = (page) => {
    if (!VALID_PAGES.includes(page)) return
    setActivePage(page)
    window.location.hash = `#/${page}`
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  useEffect(() => {
    const onHash = () => setActivePage(getPageFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Listen for 401 unauthorized events from API helper
  useEffect(() => {
    const onUnauth = () => {
      setUser(null)
      showToast('Session expired. Please sign in again.')
    }
    window.addEventListener('researchai:unauthorized', onUnauth)
    return () => window.removeEventListener('researchai:unauthorized', onUnauth)
  }, [])

  // Validate stored token on load
  useEffect(() => {
    const token = getStoredToken()
    if (!token) return
    api.me()
      .then((me) => setUser(me))
      .catch(() => {
        clearAuthSession()
        setUser(null)
      })
      .finally(() => setCheckingAuth(false))
  }, [])

  // Refresh saved comparison badge count
  const refreshSavedCount = () => {
    if (!getStoredToken()) return
    api.listComparisons()
      .then((d) => setSavedCount((d.comparisons || []).length))
      .catch(() => {})
  }

  useEffect(() => {
    if (user) refreshSavedCount()
  }, [user])

  const handleAuthSuccess = (authedUser) => {
    setUser(authedUser)
    navigate('dashboard')
    showToast(`Welcome, ${authedUser.name}!`)
  }

  const handleLogout = async () => {
    try {
      await api.logout()
    } catch {
      // ignore network error during logout
    }
    clearAuthSession()
    setUser(null)
    setCompareSeed(null)
    window.location.hash = '#/login'
  }

  const handleStartCompare = (config) => {
    setCompareSeed(config)
    setCompareKey((k) => k + 1)
    navigate('compare')
  }

  const handleOpenSavedComparison = async (id) => {
    try {
      const saved = await api.getComparison(id)
      setCompareSeed({ savedPayload: saved })
      setCompareKey((k) => k + 1)
      navigate('compare')
    } catch (err) {
      showToast(err.message)
    }
  }

  const handleQuickCompareProduct = (product) => {
    setCompareSeed({
      products: [product.name],
      budget: product.price > 0 ? Math.round(product.price * 1.15) : 0,
      useCase: product.use_cases?.[0] || 'General Use',
      autoRun: false,
    })
    setCompareKey((k) => k + 1)
    navigate('compare')
  }

  if (checkingAuth) {
    return (
      <div className="boot-screen">
        <div className="brand-mark lg">
          <IconSparkles size={24} />
        </div>
        <p>Loading ResearchAI workspace...</p>
      </div>
    )
  }

  if (!user) {
    return (
      <>
        <AuthPage onAuthSuccess={handleAuthSuccess} />
        {toast && <div className="toast">{toast}</div>}
      </>
    )
  }

  return (
    <div className="app-shell">
      <Sidebar
        activePage={activePage}
        onNavigate={navigate}
        user={user}
        onLogout={handleLogout}
        savedCount={savedCount}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="main-area">
        {/* Top bar for mobile & quick status */}
        <header className="topbar no-print">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
            >
              <IconMenu size={20} />
            </button>
            <div className="topbar-breadcrumb">
              <span>ResearchAI</span>
              <span className="sep">/</span>
              <strong>
                {activePage === 'dashboard'
                  ? 'Dashboard'
                  : activePage === 'compare'
                    ? 'Smart Compare'
                    : activePage === 'sentiment'
                      ? 'Sentiment Analysis'
                      : activePage === 'reports'
                        ? 'Report Generator'
                        : activePage === 'saved'
                          ? 'Saved Comparisons'
                          : 'Data & Catalog'}
              </strong>
            </div>
          </div>

          <div className="topbar-right">
            <span className="status-dot-pill">
              <span className="dot" /> API Connected
            </span>
          </div>
        </header>

        <main className="content-wrap">
          {activePage === 'dashboard' && (
            <DashboardHome
              user={user}
              onStartCompare={handleStartCompare}
              onOpenSavedComparison={handleOpenSavedComparison}
              onNavigate={navigate}
            />
          )}

          {activePage === 'compare' && (
            <CompareWorkbench
              key={compareKey}
              seedConfig={compareSeed}
              onComparisonSaved={() => {
                refreshSavedCount()
                showToast('Comparison saved to your library.')
              }}
            />
          )}

          {activePage === 'sentiment' && (
            <SentimentAnalysis onCompareProducts={handleStartCompare} />
          )}

          {activePage === 'saved' && (
            <SavedComparisons
              onOpenSavedComparison={handleOpenSavedComparison}
              onCountChange={setSavedCount}
            />
          )}

          {activePage === 'datasets' && (
            <DatasetManager onQuickCompareProduct={handleQuickCompareProduct} />
          )}

          {activePage === 'reports' && (
            <ReportsHub onOpenSavedComparison={handleOpenSavedComparison} />
          )}
        </main>
      </div>

      {toast && <div className="toast no-print">{toast}</div>}
    </div>
  )
}
