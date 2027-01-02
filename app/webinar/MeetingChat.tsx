'use client';
import { useEffect, useRef, useState } from 'react';
import { useDataChannel } from '@livekit/components-react';

export type ChatMessage = {id:string; author:string; body:string; revision:number; pinned:boolean};
// Same rule as the server: something visible is required.
const visible = (text:string)=>/[^\s\p{Cc}\p{Default_Ignorable_Code_Point}\u2800]/u.test(text);
type Props = {
  messages: ChatMessage[];
  admin: boolean;
  update: (action:string, data:object) => Promise<void>;
};

export default function MeetingChat({messages,admin,update}:Props) {
  const [draft,setDraft] = useState('');
  const [editing,setEditing] = useState<ChatMessage|null>(null);
  const [editText,setEditText] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const atBottom = useRef(true);
  const pendingId = useRef('');
  const pinned = messages.filter(m=>m.pinned);
  const others = messages.filter(m=>!m.pinned);
  const latest = others.at(-1)?.id;
  const refetch = useRef<ReturnType<typeof setTimeout>>(undefined);
  useDataChannel(msg=>{
    // Only the server (no sender) announces changes. Jitter and coalesce so a full room does not refetch at once.
    if (msg.topic !== 'chat' || msg.from || refetch.current) return;
    refetch.current = setTimeout(()=>{refetch.current=undefined;update('role',{}).catch(()=>{});},Math.random()*750);
  });
  useEffect(()=>()=>{clearTimeout(refetch.current);refetch.current=undefined;},[update]);
  useEffect(()=>{
    if (atBottom.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  },[latest]);

  async function submit(action:string, message?:ChatMessage) {
    setBusy(true);
    setError('');
    try {
      if (action === 'chat-send') {
        pendingId.current ||= crypto.randomUUID();
        await update(action,{id:pendingId.current,text:draft});
        pendingId.current = '';
        setDraft('');
      } else if (message) {
        await update(action,{id:message.id,revision:message.revision,text:editText,allow:!message.pinned});
        if (action !== 'chat-pin') setEditing(null);
      }
    } catch(e) {setError((e as Error).message);}
    finally {setBusy(false);}
  }
  const item = (m:ChatMessage)=><li key={m.id}>
        <strong>{m.author}</strong>{m.revision>1 && <small> · Edited</small>}
        {admin && editing?.id===m.id ? <form onSubmit={e=>{e.preventDefault();void submit('chat-edit',editing);}}>
          <textarea aria-label="Edit message" maxLength={1000} value={editText} onChange={e=>setEditText(e.target.value)} autoFocus/>
          <div><button disabled={busy || !visible(editText)}>Save</button><button type="button" disabled={busy} onClick={()=>setEditing(null)}>Cancel</button></div>
        </form> : <><p>{m.body}</p>{admin && <div>
          <button disabled={busy} onClick={()=>void submit('chat-pin',m)}>{m.pinned ? 'Unpin' : 'Pin'}</button>
          <button disabled={busy} onClick={()=>{setEditing(m);setEditText(m.body);}}>Edit</button>
          <button disabled={busy} onClick={()=>void submit('chat-delete',m)}>Delete</button>
        </div>}</>}
  </li>;
  return <section className="wb-panel wb-chat" aria-labelledby="meeting-chat-title">
    <h2 id="meeting-chat-title">Meeting chat</h2>
    {pinned.length > 0 && <div className="wb-pinned"><h3>Pinned</h3><ol aria-label="Pinned messages">{pinned.map(item)}</ol></div>}
    <ol ref={list} aria-label="Recent messages" aria-live="polite" aria-relevant="additions text" onScroll={e=>{
      const el=e.currentTarget;
      atBottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<24;
    }}>
      {others.map(item)}
    </ol>
    {!messages.length && <p>No messages yet.</p>}
    <form onSubmit={e=>{e.preventDefault();void submit('chat-send');}}>
      <label className="wb-field">Message everyone<textarea rows={2} maxLength={1000} disabled={busy} value={draft} onChange={e=>{pendingId.current='';setDraft(e.target.value);}}/></label>
      <button className="wb-primary" disabled={busy || !visible(draft)}>Send message</button>
    </form>
    {error && <p role="alert">{error}</p>}
  </section>;
}
