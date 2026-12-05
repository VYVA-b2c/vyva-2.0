type VoiceCallbacks = {
  offer:(sdp:string)=>Promise<{sdp:string}>;
  tool:(name:string,args:Record<string,unknown>)=>Promise<unknown>;
  turn?:()=>number|null;
  started?:()=>void;
  heard?:(text:string,turn:number)=>void;
  closed:(failed:boolean)=>void;
};
export function createStudioVoice(callbacks:VoiceCallbacks) {
  const pc=new RTCPeerConnection();
  const audio=new Audio();
  const channel=pc.createDataChannel('oai-events');
  const utterances=new Map<string,number>();
  let stream:MediaStream|null=null, closed=false;
  let latestUtterance:string|null=null;
  const timer=window.setTimeout(()=>close(false), 4*60*1000);
  function close(failed:boolean) {
    if (closed) return;
    closed=true; window.clearTimeout(timer);
    stream?.getTracks().forEach(track=>track.stop());
    channel.close(); pc.close(); audio.pause(); audio.srcObject=null;
    callbacks.closed(failed);
  }
  const send=(event:object)=>{if (!closed && channel.readyState==='open') channel.send(JSON.stringify(event));};
  pc.ontrack=event=>{audio.srcObject=event.streams[0];void audio.play().catch(()=>close(true));};
  pc.onconnectionstatechange=()=>{if (['failed','disconnected','closed'].includes(pc.connectionState)) close(pc.connectionState!=='closed');};
  channel.onerror=()=>close(true);
  channel.onclose=()=>close(false);
  channel.onopen=()=>send({type:'conversation.item.create',item:{type:'message',role:'user',content:[{type:'input_text',text:'Please introduce yourself and check my assigned programme.'}]}});
  channel.addEventListener('open',()=>send({type:'response.create'}));
  channel.onmessage=async event=>{
    try {
      const item=JSON.parse(event.data);
      if (item.type==='error') {close(true);return;}
      if (item.type==='input_audio_buffer.speech_started' && callbacks.turn) {
        latestUtterance=item.item_id;
        callbacks.started?.();
        const turn=callbacks.turn(); if (turn!=null) utterances.set(item.item_id,turn);
      }
      if (item.type==='conversation.item.input_audio_transcription.completed') {
        const turn=utterances.get(item.item_id); utterances.delete(item.item_id);
        if (item.item_id===latestUtterance && turn!==undefined && typeof item.transcript==='string') callbacks.heard?.(item.transcript,turn);
      }
      if (item.type!=='response.done') return;
      const calls=(item.response?.output || []).filter((v:{type:string})=>v.type==='function_call');
      for (const call of calls) {
        if (closed) return;
        if (call.name==='end_conversation') {close(false);return;}
        const result=await callbacks.tool(call.name,JSON.parse(call.arguments||'{}'));
        send({type:'conversation.item.create',item:{type:'function_call_output',call_id:call.call_id,output:typeof result==='string'?result:JSON.stringify(result)}});
      }
      if (calls.length) send({type:'response.create'});
    } catch {close(true);}
  };
  return {
    close:()=>close(false),
    async start() {
      try {
        stream=await navigator.mediaDevices.getUserMedia({audio:true});
        if (closed) {stream.getTracks().forEach(track=>track.stop());return;}
        stream.getTracks().forEach(track=>pc.addTrack(track,stream!));
        const offer=await pc.createOffer(); await pc.setLocalDescription(offer);
        const answer=await callbacks.offer(offer.sdp || '');
        if (!closed) await pc.setRemoteDescription({type:'answer',sdp:answer.sdp});
      } catch (error) {close(true);throw error;}
    },
  };
}
