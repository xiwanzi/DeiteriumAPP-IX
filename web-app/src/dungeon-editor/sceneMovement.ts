import { MOUSE, Spherical, Vector3, type Camera } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'Space',
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight']);
const LOOK_SPEED = 0.0018;

export function bindSceneMovement(canvas: HTMLCanvasElement, camera: Camera, controls: OrbitControls,
                                  initial: { speed?: number; onSpeedChange?: (speed: number) => void } = {}) {
  const document = canvas.ownerDocument, view = document.defaultView;
  const listeners = new AbortController(), options = { signal: listeners.signal };
  const pressed = new Set<string>();
  const forward = new Vector3(), right = new Vector3(), movement = new Vector3(), direction = new Vector3();
  const angles = new Spherical();
  let speed = 8, rightHeld = false, pointerLocked = false, controlHeld = false, shiftHeld = false;
  const unlock = () => { if (document.pointerLockElement === canvas) document.exitPointerLock(); };
  const stopFlight = () => {
    rightHeld = false;
    pressed.clear();
    controlHeld = false; shiftHeld = false;
    document.documentElement.removeAttribute('data-scene-fly');
    unlock();
  };
  const configure = (next: { speed: number }) => {
    speed = Number.isFinite(next.speed) ? Math.min(40, Math.max(1, next.speed)) : 8;
  };
  const none = -1 as MOUSE;
  controls.mouseButtons = { LEFT: none, MIDDLE: none, RIGHT: none };
  configure({ speed: initial.speed ?? 8 });
  canvas.tabIndex = -1;
  canvas.addEventListener('pointerdown', event => {
    if (!controls.enabled || event.pointerType !== 'mouse') return;
    // Runs before OrbitControls: Alt+right dollies, Alt+Ctrl+left pans. Alt+left orbit is owned by sceneOrbit.
    // OrbitControls switches its ROTATE binding to PAN when Ctrl is held.
    controls.mouseButtons = { LEFT: event.altKey && event.ctrlKey ? MOUSE.ROTATE : none,
      MIDDLE: none, RIGHT: event.altKey ? MOUSE.DOLLY : none };
    if (event.button === 0 || event.button === 2) canvas.focus({ preventScroll: true });
    if (event.altKey || event.button !== 2) return;
    event.preventDefault(); event.stopImmediatePropagation();
    rightHeld = true;
    controlHeld = event.ctrlKey; shiftHeld = event.shiftKey;
    document.documentElement.setAttribute('data-scene-fly', '');
    try {
      void canvas.requestPointerLock?.()?.then(() => { if (!rightHeld) unlock(); }, () => {});
    } catch { /* Embedded browsers may deny pointer lock; held-right mouse deltas still work. */ }
  }, { ...options, capture: true });
  view?.addEventListener('mouseup', event => { if (event.button === 2) stopFlight(); }, { ...options, capture: true });
  view?.addEventListener('mousemove', event => {
    if (!rightHeld) return;
    if (!controls.enabled || (!pointerLocked && !(event.buttons & 2))) { stopFlight(); return; }
    if (!event.movementX && !event.movementY) return;
    angles.setFromVector3(direction.subVectors(controls.target, camera.position));
    angles.theta -= event.movementX * LOOK_SPEED;
    angles.phi = Math.min(controls.maxPolarAngle, Math.max(0.02, angles.phi + event.movementY * LOOK_SPEED));
    controls.target.copy(camera.position).add(direction.setFromSpherical(angles));
    camera.lookAt(controls.target);
  }, options);
  document.addEventListener('pointerlockchange', () => {
    const previous = pointerLocked;
    pointerLocked = document.pointerLockElement === canvas;
    if (previous && !pointerLocked && rightHeld) stopFlight();
    if (pointerLocked && !rightHeld) unlock();
  }, options);
  const stopIfUnlocked = () => { if (document.pointerLockElement !== canvas) stopFlight(); };
  canvas.addEventListener('pointercancel', stopIfUnlocked, options);
  canvas.addEventListener('lostpointercapture', stopIfUnlocked, options);
  canvas.addEventListener('blur', stopFlight, options);
  view?.addEventListener('blur', stopFlight, options);
  document.addEventListener('visibilitychange', stopFlight, options);
  view?.addEventListener('keydown', event => {
    if (!rightHeld || !controls.enabled || document.activeElement !== canvas || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopImmediatePropagation(); stopFlight(); return;
    }
    if (event.altKey || event.metaKey) { stopFlight(); return; }
    controlHeld = event.ctrlKey || event.code === 'ControlLeft' || event.code === 'ControlRight';
    shiftHeld = event.shiftKey || event.code === 'ShiftLeft' || event.code === 'ShiftRight';
    if (MOVE_KEYS.has(event.code)) pressed.add(event.code);
    if (MOVE_KEYS.has(event.code) || event.ctrlKey) {
      // Ctrl is a descent modifier here; Ctrl+S/W/etc must not reach editor save/undo or browser defaults.
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, { ...options, capture: true });
  view?.addEventListener('keyup', event => {
    pressed.delete(event.code);
    if (rightHeld) { controlHeld = event.ctrlKey; shiftHeld = event.shiftKey; }
  }, options);
  canvas.addEventListener('wheel', event => {
    if (!rightHeld || !controls.enabled || !event.deltaY) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const next = Math.max(1, Math.min(40, speed - Math.sign(event.deltaY) * Math.max(1, Math.round(speed * .15))));
    if (next !== speed) { speed = next; initial.onSpeedChange?.(speed); }
  }, { ...options, capture: true, passive: false });
  return {
    configure,
    stop: stopFlight,
    update(deltaSeconds: number): boolean {
      if (!controls.enabled) { stopFlight(); return false; }
      if (!rightHeld || !pressed.size && !controlHeld) return false;
      const depth = Number(pressed.has('KeyW')) - Number(pressed.has('KeyS'));
      const lateral = Number(pressed.has('KeyD')) - Number(pressed.has('KeyA'));
      const vertical = Number(pressed.has('KeyE') || pressed.has('Space')) - Number(pressed.has('KeyQ') || controlHeld);
      camera.getWorldDirection(forward);
      right.crossVectors(forward, camera.up).normalize();
      movement.copy(forward).multiplyScalar(depth).addScaledVector(right, lateral);
      movement.y += vertical;
      if (!movement.lengthSq()) return false;
      const boost = shiftHeld ? 2.5 : 1;
      movement.normalize().multiplyScalar(speed * boost * Math.min(Math.max(deltaSeconds, 0), 0.05));
      camera.position.add(movement); controls.target.add(movement);
      return true;
    },
    dispose() { listeners.abort(); stopFlight(); }
  };
}
