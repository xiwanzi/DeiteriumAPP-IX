import * as THREE from 'three';
import type { DungeonAssets, SceneData, Vec3 } from './types';
import { blockShape, cube, type BlockBox } from './blockShape.ts';
import { preserveMagnifiedBlockTexels } from './blockAtlas.ts';

export interface VoxelFaceHit { block: Vec3; voxel: Vec3; normal: THREE.Vector3; center: THREE.Vector3; point: THREE.Vector3; state?: string; approximate?: boolean; faceSize?:[number,number] }
export interface VoxelScene { mesh: THREE.Mesh; hitFace: (ray: THREE.Ray) => VoxelFaceHit | null }

/** Lighting preference swaps only the material, preserving the expensive mesh and voxel picking grid. */
export function setVoxelLighting(scene: VoxelScene, enabled: boolean) {
  scene.mesh.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const previous = object.material as THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
    if ((previous instanceof THREE.MeshLambertMaterial) === enabled) return;
    const options = { map:previous.map,color:previous.color,vertexColors:true,side:THREE.DoubleSide,shadowSide:THREE.BackSide,
      alphaTest:previous.alphaTest,transparent:previous.transparent,depthWrite:previous.depthWrite,opacity:previous.opacity };
    object.material=preserveMagnifiedBlockTexels(enabled ? new THREE.MeshLambertMaterial(options) : new THREE.MeshBasicMaterial(options));
    previous.dispose();
  });
}

const AIR = new Set([
  'minecraft:air', 'minecraft:cave_air', 'minecraft:void_air',
  'minecraft:structure_void', 'minecraft:light'
]);

const COLORS: Record<string, string> = {
  'minecraft:stone': '#777b80',
  'minecraft:cobblestone': '#6d7074',
  'minecraft:mossy_cobblestone': '#5e6b58',
  'minecraft:deepslate': '#42474c',
  'minecraft:deepslate_tiles': '#373c41',
  'minecraft:dirt': '#7a5a3c',
  'minecraft:coarse_dirt': '#6c4c32',
  'minecraft:grass_block': '#5d8b45',
  'minecraft:podzol': '#5b4730',
  'minecraft:sand': '#d5c48d',
  'minecraft:red_sand': '#ad6a3d',
  'minecraft:gravel': '#8d8a86',
  'minecraft:water': '#356e9e',
  'minecraft:lava': '#d56822',
  'minecraft:oak_planks': '#a1815a',
  'minecraft:spruce_planks': '#73583a',
  'minecraft:birch_planks': '#c7b98f',
  'minecraft:dark_oak_planks': '#4e3926',
  'minecraft:oak_log': '#6b5434',
  'minecraft:spruce_log': '#493829',
  'minecraft:birch_log': '#d7d3c5',
  'minecraft:oak_leaves': '#4e7d3a',
  'minecraft:spruce_leaves': '#3c5c3a',
  'minecraft:grass': '#5d8b45',
  'minecraft:vine': '#4d7139',
  'minecraft:glass': '#9fc4d4',
  'minecraft:glass_pane': '#9fc4d4',
  'minecraft:white_wool': '#e8e8e8',
  'minecraft:black_wool': '#252525',
  'minecraft:red_wool': '#a53737',
  'minecraft:blue_wool': '#3d4e9e',
  'minecraft:yellow_wool': '#d8c04a',
  'minecraft:green_wool': '#4b6b32',
  'minecraft:stone_bricks': '#7b7d7b',
  'minecraft:mossy_stone_bricks': '#69745f',
  'minecraft:bricks': '#9b5a4a',
  'minecraft:netherrack': '#6b2b2b',
  'minecraft:nether_bricks': '#3e2428',
  'minecraft:blackstone': '#332d35',
  'minecraft:basalt': '#4a4a4f',
  'minecraft:obsidian': '#211d33',
  'minecraft:soul_sand': '#514238',
  'minecraft:quartz_block': '#e3dfd4',
  'minecraft:sandstone': '#d5c48d',
  'minecraft:iron_block': '#c9c9c9',
  'minecraft:gold_block': '#e5c34c',
  'minecraft:diamond_block': '#65d8d0',
  'minecraft:emerald_block': '#4fd174',
  'minecraft:redstone_block': '#a72d2d',
  'minecraft:copper_block': '#b8734d',
  'minecraft:ice': '#91c3e0',
  'minecraft:snow_block': '#f2f4f4',
  'minecraft:glowstone': '#e5c37c',
  'minecraft:sea_lantern': '#c9ded6',
  'minecraft:torch': '#d8b45a',
  'minecraft:chest': '#8a6334',
  'minecraft:bookshelf': '#927650',
  'minecraft:crafting_table': '#8a6334',
  'minecraft:furnace': '#6e6e6e',
  'minecraft:lantern': '#d8b45a'
};

function baseBlock(name: string): string {
  const text = name.trim();
  if (text.startsWith('{')) {
    const quoted = /Name\s*:\s*"([^"]+)"/.exec(text) || /Name\s*:\s*'([^']+)'/.exec(text);
    if (quoted) return quoted[1];
  }
  const bracket = text.indexOf('[');
  return (bracket >= 0 ? text.slice(0, bracket) : text).trim();
}

function isAir(name: string): boolean {
  return AIR.has(baseBlock(name));
}

function colorFor(name: string): THREE.Color {
  const base = baseBlock(name);
  const direct = COLORS[base];
  if (direct) return new THREE.Color(direct);
  let hash = 2166136261;
  for (let i = 0; i < base.length; i++) {
    hash ^= base.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = ((hash >>> 0) % 360) / 360;
  const color = new THREE.Color();
  color.setHSL(hue, 0.28, 0.46);
  return color;
}

export function buildVoxelScene(scene: SceneData, assets: DungeonAssets | null, atlasTexture: THREE.Texture | null, lighting = true, options: {maxY?:number; barriers?:boolean} = {}): VoxelScene {
  const sx = scene.sizeX;
  const sy = scene.sizeY;
  const sz = scene.sizeZ;
  const origin = scene.origin;
  const palette: string[] = [];
  const paletteIndex = new Map<string, number>();
  const grid = new Int32Array(sx * sy * sz);
  grid.fill(-1);
  const globalIndex = (name: string) => {
    let index = paletteIndex.get(name);
    if (index === undefined) {
      index = palette.length;
      palette.push(name);
      paletteIndex.set(name, index);
    }
    return index;
  };
  for (const section of scene.sections) {
    for (let i = 0; i < section.states.length; i++) {
      const x = section.x * 16 + (i % section.sizeX);
      const yz = Math.floor(i / section.sizeX);
      const y = section.y * 16 + (yz % section.sizeY);
      const z = section.z * 16 + Math.floor(yz / section.sizeY);
      if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz || (options.maxY != null && origin.y+y > options.maxY)) continue;
      const state = section.palette[section.states[i]] ?? section.palette[0] ?? 'minecraft:air';
      grid[x + sx * (z + sz * y)] = globalIndex(state);
    }
  }
  const textured = Boolean(assets && atlasTexture);
  const columns = assets?.columns || 1;
  const tileSize = assets?.tileSize || 16;
  const atlasWidth = assets?.atlasWidth || 1;
  const atlasHeight = assets?.atlasHeight || 1;
  const inset = Number(atlasTexture?.userData.blockUvInset ?? .5 / tileSize);
  const facesFor = (name: string) => assets?.blocks[name] || assets?.blocks[baseBlock(name)] || null;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const colorCache = palette.map((name) => colorFor(name));
  const tintCache = palette.map((name) => {
    const tint = facesFor(name)?.tint;
    return tint ? new THREE.Color(tint) : new THREE.Color('#ffffff');
  });
  const shapes = palette.map(name => blockShape(name,baseBlock(name),options.barriers));
  const solidPalette = palette.map((name,i) => !isAir(name) && shapes[i].boxes.length>0);
  const glassIndices:number[]=[];
  const white = new THREE.Color('#ffffff');
  let vertex = 0;

  const blockAt = (x: number, y: number, z: number) => {
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return -1;
    return grid[x + sx * (z + sz * y)];
  };

  const visibleFace=(x:number,y:number,z:number,index:number,bounds:BlockBox,dir:number) => {
    const axis=FACE_AXES[dir], normal=FACE_NORMALS[dir], sign=normal[axis], edge=bounds[axis+(sign>0?3:0)];
    const boundary=edge===(sign>0?1:0);
    const other=boundary ? blockAt(x+normal[0],y+normal[1],z+normal[2]) : index;
    if(other<0 || !solidPalette[other] || (shapes[other].transparent && (!shapes[index].transparent || palette[other]!==palette[index]))) return true;
    const otherBoxes=shapes[other].boxes;
    if(boundary && otherBoxes.length===1 && otherBoxes[0]===cube)return false;
    const adjacent=boundary ? edge-sign : edge;
    return !otherBoxes.some(b => (boundary || b!==bounds) && b[axis+(sign>0?0:3)]===adjacent && [0,1,2].every(i=>i===axis || b[i]<=bounds[i] && b[i+3]>=bounds[i+3]));
  };
  const addFace = (x: number, y: number, z: number, dir: number, color: THREE.Color,
                   tint: THREE.Color, tile: number, bounds:BlockBox, transparent:boolean) => {
    const px = origin.x + x;
    const py = origin.y + y;
    const pz = origin.z + z;
    const corners: number[][] = [
      [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
      [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
      [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
      [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
      [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
      [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]
    ][dir];
    const normal = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]][dir];
    const source = textured ? tint : color;
    const r = source.r;
    const g = source.g;
    const b = source.b;
    for (const corner of corners) {
      positions.push(px + bounds[corner[0]?3:0], py + bounds[corner[1]?4:1], pz + bounds[corner[2]?5:2]);
      normals.push(normal[0], normal[1], normal[2]);
      colors.push(r, g, b);
    }
    if (textured) {
      const col = tile % columns;
      const row = Math.floor(tile / columns);
      const u0 = (col + inset) * tileSize / atlasWidth;
      const u1 = (col + 1 - inset) * tileSize / atlasWidth;
      const v1 = 1 - (row + inset) * tileSize / atlasHeight;
      const v0 = 1 - (row + 1 - inset) * tileSize / atlasHeight;
      const uAxis=dir<2?2:0, vAxis=dir<4?1:2;
      const uMin=bounds[uAxis],uMax=bounds[uAxis+3],vMin=bounds[vAxis],vMax=bounds[vAxis+3];
      const flipU=dir===0 || dir===3, flipV=dir===4;
      const uLeft=flipU?1-uMax:uMin, uRight=flipU?1-uMin:uMax;
      const vBottom=flipV?1-vMax:vMin, vTop=flipV?1-vMin:vMax;
      for(let n=0;n<4;n++)uvs.push(u0+(u1-u0)*(n===0||n===3?uLeft:uRight),v0+(v1-v0)*(n<2?vBottom:vTop));
    }
    (transparent ? glassIndices : indices).push(vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3);
    vertex += 4;
  };

  for (let y = 0; y < sy; y++) {
    for (let z = 0; z < sz; z++) {
      for (let x = 0; x < sx; x++) {
        const index = grid[x + sx * (z + sz * y)];
        if (index < 0) continue;
        const name = palette[index];
        if (!solidPalette[index]) continue;
        const color = colorCache[index];
        const tint = tintCache[index] || white;
        const faces = facesFor(name);
        const tileFor = (dir: number) => !faces ? 0
          : dir === 4 ? faces.top : dir === 5 ? faces.bottom : faces.side;
        for(const bounds of shapes[index].boxes) for(let dir=0;dir<6;dir++) {
          if(visibleFace(x,y,z,index,bounds,dir)) addFace(x,y,z,dir,color,tint,tileFor(dir),bounds,shapes[index].transparent);
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  if (textured) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  const materialOptions = {
    vertexColors: true,
    side: THREE.DoubleSide,
    // Voxel surfaces enclose solid blocks. Back-face shadow casting avoids self-shadow interference on large flat roofs.
    shadowSide: THREE.BackSide,
    map: textured ? atlasTexture : null,
    alphaTest: textured ? 0.5 : 0
  };
  const material = preserveMagnifiedBlockTexels(lighting ? new THREE.MeshLambertMaterial(materialOptions) : new THREE.MeshBasicMaterial(materialOptions));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'voxel-scene';
  mesh.castShadow = true; mesh.receiveShadow = true;
  if (glassIndices.length) {
    const glass = new THREE.BufferGeometry();
    for(const [key,attribute] of Object.entries(geometry.attributes))glass.setAttribute(key,attribute);
    glass.setIndex(glassIndices);glass.computeBoundingSphere();
    const opts = {...materialOptions, transparent:true, depthWrite:false, alphaTest:0, opacity:textured ? 1 : .42};
    const pane = new THREE.Mesh(glass,preserveMagnifiedBlockTexels(lighting ? new THREE.MeshLambertMaterial(opts) : new THREE.MeshBasicMaterial(opts)));
    pane.name='transparent-blocks'; mesh.add(pane);
  }
  return {mesh,hitFace:ray => traceEditingSurface(ray,origin,[sx,sy,sz],(cell,distance) => {
    const [x,y,z]=cell, index=blockAt(x,y,z);
    if (index<0 || !solidPalette[index]) return null;
    const shape=shapes[index], base=[origin.x+x,origin.y+y,origin.z+z];
    let nearest:VoxelFaceHit|null=null, best=Infinity;
    for(const bounds of shape.boxes) for(let dir=0;dir<6;dir++) {
      if(!visibleFace(x,y,z,index,bounds,dir)) continue;
      const normal=FACE_NORMALS[dir], axis=FACE_AXES[dir], sign=normal[axis], speed=ray.direction.getComponent(axis);
      if(Math.abs(speed)<1e-12) continue;
      const plane=base[axis]+bounds[axis+(sign>0?3:0)], t=(plane-ray.origin.getComponent(axis))/speed;
      if(t<distance-1e-7 || t<0 || t>=best) continue;
      const point=ray.at(t,new THREE.Vector3()), local=point.toArray().map((n,i)=>n-base[i]);
      if(local.some((n,i)=>n<bounds[i]-1e-7||n>bounds[i+3]+1e-7)) continue;
      const voxel={x:base[0],y:base[1],z:base[2]}, n=new THREE.Vector3(...normal);
      const center=new THREE.Vector3(...base as [number,number,number]).add(new THREE.Vector3((bounds[0]+bounds[3])/2,(bounds[1]+bounds[4])/2,(bounds[2]+bounds[5])/2));
      center.setComponent(axis,plane+sign*.002);
      nearest={voxel,block:{x:voxel.x+n.x,y:voxel.y+n.y,z:voxel.z+n.z},normal:n,point,center,state:palette[index],approximate:shape.approximate};
      nearest.faceSize=[axis===0 ? bounds[5]-bounds[2] : bounds[3]-bounds[0],axis===1 ? bounds[5]-bounds[2] : bounds[4]-bounds[1]];
      best=t;
    }
    return nearest;
  })};
}

const FACE_NORMALS: [number,number,number][]=[[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]];
const FACE_AXES=[0,0,2,2,1,1];

/** Only visits cells along the ray, then checks their visible model faces. */
function traceEditingSurface(ray:THREE.Ray,origin:Vec3,size:number[],hit:(cell:number[],distance:number)=>VoxelFaceHit|null) {
  const start=[ray.origin.x-origin.x,ray.origin.y-origin.y,ray.origin.z-origin.z], direction=ray.direction.toArray();
  if (ray.direction.lengthSq()<1e-12) return null;
  let enter=0,exit=Infinity;
  for(let axis=0;axis<3;axis++){
    if(Math.abs(direction[axis])<1e-12){if(start[axis]<0||start[axis]>=size[axis])return null; continue;}
    const a=-start[axis]/direction[axis], b=(size[axis]-start[axis])/direction[axis];
    enter=Math.max(enter,Math.min(a,b)); exit=Math.min(exit,Math.max(a,b));
  }
  if(exit<enter)return null;
  const cell=start.map((n,i)=>Math.min(size[i]-1,Math.max(0,Math.floor(n+direction[i]*(enter+1e-7)))));
  const steps=direction.map(n=>n>=0?1:-1),delta=direction.map(n=>Math.abs(n)<1e-12?Infinity:Math.abs(1/n));
  const next=start.map((n,i)=>Number.isFinite(delta[i])?(cell[i]+(steps[i]>0?1:0)-n)/direction[i]:Infinity);
  for(let visited=0;visited<=size[0]+size[1]+size[2]+3;visited++){
    const result=hit(cell,enter); if(result)return result;
    const axis=next[0]<=next[1]&&next[0]<=next[2]?0:next[1]<=next[2]?1:2;
    enter=next[axis]; if(enter>exit+1e-7||!Number.isFinite(enter))return null;
    cell[axis]+=steps[axis];next[axis]+=delta[axis];
    if(cell[axis]<0||cell[axis]>=size[axis])return null;
  }
  return null;
}
