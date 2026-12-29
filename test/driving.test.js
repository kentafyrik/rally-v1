import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { Track } from '../src/world/Track.js'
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
  drive(car,5,{gas:1})
  assert.equal(car.gear,2)
  assert.ok(car.rear.every(w=>w.slipRatio>.2))
})

test('deep powder slows the car but steering under power gets it out',()=>{
  car.reset(0)
  car.body.setTranslation(new T.Vector3(6.5,1.15,0),true)
  drive(car,.5)
  drive(car,1,{gas:1,steer:-.55})
  assert.ok(car.bank>.6 && car.speed<1.5)
  assert.ok(car.rear.every(w=>w.spray>.8))
  drive(car,4,{gas:1,steer:-.55})
  assert.ok(car.bank<.1 && car.speed>2)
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
