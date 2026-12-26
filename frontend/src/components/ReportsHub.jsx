import { useEffect, useMemo, useState } from 'react'
import { api, formatDate, formatINR } from '../services/api'
import {
  IconCheck,
  IconDownload,
  IconFileText,
  IconPlus,
  IconPrinter,
  IconSearch,
  IconTrophy,
  IconX,
} from './Icons'

const SECTION_OPTIONS = [
  { id: 'verdict', label: 'Final Verdict & Reasons' },
  { id: 'table', label: 'Side-by-Side Specs Table' },
  { id: 'use_cases', label: 'Use-Case Matrix' },
  { id: 'reviews', label: 'Review Sentiment & Pros/Cons' },
  { id: 'data_quality', label: 'Missing Specs & Conflicts' },
]

export default function ReportsHub({ onOpenSavedComparison }) {
  const [comparisons, setComparisons] = useState([])
  const [catalog, setCatalog] = useState([])
  const [loading, setLoading] = useState(true)

  // Builder state
  const [builderMode, setBuilderMode] = useState('saved') // 'saved' | 'custom'
  const [selectedSavedId, setSelectedSavedId] = useState('')
  const [customProducts, setCustomProducts] = useState(['Apple iPhone 15', 'OnePlus Nord 4 5G'])
  const [customSearch, setCustomSearch] = useState('')
  const [showDropdown, setShowDropdown] = useState(false)
  const [customBudget, setCustomBudget] = useState(60000)
  const [customUseCase, setCustomUseCase] = useState('Student')

  const [reportTitle, setReportTitle] = useState('')
  const [reportNotes, setReportNotes] = useState('')
  const [sections, setSections] = useState(SECTION_OPTIONS.map((s) => s.id))
  const [previewResult, setPreviewResult] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)

  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([api.listComparisons(), api.listProducts()])
      .then(([cData, pData]) => {
        const list = cData.comparisons || []
        setComparisons(list)
        setCatalog(pData.products || [])
        if (list.length > 0) {
          setSelectedSavedId(String(list[0].id))
          setReportTitle(list[0].title)
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [])

  // Load saved comparison preview when selection changes
  useEffect(() => {
    if (builderMode !== 'saved' || !selectedSavedId) return
    let active = true
    api.getComparison(selectedSavedId)
      .then((d) => {
        if (!active) return
        setPreviewResult(d.result_payload || null)
        setReportTitle(d.title || '')
        setReportNotes(d.notes || '')
      })
      .catch((err) => { if (active) setError(err.message) })
      .finally(() => { if (active) setPreviewLoading(false) })
    return () => { active = false }
  }, [builderMode, selectedSavedId])

  const suggestions = useMemo(() => {
    const q = customSearch.trim().toLowerCase()
    return catalog
      .filter(
        (p) =>
          !customProducts.includes(p.name) &&
          (!q || p.name.toLowerCase().includes(q) || (p.brand || '').toLowerCase().includes(q))
      )
      .slice(0, 7)
  }, [catalog, customSearch, customProducts])

  const handleGenerateCustomPreview = async () => {
    if (customProducts.length < 2) {
      setError('Add at least 2 products to generate a report.')
      return
    }
    setPreviewLoading(true)
    setError('')
    setMessage('')
    try {
      const res = await api.compare({
        products: customProducts,
        budget: Number(customBudget) || 0,
        use_case: customUseCase,
      })
      setPreviewResult(res)
      if (!reportTitle.trim()) {
        setReportTitle(`${res.detected_category} Research Report — ${customUseCase}`)
      }
      setMessage('Live report preview ready! Choose a format below to download.')
    } catch (err) {
      setError(err.message)
    } finally {
      setPreviewLoading(false)
    }
  }

  const toggleSection = (id) => {
    setSections((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev // keep at least 1 section
        return prev.filter((x) => x !== id)
      }
      return [...prev, id]
    })
  }

  const handleExportCustom = async (fmt) => {
    if (!previewResult) {
      setError('Generate or select a comparison preview first.')
      return
    }
    setError('')
    setMessage('')
    try {
      const title = reportTitle.trim() || `${previewResult.detected_category || 'Product'} Research Report`
      await api.exportReportPayload({
        title,
        format: fmt,
        resultPayload: previewResult,
        notes: reportNotes,
        sections,
      })
      setMessage(`Downloaded "${title}" as ${fmt.toUpperCase()}.`)
    } catch (err) {
      setError(err.message)
    }
  }

  const handleQuickDownload = async (item, fmt) => {
    setMessage('')
    setError('')
    try {
      await api.exportSavedReport(item.id, item.title, fmt)
      setMessage(`Exported "${item.title}" as ${fmt.toUpperCase()}.`)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="page-stack">
      <div className="page-title-row">
        <div>
          <span className="eyebrow">EXPORT & DOCUMENTATION STUDIO</span>
          <h1>Report Generation Studio</h1>
          <p className="muted">
            Build tailored, downloadable product research reports from saved comparisons or fresh product selections
            — choose your sections, preview live, and export in HTML/PDF, Markdown, CSV, or JSON.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {message && <div className="alert alert-success">{message}</div>}

      {/* Interactive Report Builder */}
      <div className="report-studio-grid">
        <section className="panel no-print">
          <div className="segmented-tabs">
            <button
              type="button"
              className={builderMode === 'saved' ? 'active' : ''}
              onClick={() => setBuilderMode('saved')}
            >
              From Saved Comparison
            </button>
            <button
              type="button"
              className={builderMode === 'custom' ? 'active' : ''}
              onClick={() => {
                setBuilderMode('custom')
                setPreviewResult(null)
              }}
            >
              Build Custom Report
            </button>
          </div>

          {builderMode === 'saved' ? (
            <div className="field">
              <label htmlFor="rep-saved">Select Saved Comparison</label>
              <select
                id="rep-saved"
                value={selectedSavedId}
                onChange={(e) => setSelectedSavedId(e.target.value)}
              >
                {comparisons.length === 0 && <option value="">No saved comparisons yet</option>}
                {comparisons.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.title} ({c.use_case})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="wb-section">
              <label className="wb-label">Products ({customProducts.length}/5)</label>
              <div className="autocomplete-wrap">
                <div className="input-with-btn">
                  <input
                    type="text"
                    value={customSearch}
                    onFocus={() => setShowDropdown(true)}
                    onBlur={() => setTimeout(() => setShowDropdown(false), 180)}
                    onChange={(e) => { setCustomSearch(e.target.value); setShowDropdown(true) }}
                    placeholder="Search catalog to add..."
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      if (customSearch.trim() && customProducts.length < 5 && !customProducts.includes(customSearch.trim())) {
                        setCustomProducts((prev) => [...prev, customSearch.trim()])
                        setCustomSearch('')
                      }
                    }}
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
                          if (customProducts.length < 5) {
                            setCustomProducts((prev) => [...prev, p.name])
                            setCustomSearch('')
                            setShowDropdown(false)
                          }
                        }}
                      >
                        <div>
                          <strong>{p.name}</strong>
                          <span className="muted-sm">{p.category}</span>
                        </div>
                        <span className="ac-price">{formatINR(p.price)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="selected-chips">
                {customProducts.map((n) => (
                  <span key={n} className="product-chip">
                    {n}
                    <button type="button" onClick={() => setCustomProducts((prev) => prev.filter((x) => x !== n))}>
                      <IconX size={13} />
                    </button>
                  </span>
                ))}
              </div>
              <div className="wb-two-col">
                <div className="field">
                  <label htmlFor="rep-budget">Budget (₹)</label>
                  <input
                    id="rep-budget"
                    type="number"
                    min="0"
                    step="1000"
                    value={customBudget}
                    onChange={(e) => setCustomBudget(Number(e.target.value) || 0)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="rep-uc">Use Case</label>
                  <select id="rep-uc" value={customUseCase} onChange={(e) => setCustomUseCase(e.target.value)}>
                    <option>Student</option>
                    <option>Professional</option>
                    <option>Gaming</option>
                    <option>Photography</option>
                    <option>General Use</option>
                  </select>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleGenerateCustomPreview}
                disabled={previewLoading}
              >
                <IconSearch size={15} />
                {previewLoading ? 'Generating preview...' : 'Generate Live Preview'}
              </button>
            </div>
          )}

          <div className="field">
            <label htmlFor="rep-title">Report Title</label>
            <input
              id="rep-title"
              type="text"
              value={reportTitle}
              onChange={(e) => setReportTitle(e.target.value)}
              placeholder="e.g., Q4 Laptop Buying Recommendation"
            />
          </div>

          <div className="field">
            <label htmlFor="rep-notes">Executive Notes (Included in HTML/MD/JSON)</label>
            <textarea
              id="rep-notes"
              rows={2}
              value={reportNotes}
              onChange={(e) => setReportNotes(e.target.value)}
              placeholder="Add buying context, sale dates, or stakeholder summary..."
            />
          </div>

          <div className="field">
            <label>Sections to Include</label>
            <div className="section-toggles">
              {SECTION_OPTIONS.map((opt) => {
                const active = sections.includes(opt.id)
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`section-toggle-btn ${active ? 'active' : ''}`}
                    onClick={() => toggleSection(opt.id)}
                  >
                    <IconCheck size={14} />
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="export-btn-row">
            <button type="button" className="btn btn-primary" onClick={() => handleExportCustom('html')} disabled={!previewResult}>
              <IconDownload size={15} /> Download HTML / PDF
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExportCustom('md')} disabled={!previewResult}>
              MD
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExportCustom('csv')} disabled={!previewResult}>
              CSV
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExportCustom('json')} disabled={!previewResult}>
              JSON
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.print()} disabled={!previewResult} title="Print preview">
              <IconPrinter size={15} />
            </button>
          </div>
        </section>

        {/* Live Formatted Report Preview */}
        <section className="panel report-preview-panel">
          <div className="panel-header">
            <div>
              <h2>Live Report Preview</h2>
              <p className="muted-sm">Exact sections selected on the left will appear in your exported file</p>
            </div>
            <span className="tag tag-violet">{sections.length} / {SECTION_OPTIONS.length} sections</span>
          </div>

          {previewLoading ? (
            <p className="empty-text">Building live preview...</p>
          ) : !previewResult ? (
            <div className="empty-box">
              <IconFileText size={28} className="text-violet" />
              <p>Select a saved comparison or click <strong>Generate Live Preview</strong> to inspect your report.</p>
            </div>
          ) : (
            <div className="report-doc-preview">
              <div className="rdp-header">
                <h3>{reportTitle || 'Product Research Report'}</h3>
                <p>
                  {previewResult.use_case} · Budget: {previewResult.budget > 0 ? formatINR(previewResult.budget) : 'Flexible'} · {(previewResult.products || []).length} products
                </p>
              </div>

              {sections.includes('verdict') && previewResult.recommendation && (
                <div className="rdp-block winner">
                  <span className="rdp-label">Final Recommendation</span>
                  <strong>
                    <IconTrophy size={13} /> {previewResult.recommendation.winner_name} ({previewResult.recommendation.winner_score}/100)
                  </strong>
                  <p>{previewResult.recommendation.summary}</p>
                </div>
              )}

              {reportNotes && (
                <div className="rdp-block">
                  <span className="rdp-label">Notes</span>
                  <p>{reportNotes}</p>
                </div>
              )}

              {sections.includes('table') && (
                <div className="rdp-block">
                  <span className="rdp-label">Side-by-Side Matrix ({(previewResult.comparison_table || []).length} rows)</span>
                  <div className="rdp-mini-grid">
                    {(previewResult.products || []).map((p) => (
                      <div key={p.id} className="rdp-mini-card">
                        <strong>{p.name}</strong>
                        <span>{formatINR(p.price)} · ★ {p.rating}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {sections.includes('use_cases') && (
                <div className="rdp-block">
                  <span className="rdp-label">Use-Case Winners</span>
                  <div className="aspect-grid">
                    {(previewResult.use_case_matrix || []).map((u) => (
                      <span key={u.use_case} className="tag">
                        {u.use_case}: {u.winner_name.split(' ').slice(0, 2).join(' ')} ({u.score})
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {sections.includes('reviews') && (
                <div className="rdp-block">
                  <span className="rdp-label">Customer Sentiment Snapshot</span>
                  {(previewResult.products || []).map((p) => (
                    <div key={p.id} className="rdp-sent-row">
                      <span>{p.name}</span>
                      <strong className="text-emerald">
                        {p.review_analysis?.sentiment?.positive ?? 0}% pos
                      </strong>
                    </div>
                  ))}
                </div>
              )}

              {sections.includes('data_quality') && previewResult.data_quality && (
                <div className="rdp-block">
                  <span className="rdp-label">Data Quality & Conflicts</span>
                  <p>
                    Avg completeness: <strong>{previewResult.data_quality.average_completeness}%</strong> · Conflicts flagged: <strong>{previewResult.data_quality.total_conflicts}</strong> · Missing flags: <strong>{previewResult.data_quality.total_missing_items}</strong>
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Saved Reports Quick Export Table */}
      <section className="panel no-print">
        <div className="panel-header">
          <div>
            <h2>Saved Comparison Reports ({comparisons.length})</h2>
            <p className="muted-sm">One-click download of any saved comparison in all 4 formats</p>
          </div>
        </div>

        {loading ? (
          <p className="empty-text">Loading saved reports...</p>
        ) : comparisons.length === 0 ? (
          <div className="empty-box">
            <p>Save a product comparison to list it here for quick downloads.</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="compare-table catalog-table">
              <thead>
                <tr>
                  <th>Report Title</th>
                  <th>Products</th>
                  <th>Top Pick</th>
                  <th>Use Case / Budget</th>
                  <th>Updated</th>
                  <th>Quick Export</th>
                </tr>
              </thead>
              <tbody>
                {comparisons.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <button
                        type="button"
                        className="btn-link strong-link"
                        onClick={() => onOpenSavedComparison(item.id)}
                      >
                        {item.title}
                      </button>
                    </td>
                    <td className="muted-xs">{item.product_names.join(' vs ')}</td>
                    <td>
                      <span className="winner-pill">
                        <IconTrophy size={12} /> {item.winner_name}
                      </span>
                    </td>
                    <td className="muted-xs">
                      {item.use_case} · {item.budget > 0 ? formatINR(item.budget) : 'Flexible'}
                    </td>
                    <td className="muted-xs">{formatDate(item.updated_at)}</td>
                    <td>
                      <div className="export-btn-row">
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => handleQuickDownload(item, 'html')}>
                          <IconDownload size={13} /> HTML/PDF
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleQuickDownload(item, 'md')}>MD</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleQuickDownload(item, 'csv')}>CSV</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleQuickDownload(item, 'json')}>JSON</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
