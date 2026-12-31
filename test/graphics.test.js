import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { Quality, rendering } from '../src/Rendering.js'
import RAPIER from '@dimforge/rapier3d-compat'
import { VehiclePhysics,fixedStep } from '../src/vehicle/VehiclePhysics.js'
import { CockpitCamera } from '../src/vehicle/CockpitCamera.js'
import { graphicsProfile } from '../src/assets.js'
import { mirrorLift } from '../src/vehicle/Mirrors.js'
import { hubs } from '../src/vehicle/Dials.js'
import { Headlights } from '../src/vehicle/model.js'
import { Roadside } from '../src/world/Roadside.js'

test('mobile assets are selected by user agent',()=>{
  for(const device of ['iPhone','iPad','iPod','Android','android']) {
    assert.equal(graphicsProfile('Mozilla/5.0 ('+device+')'),'mobile')
  }
  assert.equal(graphicsProfile('Mozilla/5.0 (X11; Linux x86_64)'),'desktop')
})

test('mobile scene buffers keep the canvas resolution at low FPS and after rotation',t=>{
  globalThis.window=Object.assign(new EventTarget(),{
    innerWidth:844,innerHeight:390,devicePixelRatio:3,location:{search:''}
  })
  t.after(()=>{delete globalThis.window})
  let composer
  t.mock.method(EffectComposer.prototype,'render',function(){composer=this})
  const renderer={
    getContext:()=>({getInternalformatParameter:()=>new Int32Array([8,4,2])}),
    extensions:{has:()=>true},
    domElement:{clientWidth:844,clientHeight:390},
    render:t.mock.fn(),
    ratio:1,
    getPixelRatio(){return this.ratio},
    setPixelRatio(value){this.ratio=value},
    setSize(w,h){this.size=[w*this.ratio,h*this.ratio]}
  }
  const {road}=fixture()
  const lights=new Headlights(new T.Group())
  const render=rendering(renderer,new T.Scene(),new CockpitCamera(),true,'auto',
    {...lights.beams,...road.lighting})
  function check(width,height) {
    render(1/30)
    assert.deepEqual(renderer.size,[width,height])
    const output=composer.passes.at(-1)
    assert.equal(output.needsSwap,false)
    assert.deepEqual(output.uniforms.pixelSize.value.toArray(),[1/width,1/height])
    assert.equal(output.quad.material.uniforms.sceneColor,undefined)
    assert.deepEqual([output.mist.width,output.mist.height],[Math.ceil(width/4),Math.ceil(height/4)])
    assert.equal(output.quad.material.uniforms.lampColor,road.lighting.lampColor)
    assert.equal(output.quad.material.uniforms.strength,lights.beams.strength)
    assert.equal(composer.readBuffer.resolveDepthBuffer,render.quality.level>=2)
    assert.equal(composer.readBuffer.depthTexture instanceof T.DepthTexture,render.quality.level>=2)
    for(const target of [composer.readBuffer,composer.writeBuffer]) {
      assert.deepEqual([target.width,target.height],renderer.size)
      assert.equal(target.texture.type,T.HalfFloatType)
    }
  }
  check(1688,780)
  assert.equal(composer.readBuffer.samples,4)
  assert.equal(composer.passes[1].enabled,true)
  const {threshold,strength,radius}=composer.passes[1]
  assert.deepEqual([threshold,strength,radius],[.92,.39,.54])
  for(const blur of composer.passes[1].separableBlurMaterials) {
    const weights=blur.uniforms.gaussianCoefficients.value
    assert.ok(weights.at(-1)<.08*weights[0])
    assert.ok(weights.every((w,i)=>w>0 && (!i || w<weights[i-1])))
  }
  for(let i=0;i<150;i++)render(1/30)
  check(1688,780)
  assert.equal(composer.passes[1].enabled,false)
  for(let i=0;i<120;i++)render(1/30)
  assert.equal(composer.readBuffer.samples,0)
  assert.ok(renderer.render.mock.callCount()>0)
  render.configure('ultra',false)
  check(2532,1170)
  assert.equal(composer.readBuffer.samples,4)
  for(let i=0;i<180;i++)render(1/15)
  check(2532,1170)
  render.configure('auto',false)
  Object.assign(window,{innerWidth:390,innerHeight:844})
  Object.assign(renderer.domElement,{clientWidth:390,clientHeight:844})
  window.dispatchEvent(new Event('resize'))
  check(780,1688)
})

test('landscape uses the canvas layout even if the window still reports portrait width',t=>{
  let layoutChanged
  const canvas={clientWidth:844,clientHeight:336}
  globalThis.window=Object.assign(new EventTarget(),{
    innerWidth:390,innerHeight:336,devicePixelRatio:3,location:{search:''},
    ResizeObserver:class {
      constructor(callback){layoutChanged=callback}
      observe(target){assert.equal(target,canvas)}
    }
  })
  t.after(()=>{delete globalThis.window})
  const camera=new CockpitCamera()
  const renderer={
    domElement:canvas,extensions:{has:()=>true},
    getContext:()=>({getInternalformatParameter:()=>[4]}),
    ratio:1,getPixelRatio(){return this.ratio},
    setPixelRatio(value){this.ratio=value},
    setSize(w,h){canvas.width=w*this.ratio;canvas.height=h*this.ratio},
    render:t.mock.fn()
  }
  const render=rendering(renderer,new T.Scene(),camera,true,'fps')
  const check=(w,h)=>{
    render(1/60)
    assert.deepEqual([canvas.width,canvas.height],[w*2,h*2])
    assert.equal(camera.aspect,w/h)
  }
  check(844,336)
  canvas.clientWidth=390
  canvas.clientHeight=664
  layoutChanged()
  check(390,664)
  canvas.clientWidth=844
  canvas.clientHeight=336
  // A missed resize callback must also recover at the next FPS sample.
  for(let i=0;i<65;i++)render(1/60)
  check(844,336)
})

test('auto ignores short dips and waits before restoring quality',()=>{
  const auto=new Quality(true,'auto')
  const seconds=(n,fps)=>{for(let i=0;i<n;i++)auto.measure(fps,3)}
  seconds(2,22)
  seconds(1,60)
  assert.equal(auto.level,2)
  seconds(3,46)
  assert.equal(auto.level,1)
  seconds(29,59)
  assert.equal(auto.level,1)
  seconds(1,59)
  assert.equal(auto.level,2)
  seconds(24,60)
  assert.equal(auto.level,4)
  auto.select('fps')
  seconds(60,60)
  assert.equal(auto.level,0)
})

test('FPS uses wall time, resets after pause and supports devices without HDR or MSAA',t=>{
  const meter={}
  globalThis.document={createElement:()=>meter,body:{append:()=>{}}}
  globalThis.window=Object.assign(new EventTarget(),{
    innerWidth:844,innerHeight:336,devicePixelRatio:3,location:{search:'?debug=1'}
  })
  t.after(()=>{delete globalThis.window;delete globalThis.document})
  let buffer
  t.mock.method(EffectComposer.prototype,'render',function(){buffer=this.readBuffer})
  const renderer={
    getContext:()=>({getInternalformatParameter:()=>new Int32Array()}),
    extensions:{has:()=>false},ratio:1,domElement:{clientWidth:844,clientHeight:336},
    getPixelRatio(){return this.ratio},
    setPixelRatio(value){this.ratio=value},
    setSize(w,h){this.domElement.width=w*this.ratio;this.domElement.height=h*this.ratio}
  }
  const render=rendering(renderer,new T.Scene(),new CockpitCamera(),true,'ultra')
  render(0)
  for(let i=0;i<8;i++)render(.125)
  assert.equal(buffer.samples,0)
  assert.equal(buffer.texture.type,T.UnsignedByteType)
  assert.match(meter.textContent,/8 FPS · Ultra · MSAA 0× · mobile/)
  assert.match(meter.textContent,/2532×1008/)
  render.resetTiming()
  render(10)
  for(let i=0;i<60;i++)render(1/60)
  assert.match(meter.textContent,/60 FPS/)
})

test('reflectors receive world-space headlight directions and turn off with headlights',()=>{
  const car=new T.Group()
  car.position.set(42,3,0)
  car.rotation.y=Math.PI/2
  const lights=new Headlights(car)
  lights.update(1)
  assert.equal(lights.haze.count,4)
  assert.equal(lights.haze.material.blending,T.AdditiveBlending)
  assert.equal(lights.haze.material.depthWrite,false)
  const lowGlow=lights.haze.material.uniforms.gain.value
  for(const lamp of lights.lights) {
    assert.equal(lamp.color.getHex(),0xffbc47)
    assert.equal(lamp.decay,2)
    assert.equal(lamp.penumbra,.81)
    assert.equal(lamp.intensity,785)
    assert.equal(lamp.map,lights.low)
  }
  assert.ok(lights.beams.origin.value[0].x>39)
  assert.ok(lights.beams.aim.value.every(v=>v.x<-.99))
  const low=lights.beams.reach.value
  lights.update(2)
  assert.ok(lights.lights.every(light=>light.intensity===1250 && light.map===lights.high))
  const brightness=(map,y)=>map.image.data[4*(map.image.width*y+64)]
  assert.ok(brightness(lights.low,76)<brightness(lights.high,76)*.1)
  assert.ok(brightness(lights.low,64)>brightness(lights.low,40))
  assert.ok(lights.haze.material.uniforms.gain.value>lowGlow)
  assert.ok(lights.beams.reach.value>low)
  lights.update(2,true)
  assert.equal(lights.haze.visible,false)
  assert.ok(lights.beams.strength.value>0)
  lights.update(0)
  assert.equal(lights.beams.strength.value,0)
  assert.equal(lights.haze.visible,false)
  assert.ok(lights.lights.every(light=>light.intensity===0))
})

function fixture(world,count=300) {
  const samples=Array.from({length:count},(_,i)=>({
    p:new T.Vector3(0,0,-i*1.6),right:new T.Vector3(1,0,0),i,bend:0
  }))
  const signs=new T.Group()
  for(const name of ['Marker','Chevron']) {
    const mesh=new T.Mesh(new T.PlaneGeometry(),new T.MeshStandardMaterial())
    mesh.name=name
    signs.add(mesh)
  }
  const scene=new T.Scene()
  const lantern=new T.Group()
  const assets={signs,lantern}
  for(const name of ['City_lantern','Glass_Glass_color_0']) {
    const mesh=new T.Mesh(new T.BoxGeometry())
    if(name.startsWith('Glass_'))mesh.geometry.translate(0,6,1.25)
    mesh.name=name
    lantern.add(mesh)
  }
  for(const prefix of ['Glass_','Flashlight_']) {
    for(const map of ['BaseColor','Normal','Metallic','Roughness','Emissive'])assets[prefix+map]=new T.Texture()
  }
  return {scene,road:new Roadside(scene,{samples},assets,{},world)}
}

test('soft halos and spots share the transformed glass centre on either side of the road',()=>{
  const {road}=fixture()
  road.update(new T.Vector3())
  assert.equal(road.halos.material.uniforms.gain.value,.84)
  const matrix=new T.Matrix4()
  for(let i=0;i<2;i++) {
    road.halos.getMatrixAt(i,matrix)
    const centre=new T.Vector3(0,6,1.25).applyMatrix4(road.lamps[i].matrix)
    assert.ok(new T.Vector3().setFromMatrixPosition(matrix).distanceTo(centre)<1e-5)
    assert.ok(road.pool[i].position.equals(centre))
    const color=new T.Color()
    road.halos.getColorAt(i,color)
    assert.equal(color.getHex(),i===0?0xff9e39:0xc6e3ff)
    assert.equal(road.pool[i].color.getHex(),color.getHex())
    road.batches.find(batch=>batch.lit).mesh.getColorAt(i,color)
    assert.equal(road.pool[i].color.getHex(),color.getHex())
    assert.deepEqual(new T.Vector3().setFromMatrixScale(matrix).toArray(),[19,14,1])
  }
})

test('lamp spacing and alternating colour survive a fractional final interval',()=>{
  for(const count of [304,325,349,3904]){
    const {road}=fixture(null,count)
    const lamps=road.lamps
    for(const [i,light] of lamps.entries()){
      const next=lamps[(i+1)%lamps.length]
      const gap=(light.head.z-next.head.z+count*1.6)%(count*1.6)
      assert.ok(gap>=35 && gap<=45,'gap at lamp '+i+' was '+gap)
      assert.notEqual(light.color.getHex(),next.color.getHex())
    }
  }
})

test('the same five spots follow the closest lamps as the car moves',()=>{
  const {scene,road}=fixture()
  const pool=scene.children.filter(o=>o.isSpotLight)
  assert.equal(pool.length,5)
  for(const lamp of pool) {
    assert.equal(lamp.intensity,760)
    assert.equal(lamp.penumbra,.86)
    assert.equal(lamp.decay,2)
  }
  for(const z of [-380,-12,-190]) {
    const eye=new T.Vector3(0,1,z)
    const nearest=road.lamps.map(l=>l.head.distanceTo(eye)).sort((a,b)=>a-b).slice(0,5)
    road.update(eye)
    assert.deepEqual(pool.map(l=>l.position.distanceTo(eye)),nearest)
    pool.forEach((light,i)=>{
      assert.ok(road.lighting.lampColor.value[i].equals(road.lamps[i].color))
      assert.ok(road.lighting.lampPosition.value[i].equals(road.lamps[i].head))
    })
  }
})

test('lamp trigger ignores slow contact then brakes once, goes dark and falls through the snow',async()=>{
  await RAPIER.init()
  const world=new RAPIER.World(new T.Vector3())
  world.timestep=fixedStep
  const {road}=fixture(world)
  const lamp=road.lamps[0]
  const p=new T.Vector3().setFromMatrixPosition(lamp.matrix)
  const car=new VehiclePhysics(world,{at:()=>({p,i:0,rotation:new T.Quaternion()})})
  road.update(p)
  assert.ok(road.pool[0].position.equals(lamp.head))
  const before=road.halos.count
  assert.ok(before>0)
  assert.equal(road.halos.material.depthTest,true)
  assert.equal(road.halos.material.depthWrite,false)
  assert.equal(road.halos.material.blending,T.AdditiveBlending)
  const [pole,glass]=road.batches.slice(-3).map(b=>b.mesh.material)
  assert.equal(pole.transparent,false)
  assert.equal(pole.opacity,1)
  assert.equal(pole.depthWrite,true)
  assert.equal(pole.side,T.FrontSide)
  assert.equal(glass.transparent,true)
  assert.equal(glass.depthWrite,false)

  car.body.setLinvel({x:0,y:0,z:-1},true)
  world.step()
  road.step(car,fixedStep)
  assert.ok(lamp.sensor.isEnabled())
  car.body.setLinvel({x:0,y:.2,z:-20},true)
  world.step()
  road.step(car,fixedStep)
  road.update(p)
  assert.ok(!lamp.sensor.isEnabled())
  assert.equal(road.halos.count,before-1)
  assert.ok(road.pool.every(l=>l.intensity>0 && !l.position.equals(lamp.head)))
  const v=car.body.linvel()
  assert.ok(Math.abs(v.z+14.4)<.01)
  assert.ok(Math.abs(v.y-.2)<.001)
  for(let i=0;i<60;i++)road.step(car,fixedStep)
  assert.equal(car.body.linvel().z,v.z)
  assert.ok(new T.Vector3(0,6,0).applyMatrix4(lamp.matrix).z<p.z-3)
  for(let i=0;i<150;i++)road.step(car,fixedStep)
  assert.ok(lamp.matrix.elements[13]<p.y-2)
  assert.equal(road.falling.size,0)
  world.free()
})

test('landscape cockpit has bounded FOV and damped eye motion',()=>{
  const camera=new CockpitCamera()
  const vehicle={body:{linvel:()=>({y:2})},accel:10,turnLoad:8,slip:1,forwardSpeed:0}
  camera.follow(vehicle,0)
  const rest=camera.position.clone()
  camera.updateMatrixWorld()
  for(const aspect of [1.4,16/9,844/390,2.5]) {
    camera.resize(aspect)
    assert.ok(camera.fov>=68 && camera.fov<=71)
    // Check both extremes of each large dial in chassis space.
    for(const [x,y,z] of [hubs.speedo,hubs.tacho]) {
      for(const edge of [-.045,.045]) {
        const point=new T.Vector3(-x,y-.54+edge,.065-z).project(camera)
        assert.ok(Math.abs(point.x)<1 && point.y<0 && point.y>-.95)
      }
    }
  }
  camera.follow(vehicle,1/60)
  assert.ok(camera.position.z>rest.z && camera.position.z<rest.z+.002)
  for(let i=0;i<100;i++)camera.follow(vehicle,1/60)
  assert.ok(camera.position.y>rest.y-.016 && camera.position.y<rest.y)
  assert.ok(camera.position.z>rest.z+.047 && camera.position.z<rest.z+.049)
  assert.ok(Math.abs(camera.rotation.y)<.05)
})

test('the instrument cluster and mirror leave an open sight line on wide phones',()=>{
  const camera=new CockpitCamera()
  camera.resize(848/390)
  const point=(x,y,z)=>new T.Vector3(x,y,z).project(camera)
  for(const speed of [0,22,40]) {
    const v={speed,forwardSpeed:speed,slip:0,accel:0,turnLoad:0,body:{linvel:()=>({y:0})}}
    for(let i=0;i<120;i++)camera.follow(v,1/60)
    camera.updateMatrixWorld()
    const left=point(-.12,.60+mirrorLift,-.14)
    const right=point(.12,.654+mirrorLift,-.14)
    assert.ok(left.x>.35 && left.y>.26 && right.x<1 && right.y<.8)
    for(const [x,y,z] of [hubs.speedo,hubs.tacho]) {
      const face=point(-x,y-.54,.065-z)
      const top=point(-x,y-.495,.065-z)
      // Keep the dials under the windscreen and large enough to read.
      assert.ok(top.y<-.20 && face.y>-.55)
      assert.ok(top.y-face.y>.072)
    }
  }
})

test('look follows sideslip at speed and recentres in reverse with bounded roll and FOV',()=>{
  const vehicle={body:{linvel:()=>({y:0})},accel:-10,turnLoad:10,slip:.95,forwardSpeed:36}
  const run=fps=>{
    const camera=new CockpitCamera()
    camera.resize(16/9)
    for(let i=0;i<fps;i++)camera.follow(vehicle,1/fps)
    return camera
  }
  const a=run(30),b=run(120)
  assert.ok(a.position.distanceTo(b.position)<1e-6)
  assert.ok(Math.abs(a.rotation.y-b.rotation.y)<1e-6)
  assert.ok(a.rotation.y<-.5 && a.rotation.y>=-.54)
  assert.ok(a.rotation.z>.08 && a.rotation.z<.11)
  assert.ok(a.fov>71 && a.fov<=72)
  vehicle.slip=-.95
  assert.ok(run(60).rotation.y>.5)
  vehicle.forwardSpeed=-8
  for(let i=0;i<120;i++)a.follow(vehicle,1/60)
  assert.ok(Math.abs(a.rotation.y)<.001)
  assert.ok(Math.abs(a.fov-69)<.01)
})

test('spray rises from real tyre contacts, lingers in world space and decays within a fixed pool',async()=>{
  const { SnowTrail }=await import('../src/world/SnowTrail.js')
  const car=new T.Group()
  const wheel={mount:{x:.75},point:new T.Vector3(1,0,0),spray:0,snowDepth:.5,omega:38,slipAngle:.2}
  const vehicle={wheels:[wheel],forwardSpeed:14}
  const trail=new SnowTrail(true,{},{}), geo=trail.geometry
  const step=()=>trail.update(1/60,car,vehicle)
  for(let i=0;i<60;i++)step()
  assert.equal(geo.instanceCount,0)
  wheel.spray=1
  for(let i=0;i<60;i++)step()
  assert.ok(geo.instanceCount>10)
  assert.ok(geo.attributes.centre.getY(0)>.5)
  const radius=geo.attributes.shape.getX(0)
  wheel.spray=0
  car.position.z=-90
  for(let i=0;i<24;i++)step()
  assert.ok(Math.abs(geo.attributes.centre.getZ(0))<20)
  assert.ok(geo.attributes.shape.getX(0)>radius)
  for(let i=0;i<180;i++)step()
  assert.equal(geo.instanceCount,0)
  wheel.spray=1
  vehicle.wheels=Array(4).fill(wheel)
  for(let i=0;i<300;i++)step()
  assert.ok(geo.instanceCount>60 && geo.instanceCount<=geo.attributes.centre.count)
  assert.ok(geo.attributes.shape.array.every(Number.isFinite))
})

test('front tyres push snow ahead only when ploughing into a deep bank at speed',async()=>{
  const { SnowTrail }=await import('../src/world/SnowTrail.js')
  function fastest(front,snowDepth,forwardSpeed) {
    const trail=new SnowTrail(false,{},{})
    const wheel={front,mount:{x:.75},point:new T.Vector3(),spray:1,snowDepth,omega:45,slipAngle:0}
    const vehicle={wheels:[wheel],forwardSpeed}
    const car=new T.Group()
    for(let i=0;i<60;i++)trail.update(1/60,car,vehicle)
    return Math.max(...trail.streams[0].pool.map(f=>-f.v.z))
  }
  assert.ok(fastest(true,.65,18)>12)
  assert.ok(fastest(true,0,18)<3)
  assert.ok(fastest(false,.65,18)<3)
  assert.ok(fastest(true,.65,0)<=0)
})

test('wipers clean the swept arc, retain edge drops and finish the return stroke after switching off',async t=>{
  const { Windshield }=await import('../src/vehicle/Windshield.js')
  const previous=globalThis.document
  t.after(()=>{globalThis.document=previous})
  globalThis.document={createElement:()=>{
    const canvas={}
    const noop=()=>{}
    const ctx={canvas,createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      createRadialGradient:()=>({addColorStop:noop}),putImageData:noop,translate:noop,scale:noop,
      beginPath:noop,arc:noop,ellipse:noop,fill:noop,stroke:noop,save:noop,restore:noop,
      fillRect:noop,clearRect:noop,drawImage:noop,setTransform:noop}
    canvas.getContext=()=>ctx
    return canvas
  }}
  const glass=new Windshield(new T.Group(),1,{})
  const vehicle={speed:0,bank:0,slip:0}
  const drop=(x,y)=>({x,y,age:0,r:.005,stick:.35})
  const centre=drop(-.34,.27),corner=drop(.66,.72)
  glass.drops.push(centre,corner)
  for(let i=0;i<28;i++)glass.update(1/60,true,vehicle,1)
  assert.ok(!glass.drops.includes(centre))
  assert.ok(glass.drops.includes(corner))
  assert.ok(glass.velocity>0)
  for(let i=0;i<65;i++)glass.update(1/60,false,vehicle,1)
  assert.equal(glass.velocity,0)
  assert.ok(glass.arms.every(arm=>Math.abs(arm.rotation.z-.018)<1e-6))
  assert.ok(glass.streaks.length>0)
  for(let i=0;i<30;i++)glass.update(1/60,false,vehicle,1)
  assert.equal(glass.streaks.length,0)
})

test('motion exposure reprojects world points and skips the first frame and respawns',async t=>{
  const { NightOutput }=await import('../src/NightOutput.js')
  const { Weather }=await import('../src/world/Weather.js')
  const {road}=fixture()
  const camera=new CockpitCamera()
  camera.resize(16/9)
  camera.position.set(.1,.55,1.2)
  const motion={lastView:{value:new T.Matrix4()},frameTime:{value:0}}
  const weather=Object.assign(Object.create(Weather.prototype),{
    sky:new T.Group(),snow:{elapsed:{value:0}},motion,previousEye:new T.Vector3(),
    previousView:new T.Matrix4(),trail:{update(){}},hasHistory:false
  })
  const output=new NightOutput(camera,road.lighting,T.HalfFloatType,motion,false)
  t.after(()=>output.dispose())
  const renderer={setRenderTarget(){},render(){},outputColorSpace:T.SRGBColorSpace,toneMapping:T.ACESFilmicToneMapping}
  const draw=()=>{
    weather.update(1/60,null,null,camera)
    output.render(renderer,{}, {texture:{},depthTexture:{}})
    return output.uniforms.shutter.value
  }
  assert.equal(draw(),0)
  const p=new T.Vector3(5,.2,-17)
  const previous=p.clone().project(camera)
  camera.position.z-=.35
  camera.rotation.y=.012
  assert.ok(Math.abs(draw()-.30)<1e-6)
  const reconstructed=p.clone().project(camera).applyMatrix4(output.uniforms.toPrevious.value)
  assert.ok(reconstructed.distanceTo(previous)<1e-6)
  camera.position.z-=25
  assert.equal(draw(),0)
  assert.ok(motion.lastView.value.equals(camera.matrixWorldInverse))
})

test('mirror lighting follows the lamp pool and snow clears after the tyres regain grip',async()=>{
  const { Mirrors }=await import('../src/vehicle/Mirrors.js')
  const {road}=fixture()
  const mirrors=new Mirrors(road.lighting,{value:null})
  const section={p:new T.Vector3(23,1,-42),right:new T.Vector3(1,0,0),bend:.7}
  const vehicle={track:{at:()=>section},index:20,rear:[{spray:1},{spray:1}]}
  for(let k=0;k<30;k++)mirrors.update(vehicle,1/60)
  const u=mirrors.uniforms
  assert.ok(u.roadCentre.value.equals(section.p))
  assert.equal(u.lampColor,road.lighting.lampColor)
  assert.ok(u.plume.value>.8 && u.plume.value<1)
  for(const wheel of vehicle.rear)wheel.spray=0
  for(let k=0;k<60;k++)mirrors.update(vehicle,1/60)
  assert.ok(u.plume.value<.02)
  mirrors.dispose()
})

test('navigator finds the next corner across the finish line',async()=>{
  const { paceNotes }=await import('../src/vehicle/RallyCabin.js')
  const bends=[0,.2,.35,0,0,-.3,0,0]
  const track={count:bends.length,step:2,at:i=>({bend:bends[(i+8)%8]})}
  const notes=paceNotes(track)
  assert.deepEqual(notes[7],{dir:1,distance:4})
  assert.deepEqual(notes[1],{dir:1,distance:0})
  assert.deepEqual(notes[2],{dir:-1,distance:6})
})

test('windblown powder stays on the same road sections as the car advances',async()=>{
  const { SnowTrail }=await import('../src/world/SnowTrail.js')
  const trail=new SnowTrail(true,{},{})
  const track={at:i=>({i,p:{x:0,y:2,z:i},right:{x:1,z:0}})}
  const car=new T.Group(),vehicle={wheels:[],track,index:42}
  const wind=new T.Vector3(0,3,1)
  trail.update(1/60,car,vehicle,wind)
  const {centre,shape}=trail.geometry.attributes
  const previous=centre.getX(7)
  vehicle.index+=3
  trail.update(1/60,car,vehicle,wind)
  assert.equal(trail.geometry.instanceCount,24)
  assert.equal(centre.getZ(6),45)
  assert.ok(Math.abs(centre.getX(6)-previous)<.1)
  assert.ok(centre.getY(6)>2 && centre.getY(6)<2.4)
  for(let i=0;i<24;i++)assert.ok(shape.getY(i)>=0 && shape.getY(i)<.21)
})

test('cabin spill follows the lit side of the car and fades after passing',async()=>{
  const { CarInterior }=await import('../src/vehicle/CarInterior.js')
  const car=new T.Group()
  car.position.set(300,2,-7)
  car.rotation.y=Math.PI/2
  const lamp=new T.Vector3(),fill=new T.PointLight()
  car.add(fill)
  const idle={update(){}}
  const interior=Object.assign(Object.create(CarInterior.prototype),{
    lighting:{lampPosition:{value:[lamp]},lampColor:{value:[new T.Color(0xffab57)]}},
    fill,spillTint:{value:new T.Color()},offset:new T.Vector3(),baseFill:new T.Color(0xe9edff),
    cockpit:idle,mirrors:idle,glass:idle,driver:idle,
    needles:Object.fromEntries(['speedo','tacho','fuel','temp'].map(key=>[key,new T.Group()]))
  })
  const update=(x,z)=>{
    lamp.copy(car.localToWorld(new T.Vector3(x,6,z)))
    const original=lamp.clone()
    interior.update({speed:18,rpm:3600,steer:0},false,1/60,540,1)
    assert.ok(original.equals(lamp))
    return fill.intensity
  }
  const base=update(-5,-30)
  assert.ok(update(-5,-2)>base)
  const tint=interior.spillTint.value
  assert.ok(tint.r>tint.b && tint.b>0)
  const left=fill.position.x
  assert.ok(fill.color.r>fill.color.b)
  update(5,-2)
  assert.ok(fill.position.x>left)
  assert.equal(update(5,12),base)
  assert.ok(fill.color.equals(interior.baseFill))
  assert.ok(tint.equals(new T.Color(0)))
})
