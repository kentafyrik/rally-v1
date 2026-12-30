import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { filtered } from './world/textures.js'

export const graphicsProfile = ua => /iPhone|iPad|iPod|Android/i.test(ua) ? 'mobile' : 'desktop'

export async function loadAssets(profile,anisotropy) {
  const base = import.meta.env.BASE_URL+'assets/'+profile+'/'
  const winter=import.meta.env.BASE_URL+'winter/'
  const models = new GLTFLoader()
  const textures = new T.TextureLoader()
  const result = {}
  async function texture(path) {
    const map = filtered(await textures.loadAsync(path),anisotropy)
    map.colorSpace=T.NoColorSpace
    map.wrapS=map.wrapT=T.RepeatWrapping
    return map
  }
  const modelNames=['bmw','fir','signs','lantern','thicket','driver','wheel']
  await Promise.all([
    textures.loadAsync(winter+'crowns.png').then(tex=>{
      tex.colorSpace=T.SRGBColorSpace
      result.crowns=filtered(tex,anisotropy)
    }),
    ...modelNames.map(async name=>{
      const dir=['bmw','fir','signs'].includes(name) ? base : winter
      result[name]=(await models.loadAsync(dir+name+'.glb')).scene
    }),
    ...['powder','banks','packed','ruts'].map(async name=>{
      result[name]=await texture(winter+'road/'+name+'.png')
    }),
    ...['dash','leather'].map(async name=>{
      result[name]=await texture(winter+name+'.webp')
    }),
    texture(base+'Ice003_nor.png').then(normal=>{result.Ice003={normal}})
  ])
  const seen=new Set()
  for(const name of modelNames)result[name].traverse(node=>{
    if(!node.isMesh)return
    const materials=Array.isArray(node.material) ? node.material : [node.material]
    for(const material of materials) {
      for(const [slot,map] of Object.entries(material)) {
        if(!map?.isTexture || seen.has(map))continue
        seen.add(map)
        if(slot==='map' || slot==='emissiveMap')map.colorSpace=T.SRGBColorSpace
        if(['normalMap','roughnessMap','metalnessMap','aoMap'].includes(slot))map.colorSpace=T.NoColorSpace
        filtered(map,anisotropy)
      }
    }
  })
  return result
}
