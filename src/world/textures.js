import * as T from 'three'

export function filtered(map) {
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.anisotropy = 8
  map.needsUpdate = true
  return map
}

export function randomSequence(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
}

// Periodic value noise. Every octave wraps at both edges of a texture tile.
export function noiseField(seed) {
  const random = randomSequence(seed)
  const grid = Float32Array.from({ length: 65536 }, () => random() - .5)
  const smooth = t => t*t*(3-2*t)
  return (u, v, w, h = w) => {
    const x = u*w, y = v*h, i = Math.floor(x), j = Math.floor(y)
    const a = smooth(x-i), b = smooth(y-j)
    const l = i % w & 255, r = (i+1) % w & 255
    const t = (j % h & 255) << 8, d = ((j+1) % h & 255) << 8
    return (grid[t+l]*(1-a) + grid[t+r]*a)*(1-b) + (grid[d+l]*(1-a) + grid[d+r]*a)*b
  }
}

export function snowMaterial(mobile) {
  const size = mobile ? 512 : 1024
  const n = noiseField(13), rand = randomSequence(50)
  const color = new Uint8ClampedArray(size*size*4)
  const normal = new Uint8ClampedArray(color.length)
  const height = new Float32Array(size*size)
  for (let j=0; j<size; j++) {
    const v = j/size
    const bend = .12*n(0,v,1,3) + .03*n(0,v,1,13)
    for (let i=0; i<size; i++) {
      const u = i/size, k = j*size+i, p = 4*k
      const broad = n(u,v,8,12), grit = rand()-.5, ice = n(u,v,52,64)
      const scratch = n(u,v,236,12), detail = n(u,v,156,211)
      const x = (u-.5)*14 + bend + .07*ice
      let rut = 0
      for (const lane of [-2.65,-1.05,-.77,.77,1.05,2.65]) {
        const delta = x-lane
        rut += Math.exp(-delta*delta*18) * (Math.abs(lane)<1 ? .98 : .6)
      }
      const road = 1 - T.MathUtils.smoothstep(Math.abs(x)+broad*.45, 4.1, 5.5)
      const polished = T.MathUtils.clamp(rut*(.83 + scratch*.52 + ice*.25),0,1)
      const value = 222 + 29*broad + 24*ice + 23*detail + 33*grit
        - road*(28 + 57*polished + scratch*27 + n(u,v,70,4)*24)
      color[p] = value*.93
      color[p+1] = value*.97
      color[p+2] = value
      color[p+3] = 255
      normal[p+3] = 255
      height[k] = (grit*.18 + detail*.27 + ice*.5 + scratch*.27)*(1-.68*polished) - .7*polished
      normal[p+2] = 248
    }
  }
  const roughness = new Uint8Array(color.length)
  for (let k=0; k<height.length; k++) {
    const p = k*4
    normal[p] = 128 + (height[k]-height[k%size === size-1 ? k-size+1 : k+1])*85
    normal[p+1] = 128 + (height[k]-height[(k+size)%height.length])*85
    roughness[p+1] = T.MathUtils.clamp(245 + height[k]*200, 65, 255)
    roughness[p+3] = 255
  }
  function texture(bytes) {
    const map = new T.DataTexture(new Uint8Array(bytes.buffer),size,size)
    map.wrapS = map.wrapT = T.RepeatWrapping
    return filtered(map)
  }
  const map = texture(color)
  map.colorSpace = T.SRGBColorSpace
  return new T.MeshStandardMaterial({ map, roughnessMap:texture(roughness),
    normalMap:texture(normal), vertexColors:true, roughness:1, metalness:.035 })
}
