'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function HomePage() {
  const [conn, setConn] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/introspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connectionString: conn }),
      })
      const json = await res.json() as { data?: unknown; schemas?: unknown; error?: string }
      if (!res.ok) throw new Error(json.error ?? 'Unknown error')
      sessionStorage.setItem('rlsData', JSON.stringify(json.data))
      sessionStorage.setItem('rlsSchemas', JSON.stringify(json.schemas))
      router.push('/dashboard')
    } catch (err) {
      setError(String(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-indigo-600 mb-4">
            <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-white">RLS Visualizer</h1>
          <p className="text-gray-400 mt-2">PostgreSQL Row Level Security Policy Manager</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
          <form onSubmit={handleConnect} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">Connection String</label>
              <input
                type="password"
                value={conn}
                onChange={e => setConn(e.target.value)}
                placeholder="postgresql://user:password@host:5432/dbname"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-gray-100 placeholder-gray-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 font-mono text-sm"
                required
              />
              <p className="text-xs text-gray-500 mt-1">Never stored. Add ?sslmode=disable for local DBs.</p>
            </div>
            {error && <div className="bg-red-900/50 border border-red-700 rounded-lg px-4 py-3 text-red-300 text-sm">{error}</div>}
            <button
              type="submit"
              disabled={loading || !conn}
              className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-3 px-4 rounded-lg transition-colors"
            >
              {loading ? 'Connecting...' : 'Connect & Analyze'}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
