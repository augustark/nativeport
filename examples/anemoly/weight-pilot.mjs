import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {loadDraft,mount} from '../../tests/render-test.mjs'

const root=path.resolve(process.argv[2])
const read=file=>fs.readFileSync(path.join(root,file),'utf8')
const core=name=>import(pathToFileURL(path.join(root,'core/app',name+'.js')))
const {files}=JSON.parse(read('report.json'))
const {factories}=files['app/weightpage.js'].elements
const {readingsOf}=await core('facts')
const {weightUnit,inShownUnit,planSaveWeight}=await core('units')
const {shiftDay,dayLabel}=await core('trackers')
const localDate=()=> '2026-12-31'
const dependencies={
  WEIGHT:{id:'weight'},PATTERNS_HASH:'#/tracker/weight/patterns',CHART_DAYS:30,
  localDate,weightUnit,shiftDay,dayLabel,
  weightsIn:records=>readingsOf(inShownUnit(records),'weight',localDate()),
  kilos:(n,unit)=>n.toFixed(1)+' '+unit,
  findingLink:()=>null,note:text=>text,lastTape:()=>[],usualBefore:()=>null,
  latestReading:(date,weight)=>[date,weight],comparedText:()=>null,
  weightPlot:()=>null,small:text=>text,fourWeeks:(_,filter,options)=>options.caption
}
const views=loadDraft(read('drafts/app/weightpage.js.jsx'),{},read('drafts/runtime.js'))
const props=records=>({dependencies,showArgs:[records]})
const overview=mount(views[factories.find(f=>f.source==='overview').name],props([]))
assert.match(overview.json(),/No weights yet/)
const {writes}=planSaveWeight([],{date:localDate(),value:70})
overview.update(props(writes))
assert.match(overview.json(),/70\.0 kg/)
assert.match(overview.json(),/Weighed on 1 of 28 days/)
assert.doesNotMatch(overview.json(),/No weights yet/)
overview.update(props([]))
assert.doesNotMatch(overview.json(),/70\.0 kg/)
assert.match(overview.json(),/No weights yet/)
overview.close()
console.log('Weight overview passed empty, populated and cleared states')
if (process.argv[3]) {
  const req=createRequire(path.resolve(process.argv[3],'package.json'))
  const babel=req('@babel/core')
  const drafts=['drafts','bindings','screens'].filter(d=>fs.existsSync(path.join(root,d))).flatMap(d=>fs.readdirSync(path.join(root,d),{recursive:true}).filter(f=>/\.jsx?$/.test(f)).map(f=>path.join(d,f)))
  for (const file of drafts) babel.transformFileSync(path.join(root,file),{
    babelrc:false,configFile:false,presets:[req.resolve('@react-native/babel-preset')]})
  console.log(drafts.length,'files compiled including runtime and styles')
}
