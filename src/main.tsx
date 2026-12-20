import { lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { fileExtension, formats } from '../formats.ts'
import { request } from './request'
import type { Person } from './Sharing'
import './style.css'

type Summary = { id: string, title: string, role: string, updatedAt: string }

const DocumentEditor = lazy(() => import('./DocumentEditor'))

function Library({ open }: { open: (id: string) => void }) {
  const [docs, setDocs] = useState<Summary[]>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState('')

  const [title, setTitle] = useState('')

  useEffect(() => {
    request('documents')
      .then(setDocs).catch(err => setError(err.message))
  }, [])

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
        headers: { 'Content-Type': file ? 'application/octet-stream' : 'application/json' },
        body: file ?? JSON.stringify({ title: title.trim() || undefined })
      })
      open(doc.id)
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
          disabled={!!saving} onClick={() => open(doc.id)}>
        <span className="flex-1 font-medium wrap-anywhere">{doc.title}</span>
        <span className="text-sm text-slate-600">{doc.role === 'owner' ? 'Owned by you' : 'Shared · ' + doc.role}</span>
        <time className="hidden text-sm text-slate-600 sm:block">{new Date(doc.updatedAt).toLocaleDateString()}</time>
        </button>
      </li>)}
    </ul>
  </main>
}

function App() {
  const [docId, setDocId] = useState<string>()
  const [session, setSession] = useState<{ currentId: string, users: Person[] }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(!!sessionStorage.getItem('token'))

  async function signIn(form?: FormData) {
    setBusy(true)
    setError('')
    try {
      if (form) {
        const { token } = await request('login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.fromEntries(form))
        })
        sessionStorage.setItem('token', token)
      }
      setSession(await request('users'))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    try {
      await request('logout', { method: 'POST' })
      setError('')
    } catch {
      setError('Signed out locally. Server session removal could not be confirmed.')
    }
    sessionStorage.removeItem('token')
    setSession(undefined)
    setDocId(undefined)
  }

  useEffect(() => { if (sessionStorage.getItem('token')) void signIn() }, [])
  const current = session?.users.find(user => user._id === session.currentId)
  if (!session || !current) return <main className="mx-auto mt-20 max-w-sm rounded-xl bg-white p-7 shadow-sm">
    <h1 className="mb-6 text-2xl font-semibold">Sign in to Docstor</h1>
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void signIn(new FormData(e.currentTarget)) }}>
      <label>Email<input className="mt-1 w-full rounded border p-2" type="email" name="email" autoComplete="username" required /></label>
      <label>Password<input className="mt-1 w-full rounded border p-2" type="password" name="password" autoComplete="current-password" required /></label>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button disabled={busy} className="rounded bg-indigo-700 p-3 text-white">{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
    <p className="mt-4 text-sm text-slate-600">Use the demo credentials in the README. Use sample documents only.</p>
  </main>
  return <>
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-4">
        <strong className="text-xl tracking-tight text-indigo-700">Docstor</strong>
        <span>{current.name} {!docId && <button className="ml-3 text-indigo-700" onClick={logout}>Sign out</button>}</span>
      </div>
    </header>
    {docId ? <Suspense fallback={<p>Loading editor…</p>}><DocumentEditor id={docId} userId={current._id} users={session.users} close={() => setDocId(undefined)} /></Suspense>
      : <Library open={setDocId} />}
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
