// Optional offline bake for Poly Haven Fir Tree 01, source glTF and .bin together.
// Seven million triangles become three distant silhouettes in one cutout atlas.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import sharp from 'sharp'

const root=process.argv[2]||'../imports/fir'
const data=JSON.parse(readFileSync(join(root,'fir_tree_01_2k.gltf')))
const bytes=readFileSync(join(root,data.buffers[0].uri))
const w=512,h=1024,size=w*3
const atlas=Buffer.alloc(size*h*4)
const depth=new Float32Array(w*h)

function view(index) {
  const a=data.accessors[index],b=data.bufferViews[a.bufferView]
  const Type={5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType]
  return new Type(bytes.buffer,bytes.byteOffset+(b.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1))
}

// Project once down +Z. Keep the foremost branch so overhangs stay dark.
function project(p,scale) {
  const v=view(p.attributes.POSITION),indices=view(p.indices)
  for(let i=0;i<v.length;i+=3) {
    v[i]=w/2+v[i]*scale
    v[i+1]=h-2-v[i+1]*scale
    if(v[i+1]>=0 && v[i+1]<h){
      const id=Math.floor(v[i])+Math.floor(v[i+1])*w
      depth[id]=Math.max(depth[id],v[i+2])
    }
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3
    const x=v[a],y=v[a+1],u=v[b]-x,r=v[b+1]-y,s=v[c]-x,t=v[c+1]-y
    const det=u*t-r*s
    if(Math.abs(det)<.65)continue
    const right=Math.ceil(Math.max(x,v[b],v[c])),bottom=Math.min(h,Math.ceil(Math.max(y,v[b+1],v[c+1])))
    for(let j=Math.floor(Math.min(y,v[b+1],v[c+1]));j<bottom;j++){
      for(let k=Math.floor(Math.min(x,v[b],v[c]));k<right;k++){
        const q=((k+.5-x)*t-(j+.5-y)*s)/det,f=((j+.5-y)*u-(k+.5-x)*r)/det
        if(q<0||f<0||q+f>1)continue
        const id=j*w+k
        depth[id]=Math.max(depth[id],(1-q-f)*v[a+2]+q*v[b+2]+f*v[c+2])
      }
    }
  }
}

for(const [i,mesh] of data.meshes.entries()){
  depth.fill(-10)
  const height=Math.max(...mesh.primitives.map(p=>data.accessors[p.attributes.POSITION].max[1]))
  for(const p of mesh.primitives)project(p,(h-16)/height)
  for(let j=0;j<depth.length;j++){
    if(depth[j]<-5)continue
    const offset=4*(i*w+Math.floor(j/w)*size+j%w)
    // Accumulate frost where a branch is exposed from above.
    const rise=depth[j]-depth[j-5*w]
    const luma=32+Math.round(11*depth[j]+(rise>.14 ? 64:0))
    atlas[offset]=luma
    atlas[offset+1]=luma+9
    atlas[offset+2]=luma+14
    atlas[offset+3]=255
  }
}
await sharp(atlas,{raw:{width:size,height:h,channels:4}}).resize(768,512)
  .png({palette:true,colours:80,dither:0}).toFile('public/winter/crowns.png')
