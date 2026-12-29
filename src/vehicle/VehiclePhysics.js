import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'

const V = T.Vector3
const { clamp, damp, smoothstep } = T.MathUtils
const mass = 1450
const radius = .337
const ratios = [3.54,2.24,1.63,1.27,1.02,.84]
const finalDrive = 3.96
const zero = new V()
export const fixedStep = 1/120

// Solve tyre torque and wheel speed together. A free explicit update would
// alternate between wheelspin and lock at walking speed on a stiff tyre.
function longitudinal(wheel, speed, limit, torque, brake, dt) {
  const invInertiaDt = dt/1.78
  const denom = Math.max(3,Math.abs(speed))
  const free = wheel.omega + torque*invInertiaDt
  const resistance = brake*invInertiaDt
  let lo = -limit, hi = limit, fx = 0
  for (let i=0; i<13; i++) {
    fx = (lo+hi)*.5
    const omega = free - fx*radius*invInertiaDt
    wheel.omega = Math.sign(omega)*Math.max(0, Math.abs(omega)-resistance)
    wheel.slipRatio = (radius*wheel.omega-speed)/denom
    const force = limit*Math.tanh(11*wheel.slipRatio)
    if (force===fx) break
    if (force>fx) lo = fx
    else hi = fx
  }
  return fx
}

export class VehiclePhysics {
  constructor(world, track, suspension = {}) {
    this.world = world
    this.track = track
    world.timestep = fixedStep
    this.setup = { spring:38500, compression:3550, rebound:4300, rest:.415, ...suspension }
    // Local +X right, +Y up, -Z forward. Origin at COM, inertia in kg m².
    const chassis = RAPIER.RigidBodyDesc.dynamic().setCanSleep(false)
      .setAdditionalMassProperties(mass, zero, new V(2180,2470,545), new T.Quaternion())
      .setAngularDamping(.18).setCcdEnabled(true)
    this.body = world.createRigidBody(chassis)
    for (const [w,h,l,y,z] of [[.87,.29,2.08,.045,0],[.75,.24,1.05,.55,.14]]) {
      world.createCollider(RAPIER.ColliderDesc.cuboid(w,h,l)
        .setTranslation(0,y,z).setMass(0).setFriction(.32).setRestitution(.08),this.body)
    }
    this.wheels = []
    for (const front of [true,false]) for (const sign of [-1,1]) {
      this.wheels.push({front, mount:new V(sign*.755,.115,front?-1.26:1.39),
        point:new V(), length:.32, spin:0, omega:0, slipAngle:0, slipRatio:0, spray:0})
    }
    this.reset(0)
  }

  reset(index = this.index) {
    const s = this.track.at(index)
    this.index = s.i
    this.body.setTranslation(s.p.clone().add(new V(0,.56,0)),true)
    this.body.setRotation(s.rotation,true)
    this.body.setLinvel(zero,true)
    this.body.setAngvel(zero,true)
    Object.assign(this,{gear:1,rpm:950,shift:0,steer:0,speed:0,forwardSpeed:0,align:0,
      throttle:0,turnLoad:0,accel:0,reverseTime:0,bank:0,brake:0})
    for (const w of this.wheels) Object.assign(w,{omega:0,spin:0,length:.32,spray:0,slipRatio:0,slipAngle:0})
  }

  transmission(input, speed, dt) {
    if (input.brake>.25 && input.gas<.05 && Math.abs(speed)<.4) {
      this.reverseTime += dt
      if (this.reverseTime>.45) this.gear = -1
    } else this.reverseTime = 0
    if (this.gear<0 && input.gas>.1 && speed>-.45) this.gear = 1
    const reverse = this.gear<0
    const gas = reverse ? input.brake : input.gas
    this.brake = reverse ? input.gas : input.brake
    const wheelSpeed = this.wheels.reduce((s,w)=>s+Math.abs(w.omega)*(w.front ? .15:.35),0)
    const roadRPM = Math.abs(speed)*30/(Math.PI*radius)*finalDrive
    this.shift = Math.max(0,this.shift-dt)
    if (!reverse && !this.shift) {
      const last = this.gear
      if (roadRPM*ratios[last-1]>6900 && last<6) this.gear++
      if (last>1 && roadRPM*ratios[last-1]<3450) this.gear--
      if (last!==this.gear) this.shift=.16
    }
    const ratio = reverse ? 3.6 : ratios[this.gear-1]
    const rpm = Math.max(930+gas*1350, wheelSpeed*30/Math.PI*finalDrive*ratio)
    this.rpm = damp(this.rpm,Math.min(7800,rpm),14,dt)
    const curve = 465 - 145*Math.pow((this.rpm-4650)/4050,2)
    this.throttle = damp(this.throttle, gas, gas>this.throttle ? 7 : 14,dt)
    const limiter = (reverse ? 1-smoothstep(-speed,10,13) : 1-smoothstep(speed,52,56))
      * (1-smoothstep(this.rpm,7350,7800))
    return (reverse?-1:1)*this.throttle*curve*ratio*finalDrive*.9*limiter*(this.shift>0 ? .22:1)
  }

  step(input) {
    const dt = fixedStep, b = this.body, setup = this.setup
    const pos = new V().copy(b.translation()), q = new T.Quaternion().copy(b.rotation())
    const velocity = new V().copy(b.linvel())
    const forward = new V(0,0,-1).applyQuaternion(q)
    const right = new V(1,0,0).applyQuaternion(q)
    const down = new V(0,-1,0).applyQuaternion(q)
    const near = this.track.nearest(pos,this.index)
    this.index = near.i
    const speed = velocity.dot(forward)
    this.accel = damp(this.accel, clamp((speed-this.forwardSpeed)/dt,-12,12),7,dt)
    this.forwardSpeed = speed
    this.speed = velocity.length()
    const torque = this.transmission(input,speed,dt)
    // Keyboard and touch have a virtual rack. Hardware has direct control.
    if (input.direct) this.steer = .575*input.steer
    else {
      const range = .055+.52/(1+(speed/9)**2)
      const target = input.steer*range + this.align*.018
      this.steer = damp(this.steer,target, input.steer ? 6.2 : 10,dt)
    }

    const autoHold = Math.abs(speed)<.35 && this.throttle<.015 && !input.gas && !input.brake
    let align = 0, lateral = 0, bank = 0
    const contacts = []
    for (const w of this.wheels) {
      const origin = w.mount.clone().applyQuaternion(q).add(pos)
      const hit = this.world.castRayAndGetNormal(new RAPIER.Ray(origin,down),
        setup.rest+radius,true,RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC,0xffff0001)
      w.length = hit ? hit.timeOfImpact-radius : setup.rest
      w.spray = 0
      if (!hit) { w.spin += dt*w.omega; continue }
      const point = w.point.copy(origin).addScaledVector(down,hit.timeOfImpact)
      const normal = new V().copy(hit.normal)
      if (normal.dot(down)>0) normal.negate()
      const velocityAt = new V().copy(b.velocityAtPoint(point))
      const vertical = velocityAt.dot(normal)
      const spring = setup.spring*(setup.rest-w.length) + 98000*Math.max(0,.18-w.length)
      const load = clamp(spring - vertical*(vertical<0?setup.compression:setup.rebound),0,18000)
      const direction = forward.clone().applyAxisAngle(down,w.front?this.steer:0).projectOnPlane(normal).normalize()
      const side = new V().crossVectors(direction,normal).normalize()
      const vx = velocityAt.dot(direction), vy = velocityAt.dot(side)
      const edge = Math.abs(near.right.dot(point.clone().sub(near.p)))
      const snow = smoothstep(edge,4.8,6.75)
      bank += snow*.25
      const hand = w.front ? 0 : input.hand
      const grip = load*(w.front ? .89:.925)*(1-.53*snow)*(1-.1*hand)
      const share = w.front ? .15:.35
      // AWD clutch limits wheel overspeed on packed snow but allows digging in powder.
      let drive = torque*share*(1-hand)
      const slipLimit = .13 + snow*.45 + (w.front ? 0 : .09*this.throttle)
      if (w.slipRatio*Math.sign(drive)>slipLimit) drive *= .4
      const braking = this.brake*(w.front?1840:1190) + 3200*hand + (autoHold?390:0)
        + (1-this.throttle)*Math.min(86,Math.abs(vx)*5) + 12
      const fx = longitudinal(w,vx,grip,drive,braking,dt)
      w.spin = (w.spin + dt*w.omega)%(Math.PI*2)
      w.slipAngle = Math.atan2(vy,Math.max(3,Math.abs(vx)))
      const slide = smoothstep(Math.abs(w.slipAngle),.14,.75)
      const usage = fx/Math.max(1,grip)
      const available = Math.sqrt(Math.max(.035,1-.94*usage*usage))
      const fy = -grip*available*Math.tanh((w.front?9.4:11.6)*w.slipAngle)
        * (1-.18*slide)*(1-.78*hand)
      const plow = -snow*(Math.tanh(vx)*590 + vx*115 + vx*Math.abs(vx)*2.2)
      const impulse = normal.multiplyScalar(load)
        .addScaledVector(direction,fx+plow).addScaledVector(side,fy-snow*vy*105).multiplyScalar(dt)
      contacts.push({impulse,point})
      if (w.front) align += fy*.047
      lateral += fy
      w.spray = clamp((Math.abs(w.slipRatio)*Math.abs(w.omega)*radius+Math.abs(vy)+snow*Math.abs(vx))*.16,0,1)
    }
    for (const {impulse,point} of contacts) b.applyImpulseAtPoint(impulse,point,true)
    this.bank = bank
    this.align = damp(this.align,clamp(-align/310,-1,1),11,dt)
    this.turnLoad = damp(this.turnLoad,lateral/mass,9,dt)
    // Pneumatic trail and chassis yaw damping fall off progressively in a slide.
    const yaw = b.angvel().y
    const beta = Math.atan2(velocity.dot(right),Math.max(4,Math.abs(speed)))
    const stability = (1-input.hand)*(1-smoothstep(Math.abs(beta),.09,.44))
    if (contacts.length>=2) b.applyTorqueImpulse(new V(0,-yaw*(440+1500*stability)*dt,0),true)
    b.applyImpulse(velocity.multiplyScalar(-dt*(.48*this.speed+3)),true)
    this.world.step()
    if (pos.y<near.p.y-4 || pos.distanceToSquared(near.p)>17*17) this.reset()
  }
}
