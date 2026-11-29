import { Quaternion, Vector3, type PerspectiveCamera } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/** Turntable rotation around a stable view focus. It never changes focus based on the pointer's world hit. */
export function orbitAroundPoint(camera: PerspectiveCamera, target: Vector3, pivot: Vector3, dx: number, dy: number, height: number) {
  if (height <= 0 || !Number.isFinite(dx + dy) || !dx && !dy) return;
  const sensitivity = 2 * Math.PI * .55 / height;
  const up = camera.up.clone().normalize();
  const yaw = new Quaternion().setFromAxisAngle(up, -dx * sensitivity);
  const forward = target.clone().sub(camera.position).normalize().applyQuaternion(yaw);
  const right = new Vector3().crossVectors(forward, up).normalize();
  const elevation = Math.asin(Math.min(1, Math.max(-1, forward.dot(up))));
  const nextElevation = Math.max(-Math.PI / 2 + .025, Math.min(Math.PI / 2 - .025, elevation - dy * sensitivity));
  const rotation = new Quaternion().setFromAxisAngle(right, nextElevation - elevation).multiply(yaw);
  camera.position.sub(pivot).applyQuaternion(rotation).add(pivot);
  target.sub(pivot).applyQuaternion(rotation).add(pivot);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

export function bindSceneOrbit(canvas: HTMLCanvasElement, camera: PerspectiveCamera, controls: OrbitControls,
  enabled: () => boolean,
  showAnchor: (position: { x: number; y: number } | null) => void) {
  const controller = new AbortController(), options = { signal: controller.signal }, view = canvas.ownerDocument.defaultView;
  let gesture: { id: number; x: number; y: number; pivot: Vector3 } | null = null;
  const stop = () => {
    const active = gesture; gesture = null;
    if (!active) return;
    if (canvas.hasPointerCapture(active.id)) canvas.releasePointerCapture(active.id);
    canvas.style.cursor = ''; showAnchor(null);
  };
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) { stop(); return; }
    if (!event.altKey || event.ctrlKey || event.metaKey || event.pointerType !== 'mouse' || !enabled() || !controls.enabled) return;
    stop();
    const pivot = controls.target.clone();
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, pivot };
    canvas.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing';
    const rect = canvas.getBoundingClientRect(), screen = pivot.clone().project(camera);
    showAnchor({ x: (screen.x + 1) * rect.width / 2, y: (1 - screen.y) * rect.height / 2 });
    event.preventDefault();
  }, options);
  canvas.addEventListener('pointermove', event => {
    const active = gesture;
    if (!active || active.id !== event.pointerId) return;
    if (!(event.buttons & 1) || !event.altKey || !enabled() || !controls.enabled) { stop(); return; }
    orbitAroundPoint(camera, controls.target, active.pivot, event.clientX - active.x, event.clientY - active.y, canvas.clientHeight);
    active.x = event.clientX; active.y = event.clientY;
    controls.update();
  }, options);
  canvas.addEventListener('pointerup', event => { if (event.button === 0) stop(); }, options);
  canvas.addEventListener('pointercancel', stop, options);
  canvas.addEventListener('lostpointercapture', stop, options);
  view?.addEventListener('blur', stop, options);
  view?.addEventListener('resize', stop, options);
  view?.addEventListener('keydown', event => { if (event.key === 'Escape') stop(); }, options);
  view?.addEventListener('keyup', event => { if (event.key === 'Alt') stop(); }, options);
  return { stop, dispose() { controller.abort(); stop(); } };
}
