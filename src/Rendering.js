import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { NightOutput } from './NightOutput.js'

const modes={auto:'Авто',ultra:'Ultra',fps:'Плавность'}
const caps=[2,2,2,2.5,3]

// Spend spare frame time gradually. Back off faster than we upgrade, and
// don't repeatedly retry a setting that the device just had trouble running.
export class Quality {
  constructor(mobile,mode) {
    this.mobile=mobile
    this.select(mode)
  }

  select(mode) {
    this.mode=mode
    this.level=mode==='ultra'?4:mode==='fps'?0:2
    this.cooldown=0
    this.reset()
  }

  reset() {
    this.fast=this.slow=0
  }

  measure(fps,deviceDpr) {
    if(!this.mobile || this.mode!=='auto')return
    this.cooldown=Math.max(0,this.cooldown-1)
    this.slow=fps<50?this.slow+1:0
    this.fast=fps>=58?this.fast+1:0
    if(this.level>0 && this.slow>=3) {
      this.level--
      this.cooldown=30
      this.reset()
    } else if(!this.cooldown && this.fast>=12 && this.level<4 &&
              (this.level<2 || deviceDpr>caps[this.level])) {
      this.level++
      this.reset()
    }
  }
}

export function rendering(renderer,scene,camera,mobile,mode='auto',lights,motion) {
  const gl=renderer.getContext()
  const hdr=renderer.extensions.has('EXT_color_buffer_float') ||
    renderer.extensions.has('EXT_color_buffer_half_float')
  const counts=gl.getInternalformatParameter(gl.RENDERBUFFER,hdr?gl.RGBA16F:gl.RGBA8,gl.SAMPLES)??[]
  const depth=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,gl.SAMPLES)??[]
  const msaa=Math.max(0,...counts.filter(n=>n<=4 && depth.includes(n)))
  const quality=new Quality(mobile,mode)
  const canvas=renderer.domElement
  const target=new T.WebGLRenderTarget(canvas.clientWidth,canvas.clientHeight,{
    format:T.RGBAFormat,type:hdr?T.HalfFloatType:T.UnsignedByteType,resolveDepthBuffer:false
  })
  const composer=new EffectComposer(renderer,target)
  composer.addPass(new RenderPass(scene,camera))
  const bloom=new UnrealBloomPass(new T.Vector2(target.width,target.height),.39,.54,.92)
  // At the stock cutoff the last tap still has over half the centre weight.
  // Taper each kernel before its edge to keep distant lamp glows round.
  for(const material of bloom.separableBlurMaterials) {
    const weights=material.uniforms.gaussianCoefficients.value
    for(let i=0;i<weights.length;i++)weights[i]=Math.exp(-2.8*(i/(weights.length-1))**2)
  }
  for(const rt of [bloom.renderTargetBright,...bloom.renderTargetsHorizontal,...bloom.renderTargetsVertical]) {
    rt.depthBuffer=false
    rt.texture.type=target.texture.type
  }
  composer.addPass(bloom)
  const output=new NightOutput(camera,lights,target.texture.type,motion,mobile)
  composer.addPass(output)

  const debug=new URLSearchParams(window.location.search).get('debug')==='1'
  let meter,elapsed=0,frames=0,fps=0,warmup=true
  let cssWidth=0,cssHeight=0,resizePending=false
  function report() {
    if(!meter || meter.hidden)return
    const line=`${fps||'…'} FPS · ${modes[quality.mode]}`
    meter.textContent=debug ? line+` · MSAA ${composer.readBuffer.samples}× · ${mobile?'mobile':'desktop'}\n`+
      `DPR ${renderer.getPixelRatio()} (device ${window.devicePixelRatio}) · ${cssWidth}×${cssHeight} → ${canvas.width}×${canvas.height}` : line
  }
  function showMeter(enabled) {
    if(enabled && !meter) {
      meter=document.createElement('div')
      meter.id='render-debug'
      document.body.append(meter)
    }
    if(meter)meter.hidden=!enabled
    report()
  }
  function resetTiming() {
    frames=elapsed=fps=0
    warmup=true
    quality.reset()
  }
  function resize() {
    resizePending=false
    // Safari can report the old portrait innerWidth during rotation.
    // Camera and buffers must both follow the size actually laid out by CSS.
    const width=canvas.clientWidth,height=canvas.clientHeight
    if(!width || !height)return
    cssWidth=width
    cssHeight=height
    const samples=quality.level>0?msaa:0
    const buffer=composer.readBuffer
    const mist=!!lights && quality.level>=2
    if(buffer.samples!==samples || !!buffer.depthTexture!==mist) {
      buffer.dispose()
      buffer.samples=samples
      buffer.resolveDepthBuffer=mist
      buffer.depthTexture=mist?new T.DepthTexture(buffer.width,buffer.height):null
    }
    camera.resize(width/height)
    const dpr=Math.min(window.devicePixelRatio,caps[quality.level])
    if(renderer.getPixelRatio()!==dpr)renderer.setPixelRatio(dpr)
    renderer.setSize(width,height,false)
    composer.setPixelRatio(renderer.getPixelRatio())
    composer.setSize(width,height)
    bloom.enabled=quality.level>=2
    // Reduce only the glow pyramid. Scene colour and output stay full resolution.
    const scale=mobile ? .5 : .7
    bloom.setSize(width*dpr*scale,height*dpr*scale)
    resetTiming()
    report()
  }
  function syncSize() {
    resizePending=false
    if(canvas.clientWidth!==cssWidth || canvas.clientHeight!==cssHeight ||
       renderer.getPixelRatio()!==Math.min(window.devicePixelRatio,caps[quality.level]))resize()
  }
  function measure(dt) {
    if(warmup) {
      warmup=false
      return
    }
    if(dt<=0)return
    frames++
    elapsed+=dt
    if(elapsed<1)return
    fps=Math.round(frames/elapsed)
    frames=elapsed=0
    const last=quality.level
    quality.measure(fps,window.devicePixelRatio)
    if(quality.level!==last)resize()
    else {
      syncSize()
      report()
    }
  }
  function render(dt) {
    // Resizing clears the canvas, so perform it before drawing this frame.
    if(resizePending)syncSize()
    measure(dt)
    if(!bloom.enabled && !composer.readBuffer.samples)renderer.render(scene,camera)
    else composer.render(dt)
  }
  render.configure=(next,showFps)=>{
    if(next!==quality.mode) {
      quality.select(next)
      resize()
    }
    showMeter(debug||showFps)
  }
  render.resetTiming=resetTiming
  render.quality=quality
  render.samples=()=>composer.readBuffer.samples
  resize()
  showMeter(debug)
  const scheduleResize=()=>{resizePending=true}
  window.addEventListener('resize',scheduleResize)
  window.addEventListener('pageshow',scheduleResize)
  window.visualViewport?.addEventListener('resize',scheduleResize)
  if(window.ResizeObserver)new window.ResizeObserver(scheduleResize).observe(canvas)
  return render
}
