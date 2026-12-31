import {namesForModule,elementLabel,directView} from './clean.js'
import {NATIVE_GLOBALS,UNSUPPORTED_DOM,UNSUPPORTED_TAGS,UNSUPPORTED_INPUTS,SUPPORTED_EVENTS} from './web-apis.js'
import {parse} from '@babel/parser'
import babel from '@babel/traverse'
import globals from 'globals'

const VOID=/^(input|textarea|select|img|br|hr|svg)$/
const keyOf=p=>p.key?.name??p.key?.value
const propertiesOf=node=>node.arguments[1]?.type==='ObjectExpression' ? node.arguments[1].properties : []
const valueOf=(node,key)=>propertiesOf(node).find(p=>p.type==='ObjectProperty'&&keyOf(p)===key)?.value
function unsupported(node) {
  const [tag]=node.arguments
  if (tag?.type!=='StringLiteral') return 'dynamic tag'
  if (UNSUPPORTED_TAGS.test(tag.value)) return 'tag '+tag.value
  if (tag.value==='input' && UNSUPPORTED_INPUTS.test(valueOf(node,'type')?.value)) return 'input type '+valueOf(node,'type').value
  if (propertiesOf(node).some(p=>p.type==='ObjectMethod'||p.computed)) return 'computed property or method'
}
// Kept elements that still need a look: behavior the runtime cannot reproduce.
function lossesOf(node) {
  const losses=[]
  for (const p of propertiesOf(node)) {
    const key=String(keyOf(p)??'')
    const event=/^on([a-z]+)$/i.exec(key)?.[1].toLowerCase()
    if (event && !SUPPORTED_EVENTS.test(event)) losses.push('event '+event)
    if (/^(innerHTML|outerHTML)$/.test(key)) losses.push(key)
    if (key==='type' && /^(date|time|datetime-local|month|week)$/.test(p.value.value)) losses.push(p.value.value+' input shown as a text field')
    if (key==='src' && p.value.type==='StringLiteral' && !/^(https?|data):/.test(p.value.value)) losses.push('local image '+p.value.value)
  }
  return losses
}
const isCall=(n,h)=>n?.type==='CallExpression' && n.callee.name===h
const literal=n=>['StringLiteral','NumericLiteral','BooleanLiteral','NullLiteral'].includes(n.type)

function draft(node,helper,source,inputs,inline,prefix='') {
  const [tag,attrs,...children]=node.arguments
  function expression(n,key) {
    if (literal(n)) return JSON.stringify(n.value??null)
    if (isCall(n,helper)&&!unsupported(n)) {inline.add(n);return draft(n,helper,source,inputs,inline,key+'_')}
    if (n.type==='ArrayExpression' && n.elements.every(Boolean))
      return '['+n.elements.map((item,i)=>child(item,key+'_'+i)).join(',')+']'
    if (n.type==='ConditionalExpression')
      return '('+expression(n.test,key+'Test')+' ? '+expression(n.consequent,key+'Yes')+' : '+expression(n.alternate,key+'No')+')'
    const hint=n.type==='Identifier'?n.name:n.type==='CallExpression'?n.callee.name:n.type==='MemberExpression'?n.property.name:null
    if (hint && /child/.test(key) && !Object.hasOwn(inputs,hint) && !['key','ref','__proto__'].includes(hint)) key=hint
    if(Object.hasOwn(inputs,key)) {
      const base=key
      for(let i=2;Object.hasOwn(inputs,key);i++)key=base+i
    }
    inputs[key]=source(n)
    return 'props.'+key
  }
  function child(n,key) {
    return n.type==='SpreadElement' ? '...('+expression(n.argument,key)+' ?? [])' : expression(n,key)
  }
  const fields=propertiesOf(node).map(p=>{
    if (p.type==='SpreadElement') return '...('+expression(p.argument,prefix+'properties')+' ?? {})'
    const key=keyOf(p)
    const alias=({onclick:'onPress',onClick:'onPress','aria-label':'accessibilityLabel',key:'itemKey',ref:'itemRef'})[key]??
      String(key).replace(/[^a-zA-Z0-9]+(.)?/g,(_,c)=>(c??'').toUpperCase())
    return JSON.stringify(key)+':'+expression(p.value,prefix+alias)
  })
  const properties=attrs && attrs.type!=='ObjectExpression' ? expression(attrs,prefix+'properties') : '{'+fields.join(',')+'}'
  return 'element('+[JSON.stringify(tag.value),properties,...children.map((c,i)=>child(c,prefix+'child'+i))].join(', ')+')'
}

// Keep closure state and branch order for synchronous view factories.
function factory(p,helper,source,unique,wire) {
  const fn=p.node
  const label=fn.id?.name ?? (p.parentPath.isVariableDeclarator() && p.parent.id.name)
  if (fn.async || fn.generator || !label || !fn.body.body?.length) return
  const result=fn.body.body.at(-1).argument
  if (fn.body.body.at(-1).type!=='ReturnStatement' || !result) return
  const object=result.type==='ObjectExpression'
  const root=object ? result.properties.find(x=>x.key && keyOf(x)==='element')?.value : result
  const binding=root?.type==='Identifier' && p.scope.getBinding(root.name)
  const init=binding?.path?.node.init??root
  if (!isCall(init,helper)) return
  const line=fn.loc.start.line
  const dependencies=new Set()
  let reason, replacements=0
  const losses=[]
  p.traverse({
    ReferencedIdentifier(q) {
      const id=q.node.name
      const b=q.scope.getBinding(id)
      if (b && b.path.node.start>=fn.start && b.path.node.end<=fn.end) return
      if (id===helper || (!b && Object.hasOwn(globals.builtin,id))) return
      if (!b && NATIVE_GLOBALS.has(id)) return
      if (!b && Object.hasOwn(globals.browser,id)) reason??='browser global '+id
      dependencies.add(id)
    },
    CallExpression(q) {
      const n=q.node
      if (isCall(n,helper)) {
        const problem=unsupported(n)
        if (problem && problem!=='dynamic tag' && !problem.startsWith('computed')) reason??=problem
        losses.push(...lossesOf(n).map(reason=>({line:n.loc.start.line,reason})))
      }
      if (n.callee.property?.name==='replaceChildren') replacements++
      if (n.callee.property?.name==='addEventListener' &&
        !SUPPORTED_EVENTS.test(n.arguments[0]?.value)) losses.push({line:n.loc.start.line,reason:'event '+(n.arguments[0]?.value??'chosen at runtime')})
    },
    MemberExpression(q) {
      const key=q.node.property.name
      if (!q.node.computed && UNSUPPORTED_DOM.test(key)) reason??='DOM .'+key
    },
    ThisExpression(){reason??='this binding'},
    JSXElement(){reason??='embedded JSX'}
  })
  if (init.arguments.length<3 && !replacements && !/\.(textContent|append|prepend|appendChild)\b/.test(source(fn)) && !VOID.test(init.arguments[0]?.value)) reason??='empty root'

  if (reason) return {line,reason}
  const ids=[...dependencies]
  const name=unique(label)
  const inputs=[...fn.params,...(showParams(object && result)??[])].filter(x=>x.type!=='AssignmentPattern'&&x.type!=='RestElement').map(source)
  const names=wire(name,ids)
  const direct=object && directView({p,init,result,root,ids,names,name,source,helper})
  if (direct) {
    try {
      parse(direct,{sourceType:'module',plugins:['jsx']})
      return {name,line,source:label,dependencies:ids,inputs,replacements,losses,kind:'direct',jsx:direct}
    } catch { /* Keep separate scopes when local bindings collide. */ }
  }
  const jsx='function build'+name+'('+helper+', {'+names.join(', ')+'}, viewArgs) {\n'+
    (fn.id?source(fn):'const '+label+' = '+source(fn)+';')+'\nreturn '+label+'(...viewArgs)\n}\n'+
    'export function '+name+'(props) { return useFactory(build'+name+',props) }'
  try {parse(jsx,{sourceType:'module'})} catch {return {line,reason:'factory binding conflict'}}
  return {name,line,source:label,dependencies:ids,inputs,replacements,losses,kind:'runtime',jsx}
}

const showParams=object=>{
  const method=object && object.properties.find(x=>x.key && keyOf(x)==='show')
  return (method?.value??method)?.params
}

// `linked` maps each view to the helpers it can take from ./helpers. Callers can still override them.
export function components(code, helper, runtime='./runtime.js',prefix='',{linked}={}) {
  const helpersName=/\bhelpers\b/.test(code)?'linkedHelpers':'helpers'
  const wire=(view,ids)=>ids.map(id=>linked?.get(view)?.includes(id) ? id+'='+helpersName+'.'+id : id)
  const tree=parse(code,{sourceType:'module',plugins:['jsx']})
  const source=n=>code.slice(n.start,n.end)
  const replacements=[],converted=[],skipped=[],factories=[],factorySkips=[],empty=[],viewBodies=[],pieceBodies=[],losses=[]
  const unique=namesForModule(prefix)
  const inline=new Set(),owned=new Set(),seen=new Map()
  const reused=[]
  function emit(node,path,extra,group,meta){
    const inputs={}
    const expr=draft(node,helper,source,inputs,inline)
    const previous=seen.get(expr)
    if(previous){
      reused.push({...meta,name:previous,inputs})
      return
    }
    const name=unique(elementLabel(path,node),extra)
    seen.set(expr,name)
    const params=Object.keys(inputs).length?'props':''
    pieceBodies.push('export function '+name+'('+params+') { return '+'display('+expr+') }')
    group.push({...meta,name,inputs})
  }
  babel.default(tree,{
    'FunctionDeclaration|ArrowFunctionExpression|FunctionExpression'(p) {
      if (p.findParent(q=>owned.has(q.node)))return
      const f=factory(p,helper,source,unique,wire)
      if (!f) return
      if (f.reason) { factorySkips.push(f);return }
      const {jsx,losses:lost,...meta}=f
      losses.push(...lost)
      owned.add(p.node)
      const links=linked?.get(meta.name)??[]
      factories.push(linked ? {...meta,linked:links,required:meta.dependencies.filter(id=>!links.includes(id))} : meta)
      viewBodies.push(jsx)
    },
    CallExpression(p) {
      const n=p.node
      if (!isCall(n,helper)) return
      const line=n.loc.start.line
      const reason=unsupported(n)
      if (reason) { skipped.push({line,reason});return }
      const [tag,,...children]=n.arguments
      const owner=p.parentPath
      const binding=owner.isVariableDeclarator() && owner.scope.getBinding(owner.node.id.name)
      const covered=inline.has(n)||p.findParent(q=>owned.has(q.node))
      const changes=(binding?.referencePaths??[]).filter(ref=>ref.parentPath.isMemberExpression() &&
        ref.parent.property.name==='replaceChildren' && ref.parentPath.parentPath.isCallExpression() && ref.parent.object===ref.node).map(ref=>ref.parentPath.parentPath.node)
      const textWrites=(binding?.referencePaths??[]).filter(ref=>ref.parent.property?.name==='textContent' &&
        ref.parentPath.parentPath.isAssignmentExpression() && ref.parentPath.parent.left===ref.parent)
      const updates=[...changes.map(c=>c.loc.start.line),...textWrites.map(ref=>ref.node.loc.start.line)]
      for (const call of changes) {
        if (covered || !call.arguments.length) continue
        emit({...n,arguments:[tag,n.arguments[1],...call.arguments]},p,'Content',replacements,{line:call.loc.start.line,container:line})
      }
      if (!p.findParent(q=>owned.has(q.node))) losses.push(...lossesOf(n).map(reason=>({line,reason})))
      if (!VOID.test(tag.value) && children.every(c=>c.type==='NullLiteral'||c.type==='BooleanLiteral'||c.value===''||(c.type==='ArrayExpression'&&!c.elements.length))) {
        empty.push({line,tag:tag.value,status:updates.length?'deferred':'empty',updates})
        return
      }
      if (!covered) emit(n,p,'',converted,{line,updates})
    }
  })
  const isDirect=factories.some(f=>f.kind==='direct')
  const usesHelpers=factories.some(f=>linked?.get(f.name)?.length)
  function moduleOf(views,pieces) {
    if (!views.length && !pieces.length) return ''
    const lines=[]
    const names=[]
    if(pieces.length)names.push('element')
    if(pieces.length || (views.length && isDirect))names.push('display')
    if(views.length && factories.some(f=>f.kind==='runtime'))names.push('useFactory')
    if(views.length && isDirect)lines.push("import {View} from 'react-native'")
    lines.push('import {'+names.join(',')+'} from '+JSON.stringify(runtime))
    if(views.length && usesHelpers)lines.push('import * as '+helpersName+" from './helpers'")
    const text=lines.join('\n')+'\n\n'+[...views,...pieces].join('\n\n')+'\n'
    parse(text,{sourceType:'module',plugins:['jsx']})
    return text
  }
  return {output:moduleOf(viewBodies,pieceBodies),viewCode:moduleOf(viewBodies,[]),pieceCode:moduleOf([],pieceBodies),
    losses,reused,replacements,converted,skipped,empty,factories,factorySkips}
}
