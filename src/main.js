import './style.css'
import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { Track } from './world/Track.js'
import { Forest } from './world/Forest.js'
import { Weather } from './world/Weather.js'
import { VehiclePhysics, fixedStep } from './vehicle/VehiclePhysics.js'
import { CarInterior } from './vehicle/CarInterior.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { graphicsProfile, loadAssets } from './assets.js'
import { Roadside } from './world/Roadside.js'
import { Headlights } from './vehicle/model.js'
import { InputManager } from './input/InputManager.js'
import { EngineAudio } from './Audio.js'
import { Hud } from './Hud.js'

const V=T.Vector3
const loading=document.querySelector('#loading')

async function start() {
  const profile=graphicsProfile(navigator.userAgent)
  const mobile=profile==='mobile'
  const renderer=new T.WebGLRenderer({
    canvas:document.querySelector('#game'),powerPreference:'high-performance',alpha:false
  })
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.02
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(64,1,.035,310)
  const composer=new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene,camera))
  composer.addPass(new UnrealBloomPass(new T.Vector2(innerWidth,innerHeight),.225,.38,.85))
  composer.addPass(new OutputPass())
  composer.addPass(new FXAAPass())
  function resize() {
    camera.aspect=innerWidth/innerHeight
    camera.fov=T.MathUtils.clamp(77+(1.45-camera.aspect)*18,71,89)
    camera.updateProjectionMatrix()
    const ratio=Math.min(window.devicePixelRatio,mobile?1.25:1.6)
    renderer.setPixelRatio(ratio)
    composer.setPixelRatio(ratio)
    composer.setSize(innerWidth,innerHeight)
    renderer.setSize(innerWidth,innerHeight,false)
  }
  resize()
  window.addEventListener('resize',resize)
  const audio=new EngineAudio()
  const [assets]=await Promise.all([loadAssets(profile),RAPIER.init()])
  const world=new RAPIER.World(new V(0,-9.81,0))
  const track=new Track(scene,world,assets)
  const forest=new Forest(scene,world,track,mobile,assets.fir)
  const weather=new Weather(scene,mobile)
  const vehicle=new VehiclePhysics(world,track)
  const car=new T.Group()
  scene.add(car)
  const interior=new CarInterior(car,assets.bmw)
  const headlights=new Headlights(car)
  const roadside=new Roadside(scene,track,assets,headlights.beams)
  const hud=new Hud(track)
  const state={lights:1,wipers:false,audio}
  hud.switches(state)
  const input=new InputManager(action=>{
    switch(action) {
      case 'reset':
        vehicle.reset()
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
  car.add(camera)
  function view(time) {
    const {turnLoad,accel,speed,slip}=vehicle
    const shake=Math.min(1,speed*.029)*(.0014+vehicle.bank*.005+Math.abs(turnLoad)*.00025)
    camera.position.set(-.369-turnLoad*.002,.606+shake*Math.sin(time*57),.215+accel*.0025)
    camera.rotation.set(-.159+accel*.002+shake*Math.sin(time*38),-.12*slip,.0024*turnLoad,'YXZ')
  }

  let previous=performance.now(),accumulator=0,time=0
  document.addEventListener('visibilitychange',()=>{
    previous=performance.now()
    accumulator=0
    if(document.hidden)audio.context?.suspend()
    else audio.context?.resume().catch(()=>{})
  })

  function frame(now) {
    const dt=Math.min(.085,Math.max(0,(now-previous)*.001))
    previous=now
    const commands=input.poll()
    if(input.paused||document.hidden){
      audio.update(vehicle,0,true)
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
    view(time)
    headlights.update(state.lights)
    roadside.update(car.position)
    interior.update(vehicle,state.wipers,dt,input.config.angle,state.lights)
    weather.update(dt,car,vehicle,state.lights,camera)
    track.update(vehicle.index)
    forest.update(vehicle.index,camera)
    audio.update(vehicle,interior.glass.velocity,false)
    hud.update(vehicle,car)
    composer.render(dt)
  }
  frame(performance.now())
  loading.remove()
  renderer.setAnimationLoop(frame)
}

start().catch(error=>{
  console.error(error)
  loading.querySelector('span').textContent='Ошибка запуска. Проверьте поддержку WebGL 2 и WebAssembly.'
})
