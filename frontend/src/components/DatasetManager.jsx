import { useEffect, useState } from 'react'
import { api, formatDate, formatINR } from '../services/api'
import {
  IconDownload,
  IconLink,
  IconSearch,
  IconStar,
  IconTrash,
  IconUpload,
} from './Icons'

export default function DatasetManager({ onQuickCompareProduct }) {
  const [datasets, setDatasets] = useState([])
  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState(['All'])
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('All')
  const [sourceFilter, setSourceFilter] = useState('All')
  const [marketplaceFilter, setMarketplaceFilter] = useState('All')

  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [extracting, setExtracting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const loadCategories = async () => {
    try {
      const catData = await api.listCategories()
      const dynCats = (catData.categories || []).map((c) => c.category)
      setCategories(['All', ...dynCats])
    } catch {
      // keep existing categories
    }
  }

  const loadAll = async (refreshCats = false) => {
    try {
      const [dsData, prodData] = await Promise.all([
        api.listDatasets(),
        api.listProducts({
          search,
          category: categoryFilter,
          sourceType: sourceFilter,
          marketplace: marketplaceFilter,
        }),
      ])
      setDatasets(dsData.datasets || [])
      setProducts(prodData.products || [])
      if (refreshCats) loadCategories()
    } catch (err) {
      setError(err.message)
    }
  }

  useEffect(() => {
    let active = true
    api.listCategories()
      .then((catData) => {
        if (!active) return
        const dynCats = (catData.categories || []).map((c) => c.category)
        setCategories(['All', ...dynCats])
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => loadAll(false), 180)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, categoryFilter, sourceFilter, marketplaceFilter])

  const processFile = (file) => {
    if (!file) return
    const ext = file.name.split('.').pop().toLowerCase()
    if (!['csv', 'json'].includes(ext)) {
      setError('Please upload a .csv or .json dataset file.')
      return
    }
    const reader = new FileReader()
    reader.onload = async (ev) => {
      setUploading(true)
      setError('')
      setMessage('')
      try {
        const res = await api.uploadDataset({
          filename: file.name,
          fileFormat: ext,
          content: String(ev.target?.result || ''),
        })
        setMessage(
          `Uploaded "${res.dataset.filename}" — imported ${res.dataset.row_count} product(s) (${res.dataset.category_summary}).`
        )
        loadAll(true)
      } catch (err) {
        setError(err.message)
      } finally {
        setUploading(false)
      }
    }
    reader.readAsText(file)
  }

  const handleDeleteDataset = async (ds) => {
    if (!window.confirm(`Delete dataset "${ds.filename}" and all imported products?`)) return
    try {
      await api.deleteDataset(ds.id)
      setMessage(`Deleted dataset "${ds.filename}".`)
      loadAll(true)
    } catch (err) {
      setError(err.message)
    }
  }

  const handleUrlImport = async (e) => {
    e.preventDefault()
    if (!urlInput.trim()) return
    setExtracting(true)
    setError('')
    setMessage('')
    try {
      const p = await api.extractUrl(urlInput.trim(), true)
      setMessage(p.fetch_message || `Imported "${p.name}".`)
      setUrlInput('')
      loadAll(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setExtracting(false)
    }
  }

  return (
    <div className="page-stack">
      <div className="page-title-row">
        <div>
          <span className="eyebrow">PERMITTED SOURCES & DATASETS</span>
          <h1>Data Sources & Product Catalog</h1>
          <p className="muted">
            Upload custom CSV/JSON product datasets, import specs from permitted web URLs, and browse all indexed products.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {message && <div className="alert alert-success">{message}</div>}

      <div className="dash-grid">
        {/* CSV / JSON Upload Card */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Upload Product Dataset</h2>
              <p className="muted-sm">Import CSV or JSON files directly into your comparison workspace</p>
            </div>
            <div className="template-btns">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => api.downloadTemplate('csv')}>
                <IconDownload size={14} /> Sample CSV
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => api.downloadTemplate('json')}>
                <IconDownload size={14} /> Sample JSON
              </button>
            </div>
          </div>

          <label
            className={`dropzone ${dragOver ? 'dragover' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragOver(false)
              processFile(e.dataTransfer.files?.[0])
            }}
          >
            <input
              type="file"
              accept=".csv,.json"
              hidden
              onChange={(e) => processFile(e.target.files?.[0])}
            />
            <IconUpload size={26} className="text-violet" />
            <strong>{uploading ? 'Importing dataset...' : 'Drop a CSV or JSON file here, or click to browse'}</strong>
            <span className="muted-sm">Expected columns: name, brand, category, price, rating, specs, review_summary</span>
          </label>

          {datasets.length > 0 && (
            <div className="ds-list">
              <h3>Your Uploaded Datasets</h3>
              {datasets.map((ds) => (
                <div key={ds.id} className="ds-row">
                  <div>
                    <strong>{ds.filename}</strong>
                    <span className="muted-xs">
                      {ds.file_format.toUpperCase()} · {ds.row_count} products · {ds.category_summary} · {formatDate(ds.created_at)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="ghost-icon-btn danger"
                    onClick={() => handleDeleteDataset(ds)}
                    title="Delete dataset"
                  >
                    <IconTrash size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Permitted URL Extractor */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Import from Permitted URL</h2>
              <p className="muted-sm">Extracts JSON-LD Product data, OpenGraph tags & HTML spec tables</p>
            </div>
          </div>
          <form onSubmit={handleUrlImport} className="auth-form">
            <div className="field">
              <label htmlFor="ds-url">Public Product Page URL</label>
              <input
                id="ds-url"
                type="url"
                required
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/laptop-specs"
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={extracting}>
              <IconLink size={16} />
              {extracting ? 'Extracting metadata...' : 'Fetch & Add to Catalog'}
            </button>
          </form>

          <div className="mini-callout">
            <IconSearch size={16} />
            <div>
              <strong>Responsible Collection Policy</strong>
              <p>
                URL extraction only accepts public http/https pages (private/local hosts are blocked),
                uses an explicit ResearchAI User-Agent, and gracefully stores partial metadata if a site limits bots.
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Browse Indexed Product Catalog */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Indexed Product Catalog ({products.length})</h2>
            <p className="muted-sm">Includes curated catalog, uploaded datasets, and imported URLs</p>
          </div>
        </div>

        <div className="filter-bar">
          <div className="search-input-wrap">
            <IconSearch size={16} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products, brands, or specs..."
            />
          </div>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            {categories.map((c) => (
              <option key={c} value={c}>{c === 'All' ? 'All Categories' : c}</option>
            ))}
          </select>
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
            <option value="All">All Sources</option>
            <option value="catalog">Curated Catalog</option>
            <option value="dataset">Uploaded Datasets</option>
            <option value="url">URL Imports</option>
          </select>
          <select value={marketplaceFilter} onChange={(e) => setMarketplaceFilter(e.target.value)}>
            <option value="All">All Marketplaces</option>
            <option value="Amazon">Amazon India</option>
            <option value="Flipkart">Flipkart</option>
          </select>
        </div>

        <div className="table-scroll">
          <table className="compare-table catalog-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Category</th>
                <th>Marketplace Prices</th>
                <th>Rating</th>
                <th>Source</th>
                <th>Missing Specs</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const amzSrc = (p.sources || []).find((s) => String(s.source || '').toLowerCase().includes('amazon'))
                const flpSrc = (p.sources || []).find((s) => String(s.source || '').toLowerCase().includes('flipkart'))
                const amzP = Number(amzSrc?.price || 0)
                const flpP = Number(flpSrc?.price || 0)
                return (
                <tr key={p.id}>
                  <td>
                    <div className="prod-cell">
                      <strong>{p.name}</strong>
                      <span className="muted-xs">{p.brand}</span>
                    </div>
                  </td>
                  <td><span className="tag">{p.category}</span></td>
                  <td>
                    <div className="price-cell-stack">
                      <strong>{formatINR(p.price)}</strong>
                      {(amzP > 0 || flpP > 0) && (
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
                      )}
                    </div>
                  </td>
                  <td>
                    <span className="rating-badge">
                      <IconStar size={12} filled /> {p.rating}
                    </span>
                  </td>
                  <td>
                    <span className={`source-tag ${p.source_type}`}>{p.source_type}</span>
                  </td>
                  <td className="muted-xs">
                    {p.missing_fields?.length ? p.missing_fields.slice(0, 3).join(', ') : 'Complete'}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onQuickCompareProduct(p)}
                    >
                      Compare
                    </button>
                  </td>
                </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
