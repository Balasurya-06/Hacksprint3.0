'use client';
import { useCallback, useEffect, useState } from 'react';
import { LiveKitRoom, ControlBar, RoomAudioRenderer, VideoTrack, useTracks, useParticipants, useSpeakingParticipants } from '@livekit/components-react';
import { Track, RemoteTrackPublication } from 'livekit-client';
import '@livekit/components-styles';
import './webinar.css';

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
  const participants = useParticipants();
  const tracks = useTracks([Track.Source.Camera, Track.Source.ScreenShare, Track.Source.Microphone, Track.Source.ScreenShareAudio], {onlySubscribed:false});
  const speakers = useSpeakingParticipants();
  const [page,setPage] = useState(0);
  const cameras = tracks.filter(t=>t.source === Track.Source.Camera && !t.publication.isMuted);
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
  return <section className="wb-stage wb-panel" aria-label="Webinar stage">
    <header className="wb-stage-head"><h2>Live stage</h2><span>{participants.length} {participants.length === 1 ? 'participant' : 'participants'}</span></header>
    <RoomAudioRenderer/>
    {screens.length > 1 && <label className="wb-field">Shared screen<select value={screen?.participant.identity} onChange={e=>setSelected(e.target.value)}>{screens.map(t=><option key={t.participant.identity} value={t.participant.identity}>{t.participant.name || 'Participant'}</option>)}</select></label>}
    <div className="wb-gallery">
      {!visible.length && <div className="wb-empty"><strong>Cameras are off</strong><p>Camera feeds and shared screens appear here.</p></div>}
      {visible.map(t=><figure className={t === screen ? 'wb-screen' : ''} key={t.publication.trackSid}>
        <VideoTrack trackRef={t} manageSubscription={false}/>
        <figcaption>{t.participant.name || 'Participant'}{t === screen && ' · Shared screen'}</figcaption>
      </figure>)}
    </div>
    {pages > 1 && <nav className="wb-pagination" aria-label="Camera pages"><button disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><span>{current+1} of {pages}</span><button disabled={current === pages-1} onClick={()=>setPage(current+1)}>Next</button></nav>}
    <ControlBar controls={{chat:false}}/>
  </section>;
}
function Moderation({room,report}:{room:string;report:(error:string)=>void}) {
  const participants = useParticipants();
  const [search,setSearch] = useState('');
  const [target,setTarget] = useState('');
  const [code,setCode] = useState('');
  const [busy,setBusy] = useState(false);
  const matches = participants.filter(p=>(p.name || p.identity).toLowerCase().includes(search.trim().toLowerCase()));
  const selected = matches.find(p=>p.identity === target);
  async function run(action:string,data:object) {
    setBusy(true);
    try {
      await command(action,{room,target,...data});
      report(action === 'stop' ? 'Webinar ended.' : 'Permissions updated.');
    } catch(e) {report((e as Error).message);}
    finally {setBusy(false);}
  }
  return <aside className="wb-panel wb-host"><details open>
    <summary>Host controls</summary>
    <div className="wb-stack">
      <label className="wb-field">Find a participant<input type="search" placeholder="Search by name" value={search} onChange={e=>{setSearch(e.target.value);setTarget('');}}/></label>
      <label className="wb-field">Participant<select value={selected?.identity || ''} onChange={e=>setTarget(e.target.value)}>
        <option value="">{matches.length ? 'Choose a participant' : 'No matches'}</option>
        {matches.map(p=><option key={p.identity} value={p.identity}>{p.name || 'Participant'} ({p.identity.slice(0,6)})</option>)}
      </select></label>
      <fieldset disabled={!selected || busy}><legend>Participant permissions</legend>
        {['Microphone','Camera','Screen share','Admin role'].map((label,i)=><div className="wb-permission" key={label}><span>{label}</span>
          {[false,true].map(allow=>{const verb = i === 3 ? (allow ? 'Grant' : 'Revoke') : (allow ? 'Allow' : 'Disable');
            return <button key={verb} aria-label={verb+' '+label.toLowerCase()} onClick={()=>run(i === 3 ? 'promote' : 'restrict',{source:[2,1,3][i],allow})}>{verb}</button>;})}
        </div>)}
      </fieldset>
      <details className="wb-end"><summary>End webinar</summary>
        <form onSubmit={e=>{e.preventDefault();void run('stop',{code});}}>
          <p>This disconnects everyone in the room.</p>
          <label className="wb-field">Webinar code<input type="password" required value={code} onChange={e=>setCode(e.target.value)}/></label>
          <button className="wb-primary" disabled={!code || busy}>End for everyone</button>
        </form>
      </details>
    </div>
  </details></aside>;
}
export default function Webinar() {
  const [room,setRoom] = useState<string|null>(null);
  const [name,setName] = useState('');
  const [email,setEmail] = useState('');
  const [code,setCode] = useState('');
  const [media,setMedia] = useState<{url:string;token:string;room:string}|null>(null);
  const [admin,setAdmin] = useState(false);
  const [message,setMessage] = useState('');
  const [availability,setAvailability] = useState<'checking'|'ready'|'error'>('checking');
  const [joining,setJoining] = useState(false);
  const refresh = useCallback(async()=>{
    try {
      if(media) {setAdmin((await command('role',{room:media.room})).admin);return;}
      const response = await fetch('/api/webinar/status',{cache:'no-store'});
      if(!response.ok) throw Error();
      setRoom((await response.json()).room); setAvailability('ready');
    } catch {if (!media) setAvailability('error');}
  },[media]);
  useEffect(()=>{const first=setTimeout(refresh,0);const id=setInterval(refresh,10000);return ()=>{clearTimeout(first);clearInterval(id);};},[refresh]);
  async function enter(host:boolean) {
    setJoining(true); setMessage('');
    try {
      const active = host ? (await command('start',{email,code})).room : room;
      setCode(''); setRoom(active);
      setMedia(await command('join',{room:active,name:host ? name.trim() || 'Host' : name}));
      setMessage('');
    } catch(e) {setMessage((e as Error).message);} finally {setJoining(false);}
  }
  const live = !!media || (availability === 'ready' && !!room);
  const status = live ? 'Live now' : availability === 'error' ? 'Status unavailable' : availability === 'checking' ? 'Checking status' : 'Waiting for host';
  return <section className="webinar">
    <header className="wb-title"><h1>HackSprint <em>Webinar</em></h1><span role="status" className={'wb-status' + (live ? ' is-live' : '')}>{status}</span></header>
    {message && <p className="wb-notice" role="status">{message}</p>}
    {media ? <LiveKitRoom token={media.token} serverUrl={media.url} connectOptions={{autoSubscribe:false}} connect audio={false} video={false} options={{adaptiveStream:true,dynacast:true}} onError={e=>setMessage(e.message)} onDisconnected={()=>{setMedia(null);setAdmin(false);setAvailability('checking');}} data-lk-theme="default" className="wb-room">
      <Stage/>{admin && <Moderation room={media.room} report={setMessage}/>}
    </LiveKitRoom> : <div className="wb-lobby">
      <div className="wb-cover"><div><span>HackSprint 3.0</span><h2>Webinar lobby</h2></div></div>
      <div className="wb-entry wb-panel">
        <h2>Join the webinar</h2>
        <p>{live ? 'The host is live. Enter your name to join.' : availability === 'error' ? 'We couldn’t check the room status.' : availability === 'checking' ? 'Checking whether the room is open…' : 'You can join as soon as the host opens the room.'}</p>
        {availability === 'error' && <button className="wb-retry" onClick={()=>void refresh()}>Retry status</button>}
        <form onSubmit={e=>{e.preventDefault();void enter(false);}}>
          <label className="wb-field">Display name<input autoComplete="nickname" placeholder="Your name" required value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>
          <button className="wb-primary" disabled={!live || !name.trim() || joining}>{joining ? 'Joining…' : 'Join webinar'}</button>
        </form>
        <details className="wb-host-login"><summary>Host access</summary>
          <form onSubmit={e=>{e.preventDefault();void enter(true);}}>
            <label className="wb-field">Host email<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
            <label className="wb-field">Webinar code<input type="password" autoComplete="current-password" required value={code} onChange={e=>setCode(e.target.value)}/></label>
            <button className="wb-primary" disabled={!email || !code || joining}>{joining ? 'Joining…' : live ? 'Join as host' : 'Start webinar'}</button>
          </form>
        </details>
      </div>
    </div>}
  </section>;
}
