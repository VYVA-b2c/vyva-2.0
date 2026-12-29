// Disposable frame. Only model assets are loaded. No network access to photos.
window.readPrint=async function(lang,gray,width,height,sparse=false){
 const code={fr:'fra',de:'deu',pt:'por',es:'spa',en:'eng'}[lang]
 if(!code)throw Error()
 await new Promise((ok,fail)=>{
   const s=document.createElement('script')
   s.onload=ok;s.onerror=fail;s.src=code+'.js';document.head.append(s)
 })
 const bytes=Uint8Array.from(atob(window.model),c=>c.charCodeAt(0))
 window.model=null
 const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
 const data=new Uint8Array(await new Response(stream).arrayBuffer())
 const core=await new Promise(resolve=>TesseractCoreASM({print(){},printErr(){}}).then(m=>resolve({m})))
 const {m}=core
 m.FS.writeFile('/'+code+'.traineddata',data)
 const api=new m.TessBaseAPI()
 const ptr=m._malloc(gray.length)
 try{
   if(api.Init('/',code,1)!==0)throw Error('init')
   api.SetPageSegMode(sparse?11:6)
   m.HEAPU8.set(gray,ptr)
   api.SetImage(ptr,width,height,1,width)
   api.SetSourceResolution(200)
   if(api.Recognize(null)!==0)throw Error('recognize')
   return api.GetTSVText(0)
 }finally{
   m.HEAPU8.fill(0,ptr,ptr+gray.length)
   m._free(ptr);api.End();m.destroy(api)
 }
}
