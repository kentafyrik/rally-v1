import './style.css'
import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { Track } from './world/Track.js'
import { Forest } from './world/Forest.js'
import { Weather } from './world/Weather.js'
import { VehiclePhysics, fixedStep } from './vehicle/VehiclePhysics.js'
import { CarInterior } from './vehicle/CarInterior.js'
import { exterior } from './vehicle/model.js'
import { InputManager } from './input/InputManager.js'
import { EngineAudio } from './Audio.js'
import { Hud } from './Hud.js'

const V=T.Vector3
const loading=document.querySelector('#loading')

async function start() {
  const mobile=matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints>1
  const renderer=new T.WebGLRenderer({
    canvas:document.querySelector('#game'),antialias:!mobile,powerPreference:'high-performance',alpha:false
  })
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.02
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(64,1,.035,310)
  const maxRatio=Math.min(devicePixelRatio,mobile?1.5:2)
  let ratio=maxRatio
  function resize() {
    camera.aspect=innerWidth/innerHeight
    camera.fov=T.MathUtils.clamp(64+(1.45-camera.aspect)*21,61,88)
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(ratio)
    renderer.setSize(innerWidth,innerHeight,false)
  }
  resize()
  window.addEventListener('resize',resize)
  const audio=new EngineAudio()
  await RAPIER.init()
  const world=new RAPIER.World(new V(0,-9.81,0))
  const track=new Track(scene,world,mobile)
  const forest=new Forest(scene,world,track,mobile)
  const weather=new Weather(scene,mobile)
  const vehicle=new VehiclePhysics(world,track)
  const car=new T.Group()
  scene.add(car)
  const interior=new CarInterior(car)
  const updateBody=exterior(car,mobile)
  if(import.meta.env.VITE_INTERIOR_GLB) {
    interior.load(new URL(import.meta.env.VITE_INTERIOR_GLB,document.baseURI).href)
      .catch(error=>console.warn('Не удалось загрузить внешний салон',error))
  }
  const hud=new Hud(track)
  const state={lights:1,wipers:false,inside:true,audio}
  hud.switches(state)
  let snap=true
  const input=new InputManager(action=>{
    switch(action) {
      case 'reset':
        vehicle.reset()
        snap=true
        hud.toast('Автомобиль на трассе')
        break
      case 'light':
        state.lights=(state.lights+1)%3
        hud.toast(['Фары выключены','Ближний свет','Дальний свет'][state.lights])
        break
      case 'wipe':
        state.wipers=!state.wipers
        hud.toast(state.wipers?'Дворники включены':'Дворники выключены')
        break
      case 'camera':
        state.inside=!state.inside
        snap=true
        break
      case 'sound':
        audio.enabled=!audio.enabled
        hud.toast(audio.enabled?'Звук включён':'Звук выключен')
        break
    }
    hud.switches(state)
  })
  // Establish the fixed collider query pipeline before the first suspension cast.
  world.step()
  vehicle.reset(0)
  const offset=new V(),target=new V(),sight=new T.Quaternion()
  function view(dt,time) {
    const {turnLoad,accel,speed}=vehicle
    if(state.inside) {
      const shake=Math.min(1,speed*.029)*(.0014+vehicle.bank*.005+Math.abs(turnLoad)*.00025)
      offset.set(-.36-turnLoad*.003,.683+shake*Math.sin(time*57),.24+accel*.0035)
      camera.position.copy(offset.applyQuaternion(car.quaternion)).add(car.position)
      sight.setFromEuler(new T.Euler(-.13+accel*.002+shake*Math.sin(time*38),-.002*turnLoad,.0024*turnLoad,'YXZ'))
      camera.quaternion.copy(car.quaternion).multiply(sight)
    } else {
      offset.set(0,2.12,6.15+Math.min(speed*.022,1)).applyQuaternion(car.quaternion).add(car.position)
      camera.position.lerp(offset,snap?1:1-Math.exp(-dt*11))
      target.set(0,.45,-3.65).applyQuaternion(car.quaternion).add(car.position)
      camera.lookAt(target)
    }
    snap=false
  }

  let previous=performance.now(),accumulator=0,time=0,frames=0,windowStart=previous
  document.addEventListener('visibilitychange',()=>{
    previous=windowStart=performance.now()
    frames=accumulator=0
    if(document.hidden)audio.context?.suspend()
    else audio.context?.resume().catch(()=>{})
  })

  function frame(now) {
    const dt=Math.min(.085,Math.max(0,(now-previous)*.001))
    previous=now
    const commands=input.poll()
    if(input.paused||document.hidden){
      windowStart=now
      frames=0
      audio.update(vehicle,0,true,state.inside)
      return
    }
    time+=dt
    accumulator+=dt
    while(accumulator>=fixedStep){
      vehicle.step(commands)
      hud.step(vehicle,fixedStep)
      accumulator-=fixedStep
    }
    car.position.copy(vehicle.body.translation())
    car.quaternion.copy(vehicle.body.rotation())
    view(dt,time)
    updateBody(vehicle,state.inside,state.lights)
    interior.update(vehicle,state.inside,state.wipers,dt,input.config.angle)
    weather.update(dt,car,vehicle,state.lights,camera)
    track.update(vehicle.index)
    forest.update(vehicle.index)
    audio.update(vehicle,interior.glass.velocity,false,state.inside)
    hud.update(vehicle,car)
    renderer.render(scene,camera)
    if(now-windowStart>1600) {
      const fps=frames*1000/(now-windowStart)
      const next=T.MathUtils.clamp(ratio+(fps<49?-.15:fps>58 ? .05:0),Math.min(.75,maxRatio),maxRatio)
      if(next!==ratio) {ratio=next;resize()}
      windowStart=now
      frames=0
    }
    frames++
  }
  frame(performance.now())
  loading.remove()
  renderer.setAnimationLoop(frame)
}

start().catch(error=>{
  console.error(error)
  loading.querySelector('span').textContent='Ошибка запуска. Проверьте поддержку WebGL 2 и WebAssembly.'
})
