import * as T from 'three'

// Local chassis coordinates. The wheel centre is at (-.381, .331, -.227).
const eye=new T.Vector3(-.372,.622,.142)
const {clamp}=T.MathUtils

// Exact critically damped spring for a constant target over a frame.
function spring(frequency) {
  let x=0,v=0
  return (target,dt)=>{
    const offset=x-target
    const slope=v+frequency*offset
    const decay=Math.exp(-frequency*dt)
    v=(v-slope*frequency*dt)*decay
    x=target+(offset+slope*dt)*decay
    return x
  }
}

export class CockpitCamera extends T.PerspectiveCamera {
  constructor() {
    super(60,1,.035,310)
    this.heave=spring(16)
    this.surge=spring(11)
    this.sway=spring(13)
    this.look=spring(10)
  }

  resize(aspect) {
    this.aspect=aspect
    this.fov=aspect>=1 ? clamp(60-(aspect-16/9)*6,56,62) : 75
    this.updateProjectionMatrix()
  }

  follow(vehicle,dt) {
    const surge=this.surge(clamp(vehicle.accel,-10,10),dt)
    const sway=this.sway(clamp(vehicle.turnLoad,-9,9),dt)
    const look=this.look(clamp(vehicle.slip,-.5,.5),dt)
    const heave=this.heave(clamp(-vehicle.body.linvel().y*.008,-.009,.009),dt)
    this.position.copy(eye)
    this.position.x-=sway*.0013
    this.position.y+=heave
    this.position.z+=surge*.0014
    this.rotation.set(-.17+surge*.0013,-.09*look,.0012*sway,'YXZ')
  }
}
