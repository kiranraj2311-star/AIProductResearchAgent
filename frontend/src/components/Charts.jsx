/* Pure SVG charts for multi-product score comparison & review sentiment */

const SERIES_COLORS = ['#8b5cf6', '#10b981', '#38bdf8', '#f59e0b', '#f43f5e']

const RADAR_AXES = [
  { key: 'price', label: 'Value' },
  { key: 'performance', label: 'Performance' },
  { key: 'durability', label: 'Durability' },
  { key: 'features', label: 'Features' },
  { key: 'battery', label: 'Battery' },
  { key: 'reviews', label: 'Reviews' },
]

export function ScoreRadarChart({ products }) {
  if (!products?.length) return null

  const size = 310
  const cx = size / 2
  const cy = size / 2
  const maxR = 104
  const levels = [25, 50, 75, 100]

  const angleFor = (idx) => (Math.PI * 2 * idx) / RADAR_AXES.length - Math.PI / 2

  const pointAt = (idx, value) => {
    const r = (Math.max(0, Math.min(100, value)) / 100) * maxR
    const angle = angleFor(idx)
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]
  }

  return (
    <div className="radar-wrapper">
      <svg viewBox={`0 0 ${size} ${size}`} className="radar-svg" role="img" aria-label="Product dimension radar chart">
        {/* Grid polygons */}
        {levels.map((lvl) => {
          const pts = RADAR_AXES.map((_, i) => pointAt(i, lvl).join(',')).join(' ')
          return <polygon key={lvl} points={pts} className="radar-grid" />
        })}

        {/* Axis lines & labels */}
        {RADAR_AXES.map((axis, i) => {
          const [x2, y2] = pointAt(i, 100)
          const [lx, ly] = pointAt(i, 122)
          return (
            <g key={axis.key}>
              <line x1={cx} y1={cy} x2={x2} y2={y2} className="radar-axis" />
              <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" className="radar-label">
                {axis.label}
              </text>
            </g>
          )
        })}

        {/* Product polygons */}
        {products.map((p, pIdx) => {
          const color = SERIES_COLORS[pIdx % SERIES_COLORS.length]
          const scores = p.dimension_scores || {}
          const pts = RADAR_AXES.map((axis, i) => pointAt(i, scores[axis.key] || 0).join(',')).join(' ')
          return (
            <g key={p.id}>
              <polygon
                points={pts}
                fill={color}
                fillOpacity="0.16"
                stroke={color}
                strokeWidth="2.2"
              />
              {RADAR_AXES.map((axis, i) => {
                const [dx, dy] = pointAt(i, scores[axis.key] || 0)
                return <circle key={axis.key} cx={dx} cy={dy} r="3.4" fill={color} />
              })}
            </g>
          )
        })}
      </svg>

      <div className="chart-legend">
        {products.map((p, i) => (
          <div key={p.id} className="legend-item">
            <span className="legend-dot" style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }} />
            <span className="legend-name">{p.name}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function DimensionBarsChart({ products }) {
  if (!products?.length) return null

  return (
    <div className="dim-bars">
      {RADAR_AXES.map((axis) => (
        <div key={axis.key} className="dim-group">
          <div className="dim-group-title">{axis.label}</div>
          <div className="dim-rows">
            {products.map((p, i) => {
              const val = Number(p.dimension_scores?.[axis.key] || 0)
              const color = SERIES_COLORS[i % SERIES_COLORS.length]
              return (
                <div key={p.id} className="dim-row">
                  <span className="dim-prod-label" title={p.name}>
                    {p.name.length > 22 ? p.name.slice(0, 21) + '…' : p.name}
                  </span>
                  <div className="dim-track">
                    <div className="dim-fill" style={{ width: `${val}%`, background: color }} />
                  </div>
                  <span className="dim-val">{val}</span>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

export function SentimentBar({ sentiment }) {
  const pos = sentiment?.positive ?? 0
  const neu = sentiment?.neutral ?? 0
  const neg = sentiment?.negative ?? 0
  return (
    <div>
      <div className="sentiment-track" aria-label={`Sentiment: ${pos}% positive, ${neu}% neutral, ${neg}% negative`}>
        <div className="sent-pos" style={{ width: `${pos}%` }} />
        <div className="sent-neu" style={{ width: `${neu}%` }} />
        <div className="sent-neg" style={{ width: `${neg}%` }} />
      </div>
      <div className="sentiment-legend">
        <span className="text-emerald">{pos}% Positive</span>
        <span className="text-amber">{neu}% Neutral</span>
        <span className="text-rose">{neg}% Negative</span>
      </div>
    </div>
  )
}
