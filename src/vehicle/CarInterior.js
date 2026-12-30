import * as T from 'three'
import { Mirrors } from './Mirrors.js'
import { Windshield } from './Windshield.js'
import { dialMaterial, hubs, sweep } from './Dials.js'
import { box,group,part } from './model.js'

// The roof occludes overhead lights. Keep only window spill indoors,
// without rendering five shadow maps or dimming the local dash light.
const cabinLights=T.ShaderChunk.lights_fragment_begin.replace(
  'getSpotLightInfo( spotLight, geometryPosition, directLight );',
  '$&\n directLight.color *= .055;')
function cabinShade(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',cabinLights)
}

// The release uses +Z for the nose, with the floor origin below the physics body.
export class CarInterior {
  constructor(parent,bmw,anisotropy,lighting,powder) {
    bmw.renderOrder=-1 // Occlude the expensive road and forest before lighting them.
    bmw.rotation.y=Math.PI
    bmw.position.set(0,-.54,.065)
    parent.add(bmw)
    // Close the cutaway below the dash for the wider eye position.
    box(parent,new T.MeshBasicMaterial({color:0x090808}),[1.63,.55,1.06],[0,-.22,-.38])
    // Blend the instrument spill and reflected halogen into the existing fill.
    const fill=new T.Color(0xffd7a3).lerp(new T.Color(0xff6a00),.14)
    const light=new T.PointLight(fill,.35,1.28,1.5)
    light.position.set(-.27,.48,.10)
    parent.add(light)
    this.fill=light
    this.baseFill=fill
    this.lighting=lighting
    this.mirrors=new Mirrors(lighting,powder)
    this.glass=new Windshield(parent,anisotropy,lighting)
    // Tilt the steering axis to match the plane of the rim before spinning it.
    const column=group(bmw,.381,.8264,.292)
    column.rotation.x=.296
    this.wheel=group(column)
    // A narrow leather index band makes opposite lock legible in the dark.
    const band=part(this.wheel,new T.TorusGeometry(.164,.0158,12,6,.095),
      new T.MeshStandardMaterial({color:0xffbd36,roughness:.76,emissive:0x573305}),0,0,.008)
    band.rotation.z=Math.PI/2-.0475
    band.scale.z=1.24
    band.material.onBeforeCompile=cabinShade
    this.needles={}
    for(const mesh of [...bmw.children]) {
      if(!mesh.isMesh)continue
      const type=mesh.name.split('_')[0]
      const mat=mesh.material
      if(mat.name!=='BMWE36_paint')mat.onBeforeCompile=cabinShade
      if(type==='Wheel') {
        this.wheel.attach(mesh)
        if(!mat.map)mat.color.set(0x353239)
        if(mat.name.startsWith('emblem')) {
          mat.roughness=.48
          mat.color.multiplyScalar(.58)
        }
      }
      if(hubs[type]) {
        const needle=group(bmw,...hubs[type])
        needle.attach(mesh)
        this.needles[type]=needle
        mesh.material=new T.MeshBasicMaterial({color:0xff5212})
        continue
      }
      if(mat.name==='E36_gauges_alpina') {
        mesh.material=dialMaterial(mesh.geometry,anisotropy)
        continue
      }
      if(/obc_display|BMWE36_int$/.test(mat.name)) {
        mat.emissiveMap=mat.map
        mat.emissive.set('#ff6a00')
        mat.emissiveIntensity=1.3
      }
      if(mat.name==='mirror') {
        mesh.material=this.mirrors
        continue
      }
      if(mat.name.startsWith('BMWE36_black'))mat.roughness=.58
      if(mat.name==='BMWE36_dash_tex') {
        mat.emissive.set(0xff6a00)
        mat.emissiveIntensity=.009
      }
      if(mat.name==='BMWE36_int') mat.emissiveIntensity=.36
      if(mat.name==='BMWE36_paint') mat.emissive.set(0x240909)
      mat.metalness=Math.min(mat.metalness,.18)
    }
    // Raise the adjustable column slightly so the rim clears the dials.
    column.position.y+=.067
  }

  update(vehicle,wipers,dt,angle,lights) {
    // Reuse the cabin light for snow bounce as the car passes a lamp.
    const {lampPosition,lampColor}=this.lighting
    const distance=this.fill.parent.position.distanceTo(lampPosition.value[0])
    const bounce=1-T.MathUtils.smoothstep(distance,7,22)
    this.fill.color.copy(this.baseFill).lerp(lampColor.value[0],bounce*.82)
    this.fill.intensity=(lights ? .36 : .22)+.31*bounce
    this.mirrors.update(vehicle,dt)
    this.glass.update(dt,wipers,vehicle,lights)
    this.wheel.rotation.z=vehicle.steer/.575*angle*Math.PI/360
    const {speedo,tacho,fuel,temp}=this.needles
    speedo.rotation.z=(2*T.MathUtils.clamp(vehicle.speed*3.6/280,0,1)-1)*sweep
    tacho.rotation.z=(2*T.MathUtils.clamp(vehicle.rpm/8000,0,1)-1)*sweep
    fuel.rotation.z=.53
    temp.rotation.z=-.09
  }
}
