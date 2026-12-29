export class EngineAudio {
  constructor() {
    this.enabled=true
    const unlock=()=>{
      if(!this.context)this.create()
      this.context.resume().catch(()=>{})
    }
    for(const event of ['pointerdown','pointerup','keydown','click'])
      window.addEventListener(event,unlock,{capture:true})
  }
  create() {
    const ctx=this.context=new (window.AudioContext||window.webkitAudioContext)()
    this.master=ctx.createGain()
    this.master.gain.value=0
    const limiter=ctx.createDynamicsCompressor()
    this.master.connect(limiter).connect(ctx.destination)
    this.engine=ctx.createGain()
    this.exhaust=ctx.createBiquadFilter()
    this.exhaust.type='lowpass'
    this.exhaust.Q.value=.8
    this.engine.connect(this.exhaust).connect(this.master)
    // Six cylinders, four strokes: three exhaust pulses per revolution.
    this.parts=[.5,1,1.996,3.01,6.02,9.007,12.04,17.99].map((order,i)=>{
      const osc=ctx.createOscillator()
      const mix=ctx.createGain()
      mix.gain.value=[.2,.33,.32,.86,.39,.22,.19,.11][i]
      osc.connect(mix).connect(this.engine)
      osc.start()
      return {order,osc}
    })
    const buffer=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate)
    const samples=buffer.getChannelData(0)
    for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1
    const source=ctx.createBufferSource()
    source.buffer=buffer
    source.loop=true
    source.start()
    const noise=(hz,q)=>{
      const filter=ctx.createBiquadFilter(),volume=ctx.createGain()
      volume.gain.value=0
      filter.type='bandpass'
      filter.frequency.value=hz
      filter.Q.value=q
      source.connect(filter).connect(volume).connect(this.master)
      return {volume,filter}
    }
    this.wiper=noise(820,1.8)
    this.road=noise(340,.62)
    this.intake=noise(160,1.5)
  }

  update(vehicle,sweep,paused,inside) {
    if(!this.context)return
    const set=(p,v)=>p.setTargetAtTime(v,this.context.currentTime,.045)
    const {rpm,throttle,bank,speed}=vehicle
    set(this.master.gain,this.enabled&&!paused?(inside ? .51:.69):0)
    for(const {osc,order} of this.parts)set(osc.frequency,order*rpm/60)
    set(this.exhaust.frequency,138+rpm*.113+throttle*400)
    set(this.engine.gain,.115+rpm*.000016+throttle*.18)
    set(this.intake.filter.frequency,115+rpm*.046)
    set(this.intake.volume.gain,.09+throttle*.3)
    set(this.road.volume.gain,Math.min(.46,speed*.006+bank*.17))
    set(this.wiper.volume.gain,inside?sweep*.039:0)
    set(this.wiper.filter.frequency,440+sweep*720)
  }
}
