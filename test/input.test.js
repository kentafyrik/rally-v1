import test from 'node:test'
import assert from 'node:assert/strict'
import { InputManager } from '../src/input/InputManager.js'
import { Hud } from '../src/Hud.js'

class Control extends EventTarget {
  constructor(action) {
    super()
    this.dataset={action}
    this.style={}
    this.captures=new Set()
    this.classList={toggle:(_,down)=>{this.pressed=down}}
  }
  contains(target){return target===this}
  setAttribute(name,value){this[name]=value}
  getAttribute(){return this.dataset.action}
  getBoundingClientRect(){return {left:0,width:200,bottom:200,height:160}}
  setPointerCapture(id){this.captures.add(id)}
  hasPointerCapture(id){return this.captures.has(id)}
  releasePointerCapture(id){this.captures.delete(id)}
}

function emit(target,type,data={}){
  const event=Object.assign(new Event(type,{cancelable:true}),data)
  target.dispatchEvent(event)
  return event.defaultPrevented
}

function setup(){
  globalThis.window=new EventTarget()
  globalThis.document=new EventTarget()
  const elements={}
  const nav=['light','wipe','reset','sound','settings'].map(name=>new Control(name))
  document.querySelectorAll=()=>nav
  document.getElementById=id=>elements[id]??=new Control()
  const actions=[]
  const input=new InputManager(action=>actions.push(action))
  function down(name,pointerId,clientX=200,clientY=40){
    emit(input.controls[name],'pointerdown',{pointerId,clientX,clientY,pointerType:'touch',button:0})
    assert.ok(input.controls[name].pressed)
  }
  return {input,down,actions}
}

test('driving hint fades on first input or after 3.3 seconds at rest',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  for(const event of ['keydown','pointerdown',null]) {
    setup()
    document.getElementById('map').getContext=()=>({})
    document.querySelector=()=>new Control()
    const hud=new Hud()
    const help=document.getElementById('help')
    hud.showHelp()
    t.mock.timers.tick(3000)
    assert.notEqual(help.style.opacity,0)
    if(event)emit(window,event,{code:'Space'})
    else t.mock.timers.tick(300)
    assert.equal(help.style.opacity,0)
    assert.equal(hud.moving,false)
  }
})

test('touch fallback releases only the missing finger, even on the same pedal',()=>{
  const {input,down}=setup()
  const touches=[]
  for(const [id,name] of ['gas','steer','gas'].entries()){
    down(name,id+10)
    const touch={target:input.controls[name],identifier:id}
    touches.push(touch)
    assert.ok(emit(document,'touchstart',{touches,changedTouches:[touch]}))
  }
  assert.ok(emit(document,'touchend',{touches:touches.slice(1)}))
  assert.equal(input.activePointers.has(10),false)
  assert.equal(input.poll().gas,1)
  emit(document,'touchcancel',{touches:touches.slice(1,2)})
  assert.equal(input.poll().gas,0)
  assert.equal(input.poll().steer,1)
  emit(document,'touchend',{touches:[]})
  assert.equal(input.poll().steer,0)
  assert.equal(input.thumb.style.left,'50%')
})

test('keyboard and touch acceleration identify their active source',()=>{
  const {input,down}=setup()
  for(const code of ['KeyW','ArrowUp']) {
    emit(window,'keydown',{code})
    assert.equal(input.poll().digitalGas,true)
    assert.equal(input.poll().touchGas,false)
    emit(window,'keyup',{code})
    assert.equal(input.poll().digitalGas,false)
  }
  down('gas',1)
  assert.equal(input.poll().gas,1)
  assert.equal(input.poll().digitalGas,false)
  assert.equal(input.poll().touchGas,true)
})

test('rapid taps trigger one action each and interruptions clear all held controls',()=>{
  const {input,down,actions}=setup()
  for(const name of ['light','wipe','reset','sound']){
    for(const type of ['pointerup','pointercancel','lostpointercapture']){
      down(name,7)
      emit(window,type,{pointerId:7})
      assert.equal(input.touch[name],0)
      assert.equal(input.controls[name].pressed,false)
    }
    assert.deepEqual(actions.splice(0),[name,name,name])
  }
  for(const type of ['blur','visibilitychange','contextmenu']){
    for(const [id,name] of ['gas','steer','hand','brake','light'].entries())down(name,id)
    emit(type==='visibilitychange'?document:window,type)
    assert.equal(input.activePointers.size,0)
    assert.ok(Object.values(input.touch).every(v=>v===0))
    assert.ok(Object.values(input.controls).every(el=>!el.pressed))
  }
  assert.ok(emit(document,'gesturestart'))
})

test('poll repairs stale captures and visual state without clearing keyboard or wheel input',()=>{
  const {input,down}=setup()
  down('steer',1)
  input.controls.steer.releasePointerCapture(1)
  input.touch.gas=1
  input.controls.gas.pressed=true
  emit(window,'keydown',{code:'Space'})
  navigator.getGamepads=()=>[{axes:[.6,-.5],buttons:[]}]
  input.config.gas='minus:1'
  const commands=input.poll()
  assert.equal(commands.direct,true)
  assert.ok(commands.steer>.55 && commands.steer<.6)
  assert.equal(commands.gas,.5)
  assert.equal(commands.touchGas,false)
  assert.equal(commands.hand,1)
  assert.equal(input.activePointers.size,0)
  assert.ok(Object.values(input.controls).every(el=>!el.pressed))
})

test('C no longer changes the camera',()=>{
  const {input,actions}=setup()
  emit(window,'keydown',{code:'KeyC'})
  assert.deepEqual(actions,[])
  assert.equal(input.controls.camera,undefined)
})

test('analog throttle follows one finger while steering, braking and pulling the handbrake',()=>{
  navigator.getGamepads=()=>[]
  const {input,down}=setup()
  down('gas',1,50,120)
  down('steer',2,0)
  down('brake',3)
  down('hand',4)
  for(const [clientY,gas] of [[120,.5],[80,.75],[10,1],[250,0]]) {
    emit(input.controls.gas,'pointermove',{pointerId:1,clientY})
    assert.deepEqual(input.poll(),{direct:false,digitalGas:false,touchGas:gas>0,gas,steer:-1,brake:1,hand:1})
    assert.equal(input.controls.gas['aria-valuenow'],String(100*gas))
  }
  emit(input.controls.gas,'pointermove',{pointerId:1,clientY:50})
  emit(window,'pointerup',{pointerId:1})
  assert.deepEqual(input.poll(),{direct:false,digitalGas:false,touchGas:false,gas:0,steer:-1,brake:1,hand:1})
})
