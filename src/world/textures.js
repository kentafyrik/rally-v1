import * as T from 'three'

// Shared by the airborne points and the flakes melting on the windshield.
let sprite
export function snowSprite() {
  if(sprite)return sprite
  sprite=document.createElement('canvas')
  sprite.width=sprite.height=64
  const ctx=sprite.getContext('2d')
  const alpha=ctx.createRadialGradient(32,32,0,32,32,32)
  alpha.addColorStop(0,'white')
  alpha.addColorStop(.3,'rgba(255,255,255,.85)')
  alpha.addColorStop(.65,'rgba(255,255,255,.28)')
  alpha.addColorStop(1,'rgba(255,255,255,0)')
  ctx.fillStyle=alpha
  ctx.fillRect(0,0,64,64)
  return sprite
}

export function filtered(map,anisotropy=1) {
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.anisotropy = anisotropy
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
