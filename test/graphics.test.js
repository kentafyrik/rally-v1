import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { graphicsProfile } from '../src/assets.js'
import { Headlights } from '../src/vehicle/model.js'
import { Roadside } from '../src/world/Roadside.js'

test('mobile assets are selected by user agent',()=>{
  for(const device of ['iPhone','iPad','iPod','Android','android']) {
    assert.equal(graphicsProfile('Mozilla/5.0 ('+device+')'),'mobile')
  }
  assert.equal(graphicsProfile('Mozilla/5.0 (X11; Linux x86_64)'),'desktop')
})

test('reflectors receive world-space headlight directions and turn off with headlights',()=>{
  const car=new T.Group()
  car.position.set(42,3,0)
  car.rotation.y=Math.PI/2
  const lights=new Headlights(car)
  lights.update(1)
  assert.ok(lights.beams.origin.value[0].x>39)
  assert.ok(lights.beams.aim.value.every(v=>v.x<-.99))
  const low=lights.beams.reach.value
  lights.update(2)
  assert.ok(lights.beams.reach.value>low)
  lights.update(0)
  assert.equal(lights.beams.strength.value,0)
})

test('the same five spots follow the closest lamps as the car moves',()=>{
  const samples=Array.from({length:300},(_,i)=>({
    p:new T.Vector3(0,0,-i*1.6),right:new T.Vector3(1,0,0),i,bend:0
  }))
  const signs=new T.Group()
  for(const name of ['Marker','Chevron']) {
    const mesh=new T.Mesh(new T.PlaneGeometry(),new T.MeshStandardMaterial())
    mesh.name=name
    signs.add(mesh)
  }
  const scene=new T.Scene()
  const road=new Roadside(scene,{samples},{signs,lantern:new T.Group()},{})
  const pool=scene.children.filter(o=>o.isSpotLight)
  assert.equal(pool.length,5)
  for(const z of [-380,-12,-190]) {
    const eye=new T.Vector3(0,1,z)
    const nearest=road.lamps.map(l=>l.head.distanceTo(eye)).sort((a,b)=>a-b).slice(0,5)
    road.update(eye)
    assert.deepEqual(pool.map(l=>l.position.distanceTo(eye)),nearest)
  }
})
