import { Sharing, type Person } from './Sharing'
import { saveDelay } from './autosave'
import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { extensions } from '../extensions'
import { request } from './request'

function Toolbar({ editor }: { editor: Editor }) {
  const actions = [
    ['Bold', 'bold', () => editor.chain().focus().toggleBold().run()],
    ['Italic', 'italic', () => editor.chain().focus().toggleItalic().run()],
    ['Underline', 'underline', () => editor.chain().focus().toggleUnderline().run()],
    ['Bullets', 'bulletList', () => editor.chain().focus().toggleBulletList().run()],
    ['Numbered', 'orderedList', () => editor.chain().focus().toggleOrderedList().run()],
    ['Undo', '', () => editor.chain().focus().undo().run()],
    ['Redo', '', () => editor.chain().focus().redo().run()]
  ] as const
  return <div role="group" aria-label="Formatting" className="sticky top-0 z-10 flex flex-wrap gap-1 border-b border-slate-200 bg-white p-2 text-sm">
    <select aria-label="Paragraph style" className="rounded px-2"
      value={editor.getAttributes('heading').level ?? 0}
      onChange={e => {
        const level = Number(e.target.value) as 0 | 1 | 2 | 3
        if (level) editor.chain().focus().setHeading({ level }).run()
        else editor.chain().focus().setParagraph().run()
      }}>
      <option value="0">Normal text</option>
      {[1, 2, 3].map(n => <option key={n} value={n}>Heading {n}</option>)}
    </select>
    {actions.map(([label, name, run]) => <button key={label} onMouseDown={e => e.preventDefault()}
      aria-pressed={name ? editor.isActive(name) : undefined} onClick={run}
      className="cursor-pointer rounded px-3 py-2 hover:bg-slate-100 aria-pressed:bg-indigo-100 aria-pressed:text-indigo-800">
      {label}
    </button>)}
  </div>
}

type Props = { id: string, userId: string, users: Person[], close: () => void }

export default function DocumentEditor({ id, userId, users, close }: Props) {
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const [role, setRole] = useState('viewer')
  const readOnly = role === 'viewer'
  const [title, setTitle] = useState('')
  const [version, setVersion] = useState(0)
  const baseline = useRef<{ title: string, doc: Editor['state']['doc'] } | null>(null)
  const [edits, setEdits] = useState<{ first: number, last: number } | null>(null)
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = !!edits || saving
  function changed() {
    const now = performance.now()
    setEdits(previous => ({ first: previous?.first ?? now, last: now }))
  }
  const editor = useEditor({
    extensions, editable: !readOnly, shouldRerenderOnTransaction: true,
    editorProps: { attributes: { 'aria-label': 'Document body', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: changed
  })

  useEffect(() => {
    if (!editor) return
    let active = true
    request('documents/' + id).then(doc => {
      if (!active) return
      editor.chain().setMeta('addToHistory', false).setContent(doc.content, { emitUpdate: false, errorOnInvalidContent: true }).run()
      setRole(doc.role)
      editor.setEditable(doc.role !== 'viewer', false)
      baseline.current = { title: doc.title, doc: editor.state.doc }
      setTitle(doc.title)
      setVersion(doc.version)
    }).catch(err => setError(err.message))
    return () => { active = false }
  }, [editor, id])

  async function download() {
    if (!editor || exporting) return
    setExporting(true)
    setExportError('')
    const draft = editor.getJSON()
    try {
      const { wordFile } = await import('./exportWord')
      const url = URL.createObjectURL(await wordFile(title, draft))
      const link = document.createElement('a')
      link.href = url
      link.download = (title.trim() || 'Untitled document').replace(/[\\/:*?"<>|]/g, '_') + '.docx'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch {
      setExportError('Could not export this document. Please try again.')
    } finally {
      setExporting(false)
    }
  }

  async function save() {
    const previous = baseline.current
    if (!editor || !previous || pending.current || !edits || !title.trim()) return
    const doc = editor.state.doc
    const nextTitle = title.trim()
    const rename = nextTitle !== previous.title
    const rewrite = !doc.eq(previous.doc)
    setEdits(null)
    setError('')
    if (!rename && !rewrite) return
    pending.current = true
    setSaving(true)
    try {
      const result = await request('documents/' + id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version,
          title: rename ? nextTitle : undefined,
          content: rewrite ? doc.toJSON() : undefined
        })
      })
      setVersion(result.version)
      baseline.current = { title: nextTitle, doc }
    } catch (err) {
      setEdits(current => current ?? edits)
      setError(err instanceof Error ? err.message : 'Save failed.')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  useEffect(() => {
    if (!edits || saving || error || !title.trim()) return
    const timer = window.setTimeout(save, saveDelay(edits.first, edits.last, performance.now()))
    return () => window.clearTimeout(timer)
  }, [edits, saving, error, title, version, editor])

  useEffect(() => {
    if (!dirty) return
    function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  return <main className="mx-auto max-w-4xl px-4 py-6">
    <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
      <button className="cursor-pointer font-medium text-indigo-700" disabled={saving}
        onClick={() => { if (!dirty || confirm('Discard unsaved changes?')) close() }}>All documents</button>
      <span role="status" className="ml-auto">{!version ? '' : readOnly ? 'View only' : saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}</span>
      {!readOnly && <button className="cursor-pointer rounded-md bg-indigo-700 px-4 py-2 text-white disabled:opacity-50"
        disabled={!dirty || saving || !title.trim()} onClick={save}>{error ? 'Retry' : 'Save'}</button>}
      {version > 0 && <button disabled={exporting} onClick={download} className="rounded-md border border-slate-300 bg-white px-3 py-2">
        {exporting ? 'Exporting…' : 'Export .docx'}
      </button>}
      {role === 'owner' && <Sharing id={id} userId={userId} users={users} />}
    </div>
    {exportError && <p role="alert" className="text-red-700">{exportError}</p>}
    {error && <p role="alert" className="mb-3 text-red-700">{error}</p>}
    {!version && !error && <p>Loading…</p>}
    {version > 0 && editor && <section className="rounded-xl bg-white shadow-sm">
      <input className="w-full px-6 py-5 text-2xl font-semibold" aria-label="Document title" maxLength={150}
        readOnly={readOnly} value={title} onChange={e => { setTitle(e.target.value); changed() }} />
      {!title.trim() && <p className="px-6 text-red-700">Enter a title to save.</p>}
      {!readOnly && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </section>}
  </main>
}
