import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { bankStart, bankCrest, powderDepth } from '../world/Track.js'

const V = T.Vector3
const { clamp, damp, smoothstep } = T.MathUtils
const mass = 1450
const radius = .337
const ratios = [3.54,2.24,1.63,1.27,1.02,.84]
const finalDrive = 3.96
const zero = new V()
const engineTorque = rpm => 465-145*((rpm-4650)/4050)**2
export const fixedStep = 1/120

// Solve tyre torque and wheel speed together. A free explicit update would
// alternate between wheelspin and lock at walking speed on a stiff tyre.
function longitudinal(wheel, speed, limit, torque, brake, driveSign, dt) {
  const invInertiaDt = dt/wheel.inertia
  const denom = Math.max(3,Math.abs(speed))
  const free = wheel.omega + torque*invInertiaDt
  const resistance = brake*invInertiaDt
  let lo = -limit, hi = limit, fx = 0
  for (let i=0; i<13; i++) {
    fx = (lo+hi)*.5
    const omega = free - fx*radius*invInertiaDt
    wheel.omega = Math.sign(omega)*Math.max(0, Math.abs(omega)-resistance)
    wheel.slipRatio = (radius*wheel.omega-speed)/denom
    // Only powered slip shears the snow. Solve on the current slip so the
    // falling branch also unloads the axle as the wheels spin up.
    const spin = smoothstep(driveSign*wheel.slipRatio,.18,.8)
    const force = limit*Math.tanh(11*wheel.slipRatio)*(1-.53*spin)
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
    this.setup = { spring:57000, compression:4800, rebound:6200, rest:.385, antiRoll:18500, maxRoll:.07, ...suspension }
    // Local +X right, +Y up, -Z forward. Origin above COM, inertia in kg m².
    const chassis = RAPIER.RigidBodyDesc.dynamic().setCanSleep(false)
      .setAdditionalMassProperties(mass, new V(0,-.115,0), new V(2180,2470,545), new T.Quaternion())
      .setAngularDamping(.18).setCcdEnabled(true)
    this.body = world.createRigidBody(chassis)
    for (const [w,h,l,y,z] of [[.87,.29,2.08,.045,0],[.75,.24,1.05,.55,.14]]) {
      world.createCollider(RAPIER.ColliderDesc.cuboid(w,h,l)
        .setTranslation(0,y,z).setMass(0).setFriction(.32).setRestitution(.08),this.body)
    }
    this.chassis = this.body.collider(0)
    this.wheels = []
    for (const front of [true,false]) for (const sign of [-1,1]) {
      this.wheels.push({front, mount:new V(sign*.755,.115,front?-1.26:1.39),
        point:new V(), length:.32, spin:0, omega:0, slipAngle:0, slipRatio:0, snowDepth:0, spray:0})
    }
    this.rear = this.wheels.filter(w=>!w.front)
    this.reset(0)
  }

  reset(index = this.index) {
    const s = this.track.at(index)
    this.index = s.i
    this.body.setTranslation(s.p.clone().add(new V(0,.56,0)),true)
    this.body.setRotation(s.rotation,true)
    this.body.setLinvel(zero,true)
    this.body.setAngvel(zero,true)
    Object.assign(this,{gear:1,rpm:950,shift:0,steer:0,steerRate:0,speed:0,forwardSpeed:0,align:0,
      throttle:0,hand:0,turnLoad:0,slip:0,slipRate:0,accel:0,reverseTime:0,bank:0,brake:0})
    for (const w of this.wheels) Object.assign(w,{omega:0,spin:0,length:.32,snowDepth:0,spray:0,slipRatio:0,slipAngle:0,traction:1})
  }

  steerRack(input,speed,lateralSpeed,beta,dt) {
    if(input.direct) {
      this.steer=.575*input.steer
      this.steerRate=0
      return
    }
    // At the front axle the yaw velocity can oppose sideslip. Caster turns
    // the free rack towards the local rolling direction, not the car's yaw.
    // The wheel mustn't suddenly gain parking lock when the same road
    // speed is mostly lateral. Leave full lock available in reverse.
    const roadSpeed=speed>0 ? Math.hypot(speed,lateralSpeed) : speed
    const moving=smoothstep(roadSpeed,3,11)
    const drift=moving*smoothstep(Math.abs(beta),.035,.24)
    const frontAngle=Math.atan2(lateralSpeed-1.26*this.body.angvel().y,Math.max(4,speed))
    const caster=clamp(frontAngle,-.43,.43)*drift
    const lock=.055+.52/(1+(roadSpeed/9)**2)
    const command=input.steer
    const catching=smoothstep(command*caster,0,.09)
    const target=clamp(command*lock+caster*(.36+.44*catching-.23*Math.abs(command))
      +this.align*.017*moving,-.575,.575)

    // Integrate the column as a sprung mass at the fixed physics step.
    // The rim builds speed as it unwinds and settles softly past centre.
    const effort=Math.abs(command)
    const frequency=11+(1-2*effort)*moving+6*drift+4*catching
    const damping=.69+.17*effort+.17*drift*(1-effort)
    const torque=frequency*frequency*(target-this.steer)-2*damping*frequency*this.steerRate
    this.steerRate=clamp(this.steerRate+dt*torque,-2.6,2.6)
    this.steer=clamp(this.steer+dt*this.steerRate,-.575,.575)
    if(Math.abs(this.steer)===.575)this.steerRate=0
  }

  transmission(input, speed, dt) {
    if (input.brake>.25 && input.gas<.05 && Math.abs(speed)<.4) {
      this.reverseTime += dt
      if (this.reverseTime>.45) this.gear = -1
    } else this.reverseTime = 0
    if (this.gear<0 && input.gas>.1 && speed>-.45) this.gear = 1
    const reverse = this.gear<0
    let gas = reverse ? input.brake : input.gas
    // Limit launch spin on keyboard and touch, leaving hardware pedals raw.
    // The slider always sets an upper bound, even as the car starts sliding.
    if((input.digitalGas || input.touchGas) && !reverse && gas && this.gear<=3) {
      const slip=.5*(this.rear[0].slipRatio+this.rear[1].slipRatio)
      const load=smoothstep(Math.abs(this.turnLoad),2,6)*smoothstep(speed,5,13)
      // A brief steering tap should settle on its own. Carry a committed
      // slide on power, but let opposite lock take some drive off the rear.
      const corner=load*smoothstep(Math.abs(input.steer),.08,.45)
      const drift=smoothstep(Math.abs(this.slip),.16,.40)
      const catchInput=smoothstep(input.steer*this.slip,.05,.26)
      const allowSpin=Math.max(Math.max(corner,drift)*(1-.7*catchInput),
        smoothstep(this.bank,.05,.55),this.hand)
      const torque=engineTorque(this.rpm)
      const pedal=1870/(torque*ratios[this.gear-1]*finalDrive*.9)
      const launch=clamp(pedal+.72*(.16-slip),.07,1)
      // A soft knee keeps the middle of the slider useful even when
      // there's only enough bite for a fraction of the engine torque.
      const metered=Math.min(gas,launch*(1-(1-gas)**5))
      gas=metered+(gas-metered)*allowSpin
    }
    this.brake = reverse ? input.gas : input.brake
    const wheelSpeed = (Math.abs(this.rear[0].omega)+Math.abs(this.rear[1].omega))*.5
    const roadRPM = Math.abs(speed)*30/(Math.PI*radius)*finalDrive
    this.shift = Math.max(0,this.shift-dt)
    if (!reverse && !this.shift) {
      const last = this.gear
      // Easing off lets the automatic short-shift once second can pull.
      const shortShift = last===1 && gas<.7 && !this.brake && roadRPM*ratios[1]>2600
      if (shortShift || (roadRPM*ratios[last-1]>6900 && last<6)) this.gear++
      // Hold a second-gear launch under power, but recover first in powder.
      const holdSecond = last===2 && gas>.05 && this.bank<.1
      if (!holdSecond && last>1 && roadRPM*ratios[last-1]<(last===2?2350:3450)) this.gear--
      if (last!==this.gear) this.shift=.16
    }
    const ratio = reverse ? 3.6 : ratios[this.gear-1]
    const shaftRPM = wheelSpeed*30/Math.PI*finalDrive*ratio
    const rpm = Math.max(930+gas*1350, shaftRPM)
    this.throttle = damp(this.throttle, gas, gas>this.throttle ? 7 : 22,dt)
    if (!gas && this.throttle<.01) this.throttle=0
    // Unload the driven wheels while the clutch slips during a shift.
    const reflected = this.shift>0 ? 0 : .055*(ratio*finalDrive)**2*this.throttle
    for (const w of this.wheels) w.inertia = 1.78 + (w.front ? 0 : reflected)
    this.rpm = damp(this.rpm,Math.min(7800,rpm),14,dt)
    const curve = engineTorque(this.rpm)
    const limiter = (reverse ? 1-smoothstep(-speed,10,13) : 1-smoothstep(speed,52,56))
      * (1-smoothstep(shaftRPM,7200,7800))
    // The first row of trunks is beyond the crest, with at least one axle
    // in powder even when the nose is pressed against a tree.
    const crawler = reverse ? 1+.45*smoothstep(this.bank,0,.45)*(1-smoothstep(Math.abs(speed),1,4)) : 1
    return (reverse?-1:1)*crawler*this.throttle*curve*ratio*finalDrive*.9*limiter*(this.shift>0 ? .22:1)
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
    const lateralSpeed = velocity.dot(right)
    const beta = Math.atan2(lateralSpeed,Math.max(4,Math.abs(speed)))
    this.steerRack(input,speed,lateralSpeed,beta,dt)

    this.hand = damp(this.hand,input.hand,input.hand>this.hand ? 5 : 8,dt)
    // Viscous limited-slip coupling transfers torque from the faster rear
    // wheel to its partner without changing net torque at the axle.
    const transfer = clamp((this.rear[1].omega-this.rear[0].omega)*65,-500,500)
    this.slipRate = (beta-this.slip)*9
    this.slip = damp(this.slip,beta,9,dt)
    const counter = smoothstep(this.steer*Math.sign(beta),0,.1)*smoothstep(Math.abs(beta),.04,.24)
    const autoHold = Math.abs(speed)<.35 && this.throttle<.015 && !input.gas && !input.brake
    let align = 0, lateral = 0, bank = 0
    const contacts = []
    for (const w of this.wheels) {
      const origin = w.mount.clone().applyQuaternion(q).add(pos)
      const hit = this.world.castRayAndGetNormal(new RAPIER.Ray(origin,down),
        setup.rest+radius,true,RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC,0xffff0001)
      w.contact = null
      w.length = hit ? hit.timeOfImpact-radius : setup.rest
      w.snowDepth = w.spray = 0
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
      const snow = smoothstep(edge,bankStart,bankCrest)
      w.snowDepth = powderDepth(edge,snow)
      bank += snow*.25
      const hand = w.front ? 0 : this.hand
      const drive = w.front ? 0 : (torque*.5-Math.sign(w.mount.x)*transfer)*(1-hand)
      const engineBrake = w.front ? 0 : (1-this.throttle)*Math.min(110,Math.abs(vx)*7)
      const braking = this.brake*(w.front?1840:1190) + 1180*hand + (autoHold?390:0)
        + engineBrake + 12

      const powered = !w.front && this.throttle>.05
      const patch = Math.sin(point.z*.16+point.x*1.5)*.02
      const limit = load*(powered ? .76+patch : .81)*(1-.18*snow)
      const driveSign = powered ? Math.sign(this.gear) : 0
      const fx = longitudinal(w,vx,limit,drive,braking,driveSign,dt)
      w.spin = (w.spin + dt*w.omega)%(Math.PI*2)
      w.slipAngle = Math.atan2(vy,Math.max(3,Math.abs(vx)))

      // Combined slip: retain lateral authority even on a locked wheel.
      const usage = Math.tanh(11*w.slipRatio)
      const power = w.front ? 0 : this.throttle*smoothstep(Math.abs(w.slipRatio),.06,.42)
      const available = Math.sqrt(1-.48*usage*usage) * (1-.35*power)*(1-.34*hand)
      // Regain bite progressively after lifting. Countersteer can't pack
      // the surface while the rear tyres are still spinning under power.
      const targetGrip = Math.min(1,available+(w.front ? 0 : counter*.12*(1-power)))
      w.traction = w.front ? targetGrip : damp(w.traction,targetGrip,
        targetGrip<w.traction ? 24:8+counter*8,dt)
      const grip = load*(w.front ? .9:.96)*(1-.48*snow)*w.traction
      const slide = smoothstep(Math.abs(w.slipAngle),.16,.78)
      const fy = -grip*Math.tanh((w.front?9.4:11.6)*w.slipAngle)*(1-.12*slide)

      const impulse = normal.multiplyScalar(load)
        .addScaledVector(direction,fx).addScaledVector(side,fy).multiplyScalar(dt)
      w.contact = {impulse,point,load}
      contacts.push(w.contact)
      if (w.front) align += fy*.047
      lateral += fy
      const churn = Math.abs(w.omega*radius-vx)
      w.spray = clamp((churn*.16+Math.abs(vy)*.13+snow*(churn+Math.hypot(vx,vy))*.48),0,1)
    }
    // A compressed spring pushes its side up. Keep the pair's net force
    // unchanged, with no traction or downward pull on an airborne wheel.
    for (const i of [0,2]) {
      const left=this.wheels[i], rightWheel=this.wheels[i+1]
      if (!left.contact || !rightWheel.contact) continue
      const transfer=clamp((rightWheel.length-left.length)*setup.antiRoll,
        -left.contact.load,rightWheel.contact.load)
      left.contact.impulse.addScaledVector(down,-transfer*dt)
      rightWheel.contact.impulse.addScaledVector(down,transfer*dt)
    }
    for (const {impulse,point} of contacts) b.applyImpulseAtPoint(impulse,point,true)
    this.bank = bank
    this.align = damp(this.align,clamp(-align/310,-1,1),11,dt)
    this.turnLoad = damp(this.turnLoad,lateral/mass,9,dt)
    const angular = b.angvel()
    // Progressive roll stop around the local longitudinal axis.
    const excess=Math.abs(right.y)-Math.sin(setup.maxRoll)
    if (excess>0 && contacts.length>=2) {
      const stop=Math.sign(right.y)*excess*115000-6200*forward.dot(angular)
      b.applyTorqueImpulse(forward.clone().multiplyScalar(stop*dt),true)
    }
    if (bank>0) {
      // Powder drag acts through the COM, vanishes at rest and cannot pitch
      // the chassis over the leading wheels. Dampen roll on one-sided entry.
      const drag = 170 + 105*this.speed + 800*smoothstep(this.speed,4,12)
      b.applyImpulse(new V(velocity.x,0,velocity.z).multiplyScalar(-bank*drag*dt),true)
      const roll = 12000*right.y - 4200*forward.dot(angular)
      b.applyTorqueImpulse(forward.multiplyScalar(roll*bank*dt),true)
    }
    // Let the tail carry momentum on throttle. As the driver lifts or the
    // car approaches broadside, restore alignment before it spins through.
    const yaw = angular.y
    const slide = smoothstep(Math.abs(beta),.08,.55)
    const carry = smoothstep(Math.max(this.throttle,.65*this.hand),.1,.95)
      *smoothstep(Math.abs(beta),.08,.27)*(1-smoothstep(Math.abs(beta),.95,1.32))
    const travel = smoothstep(this.speed,2,9)*smoothstep(speed,-3,2)
    const trail = (3200+12500*slide+4500*counter)*(1-.87*carry)*beta*travel
    const unwinding = smoothstep(-yaw*beta,0,.3)
    const damping = 1350+3400*slide*(1-.55*carry)+1200*counter+2000*unwinding
    if (contacts.length>=2) b.applyTorqueImpulse(new V(0,-(yaw*damping+trail)*dt,0),true)
    b.applyImpulse(velocity.multiplyScalar(-dt*(.48*this.speed+3)),true)
    this.world.step()
    if (pos.y<near.p.y-4 || pos.distanceToSquared(near.p)>17*17) this.reset()
  }
}
