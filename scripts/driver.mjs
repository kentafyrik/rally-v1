// Run once after replacing user-provided CC BY source models. Runtime assets
// are tracked alongside the game, so publishing never needs Drive access.
import { NodeIO, Logger } from '@gltf-transform/core'
import { compactPrimitive, prune } from '@gltf-transform/functions'
import sharp from 'sharp'
import { mkdirSync } from 'node:fs'
import { Vector3, Matrix4 } from 'three'

const io=new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR))
const dir='public/winter/'
mkdirSync(dir,{recursive:true})
for(const [model,name] of [['human_arms','driver'],['steering_wheel_racing','wheel']]) {
  const doc=await io.read((process.argv[2]||'../imports')+'/'+model+'.glb')
  const root=doc.getRoot()
  const mesh=root.listMeshes()[0]
  const prim=mesh.listPrimitives()[0]
  const pos=prim.getAttribute('POSITION')
  for (const slot of ['TEXCOORD_1','TEXCOORD_2']) prim.setAttribute(slot,null)
  if (name==='driver') {
    // The figure has bare arms. End the mesh inside the custom jacket cuffs.
    // Keep the weighted wrist, forearm twist and all the original finger joints.
    const mat=n=>new Matrix4().fromArray(n.getWorldMatrix())
    const toRoot=mat(root.listNodes().find(n=>n.getMesh()===mesh))
    const origin=label=>new Vector3().setFromMatrixPosition(mat(root.listNodes().find(n=>n.getName().startsWith(label))))
    const arms=['l','r'].map(s=>{
      const hand=origin('hand_'+s+'_'),elbow=origin('lowerarm_'+s+'_')
      return {hand,direction:hand.clone().sub(elbow).normalize()}
    })
    const positions=pos.getArray(),p=new Vector3()
    const retain=Array.from({length:pos.getCount()},(_,i)=>{
      p.fromArray(positions,i*3).applyMatrix4(toRoot)
      const arm=arms[p.x>0?0:1]
      return p.sub(arm.hand).dot(arm.direction)>-.038
    })
    const index=prim.getIndices(),old=index.getArray(),keep=[]
    for(let i=0;i<old.length;i+=3) {
      if(retain[old[i]] && retain[old[i+1]] && retain[old[i+2]])keep.push(old[i],old[i+1],old[i+2])
    }
    index.setArray(new Uint16Array(keep))
    compactPrimitive(prim)
  } else {
    // Remove the preview transform. Put the origin on the plane of the rim.
    const positions=pos.getArray()
    for(let i=0;i<positions.length;i+=3) {
      positions[i]=(positions[i]-.019)*.04
      positions[i+1]=(positions[i+1]+.032)*.04
      positions[i+2]=(positions[i+2]-1.704)*.04
    }
    for(const n of root.listNodes())n.setTranslation([0,0,0]).setRotation([0,0,0,1]).setScale([1,1,1])
  }
  for(const tex of root.listTextures()) {
    const size=tex===prim.getMaterial().getNormalTexture()?768:1024
    const buffer=await sharp(tex.getImage()).resize(size,size,{fit:'inside'}).jpeg({quality:92,chromaSubsampling:'4:4:4'}).toBuffer()
    tex.setImage(buffer).setMimeType('image/jpeg')
  }
  prim.getMaterial().setDoubleSided(false)
  await doc.transform(prune({keepAttributes:true}))
  await io.write(dir+name+'.glb',doc)
  console.log(name,prim.getIndices().getCount()/3,'triangles')
}
