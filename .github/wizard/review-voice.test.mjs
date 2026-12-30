import {test} from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const script=readFileSync(new URL('./package.py',import.meta.url),'utf8').match(/BLOCK_MIC = """<script>([\s\S]+?)<\/script>/)[1]
const keys=['SpeechRecognition','webkitSpeechRecognition','speechSynthesis','SpeechSynthesisUtterance']
test('review disables voice, downloads, speech playback and capture before app startup',async()=>{
  const forbidden=()=>assert.fail('native call')
  const window=Object.fromEntries(keys.map(k=>[k,{start:forbidden,install:forbidden,speak:forbidden}]))
  const navigator={mediaDevices:{getUserMedia:forbidden},webkitGetUserMedia:forbidden}
  vm.runInNewContext(script,{window,navigator})
  for (const k of keys) {
    assert.equal(window[k],undefined)
    assert.equal(Reflect.set(window,k,forbidden),false)
    assert.equal(Reflect.deleteProperty(window,k),false)
  }
  assert.equal(navigator.webkitGetUserMedia,undefined)
  await assert.rejects(navigator.mediaDevices.getUserMedia(),/Private preview/)
})
test('unreplaceable API stops the review',()=>{
  let stopped=false,meta
  const document={head:{append:x=>{meta=x}},createElement:()=>({}),documentElement:{}}
  const window={stop:()=>{stopped=true}}
  Object.defineProperty(window,'speechSynthesis',{value:{}})
  vm.runInNewContext(script,{window,document})
  assert.ok(stopped)
  assert.match(meta.content,/script-src 'none'/)
})

test('local wizard frames can open and the picker guard runs before the first script',()=>{
  class Frame {set srcdoc(value){this.source=value}}
  const window={},navigator={},document={currentScript:{textContent:script}}
  vm.runInNewContext(script,{window,navigator,document,HTMLIFrameElement:Frame})
  const picker=new Frame()
  picker.srcdoc='<!doctype html><script>startPicker()</script>'
  const first=picker.source.match(/<script>([\s\S]*?)<\/script>/)[1]
  assert.equal(first,script)
  const nested={SpeechRecognition:class {},webkitSpeechRecognition:class {},speechSynthesis:{}}
  vm.runInNewContext(first,{window:nested,navigator:{}})
  for(const key of keys)assert.equal(nested[key],undefined)
  const source=readFileSync(new URL('./package.py',import.meta.url),'utf8')
  assert.match(source,/frame-src 'self'/)
  assert.match(source,/connect-src 'none'/)
})
