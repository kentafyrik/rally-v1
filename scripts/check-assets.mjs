import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import sharp from 'sharp'

const io=new NodeIO()
const output=process.argv[2]||'dist'
const files=readdirSync(output,{recursive:true})
assert.ok(!files.some(f=>/raw_assets|\.exr$|_gameready\.glb$|_street\.glb$/i.test(f)))
for (const [profile,limit,lods,budget] of [['mobile',1024,[1,2],55000],['desktop',2048,[0,1,2],55000]]) {
  const dir=output+'/assets/'+profile+'/'
  assert.ok(files.includes('assets/'+profile+'/Ice003_nor.png'))
  for(const file of readdirSync(dir).filter(f=>/\.(png|jpg)$/i.test(f))) {
    const {width,height,channels}=await sharp(dir+file).metadata()
    assert.ok(Math.max(width,height)<=limit,file)
    if(file.endsWith('_nor.png')) assert.equal(channels,4,file)
  }
  for(const model of ['bmw','fir','signs']) {
    const root=(await io.read(dir+model+'.glb')).getRoot()
    const nodes=root.listNodes().map(n=>n.getName())
    const resolution=Math.max(0,...root.listTextures().flatMap(t=>t.getSize()))
    assert.ok(resolution<=limit,model)
    const tris=root.listMeshes().flatMap(m=>m.listPrimitives())
      .reduce((sum,p)=>sum+p.getIndices().getCount()/3,0)
    console.log(profile,model,tris,'triangles, max embedded texture',resolution)
    if(model==='fir') {
      assert.equal(resolution,limit)
      assert.equal(nodes.length,profile==='mobile'?22:24)
      if(profile==='mobile')for(const tree of [1,2]) {
        assert.ok(nodes.includes('Fir'+tree+'L3Billboard'))
        for(const part of ['Bark','Brunches'])assert.ok(nodes.includes('Fir'+tree+'L0'+part))
      }
      for(const tree of [1,2,7,8]) for(const lod of lods) for(const part of ['Bark','Brunches']) {
        assert.ok(nodes.includes('Fir'+tree+'L'+lod+part))
      }
    }
    if(model==='bmw') {
      assert.ok(Math.abs(tris-budget)<budget*.1)
      for(const part of ['Wheel','speedo','tacho','temp','fuel','Cabin_mirror','Cabin_BMWE36_paint']) {
        assert.ok(nodes.some(n=>n.startsWith(part+'_')),part)
      }
    }
    if(model==='signs')assert.deepEqual(nodes.sort(),['Chevron','Marker'])
  }
}

const winter=output+'/winter/'
for(const [file,w,h,channels] of [
  ['road/ruts.webp',1024,2048,4],['road/packed.webp',1024,1024,4],
  ['road/banks.webp',384,1024,4],['road/powder.webp',1024,1024,4],
  ['crowns.png',768,512,4],['dash.webp',512,512,3],['leather.webp',512,512,3]
]) {
  const meta=await sharp(winter+file).metadata()
  assert.deepEqual([meta.width,meta.height,meta.channels],[w,h,channels],file)
}
for(const model of ['driver','wheel','lantern','thicket']) {
  const root=(await io.read(winter+model+'.glb')).getRoot()
  const meshes=root.listNodes().filter(n=>n.getMesh())
  assert.ok(meshes.length,model)
  assert.ok(root.listTextures().every(t=>Math.max(...t.getSize())<=1024),model)
  if(model==='driver')assert.ok(meshes.some(n=>n.getSkin()?.listJoints().length>=30))
  if(model==='lantern')assert.ok(meshes.some(n=>n.getName()==='Glass_Bulb'))
  if(model==='thicket')assert.equal(meshes.length,3)
}
console.log('Winter materials and models verified')
