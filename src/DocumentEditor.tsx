import { Icon } from './Icon'
import { Comments, type Thread } from './Comments'
import { Sharing, type Person } from './Sharing'
import { saveDelay } from './autosave'
import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { extensions } from '../extensions'
import { request } from './request'

function Toolbar({ editor, comment }: { editor: Editor, comment: () => void }) {
  const actions = [
    ['Bold','format_bold','bold', () => editor.chain().focus().toggleBold().run()],
    ['Italic','format_italic','italic', () => editor.chain().focus().toggleItalic().run()],
    ['Underline','format_underlined','underline', () => editor.chain().focus().toggleUnderline().run()],
    ['Inline code','code','code', () => editor.chain().focus().toggleCode().run()],
    ['Insert link','link','link', () => {
      const href = prompt('Link URL',editor.getAttributes('link').href || 'https://')
      if (href === '') editor.chain().focus().unsetLink().run()
      else if (href && /^https?:\/\//i.test(href)) editor.chain().focus().setLink({href}).run()
    }],
    ['Add comment','add_comment','',comment]
  ] as const
  return <div className="tools" role="toolbar" aria-label="Text formatting">
    {actions.map(([label,icon,name,run]) => <button key={label} aria-label={label} title={label} onMouseDown={e => e.preventDefault()}
      aria-pressed={name ? editor.isActive(name) : undefined} onClick={run}><Icon name={icon} size={17}/></button>)}
    <label title="Text color"><Icon name="format_color_text" size={17}/><input aria-label="Text color" type="color" onChange={e => editor.chain().focus().setColor(e.target.value).run()}/></label>
  </div>
}

function BlockBar({ editor }: { editor: Editor }) {
  const actions = [
    ['Bulleted list', 'format_list_bulleted', 'bulletList', () => editor.chain().focus().toggleBulletList().run()],
    ['Numbered list', 'format_list_numbered', 'orderedList', () => editor.chain().focus().toggleOrderedList().run()],
    ['Checklist', 'checklist', 'taskList', () => editor.chain().focus().toggleTaskList().run()],
    ['Callout', 'info', 'blockquote', () => editor.chain().focus().toggleBlockquote().run()],
    ['Insert table', 'table_chart', '', () => editor.chain().focus().insertTable({ rows: 3, cols: 3 }).run()],
    ['Undo', 'undo', '', () => editor.chain().focus().undo().run()],
    ['Redo', 'redo', '', () => editor.chain().focus().redo().run()]
  ] as const
  return <div className="block-bar" role="toolbar" aria-label="Document blocks and history">
    <select aria-label="Paragraph style" value={editor.getAttributes('heading').level ?? 0}
      onChange={e => {
        const level = Number(e.target.value) as 0 | 1 | 2 | 3
        if (level) editor.chain().focus().setHeading({ level }).run()
        else editor.chain().focus().setParagraph().run()
      }}>
      <option value="0">Normal text</option>
      <option value="1">Heading 1</option>
      <option value="2">Heading 2</option>
      <option value="3">Heading 3</option>
    </select>
    {actions.map(([label, icon, name, run]) => <button key={label} aria-label={label} title={label} onMouseDown={e => e.preventDefault()}
      aria-pressed={name ? editor.isActive(name) : undefined} onClick={run}><Icon name={icon} size={17}/></button>)}
  </div>
}

type ActiveMember = { userId: string, name: string, typing: boolean }
type Props = { id:string, userId:string, users:Person[], guard: React.RefObject<() => boolean>, toggle:()=>void, browse:(name:string)=>void, trash:()=>void, rename:(title:string)=>void, onCopy:(doc:{ id:string, title:string, role:string })=>void }

export default function DocumentEditor({ id,userId,users,guard,toggle,browse,trash,rename,onCopy }: Props) {
  const [comments,setComments] = useState<Thread[]>([])
  const [activeMembers, setActiveMembers] = useState<ActiveMember[]>([])
  const lastTypingPing = useRef(0)
  const [drawer,setDrawer] = useState(innerWidth >= 1080)
  const [composing,compose] = useState(false)
  const [menu,setMenu] = useState(false)
  const starKey = userId + ':star:' + id
  const [star,setStar] = useState(!!localStorage.getItem(starKey))
  const [cover,setCover] = useState(!!localStorage.getItem('cover:'+id))
  const [symbol,setSymbol] = useState(localStorage.getItem('symbol:'+id))
  function comment() { setDrawer(true); compose(true) }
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
  const [conflict, setConflict] = useState(false)
  const dirty = !!edits || saving
  const canEditRef = useRef(false)
  canEditRef.current = !readOnly
  function changed() {
    const now = performance.now()
    setEdits(previous => ({ first: previous?.first ?? now, last: now }))
    if (canEditRef.current && now - lastTypingPing.current > 1500) {
      lastTypingPing.current = now
      void request('documents/' + id + '/presence', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ typing: true })
      }).catch(() => {})
    }
  }
  const editor = useEditor({
    extensions, editable: !readOnly, shouldRerenderOnTransaction: true,
    editorProps: { attributes: { 'aria-label': 'Document body', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: changed
  })

  async function load(isActive = () => true) {
    if (!editor) return
    try {
      const doc = await request('documents/' + id)
      if (!isActive()) return
      editor.chain().setMeta('addToHistory', false).setContent(doc.content, { emitUpdate: false, errorOnInvalidContent: true }).run()
      setComments(doc.comments || [])
      setRole(doc.role)
      editor.setEditable(doc.role !== 'viewer', false)
      baseline.current = { title: doc.title, doc: editor.state.doc }
      setTitle(doc.title)
      setVersion(doc.version)
      setEdits(null)
      setError('')
      setConflict(false)
    } catch (err) {
      if (isActive()) setError(err instanceof Error ? err.message : 'Could not open document.')
    }
  }

  useEffect(() => {
    if (!editor) return
    let active = true
    void load(() => active)
    return () => { active = false }
  }, [editor, id])

  useEffect(() => {
    const controller = new AbortController()
    async function subscribe() {
      try {
        const headers: HeadersInit = {}
        const token = sessionStorage.getItem('token')
        if (token) headers.Authorization = 'Bearer ' + token
        const response = await fetch('/api/v1/documents/' + id + '/presence', { headers, signal: controller.signal })
        if (!response.ok || !response.body) return
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const events = buffer.split('\n\n')
          buffer = events.pop() ?? ''
          for (const event of events) {
            const lines = event.split('\n')
            const kind = lines.find(l => l.startsWith('event: '))?.slice(7)
            const line = lines.find(l => l.startsWith('data: '))
            if (!line) continue
            if (kind === 'comments') setComments(JSON.parse(line.slice(6)))
            else setActiveMembers(JSON.parse(line.slice(6)))
          }
        }
      } catch {
        // Ignore abort on unmount/switch.
      }
    }
    void subscribe()
    return () => controller.abort()
  }, [id])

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
    const renamed = nextTitle !== previous.title
    const rewrite = !doc.eq(previous.doc)
    setEdits(null)
    setError('')
    if (!renamed && !rewrite) return
    pending.current = true
    setSaving(true)
    try {
      const result = await request('documents/' + id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version,
          title: renamed ? nextTitle : undefined,
          content: rewrite ? doc.toJSON() : undefined
        })
      })
      rename(nextTitle)
      setVersion(result.version)
      baseline.current = { title: nextTitle, doc }
      setConflict(false)
    } catch (err) {
      setEdits(current => current ?? edits)
      setConflict((err as { status?: number })?.status === 409)
      setError(err instanceof Error ? err.message : 'Save failed.')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  async function saveCopy() {
    if (!editor || saving) return
    setSaving(true)
    setError('')
    try {
      const copyTitle = (title.trim() || 'Untitled document').slice(0, 143) + ' (copy)'
      const created = await request('documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: copyTitle, content: editor.getJSON() })
      })
      setEdits(null)
      setConflict(false)
      onCopy(created)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save copy.')
    } finally {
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

  useEffect(() => {
    guard.current = () => !saving && (!dirty || confirm('Discard unsaved changes?'))
    return () => { guard.current = () => true }
  }, [dirty, saving, guard])

  const status = readOnly ? 'View only' : saving ? 'Saving…' : error ? 'Retry' : dirty ? 'Save' : 'Saved'
  return <>
    <header>
      <button aria-label="Toggle sidebar" onClick={toggle}><Icon name="dock_to_right"/></button>
      <nav><button onClick={() => browse('Recent')}>Documents</button><span>/</span><strong className="truncate">{title}</strong></nav>
      <div className="actions">
        <button className="save" title={status} disabled={!dirty || saving || !title.trim()} onClick={save}><Icon name={dirty ? 'cloud_upload':'cloud_done'} size={16}/><span>{status}</span></button>
        <div className="avatars" aria-label="Active collaborators">
          {activeMembers.map(member => <span key={member.userId} title={member.name + (member.typing ? ' (typing…)' : '')}
            className={'avatar' + (member.typing ? ' typing' : '')}>{member.name[0]}</span>)}
        </div>
        {activeMembers.some(m => m.typing && m.userId !== userId) && (
          <span className="typing-label" aria-live="polite">
            {activeMembers.filter(m => m.typing && m.userId !== userId).map(m => m.name).join(', ')} typing…
          </span>
        )}
        <button className="comment-toggle" aria-label="Comments" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}><Icon name="chat_bubble_outline"/><b>{comments.filter(c => !c.resolved).length}</b></button>
        {role === 'owner' && <Sharing id={id} userId={userId} users={users}/>}
        <button title="Favorite document" aria-pressed={star} onClick={() => {
          if (star) localStorage.removeItem(starKey)
          else localStorage.setItem(starKey,'1')
          setStar(!star)
        }}><Icon name="star"/></button>
        <button aria-label="More document options" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="more_horiz" size={21}/></button>
      </div>
      {menu && <><button className="dismiss" aria-label="Close menu" onClick={() => setMenu(false)}/>
        <div className="popup" onClick={() => setMenu(false)}>
          <button onClick={() => browse('Import file')}>Import file</button>
          <button onClick={download} disabled={exporting || !version}>Export .docx</button>
          <button onClick={() => browse('Workspace')}>Account</button>
          <button onClick={trash}>Move to local trash</button>
        </div></>}
    </header>
    <div className="body">
      <main className="canvas"><article>
        {(error || exportError) && <div className="mb-3 flex flex-wrap items-center gap-2" role="alert">
          <span>{error || exportError}</span>
          {conflict && <>
            <button className="primary" disabled={saving} onClick={() => void saveCopy()}>Save as copy</button>
            <button className="border border-slate-300 px-3 py-1" disabled={saving} onClick={() => void load()}>Reload latest</button>
          </>}
        </div>}
        {version > 0 && editor && <>
          {cover && <div className="cover"/>}
          <div className="page-actions">
            <button onClick={() => {
              const next = prompt('Page icon (one symbol, blank to reset)',symbol ?? '')
              if (next === null) return
              const icon = Array.from(next)[0] || ''
              setSymbol(icon); localStorage.setItem('symbol:'+id,icon)
            }}><Icon name="mood" size={15}/>Add icon</button>
            <button onClick={() => {
              if (cover) localStorage.removeItem('cover:'+id)
              else localStorage.setItem('cover:'+id,'1')
              setCover(!cover)
            }}><Icon name="image" size={15}/>{cover ? 'Remove' : 'Add'} cover</button>
            {!readOnly && <button onClick={comment}><Icon name="add_comment" size={15}/>Add comment</button>}
          </div>
          <h1>{symbol || <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="text-on-surface shrink-0" aria-hidden="true">
                <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"></path>
                <path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"></path>
                <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"></path>
                <path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"></path>
              </svg>}
            <input aria-label="Document title" maxLength={150} value={title} readOnly={readOnly} onChange={e => {setTitle(e.target.value);changed()}}/>
          </h1>
          {!title.trim() && <p role="alert">Enter a title to save.</p>}
          {!readOnly && <BlockBar editor={editor}/>}
          <div className="writing">
            {!readOnly && !editor.state.selection.empty && <Toolbar editor={editor} comment={comment}/>}
            <EditorContent editor={editor}/>
          </div>
        </>}
      </article></main>
      {drawer && <Comments id={id} comments={comments} update={setComments} close={() => {setDrawer(false);compose(false)}} readOnly={readOnly} composing={composing} compose={compose}/>}
    </div>
  </>
}
