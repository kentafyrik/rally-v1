import * as T from 'three'
import { Windshield } from './Windshield.js'
import { group } from './model.js'

// The release uses +Z for the nose, with the floor origin below the physics body.
export class CarInterior {
  constructor(parent,bmw,anisotropy) {
    bmw.renderOrder=-1 // Occlude the expensive road and forest before lighting them.
    bmw.rotation.y=Math.PI
    bmw.position.set(0,-.54,.065)
    parent.add(bmw)
    const light=new T.PointLight(0xccdaff,.79,1.19,1.5)
    light.position.set(-.23,.54,.17)
    parent.add(light)
    this.glass=new Windshield(parent,anisotropy)
    // Tilt the steering axis to match the plane of the rim before spinning it.
    const column=group(bmw,.381,.8264,.292)
    column.rotation.x=.296
    this.wheel=group(column)
    const hubs={speedo:[.4095,.884,.514],tacho:[.3035,.884,.514],fuel:[.4885,.855,.51],temp:[.2245,.855,.51]}
    this.needles={}
    for(const mesh of [...bmw.children]) {
      if(!mesh.isMesh)continue
      const type=mesh.name.split('_')[0]
      const mat=mesh.material
      if(type==='Wheel') {
        this.wheel.attach(mesh)
        if(!mat.map)mat.color.set(0x353239)
      }
      if(hubs[type]) {
        const needle=group(bmw,...hubs[type])
        needle.attach(mesh)
        this.needles[type]=needle
        mesh.material=new T.MeshBasicMaterial({color:0xff5212})
        continue
      }
      if(/gauges_alpina|obc_display|BMWE36_int$/.test(mat.name)) {
        mat.emissiveMap=mat.map
        mat.emissive.set('#ff6a00')
        mat.emissiveIntensity=mat.name.includes('gauges')?3.2:1.3
      }
      if(mat.name==='mirror') {
        mat.emissive.set(0x09101b)
        mat.color.set(0x192438)
        mat.roughness=.65
      }
      if(mat.name==='BMWE36_int') mat.emissiveIntensity=.36
      if(mat.name==='BMWE36_paint') mat.emissive.set(0x240909)
      mat.metalness=Math.min(mat.metalness,.18)
    }
    // Raise the adjustable column slightly so the rim clears the dials.
    column.position.y+=.045
  }

  update(vehicle,wipers,dt,angle,lights) {
    this.glass.update(dt,wipers,vehicle.speed,lights)
    this.wheel.rotation.z=vehicle.steer/.575*angle*Math.PI/360
    const {speedo,tacho,fuel,temp}=this.needles
    speedo.rotation.z=T.MathUtils.clamp(vehicle.speed*3.6/280,0,1)*4.4-2.2
    tacho.rotation.z=vehicle.rpm/8000*4.4-2.2
    fuel.rotation.z=.53
    temp.rotation.z=-.09
  }
}
