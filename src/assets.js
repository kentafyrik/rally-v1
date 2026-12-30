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
    if (srgb) map.colorSpace=T.SRGBColorSpace
    if (repeat) map.wrapS=map.wrapT=T.RepeatWrapping
    else map.flipY=false // glTF UVs on the lamp
    return map
  }
  const surfaces = ['Snow010A','aerial_beach_03','Ice003','Ground103','snow_02']
  const maps = ['Flashlight_BaseColor','Flashlight_Normal','Flashlight_Metallic','Flashlight_Roughness',
    'Glass_BaseColor','Glass_Emissive','Glass_Metallic','Glass_Roughness']
  await Promise.all([
    ...['bmw','fir','signs','lantern'].map(async name=>{
      result[name]=(await models.loadAsync(name+'.glb')).scene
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
  for(const model of [result.bmw,result.signs])model.traverse(node=>{
    if(!node.isMesh)return
    for(const value of Object.values(node.material)) {
      if(!value?.isTexture || seen.has(value))continue
      seen.add(value)
      filtered(value,anisotropy)
    }
  })
  return result
}
