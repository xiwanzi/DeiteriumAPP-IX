import {Box3, MOUSE, OrthographicCamera, Vector3} from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';

/** Independent top view so switching back restores the exact perspective frame. */
export class ScenePlanCamera {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, .01, 10000);
  readonly controls: OrbitControls;
  private span = 40;
  constructor(private readonly element: HTMLElement) {
    this.camera.up.set(0, 0, -1);
    this.controls = new OrbitControls(this.camera, element);
    this.controls.enableRotate = false;
    this.controls.mouseButtons = {LEFT: -1 as MOUSE, MIDDLE: -1 as MOUSE, RIGHT: MOUSE.PAN};
    this.controls.enabled = false;
  }
  resize() {
    const aspect = this.element.clientWidth / Math.max(1, this.element.clientHeight);
    this.camera.left = -this.span * aspect / 2;
    this.camera.right = -this.camera.left;
    this.camera.top = this.span / 2;
    this.camera.bottom = -this.camera.top;
    this.camera.updateProjectionMatrix();
  }
  fit(box: Box3, worldTop: number) {
    const size = box.getSize(new Vector3()), target = box.getCenter(new Vector3());
    const aspect = this.element.clientWidth / Math.max(1, this.element.clientHeight);
    this.span = Math.max(8, size.z, size.x / Math.max(.01, aspect)) * 1.15;
    this.camera.zoom = 1;
    this.resize();
    this.controls.target.copy(target);
    this.camera.position.set(target.x, Math.max(target.y, worldTop) + 12, target.z);
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
    this.controls.update();
  }
}
