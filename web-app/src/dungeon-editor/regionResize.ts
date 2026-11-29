import { Plane, Raycaster, Vector2, Vector3, Vector4, type Matrix4, type Camera } from 'three';
import type { Region, Vec3 } from './types';

export interface RegionFace {
  axis: keyof Vec3;
  side: 'min' | 'max';
}

export const REGION_FACES: readonly RegionFace[] = (['x', 'y', 'z'] as const).flatMap(axis => [
  { axis, side: 'min' as const }, { axis, side: 'max' as const }
]);

export function supportsFace(region: Region, { axis }: RegionFace) {
  return !region.unplaced && (region.type !== 'PLANE' || region.min[axis] !== region.max[axis]);
}

export function moveRegionFace(region: Region, face: RegionFace, distance: number): Region {
  if (!Number.isFinite(distance) || !supportsFace(region, face)) return region;
  const blocks = Math.sign(distance) * Math.floor(Math.abs(distance) + 0.5);
  const { axis, side } = face;
  const coordinate = region[side][axis] + (side === 'max' ? blocks : -blocks);
  const bounded = Math.min(2147483647, Math.max(-2147483648, coordinate));
  const span = region.type === 'PLANE' ? 1 : 0;
  let next = bounded;
  if (region.type !== 'POINT') {
    next = side === 'max' ? Math.max(region.min[axis] + span, bounded)
      : Math.min(region.max[axis] - span, bounded);
  }
  if (next === region[side][axis]) return region;
  const endpoint = { ...region[side], [axis]: next };
  return region.type === 'POINT' ? { ...region, min: endpoint, max: { ...endpoint } }
    : { ...region, [side]: endpoint };
}

/** Move both inclusive corners by the same snapped offset, including at the integer boundary. */
export function translateRegion(region: Region, offset: Vec3): Region {
  if (region.unplaced || !Object.values(offset).every(Number.isFinite)) return region;
  const min = { ...region.min }, max = { ...region.max };
  for (const axis of ['x', 'y', 'z'] as const) {
    const snapped = Math.sign(offset[axis]) * Math.floor(Math.abs(offset[axis]) + .5);
    const delta = Math.max(-2147483648 - min[axis], Math.min(2147483647 - max[axis], snapped));
    min[axis] += delta;
    max[axis] += delta;
  }
  return min.x === region.min.x && min.y === region.min.y && min.z === region.min.z ? region : { ...region, min, max };
}

function regionCenter(region: Region): Vector3 {
  return new Vector3((region.min.x + region.max.x + 1) / 2,
    (region.min.y + region.max.y + 1) / 2, (region.min.z + region.max.z + 1) / 2);
}

export function projectRegionCenter(region: Region, matrix: Matrix4, width: number, height: number) {
  return projectAxis(regionCenter(region), 'y', 1, matrix, width, height);
}

/** Freeze the camera-facing drag plane at pointer-down; the screen delta stays attached to the initial grab. */
export function regionTranslationDrag(region: Region, camera: Camera, width: number, height: number,
                                      x: number, y: number, vertical: boolean, freeMove = false): ((dx: number, dy: number) => Vec3 | null) | null {
  if (!width || !height) return null;
  const frozen = camera.clone();
  frozen.updateMatrixWorld();
  if (vertical) {
    const matrix = frozen.projectionMatrix.clone().multiply(frozen.matrixWorldInverse);
    const projection = projectRegionCenter(region, matrix, width, height);
    return projection ? (dx, dy) => {
      const distance = faceDragDistance(projection, dx, dy);
      return distance == null ? null : { x: 0, y: distance, z: 0 };
    } : null;
  }
  const plane = new Plane().setFromNormalAndCoplanarPoint(freeMove ? frozen.getWorldDirection(new Vector3()) : new Vector3(0,1,0), regionCenter(region));
  const ray = new Raycaster();
  const point = (px: number, py: number) => {
    ray.setFromCamera(new Vector2(px / width * 2 - 1, 1 - py / height * 2), frozen);
    return ray.ray.intersectPlane(plane, new Vector3());
  };
  const initial = point(x, y);
  return initial ? (dx, dy) => {
    const target = point(x + dx, y + dy);
    if (!target) return null;
    target.sub(initial);
    return { x: target.x, y: target.y, z: target.z };
  } : null;
}

export interface FaceProjection {
  x: number;
  y: number;
  dx: number;
  dy: number;
  pixelsPerBlock: number;
  perspective: number;
}

export function projectRegionFace(region: Region, face: RegionFace, viewProjection: Matrix4,
                                  width: number, height: number): FaceProjection | null {
  const { axis, side } = face;
  const sign = side === 'max' ? 1 : -1;
  const center = {
    x: (region.min.x + region.max.x + 1) / 2,
    y: (region.min.y + region.max.y + 1) / 2,
    z: (region.min.z + region.max.z + 1) / 2
  };
  // The saved maximum is inclusive, so the rendered positive face is one block further out.
  center[axis] = region[side][axis] + (side === 'max' ? 1 : 0);
  return projectAxis(center, axis, sign, viewProjection, width, height);
}

function projectAxis(center: Vec3, axis: keyof Vec3, sign: number, viewProjection: Matrix4,
                     width: number, height: number): FaceProjection | null {
  const clip = new Vector4(center.x, center.y, center.z, 1).applyMatrix4(viewProjection);
  if (clip.w <= 0 || Math.abs(clip.z) > clip.w) return null;
  const step = new Vector4(axis === 'x' ? sign : 0, axis === 'y' ? sign : 0,
    axis === 'z' ? sign : 0, 0).applyMatrix4(viewProjection);
  const derivativeX = (step.x - clip.x * step.w / clip.w) / clip.w * width / 2;
  const derivativeY = -(step.y - clip.y * step.w / clip.w) / clip.w * height / 2;
  const pixelsPerBlock = Math.hypot(derivativeX, derivativeY);
  const endOn = pixelsPerBlock < 0.25;
  return {
    x: (1 + clip.x / clip.w) * width / 2,
    y: (1 - clip.y / clip.w) * height / 2,
    dx: endOn ? 0 : derivativeX / pixelsPerBlock,
    dy: endOn ? -sign : derivativeY / pixelsPerBlock,
    pixelsPerBlock: endOn ? 0 : pixelsPerBlock,
    perspective: step.w / clip.w
  };
}

export function faceDragDistance(face: FaceProjection, dx: number, dy: number): number | null {
  const along = dx * face.dx + dy * face.dy;
  if (!face.pixelsPerBlock) return along / 8;
  const denominator = Math.max(1, face.pixelsPerBlock) - along * face.perspective;
  return denominator > 1e-6 ? along / denominator : null;
}
