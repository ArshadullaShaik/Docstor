import { useState } from 'react'
import { Icon } from './Icon'
import { request } from './request'

type Entry = { author: string, text: string }
export type Thread = Entry & { _id: string, createdAt: string, resolved: boolean, replies: Entry[] }

type Props = { id:string, comments: Thread[], update:(list:Thread[])=>void, close:()=>void, readOnly:boolean, composing:boolean, compose:(value:boolean)=>void }
export function Comments({ id, comments, update, close, readOnly, composing, compose }: Props) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function send(body: object, form?: HTMLFormElement) {
    setBusy(true)
    setError('')
    try {
      update(await request('documents/' + id + '/comments', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
      }))
      form?.reset()
      if (!('thread' in body)) compose(false)
    } catch (err) { setError(err instanceof Error ? err.message : 'Comment failed.') }
    finally { setBusy(false) }
  }
  function input(thread?: string) {
    return <form onSubmit={e => {
      e.preventDefault()
      const text = new FormData(e.currentTarget).get('text')
      void send({thread,text},e.currentTarget)
    }}>
      <input name="text" required maxLength={2000} autoFocus={!thread} placeholder={thread ? 'Reply...' : 'Add a comment...'} disabled={busy}/>
      {!thread && <button className="primary" disabled={busy}>Post</button>}
    </form>
  }
  return <aside className="comments">
    <div className="row"><h2>Comments</h2><button aria-label="Close comments drawer" onClick={close}><Icon name="close" size={16}/></button></div>
    {error && <p role="alert">{error}</p>}
    {composing && !readOnly && input()}
    {!comments.length && !composing && <p>No comments yet.</p>}
    {comments.map(c => <section key={c._id} className={c.resolved ? 'resolved' : ''}>
      <div className="row">
        <span className="avatar">{c.author[0]}</span>
        <div className="mr-auto">{c.author}<small>{Math.max(0,Math.floor((Date.now()-Date.parse(c.createdAt))/60000))}m ago</small></div>
        {!readOnly && <button disabled={busy} onClick={() => send({thread:c._id,resolved:!c.resolved})}><Icon name="check_circle" size={16}/>{c.resolved ? 'Reopen' : 'Resolve'}</button>}
      </div>
      <p>{c.text}</p>
      {c.replies.map((reply,i) => <p key={i}><strong>{reply.author}</strong> {reply.text}</p>)}
      {!readOnly && !c.resolved && input(c._id)}
    </section>)}
  </aside>
}
