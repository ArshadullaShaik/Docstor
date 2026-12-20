import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { request } from './request'
import { Icon } from './Icon'
import type { Person } from './Sharing'
import { fileExtension, formats } from '../formats'

const DocumentEditor = lazy(() => import('./DocumentEditor'))
type Summary = { id: string, title: string, role: string }
type Props = { current: Person, users: Person[], logout: () => void }

export function Workspace({ current, users, logout }: Props) {
  const [docs, setDocs] = useState<Summary[]>([])
  const [active, setActive] = useState('')
  const [sidebar, setSidebar] = useState(window.innerWidth > 900)
  const [filter, setFilter] = useState('')
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [hidden, setHidden] = useState<string[]>(() => JSON.parse(localStorage.getItem(current._id + ':trash') || '[]'))
  const guard = useRef(() => true)
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  function browse(view: string) {
    setFilter(view)
    setQuery('')
    dialog.current?.showModal()
    search.current?.focus()
  }
  function open(id: string) {
    if (active !== id && !guard.current()) return
    setActive(id)
    setError('')
    dialog.current?.close()
    if (innerWidth <= 900) setSidebar(false)
  }
  useEffect(() => {
    request('documents').then((list: Summary[]) => {
      setDocs(list)
      const available = list.filter(d => !hidden.includes(d.id))
      setActive(available[0]?.id ?? '')
    }).catch(err => setError(err.message)).finally(() => setBusy(false))
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        browse('Search')
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  async function create(file?: File) {
    if (busy || !guard.current()) return
    setBusy(true)
    dialog.current?.close()
    setError('')
    try {
      if (file && !fileExtension(file.name)) throw new Error('Unsupported document format.')
      if (file && !file.size) throw new Error('The file is empty.')
      const doc = await request(file ? 'documents?filename=' + encodeURIComponent(file.name) : 'documents', {
        method: 'POST', headers: { 'Content-Type': file ? 'application/octet-stream' : 'application/json' },
        body: file ?? '{}'
      })
      setDocs(prev => [doc, ...prev])
      setActive(doc.id)
      if (innerWidth <= 900) setSidebar(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot create document.')
    } finally { setBusy(false) }
  }
  function trash(id: string) {
    if (id === active && !guard.current()) return
    const next = hidden.includes(id) ? hidden.filter(item => item !== id) : [...hidden, id]
    localStorage.setItem(current._id + ':trash', JSON.stringify(next))
    setHidden(next)
    if (id === active) setActive('')
  }
  async function remove(doc: Summary) {
    if (doc.id === active && !guard.current()) return
    if (doc.role !== 'owner') return trash(doc.id)
    setError('')
    try {
      await request('documents/' + doc.id, { method: 'DELETE' })
      setDocs(prev => prev.filter(item => item.id !== doc.id))
      if (doc.id === active) setActive('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot delete document.')
    }
  }
  const available = docs.filter(d => !hidden.includes(d.id))
  const results = (filter === 'Trash' ? docs.filter(d => hidden.includes(d.id)) : available)
    .filter(d => filter !== 'Shared with me' || d.role !== 'owner')
    .filter(d => filter !== 'Favorites' || localStorage.getItem(current._id + ':star:' + d.id))
    .filter(d => d.title.toLowerCase().includes(query.toLowerCase()))
  function page(d: Summary) {
    return <div key={d.id} className="doc-row">
      <button className="doc-open" aria-current={active === d.id ? 'page' : undefined} onClick={() => open(d.id)}>
        <Icon name="description" size={16}/><span className="truncate">{d.title}</span>
        {d.role !== 'owner' && <Icon name="group" size={14}/>}
      </button>
      <button className="doc-del" aria-label={'Delete ' + d.title} title={d.role === 'owner' ? 'Delete' : 'Remove'}
        onClick={() => void remove(d)}><Icon name="delete" size={15}/></button>
    </div>
  }
  const toggle = () => setSidebar(v => !v)
  return <div className="workspace">
    {sidebar && <>
      <button aria-label="Close sidebar" className="scrim" onClick={toggle}/>
      <aside className="sidebar" aria-label="Workspace navigation">
        <div className="nav-body">
          <button className="brand" onClick={() => browse('Workspace')}><b>D</b>Docstor<Icon name="unfold_more" size={16}/></button>
          <button className="search" onClick={() => browse('Search')}><Icon name="search" size={16}/> Search...<kbd>⌘K</kbd></button>
          <nav>{[['schedule','Recent'],['group','Shared with me'],['delete','Trash']].map(([icon,label]) =>
            <button key={label} onClick={() => browse(label)}><Icon name={icon}/>{label}</button>)}</nav>
          <nav className="tree">
            <small>Documents</small>
            {available.map(page)}
          </nav>
        </div>
        <footer><button disabled={busy} onClick={() => void create()}><Icon name="add"/>New Document</button>
          <button aria-label="Import file" title="Import file" onClick={() => browse('Import file')}><Icon name="upload"/></button></footer>
      </aside>
    </>}
    <input hidden ref={picker} type="file" accept={formats.join(',')} onChange={e => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (file) void create(file)
    }}/>
    <dialog className="panel" ref={dialog} aria-label={filter}>
      <div className="row"><h2>{filter}</h2><button aria-label="Close" onClick={() => dialog.current?.close()}><Icon name="close"/></button></div>
      {filter === 'Workspace' ? <>
        <p>Signed in as {current.name}</p>
        <button onClick={() => browse('Favorites')}>Favorites</button>
        <button onClick={() => { if (guard.current()) logout() }}>Sign out</button>
      </> : filter === 'Import file' ? <>
        <p>UTF-8 .txt, .md, .markdown, .csv up to 100 KB or .docx up to 2 MB (100 KB extracted text). Text only.</p>
        <button className="primary" onClick={() => picker.current?.click()}>Choose file</button>
      </> : <>
        <input ref={search} placeholder="Search documents..." value={query} onChange={e => setQuery(e.target.value)}/>
        {filter === 'Trash' && <p>Hidden on this device only.</p>}
        {results.map(d => <button key={d.id} onClick={() => filter === 'Trash' ? trash(d.id) : open(d.id)}>
          <span className="truncate">{d.title}</span><small>{filter === 'Trash' ? 'Restore' : d.role === 'owner' ? 'Owned by you' : 'Shared · ' + d.role}</small>
        </button>)}
        {!results.length && <p>No documents found.</p>}
      </>}
    </dialog>
    <div className="work">
      {error && <button role="alert" className="text-red-700 p-2" onClick={() => setError('')}>{error} ×</button>}
      {active ? <Suspense fallback={<p className="p-6">Opening…</p>}>
        <DocumentEditor key={active} id={active} users={users} userId={current._id} guard={guard} toggle={toggle}
          browse={browse} trash={() => trash(active)}
          onCopy={doc => { setDocs(prev => [doc, ...prev]); setActive(doc.id) }}
          rename={title => setDocs(prev => prev.map(d => d.id === active ? {...d,title} : d))}/>
      </Suspense> : <>
        <header><button aria-label="Toggle sidebar" onClick={toggle}><Icon name="dock_to_right"/></button>Documents</header>
        <div className="empty"><h1>{busy ? 'Loading…' : 'Documents'}</h1>
          <button className="primary" disabled={busy} onClick={() => create()}>New Document</button>
          <button onClick={() => browse('Import file')}>Import file</button>
          {available.map(page)}
        </div>
      </>}
    </div>
  </div>
}
