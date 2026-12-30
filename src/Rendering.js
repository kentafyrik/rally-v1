import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

export function rendering(renderer,scene,camera,mobile) {
  const gl=renderer.getContext()
  const hdr=renderer.extensions.has('EXT_color_buffer_float') ||
    renderer.extensions.has('EXT_color_buffer_half_float')
  const samples=mobile ? 0 : gl.getInternalformatParameter(gl.RENDERBUFFER,
    hdr?gl.RGBA16F:gl.RGBA8,gl.SAMPLES).find(n=>n<=4) || 0
  const target=new T.WebGLRenderTarget(1,1,{type:hdr?T.HalfFloatType:T.UnsignedByteType,samples})
  // Composer stays at pixel ratio 1 and receives actual device pixels, once.
  const composer=new EffectComposer(renderer,target)
  composer.addPass(new RenderPass(scene,camera))
  const bloom=new UnrealBloomPass(new T.Vector2(64,64),.19,.32,hdr?1.24:.94)
  for(const rt of [bloom.renderTargetBright,...bloom.renderTargetsHorizontal,...bloom.renderTargetsVertical]) {
    rt.depthBuffer=false
    rt.texture.type=target.texture.type
  }
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  const buffer=new T.Vector2()
  let cap=mobile?1.5:2
  let elapsed=0,frames=0,stable=0
  function resize() {
    camera.resize(innerWidth/innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,cap))
    renderer.setSize(innerWidth,innerHeight,false)
    renderer.getDrawingBufferSize(buffer)
    composer.setSize(buffer.x,buffer.y)
    elapsed=frames=stable=0
  }
  resize()
  window.addEventListener('resize',resize)
  return dt=>{
    composer.render(dt)
    if(!mobile || !dt)return
    elapsed+=dt
    frames++
    if(elapsed<2)return
    const fps=frames/elapsed
    elapsed=frames=0
    stable=fps>=58?stable+1:0
    if(fps<48 && cap>1 && renderer.getPixelRatio()>1) {
      cap-=.25
      resize()
    } else if(stable>=5 && cap<1.5) {
      cap+=.25
      resize()
    }
  }
}
