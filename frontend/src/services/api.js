const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000'

const TOKEN_KEY = 'researchai_token'
const USER_KEY = 'researchai_user'

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || ''
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function setAuthSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(USER_KEY, JSON.stringify(user))
}

export function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
}

async function apiRequest(path, options = {}) {
  const token = getStoredToken()
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  }

  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    })
  } catch {
    throw new Error('Cannot reach backend at http://127.0.0.1:8000. Make sure FastAPI is running.')
  }

  if (response.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/register') {
    clearAuthSession()
    window.dispatchEvent(new Event('researchai:unauthorized'))
  }

  if (!response.ok) {
    let errMsg = `Request failed (${response.status})`
    try {
      const data = await response.json()
      if (data?.detail) {
        errMsg = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(errMsg)
  }

  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    return response.json()
  }
  return response.text()
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const api = {
  baseUrl: API_BASE,

  // Auth
  login: (email, password) =>
    apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (name, email, password, role = 'Researcher') =>
    apiRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, role }),
    }),
  me: () => apiRequest('/api/auth/me'),
  logout: () => apiRequest('/api/auth/logout', { method: 'POST' }),

  // Dashboard
  dashboardSummary: () => apiRequest('/api/dashboard/summary'),

  // Products & Sources
  listProducts: ({ search = '', category = 'All', sourceType = 'All', marketplace = 'All' } = {}) => {
    const params = new URLSearchParams()
    if (search) params.set('search', search)
    if (category && category !== 'All') params.set('category', category)
    if (sourceType && sourceType !== 'All') params.set('source_type', sourceType)
    if (marketplace && marketplace !== 'All') params.set('marketplace', marketplace)
    const qs = params.toString()
    return apiRequest(`/api/products${qs ? `?${qs}` : ''}`)
  },
  listCategories: () => apiRequest('/api/products/categories'),
  analyzeSentiment: (products) =>
    apiRequest('/api/sentiment/analyze', {
      method: 'POST',
      body: JSON.stringify({ products }),
    }),
  sentimentOverview: (category = 'All') => {
    const qs = category && category !== 'All' ? `?category=${encodeURIComponent(category)}` : ''
    return apiRequest(`/api/sentiment/overview${qs}`)
  },
  parseQuery: (query) =>
    apiRequest('/api/products/parse-query', {
      method: 'POST',
      body: JSON.stringify({ query }),
    }),
  extractUrl: (url, saveToCatalog = true) =>
    apiRequest('/api/products/extract-url', {
      method: 'POST',
      body: JSON.stringify({ url, save_to_catalog: saveToCatalog }),
    }),

  // Datasets
  listDatasets: () => apiRequest('/api/datasets'),
  uploadDataset: ({ filename, fileFormat, content }) =>
    apiRequest('/api/datasets/upload', {
      method: 'POST',
      body: JSON.stringify({ filename, file_format: fileFormat, content }),
    }),
  deleteDataset: (id) => apiRequest(`/api/datasets/${id}`, { method: 'DELETE' }),
  downloadTemplate: async (fmt) => {
    const res = await fetch(`${API_BASE}/api/datasets/template/${fmt}`)
    const blob = await res.blob()
    triggerDownload(blob, `sample_products.${fmt}`)
  },

  // Comparisons
  compare: (payload) =>
    apiRequest('/api/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  saveComparison: (payload) =>
    apiRequest('/api/comparisons/save', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listComparisons: ({ search = '', useCase = 'All' } = {}) => {
    const params = new URLSearchParams()
    if (search) params.set('search', search)
    if (useCase && useCase !== 'All') params.set('use_case', useCase)
    const qs = params.toString()
    return apiRequest(`/api/comparisons${qs ? `?${qs}` : ''}`)
  },
  getComparison: (id) => apiRequest(`/api/comparisons/${id}`),
  updateComparison: (id, payload) =>
    apiRequest(`/api/comparisons/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteComparison: (id) => apiRequest(`/api/comparisons/${id}`, { method: 'DELETE' }),

  // Reports
  exportReportPayload: async ({ title, format, resultPayload, notes = '', sections = null }) => {
    const token = getStoredToken()
    const res = await fetch(`${API_BASE}/api/reports/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        title,
        format,
        result_payload: resultPayload,
        notes,
        sections,
      }),
    })
    if (!res.ok) throw new Error('Failed to generate report.')
    const blob = await res.blob()
    const safeName = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'researchai_report'
    triggerDownload(blob, `${safeName}.${format === 'markdown' ? 'md' : format}`)
  },
  exportSavedReport: async (id, title, format) => {
    const token = getStoredToken()
    const res = await fetch(`${API_BASE}/api/comparisons/${id}/export?format=${format}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new Error('Failed to download report.')
    const blob = await res.blob()
    const safeName = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'researchai_report'
    triggerDownload(blob, `${safeName}.${format === 'markdown' ? 'md' : format}`)
  },
}

export function formatINR(value) {
  const num = Number(value || 0)
  if (!num || num <= 0) return 'Not listed'
  return `₹${Math.round(num).toLocaleString('en-IN')}`
}

export function formatDate(iso) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return ''
  }
}
