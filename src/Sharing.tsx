import { useRef, useState } from 'react'
import { request } from './request'

export type Person = { _id: string, name: string }
type Grant = { userId: string, role: 'editor' | 'viewer' }

export function Sharing({ id, userId, users }: { id: string, userId: string, users: Person[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [grants, setGrants] = useState<Grant[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function update(person?: Person, role?: string) {
    setBusy(true)
    setError('')
    setMessage('')
    if (!person) setGrants(undefined)
    const existing = person && grants?.some(g => g.userId === person._id)
    const method = !person ? 'GET' : !role ? 'DELETE' : existing ? 'PATCH' : 'POST'
    try {
      const path = 'documents/' + id + '/shares' + (existing ? '/' + person._id : '')
      setGrants(await request(path, {
        method, headers: { 'X-User-Id': userId, 'Content-Type': 'application/json' },
        body: role ? JSON.stringify({ role, userId: person?._id }) : undefined
      }))
      if (person) setMessage(role ? person.name + ' now has ' + role + ' access.' : 'Removed access for ' + person.name + '.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not manage sharing.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <button className="cursor-pointer rounded-md bg-indigo-700 px-4 py-2 text-white"
      onClick={() => { dialog.current?.showModal(); void update() }}>Share</button>
    <dialog ref={dialog} aria-labelledby="sharing-title" onCancel={e => { if (busy) e.preventDefault() }}
      className="m-auto w-[min(28rem,92vw)] rounded-2xl p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/40">
      <h2 id="sharing-title" className="text-xl font-semibold">Share document</h2>
      <p className="my-3 text-slate-600">Editors can change the title and content. Viewers can only read. Changes apply immediately.</p>
      {grants && users.map(person => {
        const grant = grants.find(g => g.userId === person._id)
        return <div key={person._id} className="flex items-center justify-between border-t border-slate-200 py-3">
          <span className="font-medium">{person.name}</span>
          {person._id === userId ? <span>Owner (you)</span> :
            <select aria-label={'Access for ' + person.name} disabled={busy} value={grant?.role ?? ''}
              onChange={e => void update(person, e.target.value)} className="rounded-lg border border-slate-300 p-2">
              <option value="">{grant ? 'Remove access' : 'No access'}</option>
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>}
        </div>
      })}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="mt-4 flex items-center justify-between gap-3">
        <span role="status">{busy ? 'Updating…' : message}</span>
        <button disabled={busy} onClick={() => dialog.current?.close()}
          className="cursor-pointer rounded-lg bg-indigo-700 px-5 py-2 text-white">Done</button>
      </div>
    </dialog>
  </>
}
