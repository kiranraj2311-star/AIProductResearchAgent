import { useEffect, useRef, useState } from 'react'
import { api, formatINR } from '../services/api'
import { IconArrowRight, IconSparkles, IconZap } from './Icons'

const SMART_PROMPTS = [
  'Best laptop under ₹80k for coding students with long battery life',
  'Compare iPhone 16 vs Samsung Galaxy S25 vs OnePlus 13R under 80000',
  'Best gaming laptop under 1.2 lakh with RTX 4060',
  'Best ANC headphones under ₹30k for office work',
  'Best smartwatch under 18k with long battery',
  'Best accessories for MacBook setup under ₹10k',
]

export default function AIQuerySpotlight({ onRunQuery, title = 'Ask ResearchAI Anything', subtitle = 'Describe your budget, intended use, or product names in plain English — our AI parses requirements and selects matching products automatically.' }) {
  const [query, setQuery] = useState('')
  const [preview, setPreview] = useState(null)
  const [parsing, setParsing] = useState(false)
  const [parseError, setParseError] = useState('')
  const inputRef = useRef(null)

  // Keyboard shortcut: Ctrl+K / Cmd+K focuses the AI query bar
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handlePreviewIntent = async (textOverride) => {
    const q = (textOverride !== undefined ? textOverride : query).trim()
    if (q.length < 3) {
      setParseError('Enter at least 3 characters describing what you want.')
      return
    }
    setParsing(true)
    setParseError('')
    try {
      const data = await api.parseQuery(q)
      setPreview(data)
    } catch (err) {
      setParseError(err.message)
    } finally {
      setParsing(false)
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!query.trim()) {
      setParseError('Type a question or click one of the smart prompt chips below.')
      return
    }
    setParseError('')
    onRunQuery(query.trim())
  }

  return (
    <section className="ai-spotlight" aria-label="AI Product Query Assistant">
      <div className="ai-spotlight-inner">
        <div className="ai-spotlight-head">
          <div className="ai-orb">
            <IconSparkles size={20} />
          </div>
          <div className="ai-head-text">
            <div className="ai-badge-row">
              <span className="ai-live-pill">
                <span className="pulse-dot" /> AI QUERY ENGINE
              </span>
              <span className="kbd-hint">Ctrl + K</span>
            </div>
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
        </div>

        <form className="ai-input-shell" onSubmit={handleSubmit}>
          <IconZap size={18} className="ai-input-icon" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              if (parseError) setParseError('')
            }}
            placeholder='Try: "Compare iPhone 15 and OnePlus Nord 4 under 60k" or "Best gaming laptop under 1 lakh"'
            aria-label="AI product research query"
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm ai-preview-btn"
            onClick={() => handlePreviewIntent()}
            disabled={parsing || !query.trim()}
          >
            {parsing ? 'Parsing...' : 'Preview Intent'}
          </button>
          <button type="submit" className="btn btn-primary ai-go-btn">
            <span>Analyze</span>
            <IconArrowRight size={16} />
          </button>
        </form>

        {parseError && <div className="alert alert-error">{parseError}</div>}

        {/* Live parsed AI intent preview card */}
        {preview && (
          <div className="ai-intent-card">
            <div className="ai-intent-top">
              <span className="eyebrow" style={{ marginBottom: 0 }}>DETECTED REQUIREMENTS</span>
              <button
                type="button"
                className="btn-link"
                onClick={() => setPreview(null)}
              >
                Dismiss
              </button>
            </div>
            <div className="ai-intent-chips">
              {(preview.detected_hints || []).map((h) => (
                <span key={h} className="tag tag-violet">{h}</span>
              ))}
            </div>
            <div className="ai-intent-matches">
              {(preview.suggested_products || []).map((p) => (
                <div key={p.id} className="ai-match-pill">
                  <strong>{p.name}</strong>
                  <span>{formatINR(p.price)}</span>
                </div>
              ))}
            </div>
            <div className="ai-intent-footer">
              <span className="muted-xs">
                Auto-calibrated weights: Price {preview.weights?.price}% · Performance {preview.weights?.performance}% · Battery {preview.weights?.battery}%
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onRunQuery(query.trim(), preview)}
              >
                Launch Comparison <IconArrowRight size={14} />
              </button>
            </div>
          </div>
        )}

        <div className="ai-chip-strip">
          <span className="chip-label">Try asking:</span>
          {SMART_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              className="ai-prompt-chip"
              onClick={() => {
                setQuery(p)
                handlePreviewIntent(p)
              }}
            >
              {p}
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}
