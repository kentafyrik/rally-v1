import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { filtered } from './world/textures.js'

export const graphicsProfile = ua => /iPhone|iPad|iPod|Android/i.test(ua) ? 'mobile' : 'desktop'

export async function loadAssets(profile,anisotropy) {
  const base = import.meta.env.BASE_URL+'assets/'+profile+'/'
  const models = new GLTFLoader().setPath(base)
  const textures = new T.TextureLoader().setPath(base)
  const result = {}
  async function texture(file,srgb,repeat) {
    const map = filtered(await textures.loadAsync(file),anisotropy)
    map.colorSpace=srgb ? T.SRGBColorSpace : T.NoColorSpace
    if (repeat) map.wrapS=map.wrapT=T.RepeatWrapping
    else map.flipY=false // glTF UVs on the lamp
    return map
  }
  const surfaces = ['Snow010A','aerial_beach_03','Ice003','Ground103','snow_02']
  const maps = ['Flashlight_BaseColor','Flashlight_Normal','Flashlight_Metallic','Flashlight_Roughness',
    'Glass_BaseColor','Glass_Emissive','Glass_Metallic','Glass_Roughness']
  const modelNames=['bmw','fir','signs','lantern']
  await Promise.all([
    ...modelNames.map(async name=>{
      const file=name+'.glb'+(profile==='mobile' && (name==='fir'||name==='bmw')?'?v=2':'')
      result[name]=(await models.loadAsync(file)).scene
    }),
    ...surfaces.map(async name=>{
      const [color,normal]=await Promise.all([texture(name+'.jpg',true,true),texture(name+'_nor.png',false,true)])
      result[name]={color,normal}
    }),
    ...maps.map(async name=>{
      result[name]=await texture(name+'.png',/BaseColor|Emissive/.test(name),false)
    })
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
