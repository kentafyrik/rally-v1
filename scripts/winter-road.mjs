// Offline source bake. Usage: node scripts/winter-road.mjs /path/to/imports
// Assets remain in source coordinates, in metres. Only the resulting tiled
// material maps & compact shoulder profiles are needed by the browser.
import { NodeIO,Logger } from '@gltf-transform/core'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'


const root=process.argv[2]
const target='public/winter/road'
mkdirSync(target,{recursive:true})
const file=name=>join(root,name)
const clamp=x=>Math.max(0,Math.min(1,x))
const mix=(a,b,t)=>a+(b-a)*t
const byte=x=>Math.round(clamp(x)*255)
const smooth=x=>clamp(x)**2*(3-2*clamp(x))

// Orthographic scan projection. Keep the topmost surface at each texel.
// Vertex UVs preserve the scan's original texture across atlas seams.
async function project(name,box,W,H,angle=0,zUp=false){
  const io=new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR))
  const dataFile=await io.readAsJSON(file(name))
  // This scan predates glTF's metal-roughness workflow. Only its diffuse
  // map is needed. Resolve that slot before passing to the GLTF reader.
  if(dataFile.json.extensionsRequired?.includes('KHR_materials_pbrSpecularGlossiness')){
    for(const m of dataFile.json.materials)m.pbrMetallicRoughness={baseColorTexture:m.extensions.KHR_materials_pbrSpecularGlossiness.diffuseTexture}
    dataFile.json.extensionsRequired=[]
  }
  const doc=await io.readJSON(dataFile)
  const texture=doc.getRoot().listMaterials()[0].getBaseColorTexture() ?? doc.getRoot().listTextures()[0]
  const {data,info}=await sharp(texture.getImage()).greyscale().raw().toBuffer({resolveWithObject:true})
  const height=new Float32Array(W*H).fill(-Infinity)
  const color=new Float32Array(W*H)
  const [cx,cy,w,h]=box
  const c=Math.cos(angle),s=Math.sin(angle)
  for(const mesh of doc.getRoot().listMeshes()) for(const prim of mesh.listPrimitives()){
    const p=prim.getAttribute('POSITION').getArray(),uv=prim.getAttribute('TEXCOORD_0').getArray()
    const idx=prim.getIndices().getArray()
    const pos=new Float32Array(p.length)
    for(let k=0;k<p.length;k+=3){
      const x=p[k],y=zUp?p[k+1]:-p[k+2]
      pos[k]=((x*c-y*s-cx)/w+.5)*W-.5
      pos[k+1]=((x*s+y*c-cy)/h+.5)*H-.5
      pos[k+2]=zUp?p[k+2]:p[k+1]
    }
    for(let k=0;k<idx.length;k+=3){
      const a=idx[k],b=idx[k+1],d=idx[k+2]
      const x=pos[a*3],y=pos[a*3+1]
      const u=pos[b*3]-x,v=pos[b*3+1]-y,m=pos[d*3]-x,n=pos[d*3+1]-y
      const det=u*n-v*m
      if(Math.abs(det)<1e-7)continue
      const i0=Math.max(0,Math.ceil(x+Math.min(0,u,m)))
      const i1=Math.min(W-1,x+Math.max(0,u,m))
      const j0=Math.max(0,Math.ceil(y+Math.min(0,v,n)))
      const j1=Math.min(H-1,y+Math.max(0,v,n))
      for(let j=j0;j<=j1;j++) for(let i=i0;i<=i1;i++){
        const t=((i-x)*n-(j-y)*m)/det
        const r=((j-y)*u-(i-x)*v)/det
        const q=1-t-r
        if(Math.min(q,r,t)<-1e-5)continue
        const l=i+j*W,h=q*pos[a*3+2]+t*pos[b*3+2]+r*pos[d*3+2]
        if(h<=height[l]) continue
        height[l]=h
        const sx=Math.floor((q*uv[2*a]+t*uv[2*b]+r*uv[2*d])*info.width)
        const sy=Math.floor((q*uv[2*a+1]+t*uv[2*b+1]+r*uv[2*d+1])*info.height)
        color[l]=(data[sx+sy*info.width]??160)/255
      }
    }
  }
  return {height,color,W,H}
}

// Files contain linear data. RG tangent normal, B linear monochrome albedo,
// A roughness. Keep alpha well above zero through WebP decoding and mipping.
function pixels(name,W,H,pixel) {
  const data=Buffer.alloc(W*H*4)
  for(let y=0;y<H;y++) for(let x=0;x<W;x++){
    const i=x+(H-1-y)*W
    const [nx,ny,brightness,roughness]=pixel(x,y,i)
    data[4*i]=byte(.5+.5*nx)
    data[4*i+1]=byte(.5+.5*ny)
    data[4*i+2]=byte(brightness)
    data[4*i+3]=byte(roughness)
  }
  return sharp(data,{raw:{width:W,height:H,channels:4}}).webp({lossless:true}).toFile(join(target,name+'.webp'))
}

async function layer(prefix,size){
  const result={}
  for(const [map,suffix] of Object.entries({diff:'Color',nor_gl:'NormalGL',rough:'Roughness',disp:'Displacement',ao:null})){
    const poly=prefix!=='Snow005'
    if(!poly&&!suffix)continue
    const source=poly?file(prefix+'_'+map+'_4k.png'):
      file('Snow005_4K-PNG_'+suffix+'.png')
    const image=sharp(source).resize(size,size).removeAlpha()
    if(map!=='nor_gl')image.greyscale()
    result[map]=await image.raw().toBuffer()
  }
  const mean=k=>{
    let sum=0
    for(let i=k;i<result.nor_gl.length;i+=3)sum+=result.nor_gl[i]
    return sum/(size*size)
  }
  result.x=mean(0);result.y=mean(1)
  return result
}

async function grain(){
  const size=1024
  for(const [name,prefix] of [['packed','snow_floor'],['powder','Snow005']]){
    const field=await layer(prefix,size)
    await pixels(name,size,size,(x,y,i)=>{
      const nx=(field.nor_gl[i*3]-field.x)/127
      const ny=(field.nor_gl[i*3+1]-field.y)/127
      const light=(field.diff[i]/255)*((field.ao?.[i]??255)/255)
      const rough=field.rough[i]/255
      const depth=field.disp[i]/255
      if(name==='packed')return [nx,ny,.45+(light-.4)*1.95+(depth-.8)*.5,.52+rough*.25]
      return [nx,ny,.78+(light-.8)*.7+(depth-.5)*.3,.66+.33*rough]
    })
  }
}
if(!process.argv.includes('--scans'))await grain()

// Lap the two ends of each scan over 1/8th of its length. Horizontal
// repeats are only used across neighbours in the same snowy material.
function sample(scan,x,y){
  const {W,H,color,height}=scan
  const B=H/9,N=H-B
  const i=Math.max(1,Math.min(W-2,x))+y*W
  function value(channel){
    const a=Number.isFinite(channel[i])?channel[i]:0
    return y>=B ? a : mix(Number.isFinite(channel[i+W*N])?channel[i+W*N]:a,a,smooth(y/B))
  }
  return [value(color),value(height)]
}
function relief(name,W,field,lateral,longitudinal){
  const {lum,rough,z}=field
  const N=z.length/W
  return pixels(name,W,N,(x,y)=>{
    const k=x+y*W
    const nx=(z[k+(x? -1:W-1)]-z[k+(x===W-1?1-W:1)])*lateral
    const ny=(z[(k+W*(N-1))%z.length]-z[(k+W)%z.length])*longitudinal
    const scale=Math.sqrt(1+nx*nx+ny*ny)
    return [nx/scale,ny/scale,lum[k],rough[k]]
  })
}
function grid(W,N){
  return {z:new Float32Array(N*W),lum:new Float32Array(N*W),rough:new Float32Array(N*W)}
}
async function road(){
  const W=1024,N=2048,B=N/8
  // Align the long axis of each scan, then reduce street footprint to
  // a common width. The ice image supplies multiple fine tyre stripes.
  const r=await project('snow_road_01.glb',[-.49,.05,3.8,12.1],W,N+B,-.036)
  const ice=await project('long_frozen_street_-_pbr 2.glb',[.085,-1.2,1.44,9.6],W,N+B,0,true)
  const mark=await layer('snow_05',W)
  const result=grid(W,N)
  for(let y=0;y<N;y++)for(let x=0;x<W;x++){
    const i=y*W+x
    const [color,h]=sample(r,x,y)
    const grain=sample(ice,x,y)[0]
    const u=x/W-.5
    const d=Math.abs(Math.abs(u)-.193)
    // Keep the tread legible at lower mips. The compressed snow darkens
    // across the tyre, with narrow, irregular strips of ice in its wake.
    const strip=smooth(1-d/.081)
    const tyre=smooth((.051-d+(grain-.5)*.014)/.025)
    const wall=smooth(1-Math.abs(d-.052)/.021)
    const side=smooth((Math.abs(u)-.28)/.2)
    const j=Math.floor(W*(2.5+Math.sign(u)*(.36+(Math.abs(u)-.193)*2.95))%W)
      +((W-1-y*7)&(W-1))*W
    const track=(mark.diff[j]/255-.62)+.54*(mark.ao[j]/255-.7)
    const wear=smooth((color-.28)*2)
    const iceBand=smooth(1-Math.abs(d-.019-.004*Math.sin(y*10*Math.PI/N))/.011)
    const snow=.26+.46*wear+.24*grain
    const tread=.21+.20*grain+.36*track
    result.lum[i]=mix(mix(snow,tread,tyre)+.14*wall,.69,side)
    result.rough[i]=mix(.46+.2*wear+.20*grain,
      .26+.22*grain+.10*mark.rough[j]/255-.20*iceBand,tyre)
    result.z[i]=(1-side)*(Math.min(.1,Math.max(-.08,h+.14))*.58
      +strip*.015*(mark.disp[j]/255-.5)-.018*tyre+.012*wall)
  }
  await relief('ruts',W,result,104,84)
}
async function banks(){
  const W=384,N=1024,B=N/8,overlap=64
  const edge=await project('snow_pile_on_path_edge.glb',[.49,.11,.385,3.79],W+overlap,N+B,-.045)
  const top=await project('snow_road_03.glb',[.415,-.29,.79,2.94],W+overlap,N+B,Math.PI/2-.10,true)
  // Lap both axes so the narrow plough scan can tile across the berm at
  // its original aspect ratio instead of stretching over the entire bank.
  function patch(source,x,y){
    const a=sample(source,x,y)
    if(x>=overlap)return a
    const b=sample(source,x+W,y),t=smooth(x/overlap)
    return [mix(b[0],a[0],t),mix(b[1],a[1],t)]
  }
  const data=grid(W,N)
  for(let y=0;y<N;y++)for(let x=0;x<W;x++){
    const i=y*W+x
    const [e,eh]=patch(edge,x,y)
    const [t,th]=patch(top,x,y)
    data.z[i]=.20*eh+.29*th
    data.lum[i]=.73+1.12*(e-.72)+.82*(t-.57)
    data.rough[i]=.65+.18*e
  }
  await relief('banks',W,data,194,143)
}
if(!process.argv.includes("--banks"))await road()
if(!process.argv.includes('--skip-banks'))await banks()
