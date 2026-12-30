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
  const target=new T.WebGLRenderTarget(window.innerWidth,window.innerHeight,{
    format:T.RGBAFormat,type:hdr?T.HalfFloatType:T.UnsignedByteType,samples
  })
  const composer=new EffectComposer(renderer,target)
  composer.addPass(new RenderPass(scene,camera))
  const bloom=new UnrealBloomPass(new T.Vector2(target.width,target.height),.19,.32,hdr?1.24:.94)
  for(const rt of [bloom.renderTargetBright,...bloom.renderTargetsHorizontal,...bloom.renderTargetsVertical]) {
    rt.depthBuffer=false
    rt.texture.type=target.texture.type
  }
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  let debug
  if(new URLSearchParams(window.location.search).get('debug')==='1') {
    debug=document.createElement('output')
    debug.id='render-debug'
    document.body.append(debug)
  }
  function resize() {
    const {innerWidth:width,innerHeight:height,devicePixelRatio}=window
    camera.resize(width/height)
    renderer.setPixelRatio(Math.min(devicePixelRatio,2))
    renderer.setSize(width,height,false)
    // Both APIs take CSS pixels and apply the same DPR internally.
    composer.setPixelRatio(renderer.getPixelRatio())
    composer.setSize(width,height)
    if(debug) {
      const canvas=renderer.domElement
      debug.textContent=`${mobile?'mobile':'desktop'} · DPR ${renderer.getPixelRatio()} (device ${devicePixelRatio}) · ${canvas.width}×${canvas.height}`
    }
  }
  resize()
  window.addEventListener('resize',resize)
  return dt=>composer.render(dt)
}
