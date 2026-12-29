import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { Forest } from '../src/world/Forest.js'
import { Track, bankStart, bankCrest, bankEdge } from '../src/world/Track.js'
import { VehiclePhysics, fixedStep } from '../src/vehicle/VehiclePhysics.js'

await RAPIER.init()
const gravity = new T.Vector3(0,-9.81,0)
const world = new RAPIER.World(gravity)
const track = new Track(new T.Scene(),world,true)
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

function placeOnStraight(x,angle=0,kmh=0) {
  car.reset(40)
  const p=car.body.translation()
  car.body.setTranslation(new T.Vector3(x,p.y,p.z),true)
  car.body.setRotation(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),-angle),true)
  drive(car,.5)
  car.body.setLinvel(new T.Vector3(0,0,-kmh/3.6).applyQuaternion(car.body.rotation()),true)
  for (const w of car.wheels) w.omega=kmh/3.6/.337
}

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
