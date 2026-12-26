// Local regression probe. macOS say + ffmpeg; Chrome captures real synthesized speech. No provider or model calls.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { voiceServer } from '../src/server'
import type { MindEvent } from '../src/types'
const dir = mkdtempSync(join(tmpdir(), 'voice-chrome-'))
const run = (args: string[]) => { const r = Bun.spawnSync(args, { cwd: dir }); if (r.exitCode) throw Error(String(r.stderr)) }
run(['say', '-v', 'Milena', '-o', 'test.aiff', 'Нет, подожди пожалуйста. Я хочу сказать ещё кое-что.'])
run(['ffmpeg','-y','-loglevel','error','-i','test.aiff','-ar','16000','-ac','1','-af','adelay=1000,apad=pad_dur=6','mic.wav'])
run(['say','-v','Milena','-o','reply.aiff','Давай начнём с самого простого. Расскажи подробнее, что случилось.'])
run(['ffmpeg','-y','-loglevel','error','-i','reply.aiff','-b:a','64k','line.mp3'])
const bytes = new Uint8Array(await Bun.file(join(dir, 'line.mp3')).arrayBuffer())
const exe = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
process.env.CHROME_PATH = join(dir,'launch')
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
writeFileSync(process.env.CHROME_PATH, '#!/bin/sh\nexec '+quote(exe)+' --use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-audio-capture='+quote(join(dir,'mic.wav'))+' --autoplay-policy=no-user-gesture-required "$@"\n',{mode:0o700})
const { launch } = await import(join(process.env.HOME!, '.claude/skills/browser/chrome.ts'))
const b = await launch({timeoutMs:30000})
let failures = 0
try {
  for (const mode of ['overlap','mic','sound','break','socket']) {
    const events: MindEvent[] = []
    let greeted=false, speech=false
    const v=voiceServer({ voice: {
      speak: async () => ({bytes,mime:'audio/mpeg'}),
      stream: async () => ({mime:'audio/mpeg',chunks:(async function*(){
        yield bytes.slice(0, Math.floor(bytes.length/2)); await Bun.sleep(900)
        if(mode==='break') throw Error('injected break')
        yield bytes.slice(Math.floor(bytes.length/2))
      })()}),
    }, ear:{open({on}){return {close(){},audio(pcm){
      if(mode!=='overlap'||speech) return
      const samples=new Int16Array(pcm.slice().buffer,0,pcm.length/2)
      if(samples.some(x=>Math.abs(x)>1500)){speech=true; on({type:'final',text:'Нет, подожди пожалуйста.'})}
    }}}}, mind:{llm:async()=>{
      if(greeted) return {text:'',toolCalls:[{name:'wait',args:{seconds:60}}]}
      greeted=true; await Bun.sleep(150)
      return {text:'',toolCalls:[{name:'say',args:{text:'Давай начнём с самого простого. Расскажи подробнее, что случилось.'}}]}
    }},on:e=>events.push(e) })
    const srv=Bun.serve({hostname:'127.0.0.1',port:0,websocket:v.websocket,async fetch(req,srv){
      const r=await v.handle(req,srv);if(r==='upgraded')return
      return r??new Response('<voice-agent></voice-agent><script type=module src=voice-agent.js></script>',{headers:{'Content-Type':'text/html'}})
    }})
    const page=await b.open('http://127.0.0.1:'+srv.port)
    try {
      const stats=await page.eval(`(async()=>{
        const mode=${JSON.stringify(mode)}, el=document.querySelector('voice-agent'), p=el.player;
        let starts=0, resumed=false, faded=false, tapped=false, refused=false, session;
        const receive=el.got.bind(el);el.got=m=>{if(m.t==='ready'&&m.resumed&&m.session===session)resumed=true;receive(m)};
        const c=new AudioContext(), a=c.createAnalyser(), data=new Float32Array(1024);a.fftSize=1024;
        c.createMediaElementSource(p).connect(a);a.connect(c.destination);await c.resume();let loud=false;
        if(mode==='mic') navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('denied','NotAllowedError')};
        const play=p.play.bind(p);p.play=()=>{if(mode==='sound' && el.playing && !tapped){refused=true;return Promise.reject(new DOMException('blocked','NotAllowedError'))}return play()};
        p.addEventListener('playing',()=>{if(el.playing||tapped) starts++});
        el.talk();
        for(let k=0;k<300;k++){
          await new Promise(r=>setTimeout(r,20));a.getFloatTimeDomainData(data);
          if(data.some(x=>Math.abs(x)>.01)) loud=true;
          if(p.volume>0&&p.volume<.95)faded=true;
          if(refused&&!tapped&&el.shadowRoot.querySelector('.tap')){tapped=true;el.shadowRoot.querySelector('.tap').click()}
          if(mode==='socket'&&loud&&p.currentTime>1.25&&!session){session=el.session;el.ws.close()}

          if(k>80&&!el.playing&&(p.ended||p.paused))break;
        }
        const state=el.v.state;el.stop();return {starts,loud,faded,resumed,tapped,state}
      })()`)
      await Bun.sleep(100)
      const said=events.filter(e=>e.type==='said'),cut=said.some(e=>e.cut),unheard=events.filter(e=>e.type==='unheard').length
      const ok=stats.loud&&stats.starts===1&&!page.errors.length&&stats.state!=='speaking'&&(
        said.length===1 && !unheard && (mode==='overlap'?speech&&cut&&stats.faded:mode==='break'?cut: !cut&&(mode!=='socket'||stats.resumed)&&(mode!=='sound'||stats.tapped)))
      console.log(mode,ok?'PASS':'FAIL',JSON.stringify({...stats,said:said.length,cut,unheard,errors:page.errors.length}));if(!ok)failures++
    } finally {await page.close();srv.stop(true)}
  }
}finally{await b.close();rmSync(dir,{recursive:true,force:true})}
process.exit(failures?1:0)
