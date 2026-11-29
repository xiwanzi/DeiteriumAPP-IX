import { BackSide, Box3, Color, DirectionalLight, Fog, HemisphereLight, Mesh, PCFSoftShadowMap, PlaneGeometry,
  ShaderMaterial, SphereGeometry, Vector3, type Scene, type WebGLRenderer } from 'three';

export const SUN_DIRECTION = new Vector3(-.65, .85, .45).normalize();

/** Fit a single cached sun shadow to the static building, independently of the editor camera. */
export function fitSunShadow(sun: DirectionalLight, bounds: Box3) {
  const center = bounds.getCenter(new Vector3()), radius = Math.max(2, bounds.getSize(new Vector3()).length() / 2);
  sun.target.position.copy(center);
  sun.position.copy(center).addScaledVector(SUN_DIRECTION, radius * 2 + 8);
  sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
  const camera = sun.shadow.camera;
  camera.position.copy(sun.position); camera.lookAt(center); camera.updateMatrixWorld();
  const lightBounds = new Box3();
  for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z])
    lightBounds.expandByPoint(new Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse));
  camera.left = lightBounds.min.x - 2; camera.right = lightBounds.max.x + 2;
  camera.bottom = lightBounds.min.y - 2; camera.top = lightBounds.max.y + 2;
  camera.near = Math.max(.1, -lightBounds.max.z - 4); camera.far = -lightBounds.min.z + 4;
  camera.updateProjectionMatrix(); sun.shadow.needsUpdate = true;
}

/** Owns the daylight backdrop and lighting; only static voxel geometry casts the cached shadow. */
export function createSceneEnvironment(scene: Scene, renderer: WebGLRenderer) {
  const sky = new Mesh(new SphereGeometry(1, 24, 12), new ShaderMaterial({
    name: 'editor-daylight-sky', side: BackSide, depthTest: false, depthWrite: false,
    uniforms: { sunDirection: { value: SUN_DIRECTION }, zenith: { value: new Color('#78a9e5') },
      horizon: { value: new Color('#c4dbef') }, nadir: { value: new Color('#95afc4') } },
    vertexShader: `varying vec3 skyDirection;
      void main() {
        skyDirection = position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = clip.xyww;
      }`,
    fragmentShader: `uniform vec3 sunDirection; uniform vec3 zenith; uniform vec3 horizon; uniform vec3 nadir;
      varying vec3 skyDirection;
      void main() {
        vec3 direction = normalize(skyDirection);
        vec3 color = mix(horizon, zenith, pow(max(direction.y, 0.0), 0.55));
        color = mix(color, nadir, 1.0 - smoothstep(-0.5, 0.0, direction.y));
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), sunDirection));
        vec3 up = cross(sunDirection, right);
        float forward = dot(direction, sunDirection);
        vec2 sunUV = vec2(dot(direction, right), dot(direction, up)) / max(forward, 0.001);
        float edge = max(abs(sunUV.x), abs(sunUV.y));
        float square = (1.0 - smoothstep(0.033 - fwidth(edge), 0.033 + fwidth(edge), edge)) * step(0.0, forward);
        color = mix(color, vec3(1.0, 0.98, 0.85), square);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  sky.name = 'daylight-sky'; sky.frustumCulled = false; sky.renderOrder = -1000;
  const grid = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    name: 'editor-antialiased-grid', transparent: true, depthWrite: false,
    uniforms: { gridColor: { value: new Color('#596b7c') }, gridCenter: { value: new Vector3() }, gridExtent: { value: 20 } },
    vertexShader: `varying vec3 gridPosition;
      void main() { vec4 world = modelMatrix * vec4(position, 1.0); gridPosition = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`,
    fragmentShader: `uniform vec3 gridColor; uniform vec3 gridCenter; uniform float gridExtent; varying vec3 gridPosition;
      float gridLine(vec2 coordinate) {
        vec2 derivative = max(fwidth(coordinate), vec2(0.00001));
        vec2 distanceToLine = abs(fract(coordinate - 0.5) - 0.5) / derivative;
        return 1.0 - min(min(distanceToLine.x, distanceToLine.y), 1.0);
      }
      void main() {
        vec2 coordinate = gridPosition.xz;
        float footprint = max(fwidth(coordinate).x, fwidth(coordinate).y);
        float minor = gridLine(coordinate) * (1.0 - smoothstep(0.045, 0.14, footprint)) * 0.12;
        float major = gridLine(coordinate / 5.0) * (1.0 - smoothstep(0.35, 1.2, footprint)) * 0.28;
        float fade = 1.0 - smoothstep(0.6, 1.0, length(gridPosition.xz - gridCenter.xz) / gridExtent);
        gl_FragColor = vec4(gridColor, max(minor, major) * fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  grid.name = 'reference-grid'; grid.rotation.x = -Math.PI / 2;
  grid.position.y = -.025; grid.scale.setScalar(40);
  const ambient = new HemisphereLight('#d8e7ff', '#8c9ca9', 1.45);
  const sun = new DirectionalLight('#fff1d5', 2.0);
  sun.name = 'daylight-sun'; sun.castShadow = true;
  sun.shadow.mapSize.setScalar(Math.min(2048, renderer.capabilities.maxTextureSize));
  sun.shadow.bias = -.00012; sun.shadow.normalBias = .035; sun.shadow.autoUpdate = false;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  scene.add(sky, grid, ambient, sun, sun.target);
  scene.fog = new Fog('#c4dbef', 100, 320);
  let shadows = true;
  const invalidate = () => { sun.shadow.needsUpdate = true; renderer.shadowMap.needsUpdate = true; };
  fitSunShadow(sun, new Box3(new Vector3(-8, 0, -8), new Vector3(8, 8, 8))); invalidate();
  return {
    sun,
    fit(bounds: Box3) {
      fitSunShadow(sun, bounds);
      const radius = bounds.getSize(new Vector3()).length() / 2;
      const size = bounds.getSize(new Vector3()), center = bounds.getCenter(new Vector3()), extent = Math.max(20, size.x, size.z) * 1.4;
      grid.scale.setScalar(extent * 2);
      grid.position.set(center.x, bounds.min.y - .025, center.z);
      grid.material.uniforms.gridCenter.value.copy(center); grid.material.uniforms.gridExtent.value = extent;
      scene.fog = new Fog('#c4dbef', Math.max(80, radius * 4), Math.max(240, radius * 12));
      invalidate();
    },
    setGridHeight(y:number) { grid.position.y=y+.012; invalidate(); },
    setShadows(enabled: boolean) {
      if (enabled === shadows) return;
      shadows = enabled; sun.castShadow = enabled; renderer.shadowMap.enabled = enabled;
      scene.traverse(object => {
        const material = (object as Mesh).material;
        for (const value of Array.isArray(material) ? material : material ? [material] : []) value.needsUpdate = true;
      });
      invalidate();
    },
    invalidate,
    dispose() {
      scene.remove(sky, grid, ambient, sun, sun.target);
      sky.geometry.dispose(); sky.material.dispose(); grid.geometry.dispose(); grid.material.dispose(); sun.shadow.dispose();
    }
  };
}
