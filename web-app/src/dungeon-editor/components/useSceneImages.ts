import { useEffect, useMemo, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { api } from '../api';
import type { Selection, TemplateContent } from '../types';

/** Owns the authenticated image textures and world-space image planes in the editor. */
export function useSceneImages(group: RefObject<THREE.Group | null>, content: TemplateContent, selection: Selection, lighting = true) {
  const hashes = [...new Set(Object.values(content.sceneDisplays || {}).filter(display => display.placed)
    .map(display => content.visualAssets?.[display.visualRef]?.contentHash).filter(Boolean))].sort().join(',');
  const [textures, setTextures] = useState<Record<string, THREE.Texture>>({});
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const loaded: Record<string, THREE.Texture> = {};
    setTextures({}); setError('');
    void Promise.allSettled(hashes.split(',').filter(Boolean).map(async hash => {
      const blob = await api.image(hash, controller.signal);
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'flipY' });
      if (controller.signal.aborted) { bitmap.close(); return; }
      const texture = new THREE.Texture(bitmap);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;
      loaded[hash] = texture;
    })).then(results => {
      if (controller.signal.aborted) return;
      setTextures({ ...loaded });
      const failed = results.find(result => result.status === 'rejected');
      if (failed?.status === 'rejected') setError(failed.reason instanceof Error ? failed.reason.message : String(failed.reason));
    });
    return () => {
      controller.abort();
      Object.values(loaded).forEach(texture => { texture.dispose(); (texture.image as ImageBitmap).close(); });
    };
  }, [hashes]);

  const selectedId = selection.kind === 'display' ? selection.id : '';
  const displays = useMemo(() => Object.values(content.sceneDisplays || {}), [content.sceneDisplays]);
  useEffect(() => {
    const layer = group.current;
    if (!layer) return;
    const planes: THREE.Mesh[] = [];
    for (const display of displays) {
      if (!display.placed) continue;
      const hash = content.visualAssets?.[display.visualRef]?.contentHash;
      const map = textures[hash];
      const options = { map: map || null, color: map ? '#ffffff' : '#a48fd8',
        side: display.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
        transparent: true, opacity: map ? 1 : 0.35, alphaTest: 0.01 };
      const material = display.fullBright || !lighting ? new THREE.MeshBasicMaterial(options) : new THREE.MeshLambertMaterial(options);
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(0.05, display.width), Math.max(0.05, display.height)), material);
      plane.position.set(display.x, display.y, display.z);
      plane.rotation.set(THREE.MathUtils.degToRad(display.pitch), THREE.MathUtils.degToRad(-display.yaw), 0, 'YXZ');
      plane.userData.selection = { kind: 'display', id: display.id };
      if (display.facingMode === 'BILLBOARD') plane.onBeforeRender = (_renderer, _scene, camera) => {
        plane.quaternion.copy(camera.quaternion); plane.updateMatrixWorld();
      };
      if (display.id === selectedId) {
        const outline = new THREE.LineSegments(new THREE.EdgesGeometry(plane.geometry), new THREE.LineBasicMaterial({ color: '#f0e2b6' }));
        plane.add(outline);
      }
      layer.add(plane); planes.push(plane);
    }
    return () => {
      for (const plane of planes) {
        layer.remove(plane);
        plane.traverse(object => {
          const mesh = object as THREE.Mesh;
          mesh.geometry?.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
          materials.forEach(material => material.dispose());
        });
      }
    };
  }, [displays, content.visualAssets, textures, selectedId, group, lighting]);
  return error;
}
