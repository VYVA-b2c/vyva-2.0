import { createPortal } from 'react-dom';
import { Hand, Mic } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useVyvaVoice } from '@/hooks/useVyvaVoice';
import { createStudioVoice } from '@/lib/studioCoachVoice';
import { apiFetch } from '@/lib/queryClient';

type Intent = 'programme' | 'result';
type Output = 'text' | 'audio';
type Reply = { message:string; audio?:string };
export function StudioCoachLookup({lookup,voiceTarget,profileId,practiceAvailable}:{profileId:string;practiceAvailable?:boolean;voiceTarget:HTMLElement;lookup:(intent:Intent,output:Output)=>Promise<Reply>}) {
  const voice = useRef<ReturnType<typeof createStudioVoice>|null>(null);
  const [speaking,setSpeaking] = useState(false);
  const controls = useVyvaVoice();
  const { stopPracticeForProfile } = controls;
  const ownsPractice = controls.practiceProfileId === profileId;
  const practising = ownsPractice && (controls.isPreparing || controls.status !== "idle");
  const otherVoiceBusy = !ownsPractice && (controls.isPreparing || controls.status !== "idle");
  useEffect(() => () => {
    stopPracticeForProfile(profileId);
    voice.current?.close();
  }, [profileId, stopPracticeForProfile]);

  async function talk() {
    if (practising) return;
    if (voice.current) {voice.current.close();return;}
    const call = async (input:object) => {
      const response=await apiFetch('/api/brain-coach/studio-coach',{method:'POST',body:JSON.stringify({...input,profileId})});
      if (!response.ok) throw new Error('Coach unavailable');
      return response.json();
    };
    let binding="";
    const session=createStudioVoice({
      offer:async sdp=>{const reply=await call({intent:'voice',sdp});binding=reply.binding;return reply;},
      tool:async name=>{
        if (!['get_my_programme','get_my_result'].includes(name)) throw new Error('Unknown coach action');
        return call({intent:name==='get_my_programme'?'programme':'result',output:'facts',binding});
      },
      closed:failed=>{voice.current=null;setSpeaking(false);if(failed)setError('The voice connection ended.');},
    });
    voice.current=session;setSpeaking(true);setError('');setReply(null);
    try {await session.start();} catch {setError('The voice connection could not start.');}
  }
  const [busy,setBusy] = useState(false);
  const [spoken,setSpoken] = useState(false);
  const [reply,setReply] = useState<Reply|null>(null);
  const [error,setError] = useState('');
  async function ask(intent:Intent) {
    setBusy(true); setError(''); setReply(null);
    try { setReply(await lookup(intent,spoken ? 'audio' : 'text')); }
    catch { setError('The coach could not retrieve this information. Please try again.'); }
    finally { setBusy(false); }
  }
  return <section aria-label="VYVA Brain Coach" lang="en-GB">
    <h2>VYVA Brain Coach</h2>
    {createPortal(
      <button type="button" data-testid="button-mind-memory-voice" aria-pressed={speaking}
        aria-label={speaking ? "End voice session" : "Talk to VYVA Brain Coach"} disabled={busy || practising || otherVoiceBusy} onClick={()=>void talk()}
        className="vyva-tap grid h-10 !min-h-10 w-10 shrink-0 place-items-center rounded-full bg-vyva-purple text-white ring-2 ring-white/80">
        {speaking ? <Hand size={18} aria-hidden="true"/> : <Mic size={18} aria-hidden="true"/>}
      </button>, voiceTarget
    )}
    <label><input type="checkbox" checked={spoken} disabled={busy} onChange={event=>setSpoken(event.target.checked)} /> Read the reply aloud</label>
    <div><button type="button" disabled={busy||speaking||practising} onClick={()=>void ask('programme')}>What’s next?</button>{' '}
      <button type="button" disabled={busy||speaking||practising} onClick={()=>void ask('result')}>How did I do?</button></div>
    {practiceAvailable && <div>
      {practising ? <>
        <button type="button" disabled={controls.status !== "connected"} aria-pressed={controls.practiceManuallyMuted} onClick={() => {
          controls.setMicrophoneMuted(!controls.practiceManuallyMuted);
        }}>{controls.practiceManuallyMuted ? "Unmute microphone" : "Mute microphone"}</button>{' '}
        <button type="button" onClick={() => stopPracticeForProfile(profileId)}>End practice</button>
      </> : <button type="button" disabled={busy || speaking || otherVoiceBusy} onClick={() => {
        setError(''); setReply(null);
        void controls.startVoice(undefined, undefined, { agentSlug: "brain-coach", practiceProfileId: profileId });
      }}>Start voice practice</button>}
      <p role="status">{practising ? controls.status !== "connected" ? "Connecting to your coach…" : controls.practiceManuallyMuted ? "Microphone muted." :
        controls.isMicMuted ? "Listen to the coach." : "Your turn to speak." : ownsPractice ? (controls.lastError ? "Voice practice could not continue. Please try again." : "Voice practice ended.") : ""}</p>
    </div>}
    <p role="status">{busy ? 'Checking your programme…' : error || reply?.message}</p>
    {reply?.audio && <audio controls autoPlay aria-label="Brain Coach reply" src={'data:audio/wav;base64,'+reply.audio}/>}
  </section>;
}
