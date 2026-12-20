import { useEffect, useState } from 'react'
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

type Props = { id: string, userId: string, readOnly: boolean, close: () => void }

export function DocumentEditor({ id, userId, readOnly, close }: Props) {
  const [title, setTitle] = useState('')
  const [version, setVersion] = useState(0)
  const [change, setChange] = useState(0)
  const [saved, setSaved] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = change !== saved
  function changed() {
    setChange(n => n + 1)
    setError('')
  }
  const editor = useEditor({
    extensions, editable: !readOnly, shouldRerenderOnTransaction: true,
    editorProps: { attributes: { 'aria-label': 'Document body', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: changed
  })

  useEffect(() => {
    if (!editor) return
    let active = true
    request('documents/' + id, { headers: { 'X-User-Id': userId } }).then(doc => {
      if (!active) return
      editor.chain().setMeta('addToHistory', false).setContent(doc.content, { emitUpdate: false, errorOnInvalidContent: true }).run()
      setTitle(doc.title)
      setVersion(doc.version)
    }).catch(err => setError(err.message))
    return () => { active = false }
  }, [editor, id, userId])

  async function save() {
    if (!editor || saving || !dirty || !title.trim()) return
    setSaving(true)
    setError('')
    try {
      const result = await request('documents/' + id, {
        method: 'PATCH',
        headers: { 'X-User-Id': userId, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, version, content: editor.getJSON() })
      })
      setVersion(result.version)
      // Edits made during this request still need another save.
      setSaved(change)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.')
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    if (!dirty || saving || error || !title.trim()) return
    const timer = window.setTimeout(save, 800)
    return () => window.clearTimeout(timer)
  }, [change, dirty, saving, error, title, version, editor])

  useEffect(() => {
    if (!dirty) return
    function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  return <main className="mx-auto max-w-4xl px-4 py-6">
    <div className="mb-4 flex items-center gap-4 text-sm">
      <button className="cursor-pointer font-medium text-indigo-700" disabled={saving}
        onClick={() => { if (!dirty || confirm('Discard unsaved changes?')) close() }}>All documents</button>
      <span role="status" className="ml-auto">{!version ? '' : readOnly ? 'View only' : saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}</span>
      {!readOnly && <button className="cursor-pointer rounded-md bg-indigo-700 px-4 py-2 text-white disabled:opacity-50"
        disabled={!dirty || saving || !title.trim()} onClick={save}>{error ? 'Retry' : 'Save'}</button>}
    </div>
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
