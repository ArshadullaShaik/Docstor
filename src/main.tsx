import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { request } from './request'
import type { Person } from './Sharing'
import './style.css'

import { Workspace } from './Workspace'

function App() {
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
  }

  useEffect(() => { if (sessionStorage.getItem('token')) void signIn() }, [])
  const current = session?.users.find(user => user._id === session.currentId)
  if (!session || !current) return <main className="mx-auto mt-[12vh] max-w-sm rounded-xl bg-white p-7 shadow-sm">
    <h1 className="mb-6 text-2xl font-semibold">Sign in to Docstor</h1>
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void signIn(new FormData(e.currentTarget)) }}>
      <label>Email<input className="mt-1 w-full rounded border p-2" type="email" name="email" autoComplete="username" required /></label>
      <label>Password<input className="mt-1 w-full rounded border p-2" type="password" name="password" autoComplete="current-password" required /></label>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button disabled={busy} className="rounded bg-[#37352f] p-3 text-white">{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
    <p className="mt-4 text-sm text-slate-600">Demo workspace · alex@example.com · Alex-demo-42</p>
  </main>
  return <Workspace current={current} users={session.users} logout={logout}/>
}

createRoot(document.getElementById('root')!).render(<App />)
