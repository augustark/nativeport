import {namesForModule,elementLabel,directView,nativeLeaf} from './clean.js'
import {parse} from '@babel/parser'
import babel from '@babel/traverse'
import globals from 'globals'

const tags=/^(a|form|dialog|div|section|article|header|footer|main|span|p|strong|small|label|h[1-6]|button|input|textarea)$/
const attributes=new Set(['className','aria-label','onclick','onClick','disabled','key','oninput','onchange','onChange','placeholder','value','type','open','onclose','onsubmit','onSubmit','href'])
const keyOf=p=>p.key.name??p.key.value
function unsupported(node) {
  const [tag,props]=node.arguments
  if (tag?.type!=='StringLiteral') return 'dynamic tag'
  if (!tags.test(tag.value)) return 'tag '+tag.value
  if (props && props.type!=='ObjectExpression') return 'dynamic properties'
  for (const p of props?.properties??[]) {
    if (p.type!=='ObjectProperty'||p.computed) return 'dynamic property'
    const key=keyOf(p)
    if(key==='type' && !(tag.value==='button' && ['button','submit'].includes(p.value.value) ||
      tag.value==='input' && ['text','email','number'].includes(p.value.value)))return 'unsupported type'
    if(key==='href' && tag.value!=='a')return 'unsupported href'
    if (!attributes.has(key)) return 'property '+key
    if (/^(oninput|onchange|onChange|value|placeholder)$/.test(key)&& !/^(input|textarea)$/.test(tag.value)) return 'property '+key
  }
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
  const fields=(attrs?.properties??[]).map(p=>{
    const key=keyOf(p)
    const alias=({onclick:'onPress',onClick:'onPress','aria-label':'accessibilityLabel'})[key]??key
    return JSON.stringify(key)+':'+expression(p.value,prefix+alias)
  })
  return 'element('+[JSON.stringify(tag.value),'{'+fields.join(',')+'}',...children.map((c,i)=>child(c,prefix+'child'+i))].join(', ')+')'
}

// Keep closure state and branch order for synchronous view factories.
function factory(p,helper,source,unique) {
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
  p.traverse({
    ReferencedIdentifier(q) {
      const id=q.node.name
      const b=q.scope.getBinding(id)
      if (b && b.path.node.start>=fn.start && b.path.node.end<=fn.end) return
      if (id===helper || (!b && Object.hasOwn(globals.builtin,id))) return
      if (!b && Object.hasOwn(globals.browser,id)) reason??='browser global '+id
      dependencies.add(id)
    },
    CallExpression(q) {
      const n=q.node
      if (isCall(n,helper)) reason??=unsupported(n)
      if (n.callee.property?.name==='replaceChildren') replacements++
      if (n.callee.property?.name==='addEventListener' &&
        (!['click','input','change'].includes(n.arguments[0]?.value)||n.arguments.length!==2)) reason??='unsupported event'
    },
    MemberExpression(q) {
      const key=q.node.property.name
      if (/^(append|appendChild|remove|classList|querySelector|innerHTML|setAttribute|style|dataset)$/.test(key)) reason??='DOM .'+key
    },
    ThisExpression(){reason??='this binding'},
    JSXElement(){reason??='embedded JSX'},
    AwaitExpression(){reason??='asynchronous code'}
  })
  if (init.arguments.length<3 && !replacements && !source(fn).includes('.textContent') && !/^(input|textarea)$/.test(init.arguments[0]?.value)) reason??='empty root'
  if (object && !result.properties.some(x=>x.key && keyOf(x)==='show')) reason??='missing show method'

  if (reason) return {line,reason}
  const ids=[...dependencies]
  const name=unique(label)
  const direct=object && directView({p,init,result,root,ids,name,source,helper})
  if (direct) {
    try {
      parse(direct,{sourceType:'module',plugins:['jsx']})
      return {name,line,source:label,dependencies:ids,replacements,kind:'direct',jsx:direct}
    } catch { /* Keep separate scopes when local bindings collide. */ }
  }
  const jsx='function build'+name+'('+helper+', {'+ids.join(', ')+'}, nativePortArgs) {\n'+
    (fn.id?source(fn):'const '+label+' = '+source(fn)+';')+'\nreturn '+label+'(...nativePortArgs)\n}\n'+
    'export function '+name+'(props) { return useFactory(build'+name+',props) }'
  try {parse(jsx,{sourceType:'module'})} catch {return {line,reason:'factory binding conflict'}}
  return {name,line,source:label,dependencies:ids,replacements,kind:'runtime',jsx}
}

export function components(code, helper, runtime='./runtime.js',prefix='') {
  const tree=parse(code,{sourceType:'module',plugins:['jsx']})
  const source=n=>code.slice(n.start,n.end)
  const replacements=[],converted=[],skipped=[],factories=[],factorySkips=[],empty=[],bodies=[]
  const unique=namesForModule(prefix)
  const inline=new Set(),owned=new Set(),seen=new Map()
  const reused=[],native=new Set()
  let needsElements=false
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
    const jsx=nativeLeaf(node,inputs,native)
    if(!jsx)needsElements=true
    bodies.push('export function '+name+'('+params+') { return '+(jsx??'display('+expr+')')+' }')
    group.push({...meta,name,inputs,kind:jsx?'direct':'runtime'})
  }
  babel.default(tree,{
    'FunctionDeclaration|ArrowFunctionExpression|FunctionExpression'(p) {
      if (p.findParent(q=>owned.has(q.node)))return
      const f=factory(p,helper,source,unique)
      if (!f) return
      if (f.reason) { factorySkips.push(f);return }
      const {jsx,...meta}=f
      owned.add(p.node)
      factories.push(meta)
      bodies.push(jsx)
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
      if (!/^(input|textarea)$/.test(tag.value) && children.every(c=>c.type==='NullLiteral'||c.type==='BooleanLiteral'||c.value===''||(c.type==='ArrayExpression'&&!c.elements.length))) {
        empty.push({line,tag:tag.value,status:updates.length?'deferred':'empty',updates})
        return
      }
      if (!covered) emit(n,p,'',converted,{line,updates})
    }
  })
  const imports=[]
  if(factories.some(f=>f.kind==='direct'))native.add('View')
  if(native.delete('styles'))imports.push('import styles from '+JSON.stringify(runtime.replace(/runtime\.js$/,'styles.js')))
  if(native.size)imports.push("import {"+[...native].join(',')+"} from 'react-native'")
  const helpers=[]
  if(needsElements)helpers.push('element')
  if(needsElements || factories.some(f=>f.kind==='direct'))helpers.push('display')
  if(factories.some(f=>f.kind==='runtime'))helpers.push('useFactory')
  if(helpers.length)imports.push('import {'+helpers.join(',')+'} from '+JSON.stringify(runtime))
  const output=imports.join('\n')+'\n\n'+bodies.join('\n\n')+'\n'
  parse(output,{sourceType:'module',plugins:['jsx']})
  return {output,reused,replacements,converted,skipped,empty,factories,factorySkips}
}

