import { useEffect, useState } from 'react'
import { api, formatDate, formatINR } from '../services/api'
import {
  IconDownload,
  IconPin,
  IconScale,
  IconSearch,
  IconTrash,
  IconTrophy,
} from './Icons'

export default function SavedComparisons({ onOpenSavedComparison, onCountChange }) {
  const [items, setItems] = useState([])
  const [search, setSearch] = useState('')
  const [useCaseFilter, setUseCaseFilter] = useState('All')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [noteDraft, setNoteDraft] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api.listComparisons({ search, useCase: useCaseFilter })
      setItems(data.comparisons || [])
      if (!search && useCaseFilter === 'All') {
        onCountChange?.((data.comparisons || []).length)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const t = setTimeout(load, 180)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, useCaseFilter])

  const handleTogglePin = async (item) => {
    try {
      await api.updateComparison(item.id, { pinned: !item.pinned })
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  const handleSaveNote = async (id) => {
    try {
      await api.updateComparison(id, { notes: noteDraft })
      setEditingId(null)
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete saved comparison "${item.title}"?`)) return
    try {
      await api.deleteComparison(item.id)
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="page-stack">
      <div className="page-title-row">
        <div>
          <span className="eyebrow">REFERENCE LIBRARY</span>
          <h1>Saved Comparisons</h1>
          <p className="muted">Revisit, annotate, re-open, or export any past product research session.</p>
        </div>
      </div>

      <section className="panel">
        <div className="filter-bar">
          <div className="search-input-wrap">
            <IconSearch size={16} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search titles, products, notes, or winners..."
            />
          </div>
          <select value={useCaseFilter} onChange={(e) => setUseCaseFilter(e.target.value)}>
            <option value="All">All Use Cases</option>
            <option value="Student">Student</option>
            <option value="Professional">Professional</option>
            <option value="Gaming">Gaming</option>
            <option value="Photography">Photography</option>
            <option value="General Use">General Use</option>
          </select>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {loading ? (
          <p className="empty-text">Loading saved comparisons...</p>
        ) : items.length === 0 ? (
          <div className="empty-box">
            <p>No saved comparisons match your filters.</p>
          </div>
        ) : (
          <div className="saved-grid">
            {items.map((item) => (
              <div key={item.id} className={`saved-card ${item.pinned ? 'pinned' : ''}`}>
                <div className="saved-top">
                  <div className="saved-tags">
                    <span className="tag">{item.category}</span>
                    <span className="tag tag-violet">{item.use_case}</span>
                    {item.budget > 0 && <span className="tag">{formatINR(item.budget)}</span>}
                  </div>
                  <div className="saved-icon-actions">
                    <button
                      type="button"
                      className={`ghost-icon-btn ${item.pinned ? 'text-violet' : ''}`}
                      onClick={() => handleTogglePin(item)}
                      title={item.pinned ? 'Unpin' : 'Pin comparison'}
                    >
                      <IconPin size={15} />
                    </button>
                    <button
                      type="button"
                      className="ghost-icon-btn danger"
                      onClick={() => handleDelete(item)}
                      title="Delete comparison"
                    >
                      <IconTrash size={15} />
                    </button>
                  </div>
                </div>

                <h3>{item.title}</h3>
                <p className="muted-sm">{item.product_names.join(' vs ')}</p>

                <div className="saved-winner-row">
                  <span className="winner-pill">
                    <IconTrophy size={12} /> {item.winner_name} ({item.winner_score}/100)
                  </span>
                  <span className="muted-xs">Quality {item.completeness}% · {item.conflict_count} conflicts</span>
                </div>

                {editingId === item.id ? (
                  <div className="note-editor">
                    <textarea
                      rows={2}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Add research notes..."
                    />
                    <div className="note-actions">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingId(null)}>
                        Cancel
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSaveNote(item.id)}>
                        Save note
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="saved-notes">
                    <p>{item.notes || 'No notes added yet.'}</p>
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() => {
                        setEditingId(item.id)
                        setNoteDraft(item.notes || '')
                      }}
                    >
                      {item.notes ? 'Edit note' : 'Add note'}
                    </button>
                  </div>
                )}

                <div className="saved-footer">
                  <span className="date-sm">Updated {formatDate(item.updated_at)}</span>
                  <div className="saved-btns">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => api.exportSavedReport(item.id, item.title, 'html')}
                    >
                      <IconDownload size={14} /> Report
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onOpenSavedComparison(item.id)}
                    >
                      <IconScale size={14} /> Open
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
