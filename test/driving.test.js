import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { CockpitCamera } from '../src/vehicle/CockpitCamera.js'
import { Forest } from '../src/world/Forest.js'
import { Track, bankStart, bankCrest, bankEdge } from '../src/world/Track.js'
import { VehiclePhysics, fixedStep } from '../src/vehicle/VehiclePhysics.js'

await RAPIER.init()
const gravity = new T.Vector3(0,-9.81,0)
const world = new RAPIER.World(gravity)
const track = new Track(new T.Scene(),world)
const car = new VehiclePhysics(world,track)
world.step()

function drive(vehicle,seconds,commands={}) {
  const input = {gas:0,brake:0,hand:0,steer:0,...commands}
  for (let i=0; i<Math.round(seconds/fixedStep); i++) vehicle.step(input)
}

test('the circuit closes smoothly and the inside of each bend clears the road mesh',()=>{
  for (const s of track.samples) {
    const next = track.at(s.i+1)
    assert.ok(Math.abs(s.p.distanceTo(next.p)-track.step)<.02)
    assert.ok(s.forward.angleTo(next.forward)<track.step/19)
  }
})

test('launch slip and spray come from the rear axle and respond to throttle',()=>{
  car.reset(0)
  drive(car,1,{gas:.3})
  assert.ok(car.rear.every(w=>Math.abs(w.slipRatio)<.15))
  car.reset(0)
  drive(car,1,{gas:1})
  assert.ok(car.rpm>5500 && car.speed<5)
  assert.ok(car.rear.every(w=>w.slipRatio>1 && w.spray>.8))
  assert.ok(car.wheels.filter(w=>w.front).every(w=>Math.abs(w.slipRatio)<.05 && w.spray<.15))
  drive(car,8,{gas:1})
  assert.equal(car.gear,2)
  assert.ok(car.rear.every(w=>w.slipRatio>.2))
})

test('limiter wheelspin loses 50–60% of acceleration in first and second',()=>{
  function pull(gear,gas) {
    car.reset(0)
    drive(car,.5)
    car.gear=gear
    drive(car,1,{gas})
    assert.equal(car.gear,gear)
    if (gas===1) {
      assert.ok(car.rpm>7200)
      assert.ok(car.rear.every(w=>w.slipRatio>1))
    } else assert.ok(car.rear.every(w=>Math.abs(w.slipRatio)<.2))
    const start=car.forwardSpeed
    drive(car,1,{gas})
    return car.forwardSpeed-start
  }
  for (const [gear,gas] of [[1,.41],[2,.64]]) {
    const fraction=pull(gear,1)/pull(gear,gas)
    assert.ok(fraction>=.4 && fraction<=.5, 'acceleration fraction '+fraction)
  }
})

test('easing off at the limiter shifts up early and restores grip',()=>{
  function accelerate(gas) {
    car.reset(0)
    drive(car,6,{gas:1})
    const start=car.forwardSpeed
    drive(car,1,{gas})
    return car.forwardSpeed-start
  }
  const spinning=accelerate(1)
  assert.equal(car.gear,1)
  assert.ok(accelerate(.55)>spinning*1.3)
  assert.equal(car.gear,2)
  assert.ok(car.rear.every(w=>w.slipRatio<.2))
})

test('a held accelerator key launches cleanly and still breaks rear grip in a turn',()=>{
  const pedal={digitalGas:true,gas:1}
  car.reset(0)
  drive(car,.5)
  drive(car,6,pedal)
  assert.ok(car.speed*3.6>65 && car.speed*3.6<78)
  assert.equal(car.gear,2)
  assert.ok(car.rear.every(w=>Math.abs(w.slipRatio)<.25))
  drive(car,.65,{...pedal,steer:1})
  assert.ok(car.rear.every(w=>w.slipRatio>.25))
  assert.ok(car.slip<-.045)
})

test('mobile launches match the keyboard at full travel and still meter part throttle',()=>{
  function launch(start,end=start,source='touchGas'){
    car.reset(0)
    drive(car,.5)
    drive(car,2.3,{[source]:true,gas:start})
    drive(car,3.7,{[source]:true,gas:end})
    return -car.body.translation().z
  }
  const full=launch(1)
  assert.ok(car.rear.every(w=>Math.abs(w.slipRatio)<.25))
  assert.equal(car.gear,2)
  assert.ok(full>55 && full<64)
  assert.ok(Math.abs(full-launch(1,1,'digitalGas'))<.1)
  const ramp=launch(.33,.8)
  assert.ok(ramp>50 && ramp<full)
  assert.ok(launch(.23)<ramp-10)
})

test('driver gaze leads the growing slide and settles earlier as grip returns',()=>{
  function look(slipRate,forwardSpeed=20){
    const camera=new CockpitCamera()
    const car={speed:25,forwardSpeed,slip:.2,slipRate,turnLoad:0,accel:0,body:{linvel:()=>({y:0})}}
    for(let i=0;i<45;i++)camera.follow(car,1/60)
    return {angle:-camera.rotation.y,fov:camera.fov}
  }
  const steady=look(0)
  assert.ok(look(1).angle>steady.angle+.04)
  assert.ok(look(-1).angle<steady.angle-.04)
  assert.ok(Math.abs(look(1,4).fov-steady.fov)<.01)
  assert.equal(Math.abs(look(1,-3).angle),0)
})

function placeOnStraight(x,angle=0,kmh=0) {
  car.reset(40)
  const p=car.body.translation()
  car.body.setTranslation(new T.Vector3(x,p.y,p.z),true)
  car.body.setRotation(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),-angle),true)
  drive(car,.5)
  car.body.setLinvel(new T.Vector3(0,0,-kmh/3.6).applyQuaternion(car.body.rotation()),true)
  for (const w of car.wheels) w.omega=kmh/3.6/.337
}

test('the virtual column builds speed, unwinds through centre and settles, hardware stays direct',()=>{
  for(const sign of [-1,1]) {
    placeOnStraight(0,0,72)
    car.gear=2
    drive(car,.1)
    const rim=()=>sign*car.steer*450/.575
    drive(car,.2,{steer:sign})
    assert.ok(rim()>65 && rim()<85)
    const velocity=car.steerRate
    drive(car,fixedStep)
    assert.ok(sign*car.steerRate>0 && Math.abs(car.steerRate)<Math.abs(velocity))
    drive(car,.1-fixedStep)
    assert.ok(rim()>40 && rim()<58)
    drive(car,.25)
    assert.ok(rim()<0 && rim()>-9)
    drive(car,.6)
    assert.ok(Math.abs(rim())<1)
    drive(car,fixedStep,{steer:sign*.5,direct:true})
    assert.equal(car.steer,sign*.575*.5)
    assert.equal(car.steerRate,0)
    drive(car,.1,{steer:sign})
    car.reset()
    assert.equal(car.steerRate,0)
    assert.equal(car.steer,0)
  }
})

test('caster unwinds a slide while deliberate countersteer catches yaw sooner',()=>{
  function turn(counter) {
    placeOnStraight(0,0,86.4)
    car.gear=3
    drive(car,.65)
    drive(car,100*fixedStep,{steer:1,hand:1})
    assert.ok(car.steer>0 && car.slip<-.1)
    drive(car,.3,{steer:counter})
    assert.ok(!car.bank && car.slip<-.2)
    return {rack:car.steer,yaw:car.body.angvel().y}
  }
  const free=turn(0),corrected=turn(-1)
  assert.ok(free.rack<-.06 && corrected.rack<free.rack-.1)
  assert.ok(free.yaw<-.22 && Math.abs(corrected.yaw)<.12)
})

test('suspension rays pass through the visible crest to road level on both sides',()=>{
  const s=track.at(40)
  const down=new T.Vector3(0,-1,0)
  const surface=new T.Mesh(track.segments[0])
  for (const sign of [-1,1]) {
    for (const edge of [bankStart,bankCrest,bankEdge,9]) {
      const origin=s.p.clone().addScaledVector(s.right,sign*edge)
      origin.y+=2
      const hit=world.castRay(new RAPIER.Ray(origin,down),3,true,RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC)
      assert.ok(Math.abs(hit.timeOfImpact-2)<.001)
      if(edge===bankCrest){
        const snow=new T.Raycaster(origin,down).intersectObject(surface)[0]
        assert.ok(Math.abs(hit.timeOfImpact-snow.distance-.65)<.09)
      }
    }
    placeOnStraight(sign*bankCrest)
    assert.ok(car.wheels.every(w=>w.snowDepth>.3 && w.length>.25 && w.length<.39))
    assert.ok(Math.abs(car.body.translation().y-s.p.y-.545)<.03)
  }
})

test('powder absorbs angled entries without launching the chassis',()=>{
  for (const kmh of [15,40,80]) {
    placeOnStraight(3,Math.PI/6,kmh)
    for (let i=0; i<4/fixedStep && car.bank<.95; i++) {
      drive(car,fixedStep)
      const up=new T.Vector3(0,1,0).applyQuaternion(car.body.rotation())
      assert.ok(up.y>.98 && Math.abs(car.body.linvel().y)<.6)
    }
    assert.ok(car.bank>=.95 && car.speed*3.6<.8*kmh)
    if (kmh===15) {
      drive(car,4,{gas:1,steer:-1})
      assert.ok(car.bank<.1 && car.forwardSpeed>2)
    }
  }
})

test('a stopped car crawls through powder and steers out in first and reverse',()=>{
  for (const gear of [1,-1]) {
    placeOnStraight(8)
    const pedals=gear===1 ? {gas:1} : {brake:1}
    drive(car,6,pedals)
    assert.equal(car.gear,gear)
    const kmh=gear*car.forwardSpeed*3.6
    assert.ok(car.bank>.95 && kmh>=8 && kmh<=18)
    assert.ok(car.rear.every(w=>w.spray>.8 && gear*w.slipRatio>1))
    drive(car,gear===1?3:4.5,{...pedals,steer:-.55})
    assert.ok(car.bank<.1 && gear*car.forwardSpeed>2)
  }
})

test('a trunk rebounds on impact and releases the car in reverse',()=>{
  // Use one generated row so the approach and the escape path are clear.
  new Forest(new T.Scene(),world,{samples:[track.at(40)]},true)
  world.step()
  let trunk
  world.forEachCollider(c=>{
    if (c.collisionGroups()===0x0002ffff && c.translation().x>0 &&
        (!trunk || c.translation().x<trunk.translation().x)) trunk=c
  })
  placeOnStraight(2,Math.PI/2,15)
  car.body.setTranslation({...car.body.translation(),z:trunk.translation().z},true)
  let incoming
  for (let i=0; i<2/fixedStep; i++) {
    incoming=car.body.linvel().x
    drive(car,fixedStep,{gas:1})
    if (car.body.linvel().x<0) break
  }
  const rebound=-car.body.linvel().x/incoming
  assert.ok(rebound>=.35 && rebound<=.45)
  drive(car,4,{gas:1})
  assert.ok(car.bank>.4 && Math.abs(car.forwardSpeed)<.4)
  drive(car,3,{brake:1,steer:.4})
  assert.ok(car.gear===-1 && car.forwardSpeed < -2 && car.bank<.1)
})

test('power oversteer and a handbrake tap are recoverable with countersteering',()=>{
  // Isolate tyre response from the bank and the camber of the circuit.
  const pad = new RAPIER.World(gravity)
  pad.createCollider(RAPIER.ColliderDesc.cuboid(100,.1,100).setTranslation(0,-.1,0))
  const origin = {i:0,p:new T.Vector3(),rotation:new T.Quaternion(),right:new T.Vector3(1,0,0)}
  const v = new VehiclePhysics(pad,{at:()=>origin,nearest:p=>({...origin,p})})
  pad.step()
  function slip() {
    const right = origin.right.clone().applyQuaternion(v.body.rotation())
    return Math.abs(Math.atan2(right.dot(v.body.linvel()),v.forwardSpeed))
  }
  function turn(gas,hand) {
    v.reset()
    drive(v,.5)
    v.body.setLinvel(new T.Vector3(0,0,-20),true)
    v.gear=2
    for (const w of v.wheels) w.omega=20/.337
    drive(v,.4,{steer:.45})
    drive(v,.6,{steer:.45,gas,hand})
    const entry=slip()
    drive(v,.5,{steer:.45,gas})
    const mid=slip()
    drive(v,.5,{steer:-.35})
    drive(v,.8)
    assert.ok(slip()<.05)
    return {entry,mid}
  }
  const coast=turn(0,0), power=turn(1,0), hand=turn(0,1)
  assert.ok(power.mid>coast.mid+.1 && power.mid<.55)
  assert.ok(hand.entry>coast.entry && hand.entry<.25)
  pad.free()
})

test('the anti-roll bars reduce peak body lean during a 72 km/h turn',()=>{
  function peakRoll(setup) {
    const pad=new RAPIER.World(gravity)
    pad.createCollider(RAPIER.ColliderDesc.cuboid(100,.1,100).setTranslation(0,-.1,0))
    const origin={i:0,p:new T.Vector3(),rotation:new T.Quaternion(),right:new T.Vector3(1,0,0)}
    const v=new VehiclePhysics(pad,{at:()=>origin,nearest:p=>({...origin,p})},setup)
    pad.step()
    drive(v,.5)
    v.body.setLinvel(new T.Vector3(0,0,-20),true)
    v.gear=2
    for(const w of v.wheels)w.omega=20/.337
    let peak=0
    for(let i=0;i<2/fixedStep;i++) {
      drive(v,fixedStep,{steer:.85})
      const right=origin.right.clone().applyQuaternion(v.body.rotation())
      peak=Math.max(peak,Math.abs(Math.asin(right.y)))
    }
    pad.free()
    return peak
  }
  const lean=peakRoll()
  assert.ok(lean<.04 && lean<.8*peakRoll({antiRoll:0}))
})

test('road UVs and shading stay continuous through the lap seam',()=>{
  const {position,uv,normal}=track.segments[0].attributes
  const stride=uv.count/(track.count+1)
  const last=track.count*stride
  const point=i=>new T.Vector3().fromBufferAttribute(position,i)
  const center=(stride-1)/2
  assert.ok(Math.abs(uv.getX(center)-.5)<1e-6)
  assert.equal(uv.getX(center-3),0)
  assert.equal(uv.getX(center+3),1)
  for(let j=0;j<stride;j++) {
    assert.ok(point(j).equals(point(last+j)))
    assert.equal(uv.getX(j),uv.getX(last+j))
    const n=i=>new T.Vector3().fromBufferAttribute(normal,i)
    assert.ok(n(j).equals(n(last+j)))
  }
  for(let i=stride;i<=last;i+=stride) {
    const dv=uv.getY(i)-uv.getY(i-stride)
    assert.ok(Math.abs(dv-track.step)<.02)
  }
})

test('touch throttle release decays quickly without an abrupt cut',()=>{
  car.reset(0)
  drive(car,1,{gas:1})
  drive(car,.05)
  assert.ok(car.throttle>.2 && car.throttle<.5)
  drive(car,.2)
  assert.equal(car.throttle,0)
})

test('first forest row contains only full-size firs, saplings stay behind it',()=>{
  const patch=new RAPIER.World(gravity)
  const forest=new Forest(new T.Scene(),patch,{samples:track.samples.slice(0,100)},true)
  const trees=forest.rows.flat()
  const front=trees.filter(t=>t.depth===0)
  const saplings=trees.filter(t=>t.id>=7)
  assert.ok(front.length && saplings.length)
  assert.ok(front.every(t=>t.id<=2 && t.matrix.elements[5]>=.96))
  assert.ok(saplings.every(t=>t.depth>=1 && t.depth<=2 && t.matrix.elements[5]<=.95))
  patch.free()
})
