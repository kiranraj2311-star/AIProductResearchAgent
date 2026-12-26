import { useState } from 'react'
import { api, setAuthSession } from '../services/api'
import {
  IconCheck,
  IconEye,
  IconScale,
  IconShield,
  IconSparkles,
  IconFileText,
} from './Icons'

export default function AuthPage({ onAuthSuccess }) {
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('Product Researcher')
  const [showPwd, setShowPwd] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      let data
      if (mode === 'login') {
        data = await api.login(email.trim(), password)
      } else {
        data = await api.register(name.trim(), email.trim(), password, role)
      }
      setAuthSession(data.access_token, data.user)
      onAuthSuccess(data.user)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleDemoLogin = async () => {
    setError('')
    setLoading(true)
    try {
      const data = await api.login('demo@researchai.app', 'demo1234')
      setAuthSession(data.access_token, data.user)
      onAuthSuccess(data.user)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-hero">
        <div className="auth-brand">
          <div className="brand-mark">
            <IconSparkles size={20} />
          </div>
          <div>
            <span className="brand-wordmark">
              Research<span>AI</span>
            </span>
            <p className="brand-sub">Smart Product Intelligence</p>
          </div>
        </div>

        <div className="auth-hero-copy">
          <span className="pill-badge">AI-Powered Product Research Agent</span>
          <h1>
            Stop jumping across tabs. Make <span>data-backed</span> buying decisions.
          </h1>
          <p>
            Collect product specs from curated catalogs, permitted URLs, or your own CSV/JSON datasets.
            Compare 2–5 products side-by-side, analyze real customer reviews, audit missing or conflicting
            specs, and export research reports in one workspace.
          </p>
        </div>

        <div className="auth-feature-list">
          <div className="auth-feature-item">
            <div className="auth-feat-icon"><IconScale size={18} /></div>
            <div>
              <strong>Weighted Multi-Criteria Comparisons</strong>
              <span>Tune importance sliders for price, performance, durability, battery & reviews live.</span>
            </div>
          </div>
          <div className="auth-feature-item">
            <div className="auth-feat-icon"><IconShield size={18} /></div>
            <div>
              <strong>Review Sentiment & Conflict Auditing</strong>
              <span>Spot frequent pros/cons plus missing or conflicting specifications across sources.</span>
            </div>
          </div>
          <div className="auth-feature-item">
            <div className="auth-feat-icon"><IconFileText size={18} /></div>
            <div>
              <strong>Saved Research & Downloadable Reports</strong>
              <span>Save comparisons per account and export styled HTML/PDF, Markdown, CSV, or JSON.</span>
            </div>
          </div>
        </div>

        <div className="auth-stats-strip">
          <div>
            <strong>150+</strong>
            <span>Pre-indexed products</span>
          </div>
          <div>
            <strong>70+</strong>
            <span>Major brands</span>
          </div>
          <div>
            <strong>4</strong>
            <span>Report export formats</span>
          </div>
        </div>
      </div>

      <div className="auth-panel">
        <div className="auth-card">
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={mode === 'login' ? 'active' : ''}
              onClick={() => { setMode('login'); setError('') }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={mode === 'register' ? 'active' : ''}
              onClick={() => { setMode('register'); setError('') }}
            >
              Create Account
            </button>
          </div>

          <h2>{mode === 'login' ? 'Welcome back' : 'Start researching smarter'}</h2>
          <p className="muted">
            {mode === 'login'
              ? 'Sign in to access your dashboard, saved comparisons, and uploaded datasets.'
              : 'Create a free account to save comparisons and generate downloadable reports.'}
          </p>

          {error && <div className="alert alert-error">{error}</div>}

          <form onSubmit={handleSubmit} className="auth-form">
            {mode === 'register' && (
              <>
                <div className="field">
                  <label htmlFor="auth-name">Full Name</label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Priya Sharma"
                  />
                </div>
                <div className="field">
                  <label htmlFor="auth-role">Primary Persona</label>
                  <select id="auth-role" value={role} onChange={(e) => setRole(e.target.value)}>
                    <option>Student</option>
                    <option>Product Researcher</option>
                    <option>Software Professional</option>
                    <option>Gamer</option>
                    <option>Content Creator</option>
                  </select>
                </div>
              </>
            )}

            <div className="field">
              <label htmlFor="auth-email">Email Address</label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
              />
            </div>

            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <div className="input-with-btn">
                <input
                  id="auth-password"
                  type={showPwd ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                />
                <button
                  type="button"
                  className="ghost-icon-btn"
                  onClick={() => setShowPwd((v) => !v)}
                  title={showPwd ? 'Hide password' : 'Show password'}
                  aria-label="Toggle password visibility"
                >
                  <IconEye size={16} />
                </button>
              </div>
            </div>

            <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
              {loading
                ? mode === 'login'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'login'
                  ? 'Sign In to Dashboard'
                  : 'Create Free Account'}
            </button>
          </form>

          <div className="divider"><span>OR</span></div>

          <button
            type="button"
            className="btn btn-secondary btn-full demo-btn"
            onClick={handleDemoLogin}
            disabled={loading}
          >
            <IconSparkles size={16} />
            Continue with Demo Account
          </button>

          <div className="demo-hint">
            <IconCheck size={14} />
            <span>
              Demo credentials: <code>demo@researchai.app</code> / <code>demo1234</code>
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
