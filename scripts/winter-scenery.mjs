// Optional, offline. Process the originals without shipping them to the browser.
import { NodeIO, Logger } from '@gltf-transform/core'
import { transformPrimitive, joinPrimitives, prune } from '@gltf-transform/functions'
import { Matrix4 } from 'three'
import sharp from 'sharp'
import { mkdirSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'

const src=process.argv[2]||'../imports', out='public/winter/'
mkdirSync(out,{recursive:true})
const io=new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR))
const read=file=>io.read(join(src,file))

// Convert the millimetre-scale scene into a two-part road fixture. The housing
// and pole share a draw. +Z points towards the road before placement.
async function pole(){
  const doc=await read('street_light.glb')
  const [scene]=doc.getRoot().listScenes()
  const head=[],body=[]
  for(const n of doc.getRoot().listNodes()){
    const prim=n.getMesh()?.listPrimitives()[0]
    if(!prim||n.getName().startsWith('Plane'))continue
    const matrix=new Matrix4().makeRotationY(Math.PI/2)
      .multiply(new Matrix4().makeScale(.0019,.0019,.0019))
      .multiply(new Matrix4().makeTranslation(1,-18,-45))
      .multiply(new Matrix4().fromArray(n.getWorldMatrix()))
    prim.setAttribute('TEXCOORD_0',null).setMaterial(null)
    transformPrimitive(prim,matrix.elements)
    ;(n.getName().startsWith('Sphere.002') ? head : body).push(prim)
  }
  for(const child of scene.listChildren())scene.removeChild(child)
  for(const [name,parts] of [['Pole',body],['Glass_Bulb',head]]){
    const mesh=doc.createMesh(name).addPrimitive(parts.length===1 ? parts[0] : joinPrimitives(parts))
    scene.addChild(doc.createNode(name).setMesh(mesh))
  }
  await doc.transform(prune())
  await io.write(out+'lantern.glb',doc)
}

async function bushes(){
  const doc=await read('low_poly_winter_tree_pack.glb')
  const [scene]=doc.getRoot().listScenes()
  const nodes=doc.getRoot().listNodes().filter(n=>n.getMesh()&&n.getName().startsWith('Winter_Trees_Branches'))
  // Select the isolated clumps, excluding the demonstration landscape.
  for(const [id,index,x,y,z] of [[0,0,38.53,1.93,-155.81],[1,5,75.2,.05,-151.99],[2,7,60.43,.21,-140.08]]){
    const node=nodes[index],p=node.getMesh().listPrimitives()[0]
    const matrix=new Matrix4().makeScale(.31,.31,.31)
      .multiply(new Matrix4().makeTranslation(-x,-y,-z))
      .multiply(new Matrix4().fromArray(node.getWorldMatrix()))
    transformPrimitive(p,matrix.elements)
    for(const key of ['TEXCOORD_1','TEXCOORD_2','TANGENT'])p.setAttribute(key,null)
    const mat=p.getMaterial()
    mat.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null)
      .setEmissiveTexture(null).setMetallicFactor(0).setRoughnessFactor(1)
      .setAlphaMode('MASK').setAlphaCutoff(.38).setDoubleSided(true)
    scene.addChild(doc.createNode('Thicket'+id).setMesh(node.getMesh()))
  }
  for(const n of scene.listChildren())if(!n.getName().startsWith('Thicket'))scene.removeChild(n)
  await doc.transform(prune())
  for(const tex of doc.getRoot().listTextures()){
    tex.setImage(await sharp(tex.getImage()).resize(1024).ensureAlpha().png({palette:true,quality:90}).toBuffer())
  }
  await io.write(out+'thicket.glb',doc)
}

async function surface(name,prefix){
  const size=512
  async function source(channel){
    const path=join(src,prefix+'.zip')
    const {stdout:data}=await promisify(execFile)('unzip',['-p',path,prefix+'_'+channel+'.png'],{encoding:'buffer',maxBuffer:32*1024*1024})
    return sharp(data).resize(size).removeAlpha()
  }
  const normal=await (await source('NormalGL')).toColourspace('srgb').raw().toBuffer()
  const rough=await (await source('Roughness')).extractChannel(0).raw().toBuffer()
  // Reconstruct Z in the shader. Blue stores linear micro-roughness.
  for(let i=0;i<rough.length;i++)normal[3*i+2]=rough[i]
  await sharp(normal,{raw:{width:size,height:size,channels:3}}).webp({lossless:true}).toFile(out+name+'.webp')
}

await pole()
await bushes()
await surface('dash','Plastic012A_2K-PNG')
await surface('leather','Leather031_2K-PNG')
