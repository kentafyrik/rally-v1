import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import sharp from 'sharp'

const io=new NodeIO()
const files=readdirSync('dist',{recursive:true})
assert.ok(!files.some(f=>/raw_assets|\.exr$|_gameready\.glb$|_street\.glb$/i.test(f)))
for (const [profile,limit,lods,budget] of [['mobile',1024,[1,2],55000],['desktop',2048,[0,1,2],55000]]) {
  const dir='dist/assets/'+profile+'/'
  for(const layer of ['Snow010A','aerial_beach_03','Ice003','Ground103','snow_02']) {
    for(const suffix of ['.jpg','_nor.png'])assert.ok(files.includes('assets/'+profile+'/'+layer+suffix))
  }
  for(const file of readdirSync(dir).filter(f=>/\.(png|jpg)$/i.test(f))) {
    const {width,height,channels}=await sharp(dir+file).metadata()
    assert.ok(Math.max(width,height)<=limit,file)
    if(file.endsWith('_nor.png')) assert.equal(channels,4,file)
  }
  for(const model of ['bmw','fir','lantern','signs']) {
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
    if(model==='lantern')assert.ok(nodes.some(n=>n.startsWith('Glass')))
  }
}
