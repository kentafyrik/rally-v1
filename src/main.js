import './style.css'
import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { Track } from './world/Track.js'
import { Forest } from './world/Forest.js'
import { Weather } from './world/Weather.js'
import { VehiclePhysics, fixedStep } from './vehicle/VehiclePhysics.js'
import { CarInterior } from './vehicle/CarInterior.js'
import { CockpitCamera } from './vehicle/CockpitCamera.js'
import { rendering } from './Rendering.js'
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
  const camera=new CockpitCamera()
  const anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),mobile ? 4 : 8)
  const audio=new EngineAudio()
  const [assets]=await Promise.all([loadAssets(profile,anisotropy,renderer.capabilities.getMaxAnisotropy()),RAPIER.init()])
  const world=new RAPIER.World(new V(0,-9.81,0))
  const track=new Track(scene,world,assets)
  const forest=new Forest(scene,world,track,mobile,assets.fir,assets)
  const vehicle=new VehiclePhysics(world,track)
  const car=new T.Group()
  scene.add(car)
  const headlights=new Headlights(car)
  const roadside=new Roadside(scene,track,assets,headlights.beams,world)
  const weather=new Weather(scene,mobile,headlights.beams,roadside.lighting)
  const interior=new CarInterior(car,assets.bmw,anisotropy,roadside.lighting,weather.trail.material.uniforms.powder,assets)
  const hud=new Hud(track)
  const state={lights:1,wipers:false,audio}
  hud.switches(state)
  const input=new InputManager(action=>{
    hud.hideHelp?.()
    switch(action) {
      case 'reset':
        vehicle.reset()
        weather.hasHistory=false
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
  const override=new URLSearchParams(window.location.search).get('quality')
  if(['auto','ultra','fps'].includes(override))input.config.quality=override
  const render=rendering(renderer,scene,camera,mobile,input.config.quality,
    {...headlights.beams,...roadside.lighting},weather.motion)
  const configure=()=>render.configure(input.config.quality,input.config.fps==='on')
  configure()
  input.form.addEventListener('submit',configure)
  // Establish the fixed collider query pipeline before the first suspension cast.
  world.step()
  vehicle.reset(0)
  car.add(camera)
  let previous=performance.now(),accumulator=0
  document.addEventListener('visibilitychange',()=>{
    render.resetTiming()
    previous=performance.now()
    accumulator=0
    if(document.hidden)audio.context?.suspend()
    else audio.context?.resume().catch(()=>{})
  })

  function frame(now) {
    const frameTime=Math.max(0,(now-previous)*.001)
    const dt=Math.min(.085,frameTime)
    previous=now
    const commands=input.poll()
    if(hud.hideHelp && (commands.steer||commands.gas||commands.brake||commands.hand))hud.hideHelp()
    if(input.paused||document.hidden){
      render.resetTiming()
      audio.update(vehicle,0,true)
      return
    }
    accumulator+=dt
    while(accumulator>=fixedStep){
      vehicle.step(commands)
      roadside.step(vehicle,fixedStep)
      hud.step(vehicle,fixedStep)
      accumulator-=fixedStep
    }
    car.position.copy(vehicle.body.translation())
    car.quaternion.copy(vehicle.body.rotation())
    // Keep large collision transients out of the cockpit view.
    const roll=Math.asin(T.MathUtils.clamp(2*(car.quaternion.x*car.quaternion.y+car.quaternion.w*car.quaternion.z),-1,1))
    const limit=vehicle.setup.maxRoll
    if(Math.abs(roll)>limit)car.rotateZ(Math.sign(roll)*limit-roll)
    camera.follow(vehicle,dt)
    headlights.update(state.lights,render.quality.level>=2)
    roadside.update(car.position)
    interior.update(vehicle,state.wipers,dt,input.config.angle,state.lights)
    weather.update(dt,car,vehicle,camera)
    track.update(vehicle.index)
    forest.update(vehicle.index,camera,render.quality.level,render.samples()>0)
    audio.update(vehicle,interior.glass.velocity,false)
    hud.update(vehicle,car,dt)
    render(frameTime)
  }
  frame(performance.now())
  loading.remove()
  hud.showHelp()
  renderer.setAnimationLoop(frame)
}

start().catch(error=>{
  console.error(error)
  loading.querySelector('span').textContent='Ошибка запуска. Проверьте поддержку WebGL 2 и WebAssembly.'
})
