import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

type User = { _id: string, name: string }
type Summary = { id: string, title: string, role: string, updatedAt: string }

async function request(path: string, options?: RequestInit) {
  const response = await fetch('/api/v1/' + path, options)
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

function Library({ userId }: { userId: string }) {
  const [docs, setDocs] = useState<Summary[]>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [title, setTitle] = useState('')

  useEffect(() => {
    request('documents', { headers: { 'X-User-Id': userId } })
      .then(setDocs).catch(err => setError(err.message))
  }, [userId])

  async function create() {
    if (!docs || saving) return
    setSaving(true)
    setError('')
    try {
      const doc = await request('documents', {
        method: 'POST',
        headers: { 'X-User-Id': userId, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim() || undefined })
      })
      setDocs([doc, ...docs])
      setTitle('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create document.')
    } finally {
      setSaving(false)
    }
  }

  return <main className="mx-auto max-w-3xl px-5 py-14">
    <h1 className="text-3xl font-semibold tracking-tight">Documents</h1>
    <form className="my-7 flex flex-wrap gap-3" onSubmit={e => { e.preventDefault(); void create() }}>
      <input aria-label="New document title" placeholder="Untitled document" maxLength={150}
        value={title} onChange={e => setTitle(e.target.value)} disabled={saving}
        className="min-w-0 flex-auto rounded-lg border border-slate-300 bg-white px-4 py-3" />
      <button disabled={!docs || saving} className="cursor-pointer rounded-lg bg-indigo-700 px-5 py-3 font-medium text-white hover:bg-indigo-800 disabled:opacity-50">
        {saving ? 'Creating…' : '+ New document'}
      </button>
    </form>
    {error && <p role="alert" className="mb-4 text-red-700">{error}</p>}
    {!docs && !error && <p>Loading documents…</p>}
    <ul className="divide-y divide-slate-200 rounded-xl bg-white shadow-sm">
      {docs?.length === 0 && <li className="p-12 text-center text-slate-600">Your first document will appear here.</li>}
      {docs?.map(doc => <li key={doc.id} className="flex items-center gap-4 p-5">
        <span className="flex-1 font-medium wrap-anywhere">{doc.title}</span>
        <span className="text-sm text-slate-600">{doc.role === 'owner' ? 'Owned by you' : 'Shared · ' + doc.role}</span>
        <time className="hidden text-sm text-slate-600 sm:block">{new Date(doc.updatedAt).toLocaleDateString()}</time>
      </li>)}
    </ul>
  </main>
}

function App() {
  const [users, setUsers] = useState<User[]>([])
  const [id, setId] = useState(sessionStorage.getItem('user'))
  const [failed, setFailed] = useState(false)
  useEffect(() => { request('users').then(setUsers).catch(() => setFailed(true)) }, [])
  const current = users.find(user => user._id === id) ?? users[0]
  if (failed) return <p role="alert">Could not load demo users. Refresh to retry.</p>
  if (!current) return <p>Loading workspace…</p>
  return <>
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-4">
        <strong className="text-xl tracking-tight text-indigo-700">Docstor</strong>
        <label className="text-sm text-slate-600">Demo user
          <select value={current._id} className="ml-2 rounded-lg border border-slate-300 p-2 font-medium text-slate-900"
            onChange={e => { sessionStorage.setItem('user', e.target.value); setId(e.target.value) }}>
            {users.map(user => <option key={user._id} value={user._id}>{user.name}</option>)}
          </select>
        </label>
      </div>
    </header>
    <Library key={current._id} userId={current._id} />
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
