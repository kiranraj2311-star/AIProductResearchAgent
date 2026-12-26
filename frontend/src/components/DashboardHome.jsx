import { useEffect, useState } from 'react'
import { api, formatDate, formatINR } from '../services/api'
import AIQuerySpotlight from './AIQuerySpotlight'
import {
  IconArrowRight,
  IconBookmark,
  IconDatabase,
  IconFileText,
  IconLayers,
  IconMessageSquare,
  IconPin,
  IconScale,
  IconShield,
  IconStar,
  IconTrophy,
} from './Icons'

export default function DashboardHome({ user, onStartCompare, onOpenSavedComparison, onNavigate }) {
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api.dashboardSummary()
      .then((data) => { if (active) setSummary(data) })
      .catch((err) => { if (active) setError(err.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const metrics = summary?.metrics || {
    saved_comparisons: 0,
    products_indexed: 0,
    datasets_uploaded: 0,
    url_imports: 0,
    avg_data_quality: 0,
    conflicts_detected: 0,
  }

  const maxCatCount = Math.max(1, ...(summary?.categories || []).map((c) => c.count))

  return (
    <div className="page-stack">
      {/* Compact Welcome Header */}
      <div className="page-title-row">
        <div>
          <span className="eyebrow">AI PRODUCT INTELLIGENCE WORKSPACE</span>
          <h1>Welcome back, {user?.name?.split(' ')[0] || 'Researcher'}</h1>
          <p className="muted">
            Research specifications, compare Amazon &amp; Flipkart prices, analyze customer reviews, and export reports.
          </p>
        </div>
        <div className="preset-actions">
          <button type="button" className="btn btn-secondary" onClick={() => onNavigate('reports')}>
            <IconFileText size={16} /> Generate Report
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('compare')}>
            <IconScale size={16} /> New Comparison
          </button>
        </div>
      </div>

      {/* Signature Unique AI Query Component */}
      <AIQuerySpotlight
        onRunQuery={(query, preview) => {
          if (preview?.suggested_products?.length >= 2) {
            onStartCompare({
              products: preview.suggested_products.map((p) => p.name),
              budget: preview.budget || 0,
              useCase: preview.use_case || 'General Use',
              naturalQuery: query,
              autoRun: true,
            })
          } else {
            onStartCompare({ naturalQuery: query, autoRun: true })
          }
        }}
      />

      {error && <div className="alert alert-error">{error}</div>}

      {/* Highlighted Core Modules — every card launches a live feature */}
      <section className="capability-grid">
        {[
          {
            id: 'compare',
            title: 'Weighted Smart Compare',
            desc: 'Compare 2–5 products with live importance sliders, radar charts, and conflict checks.',
            icon: IconScale,
            tone: 'purple',
            cta: 'Open Workbench',
          },
          {
            id: 'sentiment',
            title: 'Sentiment & Reviews',
            desc: 'Mine positive/negative feedback, star ratings, pros/cons, and aspect sentiment heatmaps.',
            icon: IconMessageSquare,
            tone: 'emerald',
            cta: 'Analyze Reviews',
          },
          {
            id: 'reports',
            title: 'Report Generator Studio',
            desc: 'Customize report sections, preview live, and export HTML/PDF, MD, CSV, or JSON.',
            icon: IconFileText,
            tone: 'blue',
            cta: 'Build Report',
          },
          {
            id: 'datasets',
            title: 'Sources & CSV/JSON Upload',
            desc: 'Import permitted web URLs or upload datasets directly into the searchable catalog.',
            icon: IconLayers,
            tone: 'amber',
            cta: 'Manage Data',
          },
        ].map((card) => {
          const Icon = card.icon
          return (
            <button
              key={card.id}
              type="button"
              className={`capability-card ${card.tone}`}
              onClick={() => onNavigate(card.id)}
            >
              <div className={`kpi-icon ${card.tone}`}><Icon size={20} /></div>
              <h3>{card.title}</h3>
              <p>{card.desc}</p>
              <span className="cap-cta">{card.cta} <IconArrowRight size={13} /></span>
            </button>
          )
        })}
      </section>

      {/* KPI Cards */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon purple"><IconBookmark size={20} /></div>
          <div className="kpi-body">
            <span>Saved Comparisons</span>
            <strong>{loading ? '—' : metrics.saved_comparisons}</strong>
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon blue"><IconScale size={20} /></div>
          <div className="kpi-body">
            <span>Products Indexed</span>
            <strong>{loading ? '—' : metrics.products_indexed}</strong>
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon emerald"><IconDatabase size={20} /></div>
          <div className="kpi-body">
            <span>Datasets &amp; URL Imports</span>
            <strong>{loading ? '—' : metrics.datasets_uploaded + metrics.url_imports}</strong>
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon amber"><IconShield size={20} /></div>
          <div className="kpi-body">
            <span>Avg Data Quality</span>
            <strong>{loading ? '—' : `${metrics.avg_data_quality}%`}</strong>
          </div>
        </div>
      </section>

      <div className="dash-grid">
        {/* Recent Saved Comparisons */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Recent Comparisons</h2>
              <p className="muted-sm">Reopen your saved analyses or download updated reports</p>
            </div>
            <button type="button" className="btn-link" onClick={() => onNavigate('saved')}>
              View all <IconArrowRight size={14} />
            </button>
          </div>

          {loading ? (
            <p className="empty-text">Loading comparisons...</p>
          ) : (summary?.recent_comparisons || []).length === 0 ? (
            <div className="empty-box">
              <p>No saved comparisons yet.</p>
              <button type="button" className="btn btn-secondary" onClick={() => onNavigate('compare')}>
                Run your first comparison
              </button>
            </div>
          ) : (
            <div className="recent-list">
              {summary.recent_comparisons.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="recent-row"
                  onClick={() => onOpenSavedComparison(item.id)}
                >
                  <div className="recent-main">
                    <div className="recent-title">
                      {item.pinned && <IconPin size={13} className="text-violet" />}
                      <strong>{item.title}</strong>
                      <span className="tag">{item.use_case}</span>
                    </div>
                    <span className="muted-sm">{item.product_names?.join(' vs ')}</span>
                  </div>
                  <div className="recent-right">
                    <span className="winner-pill">
                      <IconTrophy size={12} /> {item.winner_name || 'Winner'} ({item.winner_score})
                    </span>
                    <span className="date-sm">{formatDate(item.updated_at)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Category Breakdown */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Indexed Catalog</h2>
              <p className="muted-sm">Products across Amazon, Flipkart &amp; uploaded datasets</p>
            </div>
            <button type="button" className="btn-link" onClick={() => onNavigate('datasets')}>
              Manage <IconArrowRight size={14} />
            </button>
          </div>
          <div className="cat-bars">
            {(summary?.categories || []).map((c) => (
              <div key={c.category} className="cat-bar-row">
                <div className="cat-bar-top">
                  <span>{c.category}</span>
                  <strong>{c.count} items</strong>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${Math.round((c.count / maxCatCount) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mini-callout">
            <IconShield size={16} />
            <div>
              <strong>{metrics.conflicts_detected} source conflicts flagged</strong>
              <p>Cross-source auditing automatically spots differing prices, specs, and missing fields.</p>
            </div>
          </div>
        </section>
      </div>

      {/* Featured Top-Rated Products */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Top Rated Products to Compare</h2>
            <p className="muted-sm">Launch an instant multi-criteria comparison preset</p>
          </div>
          <div className="preset-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                onStartCompare({
                  products: ['Apple iPhone 16 Pro', 'Samsung Galaxy S25 Ultra', 'OnePlus 13 5G'],
                  budget: 130000,
                  useCase: 'Photography',
                  autoRun: true,
                })
              }
            >
              Flagship Phones
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                onStartCompare({
                  products: ['Apple MacBook Air 13" M3', 'Lenovo Legion Slim 5 Gen 9', 'ASUS Zenbook 14 OLED (UX3405)'],
                  budget: 110000,
                  useCase: 'Student',
                  autoRun: true,
                })
              }
            >
              Laptops Showdown
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                onStartCompare({
                  products: ['Sony WH-1000XM5', 'Bose QuietComfort Ultra', 'Sennheiser HD 560S Open-Back Headphones'],
                  budget: 30000,
                  useCase: 'Professional',
                  autoRun: true,
                })
              }
            >
              Pro Headphones
            </button>
          </div>
        </div>

        <div className="featured-grid">
          {(summary?.featured_products || []).map((p) => (
            <div key={p.id} className="product-mini-card">
              <div className="pmc-top">
                <span className="tag">{p.category}</span>
                <span className="rating-badge">
                  <IconStar size={12} filled /> {p.rating}
                </span>
              </div>
              <h3>{p.name}</h3>
              <p className="pmc-price">{formatINR(p.price)}</p>
              <div className="pmc-footer">
                <span className="muted-sm">{Number(p.review_count || 0).toLocaleString('en-IN')} reviews</span>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() =>
                    onStartCompare({
                      products: [p.name],
                      budget: Math.round(p.price * 1.15),
                      useCase: p.use_cases?.[0] || 'General Use',
                      autoRun: false,
                    })
                  }
                >
                  Add to compare
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
