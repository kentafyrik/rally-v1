const $=id=>document.getElementById(id)
const mappings={KeyR:'reset',KeyK:'wipe',KeyL:'light',KeyM:'sound',Escape:'settings'}
const defaults={pad:-1,dead:.045,angle:900,steer:'axis:0',gas:'button:7',brake:'button:6',
  hand:'button:0',light:'button:12',wipe:'button:13',reset:'button:9',
  sound:'',settings:'button:8',quality:'auto',fps:'off'}
const labels={steer:'Руль',gas:'Газ',brake:'Тормоз / назад',hand:'Ручник',light:'Фары',
  wipe:'Дворники',reset:'Сброс',sound:'Звук',settings:'Настройки'}
const actions=Object.values(mappings)
const key='polar.controls.v1'
const pads=()=>Array.from(navigator.getGamepads?.()??[]).filter(Boolean)
function selected(index) {
  const list=pads()
  return index<0?list[0]:list.find(p=>p.index===index)
}
function read(pad,binding) {
  if(!pad||!binding)return 0
  const [type,index]=binding.split(':')
  if(type==='button')return pad.buttons[index]?.value??0
  if(pad.axes[index]===undefined)return 0
  const v=pad.axes[index]
  switch(type) {
    case 'axis': return v
    case 'flip': return -v
    case 'full': return (v+1)*.5
    case 'inverted': return (1-v)*.5
    case 'plus': return Math.max(0,v)
    case 'minus': return Math.max(0,-v)
    default:return 0
  }
}

export class InputManager {
  constructor(onAction) {
    this.config={...defaults}
    try{ Object.assign(this.config,JSON.parse(localStorage.getItem(key))) }catch{}
    this.keys=new Set()
    this.touch={}
    this.activePointers=new Map() // pointerId → control name
    this.touchIds=new Map()
    this.analogValues=new Map()
    this.controls={gas:$('gas'),brake:$('brake'),hand:$('hand'),steer:$('steering')}
    this.thumb=$('thumb')
    this.thrust=$('thrust')
    this.edges={}
    this.dialog=$('settings')
    this.form=$('controls')
    this.trigger=action=>{
      if(action==='settings') {
        if(this.paused)this.dialog.close()
        else {
          this.clear()
          this.populate(this.config)
          this.dialog.showModal()
        }
      } else if(!this.paused)onAction(action)
    }
    window.addEventListener('keydown',e=>{
      if(this.paused||e.metaKey||e.altKey||e.ctrlKey)return
      if(e.code.startsWith('Arrow')||e.code==='Space'||e.code==='Escape')e.preventDefault()
      this.keys.add(e.code)
      if(!e.repeat&&mappings[e.code])this.trigger(mappings[e.code])
    })
    window.addEventListener('keyup',e=>this.keys.delete(e.code))
    window.addEventListener('blur',()=>this.clear())
    document.addEventListener('visibilitychange',()=>this.clear())
    document.querySelectorAll('nav button').forEach(button=>{
      const action=button.dataset.action
      const shortcut=Object.keys(mappings).find(k=>mappings[k]===action).replace('Key','').replace('Escape','Esc')
      button.dataset.key=shortcut
      button.title=button.getAttribute('aria-label')+' ('+shortcut+')'
      this.controls[action]=button
      // Pointer presses fire immediately. Keep keyboard and assistive clicks.
      button.onclick=e=>{
        if(e.detail===0&&!e.pointerType)this.trigger(action)
        button.blur()
      }
    })
    this.bindTouch()
    this.bindSettings()
  }

  get paused(){ return this.dialog.open }

  clear(){
    this.keys.clear()
    for(const id of this.activePointers.keys())this.release(id)
    this.syncTouch()
  }

  release(id){
    const name=this.activePointers.get(id)
    if(!name)return
    this.activePointers.delete(id)
    this.touchIds.delete(id)
    this.analogValues.delete(id)
    const el=this.controls[name]
    // The browser may already have discarded the pointer on cancellation.
    if(el.hasPointerCapture(id))el.releasePointerCapture(id)
  }

  syncTouch(){
    // Rebuild held values from live captures, independently of keyboard and pad.
    let steering=false,gasHeld=false
    for(const name in this.controls)this.touch[name]=0
    for(const [id,name] of this.activePointers){
      if(!this.controls[name].hasPointerCapture(id)){
        this.release(id)
        continue
      }
      if(name==='steer')steering=true
      if(name==='gas')gasHeld=true
      this.touch[name]=this.analogValues.get(id)??1
    }
    for(const name in this.controls){
      const down=name==='steer'?steering:name==='gas'?gasHeld:!!this.touch[name]
      this.controls[name].classList.toggle('pressed',down)
    }
    if(this.lastGas!==this.touch.gas){
      this.lastGas=this.touch.gas
      this.thrust.style.transform='scaleY('+this.lastGas+')'
      this.controls.gas.setAttribute('aria-valuenow',String(Math.round(this.lastGas*100)))
    }
    const x=this.touch.steer
    this.thumb.style.left=x ? `calc(${50+x*50}% - ${x*28}px)` : '50%'
  }

  bindTouch(){
    const analog=(name,e)=>{
      const rect=this.controls[name].getBoundingClientRect()
      if(name==='gas'){
        const value=(rect.bottom-e.clientY)/rect.height
        this.analogValues.set(e.pointerId,Math.max(0,Math.min(1,value)))
      }else{
        const x=(e.clientX-rect.left-rect.width/2)/Math.max(1,rect.width/2-28)
        this.analogValues.set(e.pointerId,Math.max(-1,Math.min(1,x)))
      }
    }
    for(const [name,el] of Object.entries(this.controls)){
      el.addEventListener('pointerdown',e=>{
        if(this.paused||e.button!==0)return
        e.preventDefault()
        const id=e.pointerId
        this.release(id)
        try{el.setPointerCapture(id)}catch{return}
        this.activePointers.set(id,name)
        if(e.pointerType==='touch')this.touchIds.set(id,null)
        if(name==='steer'||name==='gas')analog(name,e)
        this.syncTouch()
        if(el.dataset.action)this.trigger(name)
      })
    }
    for(const name of ['steer','gas']){
      this.controls[name].addEventListener('pointermove',e=>{
        if(this.activePointers.get(e.pointerId)!==name)return
        analog(name,e)
        this.syncTouch()
      })
    }
    const end=e=>{
      this.release(e.pointerId)
      this.syncTouch()
    }
    for(const event of ['pointerup','pointercancel','lostpointercapture'])
      window.addEventListener(event,end,true)

    // Touch.identifier and pointerId are different namespaces. Pair starts
    // by original target so an interrupted finger cannot cancel another pedal.
    const options={capture:true,passive:false}
    const blockGesture=e=>{
      if(e.cancelable&&(e.touches?.length>1||!this.dialog.contains(e.target)))e.preventDefault()
    }
    document.addEventListener('touchstart',e=>{
      blockGesture(e)
      for(const touch of Array.from(e.changedTouches)){
        for(const [id,identifier] of this.touchIds){
          if(identifier===null&&this.controls[this.activePointers.get(id)].contains(touch.target)){
            this.touchIds.set(id,touch.identifier)
            break
          }
        }
      }
    },options)
    const touchEnd=e=>{
      blockGesture(e)
      const live=new Set(Array.from(e.touches,t=>t.identifier))
      for(const [id,identifier] of this.touchIds)
        if(!live.size||(identifier!==null&&!live.has(identifier)))this.release(id)
      this.syncTouch()
    }
    document.addEventListener('touchend',touchEnd,options)
    document.addEventListener('touchcancel',touchEnd,options)
    document.addEventListener('gesturestart',e=>e.preventDefault(),options)
    window.addEventListener('contextmenu',e=>{
      e.preventDefault()
      this.clear()
    },true)
    this.syncTouch()
  }

  bindSettings() {
    const form=this.form
    const refresh=()=>{
      $('dz').value=Math.round(+form.elements.dead.value*100)+'%'
      $('deg').value=form.elements.angle.value+'°'
    }
    form.oninput=refresh
    $('close').onclick=()=>this.dialog.close()
    $('defaults').onclick=()=>this.populate(defaults)
    form.onsubmit=e=>{
      e.preventDefault()
      this.config=Object.fromEntries(new FormData(form))
      for(const name of ['pad','dead','angle'])this.config[name]=Number(this.config[name])
      try{localStorage.setItem(key,JSON.stringify(this.config))}catch{}
      this.dialog.close()
    }
    const rebuild=()=>{
      if(this.paused)this.populate(Object.fromEntries(new FormData(form)))
    }
    for(const event of ['gamepadconnected','gamepaddisconnected'])window.addEventListener(event,rebuild)
  }

  populate(settings) {
    const list=pads()
    const pad=$('pad')
    pad.replaceChildren(new Option('Автовыбор',-1))
    for(const p of list)pad.add(new Option(p.id,p.index))
    pad.value=settings.pad
    if(!pad.value)pad.value=-1
    for(const name of ['dead','angle','quality','fps'])this.form.elements[name].value=settings[name]
    this.form.oninput()
    const container=$('bindings')
    container.replaceChildren()
    const axes=Math.max(8,...list.map(p=>p.axes.length))
    const buttons=Math.max(18,...list.map(p=>p.buttons.length))
    for(const [name,title] of Object.entries(labels)){
      const select=document.createElement('select')
      const label=document.createElement('label')
      label.htmlFor=select.id='map-'+name
      label.textContent=title
      select.name=name
      select.add(new Option('Не назначено',''))
      if(name!=='steer') for(let i=0;i<buttons;i++)select.add(new Option('Кнопка '+i,'button:'+i))
      for(let i=0;i<axes;i++){
        const choices=name==='steer'?{axis:'→',flip:'←'}:
          {full:'−1 … +1',inverted:'+1 … −1',plus:'0 … +1',minus:'0 … −1'}
        for(const [type,direction] of Object.entries(choices))
          select.add(new Option('Ось '+i+'  '+direction,type+':'+i))
      }
      select.value=settings[name]
      if(select.selectedIndex<0)select.add(new Option(settings[name],settings[name],true,true))
      container.append(label,select)
    }
  }

  poll(){
    this.syncTouch()
    const cfg=this.config, pad=selected(cfg.pad)
    if(this.paused) {
      const p=selected(+$('pad').value)
      $('axes').textContent=p ? p.axes.map((v,i)=>'A'+i+' '+v.toFixed(2)).join(' · ')+
        p.buttons.map((b,i)=>b.pressed?'   Кнопка '+i:'').join('') :
        'Чтобы подключить геймпад или руль, нажмите на нём кнопку.'
    }
    for(const action of actions){
      const down=read(pad,cfg[action])>.5
      if(down&&!this.edges[action])this.trigger(action)
      this.edges[action]=down
    }
    const pressed=(...codes)=>+codes.some(c=>this.keys.has(c))
    const keySteer=pressed('KeyD','ArrowRight')-pressed('KeyA','ArrowLeft')
    const keyGas=pressed('KeyW','ArrowUp')
    const padGas=read(pad,cfg.gas)
    const axis=read(pad,cfg.steer)
    const direct=!!pad&&!!cfg.steer&&!keySteer&&!this.touch.steer
    const analog=Math.sign(axis)*Math.max(0,(Math.abs(axis)-cfg.dead)/(1-cfg.dead))
    return {
      steer:direct?analog:(keySteer||this.touch.steer),
      direct,
      gas:Math.max(keyGas,this.touch.gas,padGas),
      digitalGas:!!keyGas,
      touchGas:!keyGas && this.touch.gas>padGas,
      brake:Math.max(pressed('KeyS','ArrowDown'),this.touch.brake,read(pad,cfg.brake)),
      hand:Math.max(pressed('Space'),this.touch.hand,read(pad,cfg.hand))
    }
  }
}
