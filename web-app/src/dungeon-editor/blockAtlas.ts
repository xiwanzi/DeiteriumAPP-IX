import { ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, type Material } from 'three';
import type { DungeonAssets } from './types';

export interface AtlasMip { data: Uint8Array<ArrayBuffer>; width: number; height: number }
const linear = Float64Array.from({ length: 256 }, (_, value) => {
  const s = value / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
});
const encoded = (value: number) => Math.round(255 * (value <= .0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - .055));

/** Every mip has an extruded half-tile border. The final level keeps a 2x2 constant-color cell per block. */
export function blockAtlasMips(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, tileSize: number): AtlasMip[] {
  if (!Number.isInteger(tileSize) || tileSize < 1 || (tileSize & (tileSize - 1)) !== 0
    || width % tileSize || height % tileSize || width < 1 || height < 1 || rgba.length !== width * height * 4)
    throw new Error('方块图集尺寸与纹理分块不一致。');
  const levels: AtlasMip[] = [];
  let pixels: Uint8Array | Uint8ClampedArray = rgba;
  for (let tile = tileSize; ; tile /= 2) {
    // DataTexture uploads raw rows without the DOM-image Y flip. Preserve the existing atlas UV orientation explicitly.
    const paddedWidth = width * 2, paddedHeight = height * 2, pitch = tile * 2;
    const flipped = new Uint8Array(paddedWidth * paddedHeight * 4);
    for (let y = 0; y < paddedHeight; y++) for (let x = 0; x < paddedWidth; x++) {
      const sx = Math.floor(x / pitch) * tile + Math.min(tile - 1, Math.max(0, Math.floor(x % pitch - tile / 2)));
      const sy = Math.floor(y / pitch) * tile + Math.min(tile - 1, Math.max(0, Math.floor(y % pitch - tile / 2)));
      const source = (sy * width + sx) * 4, target = ((paddedHeight - 1 - y) * paddedWidth + x) * 4;
      flipped.set(pixels.subarray(source, source + 4), target);
    }
    levels.push({ data: flipped, width: paddedWidth, height: paddedHeight });
    if (tile === 1) break;
    const nextWidth = width / 2, nextHeight = height / 2, next = new Uint8Array(nextWidth * nextHeight * 4);
    for (let y = 0; y < nextHeight; y++) for (let x = 0; x < nextWidth; x++) {
      let alpha = 0, red = 0, green = 0, blue = 0;
      for (let oy = 0; oy < 2; oy++) for (let ox = 0; ox < 2; ox++) {
        const at = ((y * 2 + oy) * width + x * 2 + ox) * 4, a = pixels[at + 3];
        alpha += a; red += linear[pixels[at]] * a; green += linear[pixels[at + 1]] * a; blue += linear[pixels[at + 2]] * a;
      }
      const at = (y * nextWidth + x) * 4;
      if (alpha) { next[at] = encoded(red / alpha); next[at + 1] = encoded(green / alpha); next[at + 2] = encoded(blue / alpha); }
      next[at + 3] = Math.round(alpha / 4);
    }
    pixels = next; width = nextWidth; height = nextHeight;
  }
  return levels;
}

export function blockAtlasTexture(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, tileSize: number, anisotropy = 1): DataTexture {
  const levels = blockAtlasMips(rgba, width, height, tileSize);
  const texture = new DataTexture(levels[0].data, levels[0].width, levels[0].height);
  texture.name = 'block-atlas-mipmapped';
  texture.mipmaps = levels;
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = Math.min(4, Math.max(1, anisotropy));
  texture.userData.blockUvInset = .25;
  texture.generateMipmaps = false;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** Keep original texels crisp under magnification, while retaining trilinear/anisotropic minification. */
export function preserveMagnifiedBlockTexels<T extends Material>(material: T): T {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec2 atlasSize = vec2(textureSize(map, 0));
        vec2 uvDx = dFdx(vMapUv), uvDy = dFdy(vMapUv);
        vec2 atlasPixels = vMapUv * atlasSize;
        float footprint = max(length(uvDx * atlasSize), length(uvDy * atlasSize));
        vec4 sampledDiffuseColor;
        if (footprint <= 1.0) {
          sampledDiffuseColor = texelFetch(map, ivec2(floor(atlasPixels)), 0);
        } else {
          sampledDiffuseColor = textureGrad(map, vMapUv, uvDx, uvDy);
        }
        diffuseColor *= sampledDiffuseColor;
      #endif
    `);
  };
  material.customProgramCacheKey = () => 'block-native-magnification-v1';
  return material;
}

export async function loadBlockAtlas(url: string, assets: DungeonAssets, signal: AbortSignal, anisotropy = 1): Promise<DataTexture> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('无法读取方块纹理图集。');
  const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none' });
  try {
    if (bitmap.width !== assets.atlasWidth || bitmap.height !== assets.atlasHeight) throw new Error('方块图集版本不匹配，请刷新场景。');
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('浏览器无法生成方块缩小纹理。');
    context.drawImage(bitmap, 0, 0);
    return blockAtlasTexture(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, assets.tileSize, anisotropy);
  } finally { bitmap.close(); }
}
