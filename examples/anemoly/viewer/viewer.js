const get=id=>document.getElementById(id)
let screen=data.screens[0],tab='preview',mode='full',kg=70,dark=false
const stage=get('stage')
const icons=['M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z','M3 11a9 9 0 1 1 2 7M3 4v7h6M12 7v6l4 2','M2 18l6-7 5 4 9-11M15 4h7v7']
function node(parent,tag,text,cls){
  const item=document.createElement(tag)
  if(text)item.textContent=text
  if(cls)item.className=cls
  parent.append(item)
  return item
}
data.screens.forEach((s,i)=>{
  const b=node(get('screens'),'button',s.title)
  b.value=s.source
  b.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[i]+'"/></svg>')
})
function frame(side){
  const sample={source:screen.source,name:screen.name,side,mode,kg,dark}
  const css=side==='original'?data.css:'body{margin:0;background:var(--background);color:var(--text)}'+data.css.slice(0,data.css.indexOf('@media'))
  const style=css+' :root{color-scheme:'+(dark?'dark':'light')+';background:var(--background);scrollbar-width:thin} body{padding:20px 19px 36px} .preview-top{font:800 30px/1.2 "Bricolage Grotesque",sans-serif;letter-spacing:-1px;padding-top:10px} .preview-top small{display:block;font:500 14px Satoshi,sans-serif;letter-spacing:0;color:var(--muted);margin:3px 0 0;padding-bottom:13px;border-bottom:1px solid var(--empty)}'
  const close='</scr'+'ipt>'
  return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; font-src data:; img-src data:"><style>'+style+'</style></head><body><div class="preview-top">Weight<small>'+screen.title+'</small></div><main id="content"></main><script>window.sample='+JSON.stringify(sample)+';window.onerror=(message)=>{document.querySelector("#content").textContent=message};'+close+'<script>'+data.script.replace(/<\/script/gi,'<\\/script')+close+'</body></html>'
}
function coverage(){
  const box=node(stage,'article')
  node(box,'h3',screen.title+' · '+screen.name)
  node(box,'p','The left pane runs the original '+screen.source+' function with the web stylesheet. The right pane runs the generated view on React Native Web. The Weight header and sample controls belong to the viewer.')
  node(box,'h3','Preview helpers')
  node(box,'p',({
    overview:'The generated modules supply the reading, comparison, SVG chart and four-week grid. The preview disables stored findings and includes no tape measurements.',
    historyView:'A preview helper draws a flat list of readings. Weekly grouping and the original editing sheet are unavailable. Select today’s reading to change the sample.',
    patternsView:'A preview helper calculates medians with the extracted modules. The findings engine is disabled in both previews.'
  })[screen.source])
  node(box,'h3',screen.replacements+' replacement '+(screen.replacements===1?'call':'calls')+' · '+screen.dependencies.length+' dependencies')
  node(box,'p',screen.linked.length+' automatically linked. The viewer supplies '+screen.required.join(', ')+'. The edit sheet changes sample data only.')
  node(box,'code',screen.dependencies.join(', '))
  node(box,'p','These are screen fragments. Sample changes are temporary. A browser preview cannot verify device layout, storage or navigation.')
}
// Preserve the viewport used by media queries when a phone must fit a narrower column.
const fit=new ResizeObserver(entries=>{
  for(const {target,contentRect} of entries){
    const frame=target.firstElementChild
    const width=Number(get('width').value)
    const scale=Math.min(1,contentRect.width/width)
    frame.style.width=width+'px'
    frame.style.height=(contentRect.height/scale)+'px'
    frame.style.transform='scale('+scale+')'
  }
})
function render(){
  fit.disconnect()
  get('coverage').textContent=tab==='notes'?'Back to preview':'View coverage \u2197'
  for(const [group,selected] of Object.entries({screens:screen.source,tabs:tab,states:mode}))
    for(const b of get(group).children)b.setAttribute('aria-pressed',b.value===selected)
  get('title').textContent=screen.title
  get('theme').textContent=dark?'☀ Light':'☾ Dark'
  get('status').textContent=tab==='preview'?'React Native Web · Preview helpers enabled':tab==='code'?'Source and generated view functions':'Weight pilot · Sample data'
  document.querySelector('.tools').style.visibility=tab==='preview'?'visible':'hidden'
  stage.replaceChildren()
  stage.className='stage '+tab
  if(tab==='notes')return coverage()
  for(const side of ['original','draft']){
    const panel=node(stage,'section','','panel')
    const caption=node(panel,'div',side==='original'?'Original web':'React Native','caption')
    node(caption,'span',tab==='code'?(side==='original'?'weightpage.js':'weightpage.js.jsx'):side==='original'?'Source':'Draft')
    if(tab==='code'){node(panel,'pre',screen[side]);continue}
    const shell=node(panel,'div','','shell')
    const viewport=node(shell,'div','','viewport')
    const iframe=node(viewport,'iframe')
    fit.observe(viewport)
    iframe.title=side+' '+screen.title
    iframe.setAttribute('sandbox','allow-scripts')
    iframe.srcdoc=frame(side)
  }
}
for(const o of get('width').options){o.value=o.text;o.text+=' px'}
function resize(){
  stage.style.setProperty('--w',Number(get('width').value)+14+'px')
}
get('width').onchange=()=>{resize();render()}
get('screens').onclick=e=>{const b=e.target.closest('button');if(b){screen=data.screens.find(s=>s.source===b.value);render()}}
get('states').onclick=e=>{if(e.target.value){mode=e.target.value;tab='preview';render()}}
get('tabs').onclick=e=>{if(e.target.value){tab=e.target.value;render()}}
get('coverage').onclick=()=>{tab=tab==='notes'?'preview':'notes';render()}
get('theme').onclick=()=>{dark=!dark;render()}
get('reload').onclick=render
document.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  kg=get('kg').valueAsNumber
  if(mode==='empty')mode='single'
  tab='preview'
  render()
}
window.addEventListener('message',event=>{
  if (![...document.querySelectorAll('iframe')].some(f=>f.contentWindow===event.source))return
  const target=data.screens.find(s=>s.source===event.data?.route)
  if(target){screen=target;render();return}
  const next=event.data?.sampleKg
  if(Number.isFinite(next)&&next>=1&&next<=999&&Math.round(next*10)===next*10){
    get('kg').value=next.toFixed(1)
    document.querySelector('form').requestSubmit()
  }
  if(event.data==='edit-sample')get('kg').select()
  if(event.data==='read-only')get('status').textContent='Only today’s sample can be edited.'
})
resize()
render()
