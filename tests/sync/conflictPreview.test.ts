import {test} from 'node:test'
import assert from 'node:assert/strict'
import {conflictTitle,namedOrder,previewValue} from '../../src/sync/conflictPreview.ts'
import type {ConflictContext} from '../../src/sync/engine.ts'
const context:ConflictContext={
 base:{quickLinks:{categories:{c:{name:'Dev'}},bookmarks:{a:{title:'Alpha',url:'https://a.test'},b:{title:'Beta',url:'https://b.test'}}}},
 local:{quickLinks:{categories:{c:{name:'Development'}},bookmarks:{a:{title:'Alpha local',url:'https://a.test'}}}},
 remote:{quickLinks:{categories:{c:{name:'Dev'}},bookmarks:{a:{title:'Alpha cloud',url:'https://a.test'},b:{title:'Beta',url:'https://b.test'}}}}
}
test('order preview shows category and link names, plus changed positions',()=>{
 const conflict={path:['quickLinks','bookmarkOrder','c'],base:['a','b'],local:['b','a'],remote:['a','b']}
 assert.equal(conflictTitle(conflict.path,context),'Quick Links / Development / Link order')
 assert.deepEqual(namedOrder(conflict,context,'local')?.map(i=>[i.label,i.changed]),[['Beta',true],['Alpha local',true]])
 assert.equal(namedOrder(conflict,context,'remote')?.[0].label,'Alpha cloud')
})
test('category selection uses names rather than UUIDs',()=>{
 const conflict={path:['quickLinks','bookmarks','a','categoryId'],base:'c',local:'c',remote:'c'}
 assert.equal(previewValue(conflict,context,'local'),'Development')
})
