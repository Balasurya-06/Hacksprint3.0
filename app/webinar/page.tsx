'use client';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { LiveKitRoom, ControlBar, RoomAudioRenderer, VideoTrack, useTracks, useParticipants, useRoomInfo, useSpeakingParticipants } from '@livekit/components-react';
import { Track, RemoteTrackPublication, RoomEvent, type Participant } from 'livekit-client';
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
type VideoRef = ReturnType<typeof useTracks<Track.Source[]>>[number];

function VideoTile({track,featured,screen,status}:{track:VideoRef;featured:boolean;screen:boolean;status:string}) {
  const video = useRef<HTMLVideoElement & { webkitEnterFullscreen?: () => void }>(null);
  const [expanded,setExpanded] = useState(false);
  const [native,setNative] = useState(false);
  const name = track.participant.name || 'Participant';
  useEffect(()=>{
    const sync = () => setNative(!!video.current && document.fullscreenElement === video.current);
    document.addEventListener('fullscreenchange',sync);
    return () => document.removeEventListener('fullscreenchange',sync);
  },[]);
  useEffect(()=>{
    if (!expanded) return;
    const close = (event:KeyboardEvent) => {if(event.key === 'Escape') setExpanded(false);};
    window.addEventListener('keydown',close);
    return () => window.removeEventListener('keydown',close);
  },[expanded]);
  async function toggle() {
    if (native) {await document.exitFullscreen(); return;}
    if (expanded) {setExpanded(false); return;}
    try {
      const player = video.current;
      if (!player) return;
      if (document.fullscreenEnabled && player.requestFullscreen) {
        await player.requestFullscreen();
        return;
      }
      if (player.webkitEnterFullscreen) {
        player.webkitEnterFullscreen();
        return;
      }
    } catch { /* Use the in-page viewer when native fullscreen is unavailable. */ }
    setExpanded(true);
  }
  return <figure className={[featured || screen ? 'wb-screen' : '', expanded ? 'wb-expanded' : ''].join(' ')}>
    <VideoTrack ref={video} controls={native} trackRef={track} manageSubscription={false}/>
    <figcaption>{featured && 'Pinned · '}{name}{screen && ' · Shared screen'}{status && ' · '+status}</figcaption>
    <button className="wb-fullscreen" aria-label={(native || expanded ? 'Exit fullscreen for ' : 'View fullscreen for ')+name} onClick={toggle}>{native || expanded ? 'Exit fullscreen' : 'Fullscreen'}</button>
  </figure>;
}
function Stage({room}:{room:string}) {
  const participants = useParticipants({updateOnlyOn:[RoomEvent.ParticipantAttributesChanged]});
  const local = participants.find(p=>p.isLocal);
  const raised = !!local?.attributes.raisedHand;
  const [handBusy,setHandBusy] = useState(false);
  const [handError,setHandError] = useState('');
  async function toggleHand() {
    setHandBusy(true);
    setHandError('');
    try { await command('hand',{room,allow:!raised}); }
    catch { setHandError('Couldn’t update your hand. Try again.'); }
    finally { setHandBusy(false); }
  }
  const tracks = useTracks([Track.Source.Camera, Track.Source.ScreenShare, Track.Source.Microphone, Track.Source.ScreenShareAudio], {onlySubscribed:false});
  const {metadata:pin} = useRoomInfo();
  const activeSpeakers = useSpeakingParticipants();
  const speakers = new Set(activeSpeakers.map(p=>p.identity));
  const pinned = participants.find(p=>p.identity === pin);
  const [page,setPage] = useState(0);
  const [gridSize,setGridSize] = useState(0);
  const cameras = tracks.filter(t=>t.source === Track.Source.Camera && !t.publication.isMuted);
  const screens = tracks.filter(t=>t.source === Track.Source.ScreenShare && !t.publication.isMuted);
  const featured = screens.find(t=>t.participant.identity === pin) || cameras.find(t=>t.participant.identity === pin);
  const otherScreens = screens.filter(t=>t !== featured);
  const [screenIndex,setScreenIndex] = useState(0);
  const currentScreen = Math.min(screenIndex,Math.max(0,otherScreens.length-1));
  const screen = otherScreens[currentScreen];
  const anchors = [featured,screen].filter((t): t is VideoRef => !!t);
  const anchored = new Set([pin,screen?.participant.identity]);
  const hands = participants.filter(p=>p.attributes.raisedHand)
    .sort((a,b)=>Number(a.attributes.raisedHand)-Number(b.attributes.raisedHand) || a.identity.localeCompare(b.identity));
  const priority = new Map<string,Participant>();
  for (const p of [...activeSpeakers,...hands]) {
    if (!anchored.has(p.identity)) priority.set(p.identity,p);
  }
  const prioritized = Array.from(priority.values());
  const [priorityPage,setPriorityPage] = useState(0);
  const gallery = (gridSize ? participants : cameras.map(t=>t.participant))
    .filter(p=>!anchored.has(p.identity) && !priority.has(p.identity));
  const anchorCount = anchors.length + Number(!!pinned && !featured);
  const priorityLimit = gridSize ? gridSize-anchorCount-Number(gallery.length > 0) : 4;
  const priorityPages = Math.max(1,Math.ceil(prioritized.length/priorityLimit));
  const priorityIndex = Math.min(priorityPage,priorityPages-1);
  const front = prioritized.slice(priorityIndex*priorityLimit,(priorityIndex+1)*priorityLimit);
  const cameraById = new Map(cameras.map(t=>[t.participant.identity,t]));
  const leading: {person:Participant; track?:VideoRef}[] = [
    ...(pinned && !featured ? [{person:pinned}] : []),
    ...anchors.map(track=>({person:track.participant,track})),
    ...front.map(person=>({person,track:cameraById.get(person.identity)})),
  ];
  const perPage = gridSize ? Math.max(1,gridSize-leading.length) : 8;
  const pages = Math.max(1,Math.ceil(gallery.length/perPage));
  const current = Math.min(page,pages-1);
  const tiles = [...leading,...gallery.slice(current*perPage,(current+1)*perPage)
    .map(person=>({person,track:cameraById.get(person.identity)}))];
  const columns = Math.max(1,Math.ceil(Math.sqrt(tiles.length)));
  const visible = tiles.flatMap(tile=>tile.track ? [tile.track] : []);
  const audible = tracks.filter(t=>t.source === Track.Source.Microphone && !t.publication.isMuted)
    .sort((a,b)=>Number(b.participant.identity === pin)-Number(a.participant.identity === pin) || Number(speakers.has(b.participant.identity))-Number(speakers.has(a.participant.identity))).slice(0,16);
  const desired = new Set([...visible,...audible].map(t=>t.publication.trackSid));
  useEffect(()=>{
    for(const t of tracks) {
      const pub = t.publication;
      if (!(pub instanceof RemoteTrackPublication)) continue;
      const wanted = desired.has(pub.trackSid) || (t.source === Track.Source.ScreenShareAudio && (t.participant.identity === screen?.participant.identity || (featured?.source === Track.Source.ScreenShare && t.participant.identity === pin)));
      if(pub.isDesired !== wanted) pub.setSubscribed(wanted);
    }
  });
  return <section className="wb-stage wb-panel" aria-label="Webinar stage">
    <header className="wb-stage-head"><h2>Live stage</h2><label className="wb-layout">View <select value={gridSize} onChange={event=>{setGridSize(Number(event.target.value));setPage(0);setPriorityPage(0);}}>
      <option value={0}>Speaker stage</option>
      {[9,25,49,100].map(size=><option key={size} value={size}>Gallery · up to {size}</option>)}
    </select></label><span>{participants.length} {participants.length === 1 ? 'participant' : 'participants'}</span></header>
    <RoomAudioRenderer/>
    {otherScreens.length > 1 && <nav className="wb-pagination" aria-label="Shared screens">
      <button disabled={!currentScreen} onClick={()=>setScreenIndex(currentScreen-1)}>Previous share</button>
      <span>{currentScreen+1} of {otherScreens.length}</span>
      <button disabled={currentScreen === otherScreens.length-1} onClick={()=>setScreenIndex(currentScreen+1)}>Next share</button>
    </nav>}
    <div className={'wb-gallery'+(gridSize ? ' wb-grid-view' : '')} style={gridSize ? {
      '--wb-columns':columns, '--wb-rows':Math.max(1,Math.ceil(tiles.length/columns)),
    } as CSSProperties : undefined}>
      {!tiles.length && <div className="wb-empty"><strong>Cameras are off</strong><p>Speakers, raised hands and shared screens appear here.</p></div>}
      {tiles.map(({person,track})=>{
        const status = [speakers.has(person.identity) && 'Speaking', person.attributes.raisedHand && 'Hand raised'].filter(Boolean).join(' · ');
        return track ? <VideoTile key={track.publication.trackSid} track={track} featured={track === featured} screen={track.source === Track.Source.ScreenShare} status={status}/> :
          <div key={person.identity} className={'wb-person'+(person.identity === pin ? ' wb-screen' : '')}>
            <strong>{person.name || 'Participant'}</strong><span>{person.identity === pin && 'Pinned · '}{status && status+' · '}Camera off</span>
          </div>;
      })}
    </div>
    {priorityPages > 1 && <nav className="wb-pagination" aria-label="Speakers and raised hands">
      <button disabled={!priorityIndex} onClick={()=>setPriorityPage(priorityIndex-1)}>Previous group</button>
      <span>Speakers &amp; hands {priorityIndex+1} / {priorityPages}</span>
      <button disabled={priorityIndex === priorityPages-1} onClick={()=>setPriorityPage(priorityIndex+1)}>Next group</button>
    </nav>}
    {pages > 1 && <nav className="wb-pagination" aria-label="Participant pages"><button disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><span>{current+1} of {pages}</span><button disabled={current === pages-1} onClick={()=>setPage(current+1)}>Next</button></nav>}
    <div className="wb-dock" role="region" aria-label="Webinar controls">{handError && <p role="alert">{handError}</p>}
      <div className="wb-meeting-controls"><button className="wb-hand" aria-pressed={raised} disabled={handBusy} onClick={toggleHand}>{raised ? 'Lower hand' : 'Raise hand'}</button><ControlBar controls={{chat:false}}/></div>
    </div>
  </section>;
}
function Moderation({room,report}:{room:string;report:(error:string)=>void}) {
  const participants = useParticipants();
  const [search,setSearch] = useState('');
  const [target,setTarget] = useState('');
  const [code,setCode] = useState('');
  const [busy,setBusy] = useState(false);
  const {metadata:pin} = useRoomInfo();
  const [listPage,setListPage] = useState(0);
  const matches = participants.filter(p=>(p.name || p.identity).toLowerCase().includes(search.trim().toLowerCase()));
  const lastPage = Math.max(0, Math.ceil(matches.length/25)-1);
  const position = Math.min(listPage,lastPage);
  const shown = matches.slice(position*25,(position+1)*25);
  const selected = shown.find(p=>p.identity === target);
  async function run(action:string,data:object) {
    setBusy(true);
    try {
      await command(action,{room,target,...data});
      report(action === 'stop' ? 'Webinar ended.' : action === 'pin' ? 'Stage pin updated.' : 'Permissions updated.');
    } catch(e) {report((e as Error).message);}
    finally {setBusy(false);}
  }
  return <aside className="wb-panel wb-host"><details open>
    <summary>Host controls</summary>
    <div className="wb-stack">
      <label className="wb-field">Find a participant<input type="search" placeholder="Search by name" value={search} onChange={e=>{setSearch(e.target.value);setListPage(0);setTarget('');}}/></label>
      <label className="wb-field">Participant<select value={selected?.identity || ''} onChange={e=>setTarget(e.target.value)}>
        <option value="">{matches.length ? 'Choose a participant' : 'No matches'}</option>
        {shown.map(p=><option key={p.identity} value={p.identity}>{p.name || 'Participant'} ({p.identity.slice(0,6)})</option>)}
      </select></label>
      {lastPage > 0 && <nav className="wb-pagination" aria-label="Participant results">
        <button disabled={!position} onClick={()=>{setListPage(position-1);setTarget('');}}>Previous</button>
        <span>{position+1} / {lastPage+1}</span>
        <button disabled={position === lastPage} onClick={()=>{setListPage(position+1);setTarget('');}}>Next</button>
      </nav>}
      <button className="wb-primary" disabled={busy || !selected || target === pin} onClick={()=>run('pin',{target})}>Pin for everyone</button>
      {pin && <button disabled={busy} onClick={()=>run('pin',{target:''})}>Remove stage pin</button>}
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
      <Stage room={media.room}/>{admin && <Moderation room={media.room} report={setMessage}/>}
    </LiveKitRoom> : <div className="wb-lobby">
      <div className="wb-cover"><div><span>HackSprint 3.0 · Vimani</span><h2>Webinar lobby</h2></div></div>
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
