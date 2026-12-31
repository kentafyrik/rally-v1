import * as T from 'three'
import { Mirrors } from './Mirrors.js'
import { Windshield } from './Windshield.js'
import { dialMaterial, hubs, sweep } from './Dials.js'
import { RallyCabin, trim } from './RallyCabin.js'
import { Driver } from './Driver.js'
import { box,group } from './model.js'

// The roof occludes overhead lights. Keep only window spill indoors,
// without rendering five shadow maps or dimming the local dash light.
const cabinLights=T.ShaderChunk.lights_fragment_begin.replace(
  'getSpotLightInfo( spotLight, geometryPosition, directLight );',
  '$&\n directLight.color *= .031;')
function cabinShade(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',cabinLights)
}

// The release uses +Z for the nose, with the floor origin below the physics body.
export class CarInterior {
  constructor(parent,bmw,anisotropy,lighting,powder,assets) {
    bmw.renderOrder=-1 // Occlude the expensive road and forest before lighting them.
    bmw.rotation.y=Math.PI
    bmw.position.set(0,-.54,.065)
    parent.add(bmw)
    // Close the cutaway below the dash for the wider eye position.
    const lining=new T.MeshBasicMaterial({color:0x090808})
    box(parent,lining,[1.63,.55,1.06],[0,-.22,-.38])
    // Fill the gap between the sun visors and the roof trim.
    box(parent,lining,[1.12,.058,.086],[0,.739,-.086])
    // Blend the instrument spill and reflected halogen into the existing fill.
    const fill=new T.Color(0xe9edff).lerp(new T.Color(0xff6a00),.09)
    const light=new T.PointLight(fill,.35,1.28,1.5)
    light.position.set(-.27,.48,.10)
    parent.add(light)
    this.fill=light
    this.baseFill=fill.clone()
    this.offset=new T.Vector3()
    this.lighting=lighting
    this.mirrors=new Mirrors(lighting,powder,assets.ruts)
    this.glass=new Windshield(parent,anisotropy,lighting)
    this.driver=new Driver(parent,assets,cabinShade)
    this.wheel=this.driver.wheel
    this.cockpit=new RallyCabin(parent,cabinShade)
    this.needles={}
    for(const mesh of [...bmw.children]) {
      if(!mesh.isMesh)continue
      const type=mesh.name.split('_')[0]
      const mat=mesh.material
      // Provide headroom above the helmet. Ease the headliner and its
      // trim upward together, keeping the mirror and its pivot fixed.
      const pos=mesh.geometry.attributes.position
      for(let i=0;i<pos.count;i++) {
        const y=pos.getY(i)
        if(y>1.194)pos.setY(i,y+.018*T.MathUtils.smoothstep(y,1.194,1.24))
      }
      if(mat.name!=='BMWE36_paint')mat.onBeforeCompile=cabinShade
      if(type==='Wheel') {
        bmw.remove(mesh)
        mesh.geometry.dispose()
        continue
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
      if(mat.name==='BMWE36_int') mat.emissiveIntensity=.075
      if(mat.name==='BMWE36_paint') mat.emissive.set(0x240909)
      trim(mesh,assets,cabinShade)
      mat.metalness=Math.min(mat.metalness,.18)
    }
  }

  update(vehicle,wipers,dt,angle,lights) {
    // Reuse the cabin light for snow bounce as the car passes a lamp.
    const {lampPosition,lampColor}=this.lighting
    const parent=this.fill.parent
    const offset=this.offset.copy(lampPosition.value[0])
    parent.worldToLocal(offset)
    // Light enters from the windscreen then moves to the side window.
    // Fade it before the pool switches to another lamp on the circuit.
    const distance=Math.hypot(offset.x,offset.z)
    const spill=(1-T.MathUtils.smoothstep(distance,5,18))*(1-T.MathUtils.smoothstep(offset.z,1,11))
    this.fill.position.set(-.33+.23*spill*T.MathUtils.clamp(offset.x/5,-1,1),
      .51+.10*spill,.096-.18*spill)
    this.fill.color.copy(this.baseFill).lerp(lampColor.value[0],spill*.89)
    this.fill.intensity=(lights ? .061 : .038)+.51*spill
    this.cockpit.update(vehicle,dt)
    this.mirrors.update(vehicle,dt)
    this.glass.update(dt,wipers,vehicle,lights)
    this.driver.update(vehicle.steer/.575*angle*Math.PI/360,dt)
    const {speedo,tacho,fuel,temp}=this.needles
    speedo.rotation.z=(2*T.MathUtils.clamp(vehicle.speed*3.6/280,0,1)-1)*sweep
    tacho.rotation.z=(2*T.MathUtils.clamp(vehicle.rpm/8000,0,1)-1)*sweep
    fuel.rotation.z=.53
    temp.rotation.z=-.09
  }
}
