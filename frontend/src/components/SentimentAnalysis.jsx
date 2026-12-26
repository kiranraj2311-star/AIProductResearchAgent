import { useEffect, useMemo, useState } from 'react'
import { api, formatINR } from '../services/api'
import { SentimentBar } from './Charts'
import {
  IconCheck,
  IconMessageSquare,
  IconPlus,
  IconScale,
  IconSearch,
  IconStar,
  IconTrendingUp,
  IconX,
} from './Icons'

export default function SentimentAnalysis({ onCompareProducts }) {
  const [catalog, setCatalog] = useState([])
  const [categories, setCategories] = useState(['All'])
  const [overviewCategory, setOverviewCategory] = useState('All')
  const [overview, setOverview] = useState(null)

  const [selected, setSelected] = useState([
    'Apple iPhone 15',
    'OnePlus Nord 4 5G',
    'Samsung Galaxy S25',
  ])
  const [searchInput, setSearchInput] = useState('')
  const [showDropdown, setShowDropdown] = useState(false)
  const [reviewFilter, setReviewFilter] = useState('all')

  const [analysis, setAnalysis] = useState(null)
  const [loading, setLoading] = useState(false)
  const [overviewLoading, setOverviewLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([api.listProducts(), api.listCategories()])
      .then(([pData, cData]) => {
        setCatalog(pData.products || [])
        setCategories(['All', ...(cData.categories || []).map((c) => c.category)])
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    let active = true
    api.sentimentOverview(overviewCategory)
      .then((d) => { if (active) setOverview(d) })
      .catch(() => {})
      .finally(() => { if (active) setOverviewLoading(false) })
    return () => { active = false }
  }, [overviewCategory])

  const runAnalysis = async (listOverride) => {
    const list = listOverride ?? selected
    if (!list.length) {
      setError('Select at least one product to analyze reviews.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const data = await api.analyzeSentiment(list)
      setAnalysis(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  // Initial load on mount (async promise callback avoids sync setState lint error)
  useEffect(() => {
    let active = true
    api.analyzeSentiment(['Apple iPhone 15', 'OnePlus Nord 4 5G', 'Samsung Galaxy S25'])
      .then((data) => { if (active) setAnalysis(data) })
      .catch((err) => { if (active) setError(err.message) })
    return () => { active = false }
  }, [])

  const suggestions = useMemo(() => {
    const q = searchInput.trim().toLowerCase()
    return catalog
      .filter(
        (p) =>
          !selected.includes(p.name) &&
          (!q ||
            p.name.toLowerCase().includes(q) ||
            (p.brand || '').toLowerCase().includes(q) ||
            (p.category || '').toLowerCase().includes(q))
      )
      .slice(0, 8)
  }, [catalog, searchInput, selected])

  const addProduct = (name) => {
    const clean = name.trim()
    if (!clean || selected.includes(clean)) return
    if (selected.length >= 6) {
      setError('Analyze up to 6 products at a time.')
      return
    }
    const next = [...selected, clean]
    setSelected(next)
    setSearchInput('')
    setShowDropdown(false)
    setError('')
    runAnalysis(next)
  }

  const removeProduct = (name) => {
    const next = selected.filter((x) => x !== name)
    setSelected(next)
    if (next.length > 0) runAnalysis(next)
    else setAnalysis(null)
  }

  const classifySnippet = (rev) => {
    const r = Number(rev.rating || 4)
    if (r >= 4) return 'positive'
    if (r <= 2) return 'negative'
    return 'neutral'
  }

  const summary = analysis?.summary

  return (
    <div className="page-stack">
      <div className="page-title-row">
        <div>
          <span className="eyebrow">CUSTOMER VOICE INTELLIGENCE</span>
          <h1>Review & Sentiment Analysis</h1>
          <p className="muted">
            Analyze customer sentiment polarity, star ratings, aspect scores, frequent advantages & limitations,
            and filter real review feedback across any products in the catalog or your uploaded datasets.
          </p>
        </div>
        {selected.length >= 2 && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onCompareProducts({ products: selected.slice(0, 5), autoRun: true })}
          >
            <IconScale size={16} /> Compare These Products
          </button>
        )}
      </div>

      {/* Product Selector Panel */}
      <section className="panel">
        <div className="wb-two-col">
          <div className="wb-section">
            <label className="wb-label">
              <IconSearch size={15} />
              Select Products to Analyze ({selected.length}/6)
            </label>
            <div className="autocomplete-wrap">
              <div className="input-with-btn">
                <input
                  type="text"
                  value={searchInput}
                  onFocus={() => setShowDropdown(true)}
                  onBlur={() => setTimeout(() => setShowDropdown(false), 180)}
                  onChange={(e) => {
                    setSearchInput(e.target.value)
                    setShowDropdown(true)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      if (suggestions[0]) addProduct(suggestions[0].name)
                      else addProduct(searchInput)
                    }
                  }}
                  placeholder="Search phones, laptops, headphones, accessories..."
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => addProduct(searchInput)}
                  disabled={!searchInput.trim()}
                >
                  <IconPlus size={14} /> Add
                </button>
              </div>
              {showDropdown && suggestions.length > 0 && (
                <div className="autocomplete-menu">
                  {suggestions.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="autocomplete-item"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        addProduct(p.name)
                      }}
                    >
                      <div>
                        <strong>{p.name}</strong>
                        <span className="muted-sm">{p.category} · ★ {p.rating}</span>
                      </div>
                      <span className="ac-price">{formatINR(p.price)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="selected-chips">
              {selected.map((name) => (
                <span key={name} className="product-chip">
                  {name}
                  <button type="button" onClick={() => removeProduct(name)} aria-label={`Remove ${name}`}>
                    <IconX size={13} />
                  </button>
                </span>
              ))}
              {selected.length === 0 && (
                <span className="muted-sm">No products selected yet. Add a product above or click any leaderboard item below.</span>
              )}
            </div>
          </div>

          <div className="wb-section">
            <label className="wb-label">
              <IconMessageSquare size={15} />
              Quick Review Presets
            </label>
            <div className="chip-row">
              {[
                { label: 'Flagship Phones', list: ['Apple iPhone 16 Pro', 'Samsung Galaxy S25 Ultra', 'OnePlus 13 5G'] },
                { label: 'Student Laptops', list: ['Apple MacBook Air 13" M2', 'Lenovo IdeaPad Slim 5 (Ryzen 7 7730U)', 'ASUS Zenbook 14 OLED (UX3405)'] },
                { label: 'ANC Headphones', list: ['Sony WH-1000XM5', 'Bose QuietComfort Ultra', 'Apple AirPods Pro (2nd Gen, USB-C)'] },
                { label: 'Budget Accessories', list: ['Xiaomi Power Bank 4i 20000mAh 33W', 'Logitech MX Master 3S Wireless Mouse', 'Samsung T7 Shield 1TB Portable SSD'] },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="prompt-chip"
                  onClick={() => {
                    setSelected(preset.list)
                    runAnalysis(preset.list)
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <label className="wb-label" style={{ marginTop: 8 }}>Filter Review Snippets</label>
            <div className="usecase-pills">
              {['all', 'positive', 'neutral', 'negative'].map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`usecase-pill ${reviewFilter === f ? 'active' : ''}`}
                  onClick={() => setReviewFilter(f)}
                >
                  {f.charAt(0).toUpperCase() + f.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
      </section>

      {/* Summary KPIs */}
      {summary && (
        <section className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-icon purple"><IconMessageSquare size={20} /></div>
            <div className="kpi-body">
              <span>Reviews Covered</span>
              <strong>{Number(summary.total_reviews_covered || 0).toLocaleString('en-IN')}</strong>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-icon emerald"><IconTrendingUp size={20} /></div>
            <div className="kpi-body">
              <span>Avg Positive Sentiment</span>
              <strong>{summary.avg_positive}%</strong>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-icon amber"><IconStar size={20} filled /></div>
            <div className="kpi-body">
              <span>Avg Neutral / Critical</span>
              <strong>{summary.avg_neutral}% / {summary.avg_negative}%</strong>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-icon blue"><IconCheck size={20} /></div>
            <div className="kpi-body">
              <span>Most Loved Pick</span>
              <strong style={{ fontSize: 15 }}>{summary.top_rated_name}</strong>
            </div>
          </div>
        </section>
      )}

      {/* Analyzed Product Cards */}
      {loading ? (
        <div className="panel"><p className="empty-text">Analyzing customer reviews & sentiment themes...</p></div>
      ) : analysis?.products?.length > 0 && (
        <div className="reviews-grid">
          {analysis.products.map((p) => {
            const ra = p.review_analysis || {}
            const dist = ra.rating_distribution || {}
            const aspects = Object.entries(ra.aspect_scores || {})
            const filteredSnippets = (ra.reviews || []).filter(
              (r) => reviewFilter === 'all' || classifySnippet(r) === reviewFilter
            )
            return (
              <section key={p.id} className="panel review-panel">
                <div className="panel-header">
                  <div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
                      <span className="tag">{p.category}</span>
                      <span className="muted-xs">{formatINR(p.price)}</span>
                    </div>
                    <h2>{p.name}</h2>
                    <p className="muted-sm">
                      {Number(ra.total_reviews || 0).toLocaleString('en-IN')} reviews · {ra.analyzed_sample_count || 0} detailed snippets
                    </p>
                  </div>
                  <span className="rating-badge lg">
                    <IconStar size={14} filled /> {ra.average_rating}/5
                  </span>
                </div>

                <SentimentBar sentiment={ra.sentiment} />

                <div className="star-dist">
                  {['5', '4', '3', '2', '1'].map((star) => (
                    <div key={star} className="star-row">
                      <span>{star}★</span>
                      <div className="progress-track sm">
                        <div className="progress-fill amber" style={{ width: `${dist[star] || 0}%` }} />
                      </div>
                      <span className="pct-sm">{dist[star] || 0}%</span>
                    </div>
                  ))}
                </div>

                <div className="feedback-summaries">
                  <div className="summary-box pos">
                    <strong>Positive Feedback</strong>
                    <p>{ra.positive_summary}</p>
                  </div>
                  <div className="summary-box neg">
                    <strong>Negative Feedback</strong>
                    <p>{ra.negative_summary}</p>
                  </div>
                </div>

                <div className="pros-cons-grid">
                  <div>
                    <h3 className="text-emerald">Key Advantages</h3>
                    <ul>
                      {(ra.advantages || []).map((a) => (
                        <li key={a.label}>
                          <span>{a.label}</span>
                          <span className="count-pill">{a.mentions}x</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h3 className="text-rose">Key Limitations</h3>
                    <ul>
                      {(ra.limitations || []).map((l) => (
                        <li key={l.label}>
                          <span>{l.label}</span>
                          <span className="count-pill">{l.mentions}x</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {aspects.length > 0 && (
                  <div>
                    <h3 className="sub-h3">Aspect Sentiment Heatmap</h3>
                    <div className="aspect-grid">
                      {aspects.map(([aspect, sc]) => (
                        <span
                          key={aspect}
                          className={`aspect-chip ${sc >= 75 ? 'good' : sc >= 50 ? 'mid' : 'low'}`}
                        >
                          {aspect}: {sc}%
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="quotes-stack">
                  <h3 className="sub-h3">
                    Review Snippets ({filteredSnippets.length} {reviewFilter === 'all' ? 'total' : reviewFilter})
                  </h3>
                  {filteredSnippets.length === 0 ? (
                    <p className="muted-xs">No {reviewFilter} review snippets for this product.</p>
                  ) : (
                    filteredSnippets.map((rev, idx) => {
                      const cls = classifySnippet(rev)
                      return (
                        <blockquote key={idx} className={`quote ${cls === 'negative' ? 'neg' : cls === 'neutral' ? 'neu' : 'pos'}`}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                            <strong>“{rev.title}”</strong>
                            <span className="muted-xs">{rev.rating}★</span>
                          </div>
                          <p>{rev.text}</p>
                        </blockquote>
                      )
                    })
                  )}
                </div>
              </section>
            )
          })}
        </div>
      )}

      {/* Catalog Sentiment Leaderboard */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Catalog Sentiment Leaderboard</h2>
            <p className="muted-sm">Click any product to add it to your live sentiment analysis panel above</p>
          </div>
          <select
            style={{ width: 'auto', minWidth: 160 }}
            value={overviewCategory}
            onChange={(e) => setOverviewCategory(e.target.value)}
          >
            {categories.map((c) => (
              <option key={c} value={c}>{c === 'All' ? 'All Categories' : c}</option>
            ))}
          </select>
        </div>

        {overviewLoading ? (
          <p className="empty-text">Loading sentiment leaderboard...</p>
        ) : (
          <div className="dash-grid">
            <div>
              <h3 className="sub-h3 text-emerald">Highest Positive Sentiment</h3>
              <div className="leaderboard-list">
                {(overview?.top_positive || []).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="leaderboard-row"
                    onClick={() => addProduct(item.name)}
                  >
                    <div>
                      <strong>{item.name}</strong>
                      <span className="muted-xs">{item.category} · {item.top_advantage}</span>
                    </div>
                    <div className="lb-score">
                      <span className="aspect-chip good">{item.sentiment.positive}% pos</span>
                      <span className="muted-xs">★ {item.rating}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="sub-h3 text-rose">Most Common Caveats to Watch</h3>
              <div className="leaderboard-list">
                {(overview?.most_critical || []).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="leaderboard-row"
                    onClick={() => addProduct(item.name)}
                  >
                    <div>
                      <strong>{item.name}</strong>
                      <span className="muted-xs">{item.category} · {item.top_limitation}</span>
                    </div>
                    <div className="lb-score">
                      <span className={`aspect-chip ${item.sentiment.negative > 20 ? 'low' : 'mid'}`}>
                        {item.sentiment.negative}% neg
                      </span>
                      <span className="muted-xs">★ {item.rating}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
