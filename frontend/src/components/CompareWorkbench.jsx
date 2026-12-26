import { useEffect, useMemo, useRef, useState } from 'react'
import { api, formatINR } from '../services/api'
import { DimensionBarsChart, ScoreRadarChart, SentimentBar } from './Charts'
import {
  IconAlert,
  IconBookmark,
  IconCheck,
  IconDownload,
  IconLink,
  IconPlus,
  IconPrinter,
  IconScale,
  IconSearch,
  IconShield,
  IconSliders,
  IconSparkles,
  IconStar,
  IconTrophy,
  IconX,
} from './Icons'

const USE_CASES = ['Student', 'Professional', 'Gaming', 'Photography', 'General Use']
const BUDGET_PRESETS = [25000, 50000, 80000, 110000, 160000]

const USE_CASE_DEFAULT_WEIGHTS = {
  Student: { price: 30, performance: 18, durability: 12, features: 13, battery: 17, reviews: 10 },
  Professional: { price: 15, performance: 26, durability: 20, features: 17, battery: 12, reviews: 10 },
  Gaming: { price: 18, performance: 38, durability: 12, features: 14, battery: 8, reviews: 10 },
  Photography: { price: 15, performance: 22, durability: 14, features: 24, battery: 10, reviews: 15 },
  'General Use': { price: 25, performance: 20, durability: 15, features: 15, battery: 15, reviews: 10 },
}

const WEIGHT_LABELS = [
  { key: 'price', label: 'Price & Value' },
  { key: 'performance', label: 'Performance' },
  { key: 'durability', label: 'Durability & Build' },
  { key: 'features', label: 'Features & Specs' },
  { key: 'battery', label: 'Battery / Longevity' },
  { key: 'reviews', label: 'Customer Reviews' },
]

export default function CompareWorkbench({ seedConfig, onComparisonSaved }) {
  const savedInit = seedConfig?.savedPayload
  const reqInit = savedInit?.request_payload || {}
  const initialUseCase = reqInit.use_case || savedInit?.use_case || seedConfig?.useCase || 'Student'

  const [catalog, setCatalog] = useState([])
  const [selectedProducts, setSelectedProducts] = useState(() => {
    if (savedInit) return reqInit.products || savedInit.product_names || []
    if (seedConfig?.products) return seedConfig.products
    return ['Apple iPhone 16', 'Samsung Galaxy S25', 'OnePlus 13R']
  })
  const [searchInput, setSearchInput] = useState('')
  const [showDropdown, setShowDropdown] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [urlLoading, setUrlLoading] = useState(false)
  const [nlQuery, setNlQuery] = useState(() => reqInit.natural_query || seedConfig?.naturalQuery || '')
  const [nlHints, setNlHints] = useState([])
  const [budget, setBudget] = useState(() => {
    if (savedInit) return reqInit.budget ?? savedInit.budget ?? 0
    if (seedConfig?.budget !== undefined) return seedConfig.budget
    return 80000
  })
  const [useCase, setUseCase] = useState(initialUseCase)
  const [weights, setWeights] = useState(
    () => reqInit.weights || USE_CASE_DEFAULT_WEIGHTS[initialUseCase] || USE_CASE_DEFAULT_WEIGHTS.Student
  )

  const [result, setResult] = useState(() => savedInit?.result_payload || null)
  const [loading, setLoading] = useState(false)
  const [statusMsg, setStatusMsg] = useState(() => (savedInit ? `Loaded saved comparison: "${savedInit.title}"` : ''))
  const [errorMsg, setErrorMsg] = useState('')

  const [activeTab, setActiveTab] = useState('overview')
  const [diffsOnly, setDiffsOnly] = useState(false)

  // Save modal
  const [saveOpen, setSaveOpen] = useState(false)
  const [saveTitle, setSaveTitle] = useState(() => savedInit?.title || '')
  const [saveNotes, setSaveNotes] = useState(() => savedInit?.notes || '')
  const [savePinned, setSavePinned] = useState(() => Boolean(savedInit?.pinned))
  const [saving, setSaving] = useState(false)

  const didAutoRunRef = useRef(false)
  const resultRef = useRef(null)

  // Load catalog products for autocomplete
  useEffect(() => {
    api.listProducts()
      .then((d) => setCatalog(d.products || []))
      .catch(() => {})
  }, [])

  const runComparison = async ({ productsOverride, budgetOverride, useCaseOverride, weightsOverride, nlOverride } = {}) => {
    const prodList = productsOverride ?? selectedProducts
    const nlText = nlOverride !== undefined ? nlOverride : nlQuery
    if (prodList.length < 2 && !nlText.trim()) {
      setErrorMsg('Add at least two products or describe your requirements in the AI prompt box.')
      return
    }

    setLoading(true)
    setErrorMsg('')
    setStatusMsg('')
    try {
      const data = await api.compare({
        products: prodList,
        budget: Number(budgetOverride ?? budget) || 0,
        use_case: useCaseOverride ?? useCase,
        weights: weightsOverride !== undefined ? weightsOverride : weights,
        natural_query: nlText.trim(),
      })
      setResult(data)
      if (data.parsed_query) {
        setNlHints(data.parsed_query.detected_hints || [])
        if (prodList.length < 2 && data.products?.length >= 2) {
          setSelectedProducts(data.products.map((p) => p.name))
        }
        if (data.budget > 0) setBudget(data.budget)
        if (data.use_case) setUseCase(data.use_case)
        if (data.weights_used) setWeights(data.weights_used)
      }
      setStatusMsg(`Compared ${data.products.length} products successfully.`)
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120)
    } catch (err) {
      setErrorMsg(err.message)
    } finally {
      setLoading(false)
    }
  }

  // Auto-run once if launched from Dashboard quick prompt / preset (StrictMode-safe)
  useEffect(() => {
    if (!seedConfig?.autoRun || seedConfig?.savedPayload) return
    let fired = false
    const nlText = seedConfig.naturalQuery || ''
    const nextProds = nlText ? [] : (seedConfig.products || selectedProducts)
    const nextUC = seedConfig.useCase || useCase
    const t = setTimeout(() => {
      if (didAutoRunRef.current) return
      didAutoRunRef.current = true
      fired = true
      runComparison({
        productsOverride: nextProds,
        budgetOverride: nlText && seedConfig.budget === undefined ? 0 : (seedConfig.budget !== undefined ? seedConfig.budget : budget),
        useCaseOverride: nlText && !seedConfig.useCase ? 'Student' : nextUC,
        weightsOverride: nlText ? null : (USE_CASE_DEFAULT_WEIGHTS[nextUC] || weights),
        nlOverride: nlText,
      })
    }, 0)
    return () => {
      clearTimeout(t)
      if (!fired) didAutoRunRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Autocomplete filtered catalog
  const suggestions = useMemo(() => {
    const q = searchInput.trim().toLowerCase()
    const filtered = catalog.filter(
      (p) =>
        !selectedProducts.includes(p.name) &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q))
    )
    return filtered.slice(0, 8)
  }, [catalog, searchInput, selectedProducts])

  const addProduct = (name) => {
    const clean = name.trim()
    if (!clean) return
    if (selectedProducts.includes(clean)) return
    if (selectedProducts.length >= 5) {
      setErrorMsg('You can compare up to 5 products side-by-side at once.')
      return
    }
    setSelectedProducts((prev) => [...prev, clean])
    setSearchInput('')
    setShowDropdown(false)
    setErrorMsg('')
  }

  const removeProduct = (name) => {
    setSelectedProducts((prev) => prev.filter((item) => item !== name))
  }

  const handleExtractUrl = async () => {
    if (!urlInput.trim()) return
    setUrlLoading(true)
    setErrorMsg('')
    setStatusMsg('')
    try {
      const product = await api.extractUrl(urlInput.trim(), true)
      addProduct(product.name)
      setCatalog((prev) => [product, ...prev.filter((p) => p.id !== product.id)])
      setStatusMsg(product.fetch_message || `Imported "${product.name}" from URL.`)
      setUrlInput('')
    } catch (err) {
      setErrorMsg(err.message)
    } finally {
      setUrlLoading(false)
    }
  }

  const handleUseCaseChange = (uc) => {
    setUseCase(uc)
    setWeights(USE_CASE_DEFAULT_WEIGHTS[uc] || weights)
  }

  const handleWeightChange = (key, val) => {
    setWeights((prev) => ({ ...prev, [key]: Number(val) }))
  }

  const totalWeight = useMemo(
    () => Object.values(weights).reduce((acc, v) => acc + Number(v || 0), 0),
    [weights]
  )

  const handleApplyNlParse = async () => {
    if (!nlQuery.trim()) return
    setLoading(true)
    setErrorMsg('')
    try {
      const parsed = await api.parseQuery(nlQuery.trim())
      setNlHints(parsed.detected_hints || [])
      if (parsed.budget > 0) setBudget(parsed.budget)
      if (parsed.use_case) setUseCase(parsed.use_case)
      if (parsed.weights) setWeights(parsed.weights)
      const names = (parsed.suggested_products || []).map((p) => p.name)
      if (names.length >= 2) {
        setSelectedProducts(names)
        await runComparison({
          productsOverride: names,
          budgetOverride: parsed.budget || budget,
          useCaseOverride: parsed.use_case || useCase,
          weightsOverride: parsed.weights || weights,
          nlOverride: '',
        })
      }
    } catch (err) {
      setErrorMsg(err.message)
      setLoading(false)
    }
  }

  const handleOpenSave = () => {
    if (!result) return
    if (!saveTitle) {
      const names = result.products.map((p) => p.name.split(' ').slice(0, 2).join(' ')).join(' vs ')
      setSaveTitle(`${names} (${result.use_case})`.slice(0, 90))
    }
    setSaveOpen(true)
  }

  const handleConfirmSave = async (e) => {
    e.preventDefault()
    if (!result || !saveTitle.trim()) return
    setSaving(true)
    setErrorMsg('')
    try {
      await api.saveComparison({
        title: saveTitle.trim(),
        notes: saveNotes.trim(),
        pinned: savePinned,
        request_payload: {
          products: result.products.map((p) => p.name),
          budget: result.budget,
          use_case: result.use_case,
          weights,
          natural_query: nlQuery,
        },
        result_payload: result,
      })
      setSaveOpen(false)
      setStatusMsg(`Saved "${saveTitle.trim()}" to your library!`)
      onComparisonSaved?.()
    } catch (err) {
      setErrorMsg(err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleExport = async (format) => {
    if (!result) return
    const title = saveTitle || `${result.detected_category} Comparison — ${result.use_case}`
    try {
      await api.exportReportPayload({
        title,
        format,
        resultPayload: result,
        notes: saveNotes,
      })
      setStatusMsg(`Downloaded ${format.toUpperCase()} report.`)
    } catch (err) {
      setErrorMsg(err.message)
    }
  }

  // Group comparison table rows
  const groupedTable = useMemo(() => {
    if (!result?.comparison_table) return []
    const rows = diffsOnly
      ? result.comparison_table.filter((r) => r.differs)
      : result.comparison_table
    const groups = []
    let current = null
    for (const r of rows) {
      if (!current || current.name !== r.group) {
        current = { name: r.group, rows: [] }
        groups.push(current)
      }
      current.rows.push(r)
    }
    return groups
  }, [result, diffsOnly])

  // Real-time client-side re-scoring preview when sliders move after a result exists
  const liveRanking = useMemo(() => {
    if (!result?.products?.length) return []
    const activeW = totalWeight > 0 ? weights : (USE_CASE_DEFAULT_WEIGHTS[useCase] || USE_CASE_DEFAULT_WEIGHTS.Student)
    const denom = Object.values(activeW).reduce((acc, v) => acc + Number(v || 0), 0) || 100
    return [...result.products]
      .map((p) => {
        const ds = p.dimension_scores || {}
        const liveScore =
          ((ds.price || 0) * activeW.price +
            (ds.performance || 0) * activeW.performance +
            (ds.durability || 0) * activeW.durability +
            (ds.features || 0) * activeW.features +
            (ds.battery || 0) * activeW.battery +
            (ds.reviews || 0) * activeW.reviews) /
          denom
        return { ...p, liveScore: Math.round(liveScore * 10) / 10 }
      })
      .sort((a, b) => b.liveScore - a.liveScore)
  }, [result, weights, totalWeight, useCase])

  const liveWinner = liveRanking[0]
  const weightsDifferFromResult = useMemo(() => {
    if (!result?.weights_used || totalWeight <= 0) return false
    return WEIGHT_LABELS.some(({ key }) => {
      const normNow = Math.round((weights[key] / totalWeight) * 100)
      const normSaved = Math.round(result.weights_used[key] || 0)
      return Math.abs(normNow - normSaved) >= 2
    })
  }, [result, weights, totalWeight])

  const displayRanking = useMemo(() => {
    if (!result?.products?.length) return []
    if (!weightsDifferFromResult) {
      return [...result.products]
        .map((p) => ({ ...p, liveScore: p.dimension_scores?.weighted_total ?? 0 }))
        .sort((a, b) => b.liveScore - a.liveScore)
    }
    return liveRanking
  }, [result, weightsDifferFromResult, liveRanking])

  return (
    <div className="page-stack">
      <div className="page-title-row">
        <div>
          <span className="eyebrow">SMART COMPARISON ENGINE</span>
          <h1>Compare Products & Requirements</h1>
          <p className="muted">
            Select 2–5 products by name, paste permitted product URLs, or enter a natural-language goal.
          </p>
        </div>
      </div>

      {/* Input Configuration Card */}
      <section className="panel no-print">
        {/* Natural language prompt */}
        <div className="wb-section">
          <label className="wb-label">
            <IconSparkles size={15} className="text-violet" />
            Natural-Language Requirement (Optional AI Auto-Select)
          </label>
          <div className="nl-bar compact">
            <input
              type="text"
              value={nlQuery}
              onChange={(e) => setNlQuery(e.target.value)}
              placeholder='e.g., "Need a lightweight laptop under ₹90k for college coding with great battery"'
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleApplyNlParse}
              disabled={loading || !nlQuery.trim()}
            >
              Auto-Select & Compare
            </button>
          </div>
          {nlHints.length > 0 && (
            <div className="hint-tags">
              {nlHints.map((h) => (
                <span key={h} className="tag tag-violet">{h}</span>
              ))}
            </div>
          )}
        </div>

        {/* Product Selection + URL Importer */}
        <div className="wb-two-col">
          <div className="wb-section">
            <label className="wb-label">
              <IconSearch size={15} />
              Products to Compare ({selectedProducts.length}/5)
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
                      addProduct(searchInput)
                    }
                  }}
                  placeholder="Search catalog or type any product name..."
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => addProduct(searchInput)}
                  disabled={!searchInput.trim()}
                >
                  <IconPlus size={15} /> Add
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
                        <span className="muted-sm">
                          {p.category} · {p.source_type === 'dataset' ? 'Uploaded CSV/JSON' : p.source_type === 'url' ? 'URL Import' : p.brand}
                        </span>
                      </div>
                      <span className="ac-price">{formatINR(p.price)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="selected-chips">
              {selectedProducts.map((name) => (
                <span key={name} className="product-chip">
                  {name}
                  <button
                    type="button"
                    onClick={() => removeProduct(name)}
                    aria-label={`Remove ${name}`}
                  >
                    <IconX size={13} />
                  </button>
                </span>
              ))}
              {selectedProducts.length === 0 && (
                <span className="muted-sm">No products selected yet. Add at least 2 products.</span>
              )}
            </div>
          </div>

          <div className="wb-section">
            <label className="wb-label">
              <IconLink size={15} />
              Import from Permitted Product URL
            </label>
            <div className="input-with-btn">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/product-page"
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleExtractUrl}
                disabled={urlLoading || !urlInput.trim()}
              >
                {urlLoading ? 'Fetching...' : 'Extract'}
              </button>
            </div>
            <p className="muted-xs">
              Parses JSON-LD Product schema, OpenGraph metadata, and spec tables safely. Falls back cleanly
              if a retailer blocks automated access.
            </p>
          </div>
        </div>

        {/* Budget & Use Case */}
        <div className="wb-two-col">
          <div className="wb-section">
            <label className="wb-label" htmlFor="wb-budget">
              Target Budget (₹ INR) — <span className="text-violet">{budget > 0 ? formatINR(budget) : 'Flexible'}</span>
            </label>
            <input
              id="wb-budget"
              type="number"
              min="0"
              step="1000"
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value) || 0)}
              placeholder="e.g., 80000"
            />
            <div className="chip-row compact">
              <button
                type="button"
                className={`preset-pill ${budget === 0 ? 'active' : ''}`}
                onClick={() => setBudget(0)}
              >
                No Limit
              </button>
              {BUDGET_PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className={`preset-pill ${budget === amt ? 'active' : ''}`}
                  onClick={() => setBudget(amt)}
                >
                  ₹{amt >= 100000 ? `${amt / 100000}L` : `${amt / 1000}k`}
                </button>
              ))}
            </div>
          </div>

          <div className="wb-section">
            <label className="wb-label">Intended Use Case</label>
            <div className="usecase-pills">
              {USE_CASES.map((uc) => (
                <button
                  key={uc}
                  type="button"
                  className={`usecase-pill ${useCase === uc ? 'active' : ''}`}
                  onClick={() => handleUseCaseChange(uc)}
                >
                  {uc}
                </button>
              ))}
            </div>
            <p className="muted-xs">Selecting a persona automatically calibrates feature importance weights below.</p>
          </div>
        </div>

        {/* Feature Importance Sliders */}
        <div className="sliders-box">
          <div className="sliders-header">
            <div className="wb-label">
              <IconSliders size={15} className="text-violet" />
              Feature Importance Weights
              <span className="muted-xs">(adjust sliders to re-rank live)</span>
            </div>
            <button
              type="button"
              className="btn-link"
              onClick={() => setWeights(USE_CASE_DEFAULT_WEIGHTS[useCase])}
            >
              Reset for {useCase}
            </button>
          </div>
          <div className="sliders-grid">
            {WEIGHT_LABELS.map(({ key, label }) => {
              const pct = totalWeight > 0 ? Math.round((weights[key] / totalWeight) * 100) : 0
              return (
                <div key={key} className="slider-item">
                  <div className="slider-top">
                    <span>{label}</span>
                    <strong>{pct}%</strong>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="50"
                    step="1"
                    value={weights[key]}
                    onChange={(e) => handleWeightChange(key, e.target.value)}
                  />
                </div>
              )
            })}
          </div>
        </div>

        <div className="wb-submit-row">
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => runComparison()}
            disabled={loading}
          >
            <IconScale size={18} />
            {loading ? 'Analyzing specs, reviews & conflicts...' : 'Run Smart Comparison'}
          </button>
        </div>

        {errorMsg && <div className="alert alert-error">{errorMsg}</div>}
        {statusMsg && !errorMsg && <div className="alert alert-success">{statusMsg}</div>}
      </section>

      {/* Results Area */}
      {result && (
        <div ref={resultRef} className="results-stack">
          {/* Action Bar */}
          <div className="results-action-bar no-print">
            <div className="results-tabs" role="tablist">
              {[
                { id: 'overview', label: 'Overview & Verdict' },
                { id: 'table', label: 'Side-by-Side Table' },
                { id: 'reviews', label: 'Reviews & Sentiment' },
                { id: 'quality', label: `Data Audit (${result.data_quality?.total_conflicts || 0} conflicts)` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === t.id}
                  className={activeTab === t.id ? 'active' : ''}
                  onClick={() => setActiveTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="action-btns">
              {weightsDifferFromResult && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => runComparison()}>
                  Sync Weights to Report
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleOpenSave}>
                <IconBookmark size={15} /> Save
              </button>
              <div className="export-dropdown">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => handleExport('html')}>
                  <IconDownload size={15} /> HTML / PDF
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport('md')}>
                  MD
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport('csv')}>
                  CSV
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport('json')}>
                  JSON
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.print()} title="Print or Save as PDF">
                  <IconPrinter size={15} />
                </button>
              </div>
            </div>
          </div>

          {/* Live Re-ranking Banner when sliders move */}
          {weightsDifferFromResult && liveWinner && (
            <div className="alert alert-info no-print">
              Live slider preview: <strong>{liveWinner.name}</strong> now leads at{' '}
              <strong>{liveWinner.liveScore}/100</strong> with your updated weights. Click{' '}
              <em>Sync Weights to Report</em> to regenerate the verdict reasons and exports.
            </div>
          )}

          {/* TAB 1: OVERVIEW & VERDICT */}
          {activeTab === 'overview' && (
            <div className="page-stack">
              {/* Winner Recommendation Card */}
              <section className="winner-card">
                <div className="winner-top">
                  <div>
                    <span className="winner-eyebrow">
                      <IconTrophy size={15} /> FINAL AI RECOMMENDATION · {result.use_case.toUpperCase()}
                    </span>
                    <h2>{liveWinner?.name || result.recommendation.winner_name}</h2>
                    <p className="winner-summary">{result.recommendation.summary}</p>
                  </div>
                  <div className="winner-score-box">
                    <span className="score-big">
                      {weightsDifferFromResult ? liveWinner?.liveScore : result.recommendation.winner_score}
                    </span>
                    <span className="score-sub">/ 100 score</span>
                    <span className="confidence-pill">
                      {result.recommendation.confidence}% confidence
                    </span>
                  </div>
                </div>

                <div className="reasons-grid">
                  <div>
                    <h3>Supporting Reasons</h3>
                    <ul className="reasons-list">
                      {(result.recommendation.reasons || []).map((r, i) => (
                        <li key={i}>
                          <IconCheck size={15} className="text-emerald" />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3>Category Awards</h3>
                    <div className="awards-list">
                      {[
                        { label: 'Best Value', item: result.recommendation.awards?.best_value, color: 'emerald' },
                        { label: 'Top Performance', item: result.recommendation.awards?.top_performance, color: 'purple' },
                        { label: 'Most Durable', item: result.recommendation.awards?.most_durable, color: 'blue' },
                        { label: 'Best Battery', item: result.recommendation.awards?.best_battery, color: 'amber' },
                      ].map(
                        (a) =>
                          a.item && (
                            <div key={a.label} className={`award-pill ${a.color}`}>
                              <span>{a.label}</span>
                              <strong>{a.item.name}</strong>
                            </div>
                          )
                      )}
                    </div>
                  </div>
                </div>

                {result.recommendation.llm_analysis && (
                  <div className="llm-deep-dive">
                    <div className="llm-dd-head">
                      <IconSparkles size={15} className="text-violet" />
                      <strong>Groq Llama Deep-Dive Analysis</strong>
                      {result.recommendation.llm_meta?.model && (
                        <span className="tag tag-violet">{result.recommendation.llm_meta.model}</span>
                      )}
                    </div>
                    <div className="llm-dd-grid">
                      <div className="llm-dd-card">
                        <span className="llm-dd-label">Why the Winner Was Selected</span>
                        <p>{result.recommendation.llm_analysis.winner_explanation}</p>
                      </div>
                      <div className="llm-dd-card">
                        <span className="llm-dd-label">Price vs. Performance</span>
                        <p>{result.recommendation.llm_analysis.price_vs_performance}</p>
                      </div>
                      <div className="llm-dd-card">
                        <span className="llm-dd-label">Use-Case Recommendation ({result.use_case})</span>
                        <p>{result.recommendation.llm_analysis.use_case_advice}</p>
                      </div>
                      <div className="llm-dd-card">
                        <span className="llm-dd-label">Key Product Trade-Offs</span>
                        <ul className="llm-tradeoff-list">
                          {(result.recommendation.llm_analysis.trade_offs || []).map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                )}

                <div className="engine-meta">
                  <span>
                    Engine: {result.recommendation.ai_engine} · Budget:{' '}
                    {result.budget > 0 ? formatINR(result.budget) : 'Flexible'} · Category: {result.detected_category}
                  </span>
                  {result.recommendation.llm_meta?.used && (
                    <span className="llm-meta-pill">
                      {result.recommendation.llm_meta.execution_time_ms}ms
                      {result.recommendation.llm_meta.token_usage?.total_tokens
                        ? ` · ${result.recommendation.llm_meta.token_usage.total_tokens} tokens`
                        : ''}
                    </span>
                  )}
                </div>
              </section>

              {/* Product Ranking Cards */}
              <section className="ranking-grid">
                {displayRanking.map((p, idx) => (
                  <div key={p.id} className={`rank-card ${idx === 0 ? 'rank-first' : ''}`}>
                    <div className="rank-top">
                      <span className="rank-badge">#{idx + 1}</span>
                      <span className={`budget-badge ${p.budget_status}`}>
                        {p.budget_status === 'under'
                          ? `Under budget (${formatINR(p.budget_delta)} left)`
                          : p.budget_status === 'near'
                            ? `Near (+${formatINR(p.budget_delta)})`
                            : p.budget_status === 'over'
                              ? `Over (+${formatINR(p.budget_delta)})`
                              : 'No budget cap'}
                      </span>
                    </div>
                    <h3>{p.name}</h3>
                    <div className="rank-price-row">
                      <strong>{formatINR(p.price)}</strong>
                      <span className="rating-badge">
                        <IconStar size={12} filled /> {p.rating}
                      </span>
                    </div>
                    {(() => {
                      const amz = (p.sources || []).find((s) => String(s.source || '').toLowerCase().includes('amazon'))
                      const flp = (p.sources || []).find((s) => String(s.source || '').toLowerCase().includes('flipkart'))
                      const amzP = Number(amz?.price || 0)
                      const flpP = Number(flp?.price || 0)
                      if (!amzP && !flpP) return null
                      return (
                        <div className="mp-badges compact">
                          {amzP > 0 && (
                            <span className={`mp-badge amazon ${flpP > 0 && amzP <= flpP ? 'best' : ''}`}>
                              <span className="mp-label">AMZ</span> {formatINR(amzP)}
                            </span>
                          )}
                          {flpP > 0 && (
                            <span className={`mp-badge flipkart ${amzP > 0 && flpP < amzP ? 'best' : ''}`}>
                              <span className="mp-label">FLP</span> {formatINR(flpP)}
                            </span>
                          )}
                        </div>
                      )
                    })()}
                    <div className="rank-score-bar">
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${p.liveScore}%` }} />
                      </div>
                      <strong>{p.liveScore}</strong>
                    </div>
                    <SentimentBar sentiment={p.review_analysis?.sentiment} />
                  </div>
                ))}
              </section>

              {/* Radar & Bar Charts */}
              <div className="charts-grid">
                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h2>Multi-Criteria Radar</h2>
                      <p className="muted-sm">Visual balance across price, performance, durability, features, battery & reviews</p>
                    </div>
                  </div>
                  <ScoreRadarChart products={result.products} />
                </section>

                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h2>Dimension Score Breakdown</h2>
                      <p className="muted-sm">Normalized 0–100 comparative scores</p>
                    </div>
                  </div>
                  <DimensionBarsChart products={result.products} />
                </section>
              </div>

              {/* Use-Case Recommendation Matrix + Budget Alternatives */}
              <div className="dash-grid">
                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h2>Best Pick by Use Case</h2>
                      <p className="muted-sm">Standard persona benchmarks (may differ from your custom slider weights above)</p>
                    </div>
                  </div>
                  <div className="uc-matrix">
                    {(result.use_case_matrix || []).map((u) => (
                      <div key={u.use_case} className={`uc-row ${u.is_selected ? 'selected' : ''}`}>
                        <div>
                          <div className="uc-name">
                            <strong>{u.use_case}</strong>
                            {u.is_selected && <span className="tag tag-violet">Selected</span>}
                          </div>
                          <span className="muted-xs">{u.focus}</span>
                        </div>
                        <div className="uc-pick">
                          <strong>{u.winner_name}</strong>
                          <span className="score-chip">{u.score}/100</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h2>Budget-Friendly Alternatives</h2>
                      <p className="muted-sm">Other indexed {result.detected_category} options fitting within your budget</p>
                    </div>
                  </div>
                  {(result.recommendation.budget_alternatives || []).length === 0 ? (
                    <p className="empty-text">
                      {result.budget > 0
                        ? 'All strong alternatives in this category are already included in your comparison.'
                        : 'Set a target budget above to discover budget-constrained alternatives.'}
                    </p>
                  ) : (
                    <div className="alt-list">
                      {result.recommendation.budget_alternatives.map((alt) => (
                        <div key={alt.id} className="alt-item">
                          <div>
                            <strong>{alt.name}</strong>
                            <span className="muted-sm">
                              {formatINR(alt.price)} · Saves {formatINR(alt.savings)} · ★ {alt.rating}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              if (selectedProducts.length < 5 && !selectedProducts.includes(alt.name)) {
                                const updated = [...selectedProducts, alt.name]
                                setSelectedProducts(updated)
                                runComparison({ productsOverride: updated })
                              }
                            }}
                          >
                            + Add
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* TAB 2: SIDE-BY-SIDE COMPARISON TABLE */}
          {activeTab === 'table' && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Side-by-Side Specification Matrix</h2>
                  <p className="muted-sm">Green-highlighted cells indicate the strongest value in that row</p>
                </div>
                <label className="toggle-check">
                  <input
                    type="checkbox"
                    checked={diffsOnly}
                    onChange={(e) => setDiffsOnly(e.target.checked)}
                  />
                  Show differences only
                </label>
              </div>

              <div className="table-scroll">
                <table className="compare-table">
                  <thead>
                    <tr>
                      <th>Attribute</th>
                      {result.products.map((p) => (
                        <th key={p.id}>
                          <div className="th-product">
                            <span>{p.name}</span>
                            <small>{formatINR(p.price)}</small>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {groupedTable.map((group) => (
                      <TableGroup key={group.name} group={group} products={result.products} />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TAB 3: REVIEWS & SENTIMENT ANALYSIS */}
          {activeTab === 'reviews' && (
            <div className="reviews-grid">
              {result.products.map((p) => {
                const ra = p.review_analysis || {}
                const dist = ra.rating_distribution || {}
                const aspects = Object.entries(ra.aspect_scores || {})
                return (
                  <section key={p.id} className="panel review-panel">
                    <div className="panel-header">
                      <div>
                        <h2>{p.name}</h2>
                        <p className="muted-sm">
                          {Number(ra.total_reviews || 0).toLocaleString('en-IN')} total reviews · {ra.analyzed_sample_count || 0} detailed snippets analyzed
                        </p>
                      </div>
                      <span className="rating-badge lg">
                        <IconStar size={14} filled /> {ra.average_rating}/5
                      </span>
                    </div>

                    <SentimentBar sentiment={ra.sentiment} />

                    {/* Star Rating Histogram */}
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

                    {/* Positive & Negative Summaries */}
                    <div className="feedback-summaries">
                      <div className="summary-box pos">
                        <strong>Positive Feedback Summary</strong>
                        <p>{ra.positive_summary}</p>
                      </div>
                      <div className="summary-box neg">
                        <strong>Negative Feedback Summary</strong>
                        <p>{ra.negative_summary}</p>
                      </div>
                    </div>

                    {/* Frequently Reported Advantages & Limitations */}
                    <div className="pros-cons-grid">
                      <div>
                        <h3 className="text-emerald">Frequent Advantages</h3>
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
                        <h3 className="text-rose">Frequent Limitations</h3>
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

                    {/* Aspect Sentiment Pills */}
                    {aspects.length > 0 && (
                      <div>
                        <h3 className="sub-h3">Aspect Sentiment Scores</h3>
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

                    {/* Representative Review Quotes */}
                    {(ra.top_positive_quote || ra.top_negative_quote) && (
                      <div className="quotes-stack">
                        {ra.top_positive_quote && (
                          <blockquote className="quote pos">
                            <strong>“{ra.top_positive_quote.title}”</strong>
                            <p>{ra.top_positive_quote.text}</p>
                          </blockquote>
                        )}
                        {ra.top_negative_quote && (
                          <blockquote className="quote neg">
                            <strong>“{ra.top_negative_quote.title}”</strong>
                            <p>{ra.top_negative_quote.text}</p>
                          </blockquote>
                        )}
                      </div>
                    )}
                  </section>
                )
              })}
            </div>
          )}

          {/* TAB 4: DATA QUALITY & CONFLICT AUDIT */}
          {activeTab === 'quality' && (
            <div className="page-stack">
              <div className="kpi-grid cols-3">
                <div className="kpi-card">
                  <div className="kpi-icon emerald"><IconShield size={20} /></div>
                  <div className="kpi-body">
                    <span>Avg Completeness</span>
                    <strong>{result.data_quality?.average_completeness || 0}%</strong>
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-icon amber"><IconAlert size={20} /></div>
                  <div className="kpi-body">
                    <span>Conflicting Attributes</span>
                    <strong>{result.data_quality?.total_conflicts || 0}</strong>
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-icon blue"><IconSearch size={20} /></div>
                  <div className="kpi-body">
                    <span>Missing Field Flags</span>
                    <strong>{result.data_quality?.total_missing_items || 0}</strong>
                  </div>
                </div>
              </div>

              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h2>Conflicting Information Across Sources</h2>
                    <p className="muted-sm">Automatically detected discrepancies between manufacturer and retail listings</p>
                  </div>
                </div>
                {(result.data_quality?.conflicts || []).length === 0 ? (
                  <p className="empty-text">No conflicting attributes were detected across indexed sources.</p>
                ) : (
                  <div className="conflicts-list">
                    {result.data_quality.conflicts.map((c, idx) => (
                      <div key={idx} className={`conflict-card sev-${c.severity}`}>
                        <div className="conflict-top">
                          <strong>{c.product_name} — {c.field}</strong>
                          <span className={`sev-badge ${c.severity}`}>{c.severity.toUpperCase()}</span>
                        </div>
                        <p className="muted-sm">{c.summary}</p>
                        <div className="source-values">
                          {c.values.map((v, i) => (
                            <span key={i} className="source-chip">
                              <b>{v.source}:</b> {v.value}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h2>Completeness & Missing Specifications</h2>
                    <p className="muted-sm">Specs unavailable in one or more compared products</p>
                  </div>
                </div>
                <div className="audit-grid">
                  {(result.data_quality?.product_audits || []).map((a) => (
                    <div key={a.product_id} className="audit-card">
                      <div className="audit-top">
                        <strong>{a.product_name}</strong>
                        <span className="score-chip">{a.completeness_score}%</span>
                      </div>
                      <div className="progress-track">
                        <div
                          className={`progress-fill ${a.completeness_score >= 80 ? 'emerald' : a.completeness_score >= 55 ? 'amber' : 'rose'}`}
                          style={{ width: `${a.completeness_score}%` }}
                        />
                      </div>
                      <p className="muted-xs">
                        {a.source_count} source(s) · {a.has_reviews ? 'Reviews verified' : 'No review snippets'} · {a.conflict_count} conflict(s)
                      </p>
                      {a.missing_fields.length > 0 ? (
                        <div className="missing-chips">
                          {a.missing_fields.map((m) => (
                            <span key={m} className="missing-chip">{m}</span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-emerald muted-xs">All key specs present</span>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* Save Comparison Modal */}
      {saveOpen && (
        <div className="modal-backdrop" onClick={() => setSaveOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Save Comparison</h2>
              <button type="button" className="ghost-icon-btn" onClick={() => setSaveOpen(false)}>
                <IconX size={18} />
              </button>
            </div>
            <form onSubmit={handleConfirmSave} className="auth-form">
              <div className="field">
                <label htmlFor="save-title">Title</label>
                <input
                  id="save-title"
                  required
                  value={saveTitle}
                  onChange={(e) => setSaveTitle(e.target.value)}
                  placeholder="e.g., College Laptops Under ₹80k"
                />
              </div>
              <div className="field">
                <label htmlFor="save-notes">Research Notes (Optional)</label>
                <textarea
                  id="save-notes"
                  rows={3}
                  value={saveNotes}
                  onChange={(e) => setSaveNotes(e.target.value)}
                  placeholder="Record key takeaways, retailer deals, or purchase timing..."
                />
              </div>
              <label className="toggle-check">
                <input
                  type="checkbox"
                  checked={savePinned}
                  onChange={(e) => setSavePinned(e.target.checked)}
                />
                Pin to top of dashboard
              </label>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setSaveOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save to Library'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

function TableGroup({ group, products }) {
  return (
    <>
      <tr className="table-group-row">
        <td colSpan={products.length + 1}>{group.name}</td>
      </tr>
      {group.rows.map((row) => (
        <tr key={`${group.name}-${row.label}`}>
          <td className="label-col">{row.label}</td>
          {row.values.map((val, idx) => {
            const isWinner = products[idx]?.id && products[idx].id === row.winner_product_id
            return (
              <td key={idx} className={isWinner ? 'winner-cell' : ''}>
                {val}
                {isWinner && <span className="cell-win-dot" title="Best in row" />}
              </td>
            )
          })}
        </tr>
      ))}
    </>
  )
}
