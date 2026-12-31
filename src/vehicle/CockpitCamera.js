import * as T from 'three'

// Local chassis coordinates. The wheel centre is at (-.381, .3534, -.227).
const eye=new T.Vector3(-.364,.632,.25)
const {clamp,smoothstep,degToRad}=T.MathUtils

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
    super(69,1,.035,310)
    this.heave=spring(16)
    this.surge=spring(11)
    this.sway=spring(12)
    this.look=spring(15)
    this.speedFov=spring(5)
    this.widen=0
    this.baseFov=this.fov
  }

  resize(aspect) {
    this.aspect=aspect
    this.baseFov=aspect>=1 ? clamp(69-(aspect-16/9)*5,68,71) : 75
    this.fov=this.baseFov+this.widen
    this.updateProjectionMatrix()
  }

  follow(vehicle,dt) {
    const surge=this.surge(clamp(vehicle.accel,-10,10),dt)
    const sway=this.sway(clamp(vehicle.turnLoad,-9,9),dt)
    // Follow the direction of travel, including countersteer, but never
    // swing the driver's gaze across the cabin when reversing or spinning.
    // Preserve the sense of speed when the tail swings out. Looking 65 ms
    // ahead compensates part of the delay of the filtered slip angle.
    const speed=vehicle.speed ?? Math.max(0,vehicle.forwardSpeed)
    const moving=smoothstep(speed,2,10)*smoothstep(vehicle.forwardSpeed,-1,3)
    const lead=clamp((vehicle.slipRate ?? 0)*.065,-.085,.085)
    const slip=(vehicle.slip+lead)*smoothstep(Math.abs(vehicle.slip),.025,.13)
    const look=this.look(moving*clamp(slip*1.08,-.54,.54),dt)
    const heave=this.heave(clamp(-vehicle.body.linvel().y*.009,-.015,.015),dt)
    const cruise=smoothstep(speed,4,26)
    this.position.copy(eye)
    this.position.x-=sway*.008
    this.position.y+=heave
    this.position.z+=surge*.0048+.03*cruise
    this.rotation.set(-.116+surge*.003-.019*cruise,-look,degToRad(.66)*sway,'YXZ')

    const widen=this.speedFov(3*smoothstep(speed,6,34),dt)
    if(Math.abs(widen-this.widen)>.005) {
      this.widen=widen
      this.fov=this.baseFov+widen
      this.updateProjectionMatrix()
    }
  }
}
