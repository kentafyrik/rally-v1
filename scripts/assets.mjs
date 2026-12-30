import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { NodeIO, Logger } from '@gltf-transform/core'
import { compactPrimitive, joinPrimitives, prune, simplifyPrimitive, transformPrimitive } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import { FloatType } from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'

const release = 'https://github.com/kentafyrik/rally-v1/releases/download/v0.1-assets/'
const bmw = 'bmw_3-series_e36_street.glb'
const forest = 'realistic_fir_trees_pack_lods_gameready.glb'
const raw = 'raw_assets/'
const files = readdirSync(raw).filter(file=>/\.(glb|png|jpe?g|exr)$/i.test(file)).sort()
const hash = data => createHash('sha256').update(data).digest('hex')
mkdirSync('.cache', { recursive:true })

function source(name, digest) {
  if (files.includes(name)) return raw+name
  const path = '.cache/'+name
  if (existsSync(path) && hash(readFileSync(path)) === digest) return path
  console.log('Downloading', name)
  // curl honours HTTPS_PROXY on build hosts, including Node 22 runners.
  const bytes = execFileSync('curl',['-fsSL','--retry','3',release+name],{maxBuffer:128*1024*1024})
  if (hash(bytes) !== digest) throw Error('Unexpected checksum for '+name)
  writeFileSync(path, bytes)
  return path
}

const carPath = source(bmw,'2ec48e86f81e709a2ae60421067ff2dda5925d2ec45401e748b0a8281df879a0')
const firPath = source(forest,'9cef248f2f8c7f3609887d36a455ba6036e48c2ab7c17888b7ccb4e6df673927')
const stamp = '.cache/graphics.json'
const version = hash(readFileSync(import.meta.filename))+files.map(f=>f+hash(readFileSync(raw+f))).join()
if (existsSync(stamp) && !process.argv.includes('--force')) {
  const prev = JSON.parse(readFileSync(stamp))
  if (prev.version===version && prev.outputs.every(existsSync)) process.exit(0)
}
const outputs = []
const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR))
await MeshoptSimplifier.ready
for (const [profile,size] of [['mobile',1024],['desktop',2048]]) {
  const dir = 'public/assets/'+profile+'/'
  mkdirSync(dir,{recursive:true})
  console.log(profile)
  await model(carPath,dir+'bmw.glb',size,cockpit)
  await model(firPath,dir+'fir.glb',size,firs)
  await model(raw+'european_road_signs.glb',dir+'signs.glb',size,signs)
  await model(raw+'city_lantern_fbx.glb',dir+'lantern.glb',size,()=>true)
  for (const file of files.filter(f=>/^(Flashlight|Glass)_.*\.png$/i.test(f))) {
    const input = sharp(raw+file)
    const {width} = await input.metadata()
    if (width<=size) writeFileSync(dir+file,readFileSync(raw+file))
    else await input.resize(size).toFile(dir+file)
  }
  for (const name of ['Snow010A','aerial_beach_03','Ice003','Ground103','snow_02']) {
    await surface(name,dir,size)
  }
  outputs.push(...readdirSync(dir).map(f=>dir+f))
}
writeFileSync(stamp,JSON.stringify({version,outputs}))

async function model(path,out,size,select) {
  // Bake the pack's hierarchy once. Runtime instances only need a placement matrix.
  const doc = await io.read(path)
  const root = doc.getRoot()
  const scene = root.listScenes()[0]
  const nodes = root.listNodes().filter(n=>n.getMesh())
  const matrices = nodes.map(n=>n.getWorldMatrix())
  for (const child of scene.listChildren()) scene.removeChild(child)
  const batches = new Map()
  nodes.forEach((node,i)=>{
    const mesh = node.getMesh()
    for (const p of mesh.listPrimitives()) {
      const name = mesh.getName()
      if (!select(name,size)) continue
      compactPrimitive(p)
      transformPrimitive(p,matrices[i])
      let label = name
      if (select===cockpit) {
        label = carPart(name,p,size)
        if (!label) continue
      }
      if (select===firs) {
        const [,tree='1',lod,part] = name.match(/tree(?:_(\d))?_LOD(\d)_([A-Za-z]+)/)
        label = 'Fir'+tree+'L'+lod+(lod==='3'?'Billboard':part)
        transformPrimitive(p,[1,0,0,0,0,1,0,0,0,0,1,0,-({1:0,2:6,7:31,8:33}[tree]),0,10*lod,1])
      }
      if (select===signs) {
        label = name.includes('TurnLeft') ? 'Chevron' : 'Marker'
        const x = matrices[i][12]
        // The painted side faces -Z. Convert centimetres and turn it towards +Z.
        transformPrimitive(p,[-.01,0,0,0,0,.01,0,0,0,0,-.01,0,x*.01,0,0,1])
      }
      if (!batches.has(label)) batches.set(label,[])
      batches.get(label).push(p)
    }
  })
  let triangles=0
  for (const [name,parts] of batches) {
    const p = parts.length===1 ? parts[0] : joinPrimitives(parts)
    triangles+=p.getIndices().getCount()/3
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)))
  }
  if (!triangles) throw Error('No matching meshes in '+path)
  if (select===cockpit) {
    const budget=55000
    if (Math.abs(triangles-budget)>budget*.1) throw Error('Unexpected BMW triangle count: '+triangles)
  }
  await doc.transform(prune())
  for (const tex of root.listTextures()) {
    if (Math.max(...tex.getSize())<=size) continue
    const resized=sharp(tex.getImage()).resize(size,size,{fit:'inside',withoutEnlargement:true})
    const png = tex.getMimeType()==='image/png'
    tex.setImage(await (png ? resized.png() : resized.jpeg({quality:96,chromaSubsampling:'4:4:4'})).toBuffer())
  }
  console.log(out,triangles,'triangles')
  await io.write(out,doc)
}

function firs(name,size) {
  if (name.includes('LOD3')) return size===1024 && /^Christmas tree(_2)?_LOD/.test(name)
  // The closest row contains only the two full-size trees on mobile.
  const lod = size===1024 && /tree_[78]_/.test(name) ? [1,2] : [0,1,2]
  return /^Christmas tree(_[278])?_LOD/.test(name) && lod.some(i=>name.includes('LOD'+i))
}
function signs(name) {
  return /^Warning_(TurnLeft|DistanceMarker1)_/.test(name)
}
function cockpit(name) {
  if (name.startsWith('Object_35.001')) return true // five steering wheel materials
  if (!name.startsWith('E36_coupe_')) return false
  const part=name.slice('E36_coupe_'.length)
  return /^bumper_R_trim_(BMWE36_(black|paint_0|carpet)|mirror)/.test(part)
    || /^(dash|doorpanel|intmirror|hood_logo|gauges|needle_\w+_alpina|signalstalk|sunvisor)_/.test(part)
    || /^(rooflight_standard|vents_new|radio_pioneer|f_obc8|f_obc_display8|shifter|parkingbrake)_/.test(part)
    || /^(seat_F[LR]_(BMWE36|1_m)|cruise_control|gaspedal|clutchpedal|brakepedal)/.test(part)
}
function carPart(name,p,size) {
  // Several unrelated panels (including bonnet and A-pillars) share a single mesh.
  if (name.includes('bumper_R_trim')) {
    const pos = p.getAttribute('POSITION').getArray()
    const idx = p.getIndices().getArray()
    const keep=[]
    for (let i=0;i<idx.length;i+=3) {
      const tri=idx.subarray(i,i+3)
      if (tri.some(v=>pos[v*3+2]>-.55 && pos[v*3+1]>.63)) keep.push(...tri)
    }
    if (!keep.length) return
    p.getIndices().setArray(new Uint32Array(keep))
    compactPrimitive(p)
  }
  const wheel=name.startsWith('Object_35')
  const needle=name.match(/needle_(\w+)_alpina_E36/)
  const part=needle ? needle[1] : wheel?'Wheel': 'Cabin'
  if (p.getIndices().getCount()>750) {
    const ratio = wheel ? 1 : .87
    simplifyPrimitive(p,{simplifier:MeshoptSimplifier,ratio,error:.02})
  }
  return part+'_'+p.getMaterial().getName()+'_'+p.listSemantics().join('')
}

// Accept both ambientCG and Poly Haven naming, preferring the largest source.
async function surface(name,dir,size) {
  const find = map => files.filter(f=>f.startsWith(name+'_') && map.test(f))
    .sort((a,b)=>parseInt(b.match(/(\d+)k/i)?.[1])-parseInt(a.match(/(\d+)k/i)?.[1]))[0]
  const color=find(/_(Color|diff)[_.]/i)
  const normal=find(/_(NormalGL|nor_gl)[_.]/i)
  const rough=find(/_(Roughness|rough)[_.]/i)
  const ao=find(/_AmbientOcclusion/i)
  if (!color || !rough || !normal) throw Error('Missing PBR maps for '+name)
  const dimension=async file=>(await sharp(raw+file).metadata()).width
  const width=Math.min(size,await dimension(color),ao ? await dimension(ao) : size)
  const channel=(file,w)=>sharp(raw+file).resize(w).extractChannel(0).raw().toBuffer()
  if (!ao && width===await dimension(color) && /\.jpe?g$/i.test(color)) {
    writeFileSync(dir+name+'.jpg',readFileSync(raw+color))
  } else {
    const rgb=await sharp(raw+color).resize(width).removeAlpha().raw().toBuffer()
    if (ao) {
      const occlusion=await channel(ao,width)
      for(let i=0;i<rgb.length;i++) rgb[i]*=.65+.35*occlusion[Math.floor(i/3)]/255
    }
    await sharp(rgb,{raw:{width,height:width,channels:3}})
      .jpeg({quality:96,chromaSubsampling:'4:4:4'}).toFile(dir+name+'.jpg')
  }
  let image
  if (normal.endsWith('.exr')) {
    const data=readFileSync(raw+normal)
    const exr=new EXRLoader().setDataType(FloatType).parse(data.buffer.slice(data.byteOffset,data.byteOffset+data.length))
    const bytes=new Uint8ClampedArray(exr.data.length)
    for(let i=0;i<bytes.length;i++) bytes[i]=exr.data[i]*255
    image=sharp(bytes,{raw:{width:exr.width,height:exr.height,channels:4}}).flip()
  } else image=sharp(raw+normal)
  // One linear RGBA sampler per layer for tangent normal and roughness.
  const w=Math.min(size,(await image.metadata()).width)
  const pixels=await image.resize(w).ensureAlpha().raw().toBuffer()
  const alpha=await channel(rough,w)
  for(let i=0;i<alpha.length;i++) pixels[4*i+3]=alpha[i]
  await sharp(pixels,{raw:{width:w,height:w,channels:4}}).png().toFile(dir+name+'_nor.png')
}
