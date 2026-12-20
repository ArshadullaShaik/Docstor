import { lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { fileExtension, formats } from '../formats.ts'
import './style.css'

type User = { _id: string, name: string }
type Summary = { id: string, title: string, role: string, updatedAt: string }

import { request } from './request'
const DocumentEditor = lazy(async () => ({ default: (await import('./DocumentEditor')).DocumentEditor }))

function Library({ userId, open }: { userId: string, open: (doc: Summary) => void }) {
  const [docs, setDocs] = useState<Summary[]>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState('')

  const [title, setTitle] = useState('')

  useEffect(() => {
    request('documents', { headers: { 'X-User-Id': userId } })
      .then(setDocs).catch(err => setError(err.message))
  }, [userId])

  async function create(file?: File) {
    if (!docs || saving) return
    setSaving(file ? 'import' : 'new')
    setError('')
    try {
      const ext = file && fileExtension(file.name)
      if (file && !ext) throw new Error('Choose a supported document format.')
      if (file && file.size > (ext === '.docx' ? 2097152 : 102400)) {
        throw new Error('Maximum size is 2 MB for Word or 100 KB for text files.')
      }
      if (file && !file.size) throw new Error('The file is empty.')
      const path = file ? 'documents?filename=' + encodeURIComponent(file.name) : 'documents'
      const doc = await request(path, {
        method: 'POST',
        headers: { 'X-User-Id': userId, 'Content-Type': file ? 'application/octet-stream' : 'application/json' },
        body: file ?? JSON.stringify({ title: title.trim() || undefined })
      })
      open(doc)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create document.')
    } finally {
      setSaving('')
    }
  }

  return <main className="mx-auto max-w-3xl px-5 py-14">
    <h1 className="text-3xl font-semibold tracking-tight">Documents</h1>
    <form className="my-7 flex flex-wrap gap-3" onSubmit={e => { e.preventDefault(); void create() }}>
      <input aria-label="New document title" placeholder="Untitled document" maxLength={150}
        value={title} onChange={e => setTitle(e.target.value)} disabled={!!saving}
        className="min-w-0 flex-auto rounded-lg border border-slate-300 bg-white px-4 py-3" />
      <button disabled={!docs || !!saving} className="cursor-pointer rounded-lg bg-indigo-700 px-5 py-3 font-medium text-white hover:bg-indigo-800 disabled:opacity-50">
        {saving === 'new' ? 'Creating…' : '+ New document'}
      </button>
    </form>
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <label className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium hover:bg-slate-100 focus-within:ring-2">
        {saving === 'import' ? 'Importing…' : 'Import file'}
        <input type="file" accept={formats.join(',')} className="sr-only" disabled={!docs || !!saving}
          aria-describedby="file-types" onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void create(file)
          }} />
      </label>
      <span id="file-types" className="text-sm text-slate-600">UTF-8 .txt, .md, .markdown, .csv · 100 KB<br />.docx · 2 MB · Text only, up to 100 KB extracted</span>
    </div>
    {error && <p role="alert" className="mb-4 text-red-700">{error}</p>}
    {!docs && !error && <p>Loading documents…</p>}
    <ul className="divide-y divide-slate-200 rounded-xl bg-white shadow-sm">
      {docs?.length === 0 && <li className="p-12 text-center text-slate-600">Your first document will appear here.</li>}
      {docs?.map(doc => <li key={doc.id}>
        <button className="flex w-full cursor-pointer items-center gap-4 p-5 text-left hover:text-indigo-700"
          disabled={!!saving} onClick={() => open(doc)}>
        <span className="flex-1 font-medium wrap-anywhere">{doc.title}</span>
        <span className="text-sm text-slate-600">{doc.role === 'owner' ? 'Owned by you' : 'Shared · ' + doc.role}</span>
        <time className="hidden text-sm text-slate-600 sm:block">{new Date(doc.updatedAt).toLocaleDateString()}</time>
        </button>

      </li>)}
    </ul>
  </main>
}

function App() {
  const [doc, setDoc] = useState<Summary>()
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
        {doc ? <span>{current.name}</span> : <label className="text-sm text-slate-600">Demo user
          <select value={current._id} className="ml-2 rounded-lg border border-slate-300 p-2 font-medium text-slate-900"
            onChange={e => { sessionStorage.setItem('user', e.target.value); setId(e.target.value) }}>
            {users.map(user => <option key={user._id} value={user._id}>{user.name}</option>)}
          </select>
        </label>}
      </div>
    </header>
    {doc ? <Suspense fallback={<p>Loading editor…</p>}><DocumentEditor id={doc.id} userId={current._id} users={users} close={() => setDoc(undefined)} /></Suspense>
      : <Library key={current._id} userId={current._id} open={setDoc} />}
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
