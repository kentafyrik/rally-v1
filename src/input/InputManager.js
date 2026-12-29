const $=id=>document.getElementById(id)
const mappings={KeyR:'reset',KeyC:'camera',KeyK:'wipe',KeyL:'light',KeyM:'sound',Escape:'settings'}
const defaults={pad:-1,dead:.045,angle:900,steer:'axis:0',gas:'button:7',brake:'button:6',
  hand:'button:0',light:'button:12',wipe:'button:13',camera:'button:3',reset:'button:9',
  sound:'',settings:'button:8'}
const labels={steer:'Руль',gas:'Газ',brake:'Тормоз / назад',hand:'Ручник',light:'Фары',
  wipe:'Дворники',camera:'Камера',reset:'Сброс',sound:'Звук',settings:'Настройки'}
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
    this.touch={gas:0,brake:0,hand:0,steer:0}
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
      button.onclick=()=>{button.blur();this.trigger(action)}
    })
    this.bindTouch()
    this.bindSettings()
  }

  get paused(){ return this.dialog.open }

  clear(){
    this.keys.clear()
    for(const name of Object.keys(this.touch))this.touch[name]=0
    document.querySelectorAll('.pressed').forEach(b=>b.classList.remove('pressed'))
    $('thumb').style.left='50%'
  }

  bindTouch(){
    for(const name of ['hand','brake','gas','steering']) {
      const el=$(name)
      let pointer=null
      const move=e=>{
        if(e.pointerId!==pointer)return
        if(name==='steering'){
          const {left,width}=el.getBoundingClientRect()
          const x=Math.max(-1,Math.min(1,(e.clientX-left-width/2)/(width/2-28)))
          this.touch.steer=x
          $('thumb').style.left=(width/2+x*(width/2-28))+'px'
        } else {
          this.touch[name]=1
          el.classList.add('pressed')
        }
      }
      el.onpointerdown=e=>{
        if(pointer!==null)return
        e.preventDefault()
        el.setPointerCapture(e.pointerId)
        pointer=e.pointerId
        move(e)
      }
      el.onpointermove=move
      el.onlostpointercapture=el.onpointerup=el.onpointercancel=e=>{
        if(e.pointerId!==pointer)return
        pointer=null
        if(name==='steering'){
          this.touch.steer=0
          $('thumb').style.left='50%'
        }else{
          el.classList.remove('pressed')
          this.touch[name]=0
        }
      }
    }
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
    for(const name of ['dead','angle'])this.form.elements[name].value=settings[name]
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
    const axis=read(pad,cfg.steer)
    const direct=!!pad&&!!cfg.steer&&!keySteer&&!this.touch.steer
    const analog=Math.sign(axis)*Math.max(0,(Math.abs(axis)-cfg.dead)/(1-cfg.dead))
    return {
      steer:direct?analog:(keySteer||this.touch.steer),
      direct,
      gas:Math.max(pressed('KeyW','ArrowUp'),this.touch.gas,read(pad,cfg.gas)),
      brake:Math.max(pressed('KeyS','ArrowDown'),this.touch.brake,read(pad,cfg.brake)),
      hand:Math.max(pressed('Space'),this.touch.hand,read(pad,cfg.hand))
    }
  }
}
