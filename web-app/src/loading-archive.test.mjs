import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {readArchive,imagesOf,countTips,resolve,sourceOf,payload} from './loading-scenes.js'
const root=process.env.D9_SEED || fileURLToPath(new URL('../qa/loading-seed',import.meta.url))
async function seed(){
 const list=JSON.parse(await readFile(root+'/images.json','utf8'))
 return Promise.all([...Object.values(list),'scenes.json','images.json'].map(async name=>new File([await readFile(root+'/'+name)],name,{type:name.endsWith('webp')?'image/webp':'application/json'})))
}
test('import the original publication; typed scenes stay scoped',async()=>{
 const batch=await seed()
 const {data,ready}=await readArchive(batch)
 assert.equal(imagesOf(data).size,4)
 assert.equal(ready.length,4)
 assert.equal(countTips(data),7)
 assert.deepEqual(payload(data,0),JSON.parse(await batch.at(-2).text()))
 assert.equal(resolve(data,'pve_return').tips.length,2)
 assert.equal(resolve(data,'pve_zone').tips[0].title,'战区空投')
 assert.equal(resolve(data,'resource_return').images.length,4)
 assert.equal(resolve(data,'resource_enter').tips[0].title,'前往资源世界')
 delete data.pve_zone
 assert.equal(resolve(data,'pve_zone').tips[0].title,'战斗准备')
 assert.equal(sourceOf(data,'pve_zone','tips'),'PVE · 进入')
 assert.deepEqual(resolve({},'pve_zone'),{images:[],tips:[]})
})
test('reject missing, duplicate or corrupted images before upload',async()=>{
 const batch=await seed()
 await assert.rejects(readArchive(batch.slice(1)))
 await assert.rejects(readArchive([...batch,batch[0]]))
 batch[0]=new File(['corrupt'],batch[0].name,{type:'image/webp'})
 await assert.rejects(readArchive(batch),/摘要/)
})
