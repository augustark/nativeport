const words = value => value.match(/[a-zA-Z0-9]+/g)?.map(w=>w[0].toUpperCase()+w.slice(1)).join('') ?? ''

export function namesForModule(prefix) {
  prefix=words(prefix)
  if (/^\d/.test(prefix)) prefix='Page'+prefix
  const used=new Set(['View','Text','TextInput','Pressable','React'])
  return (label,kind='')=>{
    let base=words(label)+kind
    if (!base || /^\d/.test(base)) base='Content'+base
    if (prefix && !base.startsWith(prefix)) base=prefix+base
    let name=base
    for(let i=2;used.has(name);i++)name=base+i
    used.add(name)
    return name
  }
}

export function elementLabel(path,node) {
  const [tag,attrs,...children]=node.arguments
  const parent=path.parentPath
  if(parent.isVariableDeclarator() && parent.node.id.name)return parent.node.id.name
  const cls=attrs?.properties.find(p=>p.key.name==='className'||p.key.value==='className')?.value.value
  if(typeof cls==='string' && cls.trim())return cls
  const fn=path.findParent(p=>p.isFunction() && (p.node.id || p.parentPath.isVariableDeclarator()))
  const context=fn?.node.id?.name ?? fn?.parent.id?.name ?? ''
  const headline=children.length===1 && children[0].type==='StringLiteral' && children[0].value.length<=30
  return context+(headline?words(children[0].value):words(tag.value))
}

// Only remove the DOM container when every update ends its branch.
export function directView({p,init,result,root,ids,name,source,helper}) {
  if (root?.type!=='Identifier' || init.arguments.length>2 || init.arguments[1]?.properties.length) return
  if (!['div','section','main','article','header','footer'].includes(init.arguments[0].value)) return
  const fn=p.node
  const [first,...rest]=fn.body.body.slice(0,-1)
  if (first?.declarations?.length!==1 || first.declarations[0].init!==init || first.declarations[0].id.name!==root.name) return
  if (rest.some(s=>s.kind!=='const') || result.properties.length!==2) return
  const method=result.properties.find(x=>x.key?.name==='show')
  const show=method?.value??method
  if (!show || show.async || show.generator || !show.params) return
  if (![...fn.params,...show.params].every(x=>x.type==='Identifier')) return
  const body=show.body
  const statements=body.type==='BlockStatement'?body.body:[body]
  const edits=[]
  let valid=true
  p.traverse({
    ReferencedIdentifier(q) {
      if (q.node.name===helper && q.node!==init.callee) valid=false
      if (q.node.name!==root.name || q.node===root) return
      if (q.scope.hasBinding('View') || q.scope.hasBinding('display') ||
          q.scope.getBinding(root.name)!==p.scope.getBinding(root.name))valid=false
      const member=q.parentPath
      const call=member.parentPath.node
      if (member.node.object!==q.node || member.node.property?.name!=='replaceChildren' ||
          call.type!=='CallExpression'||call.callee!==member.node || q.getFunctionParent()?.node!==show) {
        valid=false
        return
      }
      const statement=member.parentPath.parentPath.node
      const returned=statement.type==='ReturnStatement' && statement.argument===call
      const last=statements.at(-1)
      if (!returned && call!==body && !(statement===last && last.expression===call)) {valid=false;return}
      const children=call.arguments.map(arg=>arg.type==='SpreadElement' ? '...('+source(arg.argument)+')' : '('+source(arg)+')')
      const jsx=children.length ? '<View>{display(['+children.join(',')+'])}</View>' : '<View />'
      edits.push({call,text:(returned?'':'return ')+jsx})
    },
    ReturnStatement(q) {
      if(q.getFunctionParent()?.node===show && q.node.argument?.callee?.property?.name!=='replaceChildren')valid=false
    }
  })
  if (ids.includes('display') || ids.includes('View'))return
  if (!valid || !edits.length || !edits.some(e=>e.call===body||statements.at(-1)?.expression===e.call||statements.at(-1)?.argument===e.call))return
  let text=source(body)
  for (const {call,text:replacement} of edits.reverse()) {
    text=text.slice(0,call.start-body.start)+replacement+text.slice(call.end-body.start)
  }
  if(body.type==='BlockStatement')text=text.slice(1,-1)
  const props=[]
  if (fn.params.length) props.push('args:['+fn.params.map(source)+']=[]')
  if (show.params.length) props.push('showArgs:['+show.params.map(source)+']=[]')
  if (ids.length) props.push('dependencies:{'+ids.join(',')+'}={}')
  return 'export function '+name+'({'+props.join(',')+'}) {\n'+rest.map(source).join('\n')+'\n'+text+'\n}'
}

// Lower leaf elements without guessing what an external helper returns.
export function nativeLeaf(node,inputs,imports) {
  const [tag,attrs,...children]=node.arguments
  if (/^(a|dialog|form|input|textarea)$/.test(tag.value)||children.length!==1)return
  const child=children[0]
  if (!['StringLiteral','NumericLiteral','Identifier'].includes(child.type))return
  const fields=attrs?.properties??[]
  const classes=fields.find(p=>(p.key.name??p.key.value)==='className')
  if(fields.length!==(classes?1:0) || (classes && classes.value.type!=='StringLiteral'))return
  const text=/^(span|p|strong|small|label|h[1-6])$/.test(tag.value)
  if(!text && (child.type==='Identifier'||tag.value==='button'))return
  const props=Object.keys(inputs)
  if(child.type==='Identifier' && (props.length!==1 || !/^[a-zA-Z_$][\w$]*$/.test(props[0])))return
  const names=classes?.value.value.split(/\s+/).filter(Boolean)??[]
  const refs=names.map(c=>'styles['+JSON.stringify(c)+']')
  if(refs.length)imports.add('styles')
  const style=refs.length?' style={'+(refs.length===1?refs[0]:'['+refs.join(',')+']')+'}':''
  imports.add('Text')
  if(!text)imports.add('View')
  const value=props.length?'props.'+props[0]:JSON.stringify(child.value)
  return text?'<Text'+style+'>{'+value+'}</Text>':'<View'+style+'><Text>{'+value+'}</Text></View>'
}
