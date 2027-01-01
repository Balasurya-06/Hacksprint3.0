'use client';
import { useCallback, useEffect, useState } from 'react';
import { LiveKitRoom, ControlBar, RoomAudioRenderer, VideoTrack, useTracks, useParticipants, useSpeakingParticipants } from '@livekit/components-react';
import { Track, RemoteTrackPublication } from 'livekit-client';
import '@livekit/components-styles';

async function command(action: string, data: object) {
  let session = sessionStorage.getItem('webinar-session');
  if (!session) {
    session = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,'0')).join('');
    sessionStorage.setItem('webinar-session',session);
  }
  const response = await fetch('/api/webinar/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session},body:JSON.stringify(data)});
  if (!response.ok) throw new Error(response.status === 403 ? 'Access denied. Check your credentials or webinar role.' : 'The webinar request failed. Refresh and try again.');
  return response.json();
}
function Stage() {
  const tracks = useTracks([Track.Source.Camera, Track.Source.ScreenShare, Track.Source.Microphone, Track.Source.ScreenShareAudio], {onlySubscribed:false});
  const speakers = useSpeakingParticipants();
  const [page,setPage] = useState(0);
  const cameras = tracks.filter(t=>t.source === Track.Source.Camera);
  const pages = Math.max(1,Math.ceil(cameras.length/8));
  const current = Math.min(page,pages-1);
  const visible = cameras.slice(current*8,current*8+8);
  const screens = tracks.filter(t=>t.source === Track.Source.ScreenShare);
  const [selected,setSelected] = useState('');
  const screen = screens.find(t=>t.participant.identity === selected) || screens[0];
  if(screen) visible.unshift(screen);
  const active = cameras.find(t=>t.participant.identity === speakers[0]?.identity);
  if(active && !visible.includes(active)) visible.push(active);
  const audible = tracks.filter(t=>t.source === Track.Source.Microphone && !t.publication.isMuted)
    .sort((a,b)=>Number(b.participant.isSpeaking)-Number(a.participant.isSpeaking)).slice(0,16);
  const desired = new Set([...visible,...audible].map(t=>t.publication.trackSid));
  useEffect(()=>{
    for(const t of tracks) {
      const pub = t.publication;
      if (!(pub instanceof RemoteTrackPublication)) continue;
      const wanted = desired.has(pub.trackSid) || (t.source === Track.Source.ScreenShareAudio && t.participant.identity === screen?.participant.identity);
      if(pub.isDesired !== wanted) pub.setSubscribed(wanted);
    }
  });
  return <><ControlBar controls={{chat:false}}/><RoomAudioRenderer/>
    {screens.length>1 && <select aria-label="Screen to watch" value={screen?.participant.identity} onChange={e=>setSelected(e.target.value)}>{screens.map(t=><option key={t.participant.identity} value={t.participant.identity}>{t.participant.name}</option>)}</select>}
    <section style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(240px,100%),1fr))',gap:8}}>{visible.map(t=><figure key={t.publication.trackSid} style={{gridColumn:t===screen?'1 / -1':undefined}}><VideoTrack trackRef={t} manageSubscription={false} style={{width:'100%',maxHeight:'55vh'}}/><figcaption>{t.participant.name}</figcaption></figure>)}</section>
    {pages>1 && <nav><button disabled={!current} onClick={()=>setPage(current-1)}>Previous cameras</button> {current+1} / {pages} <button disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next cameras</button></nav>}</>;
}
function Moderation({room,report}:{room:string;report:(error:string)=>void}) {
  const participants = useParticipants();
  const [search,setSearch] = useState('');
  const [target,setTarget] = useState('');
  const [code,setCode] = useState('');
  const run = (action:string,data:object) => command(action,{room,target,...data}).then(()=>report('Changes saved.')).catch(e=>report(e.message));
  return <details><summary>Manage webinar</summary>
    <input aria-label="Search participants" placeholder="Search participants" value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="Participant" value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choose participant</option>{participants.filter(p=>p.name?.toLowerCase().includes(search.toLowerCase())).map(p=><option key={p.identity} value={p.identity}>{p.name} ({p.identity.slice(0,6)})</option>)}</select>
    <fieldset disabled={!target}>{['microphone','camera','screen share'].map((label,i)=><span key={label}>{[false,true].map(allow=><button key={String(allow)} onClick={()=>run('restrict',{source:[2,1,3][i],allow})}>{allow?'Allow':'Disable'} {label}</button>)}</span>)}
    {[true,false].map(allow=><button key={String(allow)} onClick={()=>run('promote',{allow})}>{allow?'Grant':'Revoke'} admin</button>)}</fieldset>
    <input type="password" aria-label="Stop code" placeholder="Webinar code" value={code} onChange={e=>setCode(e.target.value)}/><button disabled={!code} onClick={()=>run('stop',{code})}>End for everyone</button></details>;
}
export default function Webinar() {
  const [room,setRoom] = useState<string|null>(null);
  const [name,setName] = useState('');
  const [email,setEmail] = useState('');
  const [code,setCode] = useState('');
  const [media,setMedia] = useState<{url:string;token:string;room:string}|null>(null);
  const [admin,setAdmin] = useState(false);
  const [message,setMessage] = useState('');
  const refresh = useCallback(async()=>{
    try {
      if(media) {setAdmin((await command('role',{room:media.room})).admin);return;}
      const response = await fetch('/api/webinar/status',{cache:'no-store'});
      if(!response.ok) throw Error();
      setRoom((await response.json()).room);
    } catch {setMessage('Unable to refresh webinar status.');}
  },[media]);
  useEffect(()=>{const first=setTimeout(refresh,0);const id=setInterval(refresh,10000);return ()=>{clearTimeout(first);clearInterval(id);};},[refresh]);
  async function enter(host:boolean) {
    try {
      const active = host ? (await command('start',{email,code})).room : room;
      setCode(''); setRoom(active);
      setMedia(await command('join',{room:active,name:host ? name.trim() || 'Host' : name}));
      setMessage('');
    } catch(e) {setMessage((e as Error).message);}
  }
  return <main className="webinar"><style>{'.webinar{padding:7rem 4vw 3rem;min-height:100vh}.webinar h1{font-size:clamp(2rem,5vw,4rem)}.webinar input,.webinar select,.webinar button,.webinar summary{padding:.65rem;margin:.25rem;border:1px solid #888;border-radius:.4rem}.webinar button,.webinar summary{cursor:pointer}.webinar button:disabled{opacity:.5}'}</style><h1>HackSprint Webinar</h1><p role="status">{message}</p>
    {media?<LiveKitRoom token={media.token} serverUrl={media.url} connectOptions={{autoSubscribe:false}} connect audio={false} video={false} options={{adaptiveStream:true,dynacast:true}} onError={e=>setMessage(e.message)} onDisconnected={()=>{setMedia(null);setAdmin(false);}} data-lk-theme="default" style={{height:'76vh'}}>{admin&&<Moderation room={media.room} report={setMessage}/>}<Stage/></LiveKitRoom>:
    <><p>{room?'The webinar is live.':'Waiting for the host to start the webinar.'}</p><input aria-label="Display name" placeholder="Your name" value={name} maxLength={80} onChange={e=>setName(e.target.value)}/><button disabled={!room||!name.trim()} onClick={()=>enter(false)}>Join webinar</button>
    <details><summary>Host access</summary><input type="email" aria-label="Admin email" placeholder="Admin email" value={email} onChange={e=>setEmail(e.target.value)}/><input type="password" aria-label="Webinar code" placeholder="Webinar code" value={code} onChange={e=>setCode(e.target.value)}/><button disabled={!email||!code} onClick={()=>enter(true)}>{room?'Join as host':'Start webinar'}</button></details></>}</main>;
}
