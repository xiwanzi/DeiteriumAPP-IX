import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { DungeonAssets, Region, SceneData, Selection, TemplateContent, Vec3 } from '../types';
import { ScenePlanCamera } from '../scenePlanCamera';
import { folderContents, sceneEntries } from '../sceneOrganization';
import { RegionFaceHandles } from './RegionFaceHandles';
import { bindSceneMovement } from '../sceneMovement';
import { Icon } from './Icon';
import { useSceneImages } from './useSceneImages';
import { buildVoxelScene, setVoxelLighting, type VoxelScene, type VoxelFaceHit } from '../sceneVoxels';
import { DEFAULT_SCENE_VIEW, SCENE_VIEW_KEY, framingDistance, loadSceneViewSettings } from '../sceneViewSettings';
import { loadBlockAtlas } from '../blockAtlas';
import { bindSceneOrbit } from '../sceneOrbit';
import { createSceneEnvironment } from '../sceneEnvironment';

export type SceneTool = 'select' | 'point' | 'region';

interface Props {
  active?: boolean;
  hasTemplate?:boolean;
  onProjectionChange?:(plan:boolean)=>void;
  scene: SceneData | null;
  content: TemplateContent;
  selection: Selection;
  tool: SceneTool;
  regionStart: Vec3 | null;
  cameraCommand: { id: number; type: 'fit' | 'top' | 'iso' | 'focus' };
  assets: DungeonAssets | null;
  atlasUrl: string | null;
  assetsError: string | null;
  onSelect: (selection: Selection) => void;
  onPickBlock: (block: Vec3, hit?: VoxelFaceHit) => void;
  choosingTaskRegion?: boolean;
  patrolRoute?: import('../openZone').PatrolRoute;
  canQuickPlace: boolean;
  onQuickPlace: (kind: 'point' | 'region', block: Vec3) => void;
  canResizeRegions: boolean;
  onResizeRegion: (before: Region, after: Region) => void;
  onPreviewRegion?: (region:Region|null)=>void;
  hiddenRegions?: ReadonlySet<string>;
}

type FaceHit = VoxelFaceHit;
type MiddleGesture = { id: number; x: number; y: number; travel: number; panning: boolean };

function selectionKey(selection: Selection): string {
  if (selection.kind === 'folder') return `folder:${selection.key}`;
  if (selection.kind === 'template' || selection.kind === 'none') return selection.kind;
  return `${selection.kind}:${selection.id}`;
}

export function SceneView(props: Props) {
  const { active = true, scene, content, selection, tool, regionStart, cameraCommand, assets, atlasUrl, assetsError,
    onSelect, onPickBlock, canQuickPlace, onQuickPlace, canResizeRegions, onResizeRegion, hiddenRegions } = props;
  const host = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const activeCamera = useRef<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>(null);
  const plan = useRef<ScenePlanCamera | null>(null);
  const [topView,setTopView]=useState(false);
  const [cutY,setCutY]=useState<number|null>(null);
  const beforePlanCut=useRef<number|null>(null);
  const [barriers,setBarriers]=useState(false);
  const [freeMove,setFreeMove]=useState(false);
  const controlsRef = useRef<OrbitControls | null>(null);
  const movementRef = useRef<ReturnType<typeof bindSceneMovement> | null>(null);
  const orbitRef = useRef<ReturnType<typeof bindSceneOrbit> | null>(null);
  const environmentRef = useRef<ReturnType<typeof createSceneEnvironment> | null>(null);
  const drawLoopRef = useRef<{ start: () => void; stop: () => void } | null>(null);
  const activeRef = useRef(active); activeRef.current = active;
  const faceOverlayRef = useRef<THREE.Group | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const pointerButtonsRef = useRef(0);
  const menuHitRef = useRef<FaceHit | null>(null);
  const overlayRef = useRef<THREE.Group | null>(null);
  const imagesRef = useRef<THREE.Group | null>(null);
  const voxelRef = useRef<VoxelScene | null>(null);
  const raycasterRef = useRef(new THREE.Raycaster());
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const middleGesture = useRef<MiddleGesture | null>(null);
  const quickMenuRef = useRef<HTMLDivElement>(null);
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const [atlasTexture, setAtlasTexture] = useState<THREE.Texture | null>(null);
  const [textureError, setTextureError] = useState('');
  const [orbitAnchor, setOrbitAnchor] = useState<{ x: number; y: number } | null>(null);
  const [regionPreview, setRegionPreview] = useState<Region | null>(null);
  const previewRegion=useCallback((region:Region|null)=>{setRegionPreview(region);props.onPreviewRegion?.(region);},[props.onPreviewRegion]);
  const [quickMenu, setQuickMenu] = useState<{ hit: FaceHit; x: number; y: number } | null>(null);
  const [hoverFace, setHoverFace] = useState<FaceHit | null>(null);
  const [viewSettings, setViewSettings] = useState(() => loadSceneViewSettings(window.localStorage));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  menuHitRef.current = quickMenu?.hit || null;
  const lastCameraCommandRef = useRef(0);
  const selectedRegion = selection.kind === 'region' ? content.regions[selection.id] : null;
  const regionForHandles = active && scene && canResizeRegions && tool === 'select' && !selectedRegion?.unplaced && (!selectedRegion || !hiddenRegions?.has(selectedRegion.id))
    ? selectedRegion : null;
  const setRegionDragActive = useCallback((active: boolean) => {
    if (controlsRef.current) controlsRef.current.enabled = activeRef.current && !active && activeCamera.current === cameraRef.current;
    if (plan.current) plan.current.controls.enabled=activeRef.current && !active && activeCamera.current === plan.current.camera;
    if (active) setHoverFace(null);
  }, []);

  const refreshHover = useCallback(() => {
    const point = lastPointerRef.current, renderer = rendererRef.current, camera = activeCamera.current;
    if (!activeRef.current || !point || !renderer || !camera || pointerButtonsRef.current || menuHitRef.current
      || document.pointerLockElement === renderer.domElement || !(controlsRef.current?.enabled || plan.current?.controls.enabled)) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height || point.x < rect.left || point.x >= rect.right || point.y < rect.top || point.y >= rect.bottom) {
      setHoverFace(null); return;
    }
    camera.updateMatrixWorld();
    raycasterRef.current.setFromCamera(new THREE.Vector2((point.x - rect.left) / rect.width * 2 - 1,
      1 - (point.y - rect.top) / rect.height * 2), camera);
    const next = voxelRef.current?.hitFace(raycasterRef.current.ray) || null;
    setHoverFace(previous => previous && next && previous.voxel.x === next.voxel.x && previous.voxel.y === next.voxel.y
      && previous.voxel.z === next.voxel.z && previous.normal.equals(next.normal) ? previous : next);
  }, []);

  useEffect(() => { setQuickMenu(null); }, [scene, tool, canQuickPlace, viewSettings.fov]);

  useEffect(() => {
    if (!quickMenu) return;
    const closeOutside = (event: PointerEvent) => {
      if (!quickMenuRef.current?.contains(event.target as Node)) setQuickMenu(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setQuickMenu(null);
    };
    window.addEventListener('pointerdown', closeOutside, true);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [quickMenu]);

  useEffect(() => {
    setAtlasTexture(null); setTextureError('');
    if (!atlasUrl || !assets) return;
    const controller = new AbortController();
    let texture: THREE.Texture | null = null;
    void loadBlockAtlas(atlasUrl, assets, controller.signal, rendererRef.current?.capabilities.getMaxAnisotropy() || 1).then(loaded => {
      if (controller.signal.aborted) { loaded.dispose(); return; }
      texture = loaded; setAtlasTexture(loaded);
    }).catch(error => { if (!controller.signal.aborted) setTextureError(error instanceof Error ? error.message : String(error)); });
    return () => {
      controller.abort(); texture?.dispose();
    };
  }, [atlasUrl, assets]);

  const sceneBounds = useMemo(() => {
    if (!scene) return null;
    const origin = new THREE.Vector3(scene.origin.x, scene.origin.y, scene.origin.z);
    const size = new THREE.Vector3(scene.sizeX, scene.sizeY, scene.sizeZ);
    return { origin, size, center: origin.clone().add(size.clone().multiplyScalar(0.5)) };
  }, [scene]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(element.clientWidth, element.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    element.appendChild(renderer.domElement);
    const scene3 = new THREE.Scene();
    scene3.background = null;
    const environment = createSceneEnvironment(scene3, renderer);
    environment.setShadows(viewSettings.lighting && viewSettings.shadows);
    environmentRef.current = environment;
    const camera = new THREE.PerspectiveCamera(viewSettings.fov, element.clientWidth / element.clientHeight, 0.05, 1200);
    camera.position.set(60, 50, 60);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.rotateSpeed = .55;
    controls.zoomSpeed = .8;
    controls.minDistance = .25;
    controls.screenSpacePanning = true;
    controls.minPolarAngle = .025; controls.maxPolarAngle = Math.PI - .025;
    const sceneMovement = bindSceneMovement(renderer.domElement, camera, controls, { speed: viewSettings.flySpeed,
      onSpeedChange: flySpeed => setViewSettings(value => ({ ...value, flySpeed })) });
    movementRef.current = sceneMovement;
    const overview = new ScenePlanCamera(renderer.domElement); plan.current=overview;
    overview.controls.addEventListener('change',refreshHover);
    const sceneOrbit = bindSceneOrbit(renderer.domElement, camera, controls, () => activeRef.current, setOrbitAnchor);
    orbitRef.current = sceneOrbit;
    controls.addEventListener('change', refreshHover);
    const faceOverlay = new THREE.Group();
    const faceGeometry = new THREE.PlaneGeometry(1, 1);
    faceOverlay.add(new THREE.Mesh(faceGeometry, new THREE.MeshBasicMaterial({ color: '#f0d58a', transparent: true,
      opacity: .22, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
    faceOverlay.add(new THREE.LineSegments(new THREE.EdgesGeometry(faceGeometry),
      new THREE.LineBasicMaterial({ color: '#fff0b4', depthWrite: false })));
    faceOverlay.visible = false;
    faceOverlay.renderOrder = 10;
    scene3.add(faceOverlay);
    faceOverlayRef.current = faceOverlay;
    const overlay = new THREE.Group();
    scene3.add(overlay);
    const images = new THREE.Group();
    scene3.add(images);
    imagesRef.current = images;
    rendererRef.current = renderer;
    sceneRef.current = scene3;
    cameraRef.current = camera;
    activeCamera.current=camera;
    controlsRef.current = controls;
    overlayRef.current = overlay;

    const resize = () => {
      if (!host.current) return;
      const width = host.current.clientWidth;
      const height = host.current.clientHeight;
      if (!width || !height) return;
      sceneOrbit.stop();
      renderer.setSize(width, height);
      overview.resize();
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
      refreshHover();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    let frame = 0;
    let previousFrame = performance.now();
    const animate = (now: number) => {
      if (!activeRef.current) { frame = 0; return; }
      frame = requestAnimationFrame(animate);
      if (controls.enabled) controls.update();
      sceneMovement.update(Math.max(0, now - previousFrame) / 1000);
      previousFrame = now;
      renderer.render(scene3, activeCamera.current || camera);
    };
    const drawLoop = {
      start() { if (!frame) { previousFrame = performance.now(); frame = requestAnimationFrame(animate); } },
      stop() { cancelAnimationFrame(frame); frame = 0; }
    };
    drawLoopRef.current = drawLoop;
    if (activeRef.current) drawLoop.start();
    return () => {
      drawLoop.stop(); drawLoopRef.current = null;
      observer.disconnect();
      sceneOrbit.dispose(); orbitRef.current = null;
      sceneMovement.dispose();
      environment.dispose(); environmentRef.current = null;
      controls.removeEventListener('change', refreshHover);
      overview.controls.dispose(); plan.current=null;
      controls.dispose();
      clearGroup(overlay);
      clearGroup(faceOverlay);
      faceOverlayRef.current = null;
      movementRef.current = null;
      if (voxelRef.current) {
        disposeVoxelMesh(voxelRef.current.mesh);
        voxelRef.current = null;
      }
      renderer.dispose();
      if (renderer.domElement.parentElement === element) element.removeChild(renderer.domElement);
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      imagesRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (controlsRef.current) controlsRef.current.enabled = active && !topView;
    if (plan.current) plan.current.controls.enabled=active && topView;
    activeCamera.current=topView && plan.current ? plan.current.camera : cameraRef.current;
    if (active) drawLoopRef.current?.start();
    else {
      drawLoopRef.current?.stop(); movementRef.current?.stop(); orbitRef.current?.stop();
      pointerButtonsRef.current = 0; middleGesture.current = null; pointerDownRef.current = null;
      setHoverFace(null); setQuickMenu(null);
    }
  }, [active,topView]);
  useEffect(()=>{
    if(!topView || !sceneBounds)return;
    orbitRef.current?.stop();movementRef.current?.stop();
    plan.current?.fit(new THREE.Box3(sceneBounds.origin,sceneBounds.origin.clone().add(sceneBounds.size)),sceneBounds.origin.y+sceneBounds.size.y);
  },[topView,sceneBounds]);

  useEffect(() => {
    const camera = cameraRef.current;
    if (camera) { camera.fov = viewSettings.fov; camera.updateProjectionMatrix(); }
    movementRef.current?.configure({ speed: viewSettings.flySpeed });
    orbitRef.current?.stop(); environmentRef.current?.setShadows(viewSettings.lighting && viewSettings.shadows);
    refreshHover();
    try { localStorage.setItem(SCENE_VIEW_KEY, JSON.stringify(viewSettings)); setSettingsNotice(''); }
    catch { setSettingsNotice('浏览器未允许保存视角设置，本次调整仍然生效。'); }
  }, [viewSettings, refreshHover]);

  useEffect(() => {
    const overlay = faceOverlayRef.current, hit = quickMenu?.hit || hoverFace;
    if (!overlay) return;
    overlay.visible = Boolean(hit);
    if (hit) { overlay.scale.set(hit.faceSize?.[0] ?? 1,hit.faceSize?.[1] ?? 1,1); overlay.position.copy(hit.center); overlay.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), hit.normal); }
  }, [hoverFace, quickMenu]);

  const imagesError = useSceneImages(imagesRef, content, selection, viewSettings.lighting);

  // Voxel geometry.
  useEffect(() => {
    const scene3 = sceneRef.current;
    if (!scene3) return;
    if (voxelRef.current) {
      scene3.remove(voxelRef.current.mesh);
      disposeVoxelMesh(voxelRef.current.mesh);
      voxelRef.current = null;
    }
    if (!scene) return;
    const voxels = buildVoxelScene(scene, assets, atlasTexture, viewSettings.lighting,{maxY:cutY ?? undefined, barriers});
    scene3.add(voxels.mesh);
    voxelRef.current = voxels;
    environmentRef.current?.fit(new THREE.Box3(new THREE.Vector3(scene.origin.x, scene.origin.y, scene.origin.z),
      new THREE.Vector3(scene.origin.x + scene.sizeX, scene.origin.y + scene.sizeY, scene.origin.z + scene.sizeZ)));
    if(cutY!=null)environmentRef.current?.setGridHeight(cutY);
    setQuickMenu(null); setHoverFace(null); refreshHover();
    const radius = new THREE.Vector3(scene.sizeX, scene.sizeY, scene.sizeZ).length() / 2;
    if (cameraRef.current) { cameraRef.current.far = Math.max(1200, radius * 20); cameraRef.current.updateProjectionMatrix(); }
  }, [scene, assets, atlasTexture, cutY, barriers]);

  useEffect(() => {
    if (voxelRef.current) setVoxelLighting(voxelRef.current, viewSettings.lighting);
  }, [viewSettings.lighting]);

  // Overlay objects from the current content.
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    clearGroup(overlay);
    const selected = selectionKey(selection);
    const addSelectable = (object: THREE.Object3D, select: Selection) => {
      object.userData.selection = select;
      object.userData.selectKey = selectionKey(select);
      overlay.add(object);
    };
    const bounds = regionPreview?.id === 'template_bounds' ? regionPreview : content.regions?.template_bounds;
    if (bounds) {
      const box = boxFromRegion(bounds);
      const helper = new THREE.Box3Helper(box, new THREE.Color('#505b66'));
      overlay.add(helper);
    }
    const path = props.patrolRoute;
    const pointIndices = new Map(path?.pointRefs.map((id,i)=>[id,i]));
    if (path) {
      const all = path.loop && path.pointRefs.length > 2 ? [...path.pointRefs, path.pointRefs[0]] : path.pointRefs;
      const legs: THREE.Vector3[] = [];
      let previous: THREE.Vector3 | undefined;
      for (const id of all) {
        const r = regionPreview?.id===id ? regionPreview : content.regions[id];
        if (!r || r.unplaced || r.type !== 'POINT' || hiddenRegions?.has(id) || (cutY!=null && r.min.y>cutY)) {
          previous=undefined;
          continue;
        }
        const at = new THREE.Vector3(r.min.x+.5,r.min.y+.25,r.min.z+.5);
        if (previous) legs.push(previous,at);
        previous=at;
      }
      if (legs.length) {
        const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(legs),
          new THREE.LineBasicMaterial({color:'#73f7dd',depthTest:false,transparent:true,opacity:.94,depthWrite:false}));
        line.renderOrder=5;
        overlay.add(line);
      }
    }
    for (const original of Object.values(content.regions || {})) {
      const region = regionPreview?.id === original.id ? regionPreview : original;
      if (region.id === 'template_bounds' || region.unplaced || hiddenRegions?.has(region.id) || (cutY != null && region.min.y > cutY)) continue;
      const key = selectionKey({ kind: 'region', id: region.id });
      const order = pointIndices.get(region.id);
      const color = new THREE.Color(order===0 ? '#ffcf88' : order!==undefined ? '#73f7dd' :
        key===selected ? '#f0e2b6' : '#8db6d9');
      if (region.type === 'POINT') {
        const marker = new THREE.Group();
        marker.position.set(region.min.x+.5,region.min.y+.035,region.min.z+.5);
        const ring = new THREE.Mesh(new THREE.RingGeometry(.22,.32,24),new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide}));
        ring.rotation.x=-Math.PI/2;
        marker.add(ring);
        if (order !== undefined) {
          const node = new THREE.Mesh(new THREE.SphereGeometry(.25,10,6),
            new THREE.MeshBasicMaterial({color,depthTest:false,transparent:true,depthWrite:false}));
          node.renderOrder=6;
          node.position.y=.22;
          marker.add(node);
        }
        const yaw=THREE.MathUtils.degToRad(region.yaw || 0);
        marker.add(new THREE.ArrowHelper(new THREE.Vector3(-Math.sin(yaw),0,Math.cos(yaw)),new THREE.Vector3(0,.05,0),1.25,color,.38,.27));
        if(key===selected){
          const outline = new THREE.EdgesGeometry(new THREE.BoxGeometry(.6,1.8,.6));
          const body = new THREE.LineSegments(outline,new THREE.LineBasicMaterial({color,transparent:true,opacity:.45}));
          body.position.y=.9; marker.add(body);
        }
        addSelectable(marker, {kind:'region',id:region.id});
      } else {
        const box = boxFromRegion(region);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.02, size.x), Math.max(0.02, size.y), Math.max(0.02, size.z)),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: key === selected ? 0.2 : 0.07, depthWrite: false })
        );
        mesh.position.copy(center);
        addSelectable(mesh, { kind: 'region', id: region.id });
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(mesh.geometry),
          new THREE.LineBasicMaterial({ color, transparent: true, opacity: key === selected ? 1 : 0.55 })
        );
        edges.position.copy(center);
        overlay.add(edges);
      }
    }
    for (const checkpoint of Object.values(content.checkpoints || {})) {
      const point = content.regions?.[checkpoint.pointRef];
      if (!point || hiddenRegions?.has(point.id) || (cutY != null && point.min.y>cutY)) continue;
      const key = selectionKey({ kind: 'checkpoint', id: checkpoint.id });
      const marker = new THREE.Mesh(
        new THREE.OctahedronGeometry(key === selected ? 0.62 : 0.44),
        new THREE.MeshBasicMaterial({ color: key === selected ? '#f0d38a' : '#c9a35a' })
      );
      marker.position.set(point.min.x + 0.5, point.min.y + 1.2, point.min.z + 0.5);
      addSelectable(marker, { kind: 'checkpoint', id: checkpoint.id });
    }
    if (regionStart) {
      const marker = new THREE.Mesh(
        new THREE.BoxGeometry(1.02, 1.02, 1.02),
        new THREE.MeshBasicMaterial({ color: '#e8d47a', wireframe: true })
      );
      marker.position.set(regionStart.x + 0.5, regionStart.y + 0.5, regionStart.z + 0.5);
      overlay.add(marker);
    }
  }, [content, selection, regionStart, regionPreview, hiddenRegions, cutY, props.patrolRoute]);

  // Camera commands.
  useEffect(() => {
    if (!cameraCommand.id || cameraCommand.id === lastCameraCommandRef.current) return;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls || !sceneBounds) return;
    lastCameraCommandRef.current = cameraCommand.id;
    const region = selection.kind === 'region' ? content.regions[selection.id]
      : selection.kind === 'checkpoint' ? content.regions[content.checkpoints[selection.id]?.pointRef] : null;
    let focusBox=region && !region.unplaced ? boxFromRegion(region) : null;
    if(selection.kind==='display'){
      const image=imagesRef.current?.children.find(object=>object.userData.selection?.id===selection.id);
      if(image) focusBox=new THREE.Box3().setFromObject(image);
    }
    if(selection.kind==='folder'){
      const group=new THREE.Box3();
      for(const entry of folderContents(sceneEntries(content),selection.key)){
        const item=entry.category==='region' ? content.regions[entry.objectId] : null;
        if(item&&!item.unplaced)group.union(boxFromRegion(item));
      }
      if(!group.isEmpty())focusBox=group;
    }
    if(topView){
      const box = cameraCommand.type==='focus' && focusBox ? focusBox : new THREE.Box3(sceneBounds.origin,sceneBounds.origin.clone().add(sceneBounds.size));
      plan.current?.fit(box,sceneBounds.origin.y+sceneBounds.size.y); refreshHover(); return;
    }
    if (cameraCommand.type === 'focus' && focusBox) {
      const box = focusBox;
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const distance = framingDistance(region?.type === 'POINT' ? Math.max(3,size.length()/2) : size.length()/2,camera.fov,camera.aspect);
      const direction = camera.position.clone().sub(controls.target).normalize();
      controls.target.copy(center);
      camera.position.copy(center).addScaledVector(direction, distance);
    } else if (cameraCommand.type === 'top') {
      controls.target.copy(sceneBounds.center);
      camera.position.copy(sceneBounds.center).add(new THREE.Vector3(0.001, framingDistance(sceneBounds.size.length() / 2, camera.fov, camera.aspect), 0.002));
    } else if (cameraCommand.type === 'iso') {
      const radius = framingDistance(sceneBounds.size.length() / 2, camera.fov, camera.aspect);
      controls.target.copy(sceneBounds.center);
      camera.position.copy(sceneBounds.center).addScaledVector(new THREE.Vector3(1, .8, 1).normalize(), radius);
    } else {
      controls.target.copy(sceneBounds.center);
      const radius = framingDistance(sceneBounds.size.length() / 2, camera.fov, camera.aspect);
      camera.position.copy(sceneBounds.center).addScaledVector(new THREE.Vector3(1, .8, 1).normalize(), radius);
    }
    camera.updateProjectionMatrix();
    controls.update();
  }, [cameraCommand, sceneBounds, selection, content]);

  const pointerRay = (event: React.PointerEvent) => {
    const renderer = rendererRef.current;
    const camera = activeCamera.current;
    if (!renderer || !camera) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height || event.clientX < rect.left || event.clientX >= rect.right
      || event.clientY < rect.top || event.clientY >= rect.bottom) return;
    const point = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    camera.updateMatrixWorld();
    raycasterRef.current.setFromCamera(point, camera);
    return rect;
  };

  const hitFace = (): FaceHit | null => voxelRef.current?.hitFace(raycasterRef.current.ray) ?? null;

  const pick = (event: React.PointerEvent) => {
    if (!pointerRay(event)) return;
    const overlay = overlayRef.current;
    if (toolRef.current === 'select' && overlay) {
      const hits = raycasterRef.current.intersectObjects([...overlay.children, ...(imagesRef.current?.children || [])], true);
      const surface = hitFace();
      const visibleDistance = surface && !event.shiftKey ? raycasterRef.current.ray.origin.distanceTo(surface.point)+.035 : Infinity;
      for (const hit of hits) {
        if (hit.distance>visibleDistance) break;
        const select = findSelection(hit.object);
        if (select && (!props.choosingTaskRegion || select.kind === 'region')) {
          onSelect(select);
          return;
        }
      }
    }
    if (toolRef.current !== 'select' || props.choosingTaskRegion) {
      const hit = hitFace();
      if (hit) { onPickBlock(hit.block,hit); return; }
    }
    if (toolRef.current === 'select') onSelect({ kind: 'template' });
  };

  const moveMiddle = (event: React.PointerEvent) => {
    const gesture = middleGesture.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    if (event.buttons !== 4) {
      middleGesture.current = null;
      return;
    }
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    gesture.travel += Math.hypot(dx, dy);
    gesture.panning ||= gesture.travel * window.devicePixelRatio > 4;
    const camera = activeCamera.current;
    const controls = topView ? plan.current?.controls : controlsRef.current;
    const height = host.current?.clientHeight;
    if (!gesture.panning || !camera || !controls?.enabled || !height) return;
    const scale = camera instanceof THREE.OrthographicCamera ? (camera.top-camera.bottom)/(camera.zoom*height) : 2 * camera.position.distanceTo(controls.target) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / height;
    camera.updateMatrixWorld();
    const shift = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(-dx * scale)
      .addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), dy * scale);
    camera.position.add(shift);
    controls.target.add(shift);
  };

  return (
    <div className="scene-host">
      {imagesError && <div className="scene-image-error" role="status">场景图片：{imagesError}</div>}
      {textureError && <div className="scene-image-error" role="status">方块纹理：{textureError}</div>}
      {orbitAnchor && <span className="scene-orbit-anchor" aria-label="当前旋转中心" style={{ left: orbitAnchor.x, top: orbitAnchor.y }} />}
      <div
        className="scene-canvas"
        data-camera-mode={topView?'orthographic':'unity'} data-cut-y={cutY ?? ''} data-fov={viewSettings.fov}
        data-active={active} data-lighting={viewSettings.lighting} data-shadows={viewSettings.lighting && viewSettings.shadows}
        data-texture-mips={atlasTexture?.mipmaps?.length || 0}
        ref={host}
        onContextMenu={(event) => event.preventDefault()}
        onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
        onLostPointerCapture={() => { middleGesture.current = null; }}
        onPointerCancel={() => { pointerDownRef.current = null; middleGesture.current = null; pointerButtonsRef.current = 0; setHoverFace(null); }}
        onPointerLeave={() => { lastPointerRef.current = null; setHoverFace(null); }}
        onPointerDownCapture={(event) => {
          pointerButtonsRef.current = event.buttons; setHoverFace(null);
          pointerDownRef.current = event.button === 0 && !event.altKey ? { x: event.clientX, y: event.clientY } : null;
          middleGesture.current = event.button === 1 && event.buttons === 4
            ? { id: event.pointerId, x: event.clientX, y: event.clientY, travel: 0, panning: false } : null;
        }}
        onPointerMove={event => {
          lastPointerRef.current = { x: event.clientX, y: event.clientY };
          pointerButtonsRef.current = event.buttons;
          moveMiddle(event); refreshHover();
        }}
        onPointerUp={(event) => {
          pointerButtonsRef.current = event.buttons;
          lastPointerRef.current = { x: event.clientX, y: event.clientY };
          refreshHover();
          if (event.button === 1) {
            const gesture = middleGesture.current;
            middleGesture.current = null;
            if (!gesture || gesture.id !== event.pointerId || gesture.panning || !canQuickPlace || tool !== 'select'
              || (gesture.travel + Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y)) * window.devicePixelRatio > 4) return;
            const rect = pointerRay(event);
            const hit = rect ? hitFace() : null;
            if (rect && hit) setQuickMenu({
              hit,
              x: Math.max(4, Math.min(event.clientX - rect.left + 8, rect.width - 204)),
              y: Math.max(4, Math.min(event.clientY - rect.top + 8, rect.height - 112))
            });
            return;
          }
          const down = pointerDownRef.current;
          pointerDownRef.current = null;
          if (!down || event.button !== 0) return;
          if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
          pick(event);
        }}
      />
      <div className="scene-view-options" hidden={!props.hasTemplate}>
        {scene && <>
          <button className="button small" aria-pressed={topView} onClick={() => { if(topView)setCutY(beforePlanCut.current);else beforePlanCut.current=cutY; setTopView(!topView); props.onProjectionChange?.(!topView); if(!topView && cutY==null) setCutY(selectedRegion?.min.y ?? Math.max(scene.origin.y,Math.min(1,scene.origin.y+scene.sizeY-1))); }}>{topView?'返回透视':'正交俯视'}</button>
          <button className="button small" aria-pressed={cutY!=null} onClick={() => setCutY(cutY==null ? selectedRegion?.min.y ?? scene.origin.y : null)}>{cutY==null?'切层':'退出切层'}</button>
          {cutY!=null && <label className="layer-input">Y <input aria-label="编辑层 Y" type="number" min={scene.origin.y} max={scene.origin.y+scene.sizeY-1} value={cutY} onChange={event=>{if(event.target.value!=='')setCutY(Math.min(scene.origin.y+scene.sizeY-1,Math.max(scene.origin.y,Math.round(Number(event.target.value)))));}} /></label>}
          {selectedRegion && <button className="button small" onClick={()=>setCutY(selectedRegion.min.y)}>对象层</button>}
        </>}
        <button type="button" className="button small" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(value => !value)}>视角 {viewSettings.fov}°</button>
      </div>
      {settingsOpen && <div className="scene-view-settings" role="group" aria-label="视角设置">
        <label className="scene-shadow-option"><input type="checkbox" checked={freeMove} onChange={e=>setFreeMove(e.target.checked)} />沿相机平面自由移动</label>
        <label className="scene-shadow-option"><input type="checkbox" checked={barriers} onChange={e=>setBarriers(e.target.checked)} />显示屏障并允许拾取</label>
        <label>视野 FOV <output>{viewSettings.fov}°</output><input aria-label="视野 FOV" type="range" min="35" max="90" step="1" value={viewSettings.fov}
          onChange={event => setViewSettings(value => ({ ...value, fov: Number(event.target.value) }))} /></label>
        <div className="scene-fov-presets">{[45, 55, 70].map(fov => <button className={`button small quiet${viewSettings.fov === fov ? ' active' : ''}`} type="button" key={fov}
          onClick={() => setViewSettings(value => ({ ...value, fov }))}>{fov}°</button>)}</div>
        <label>飞行速度 <output>{viewSettings.flySpeed} 格/秒</output><input aria-label="飞行速度" type="range" min="1" max="40" step="1" value={viewSettings.flySpeed}
          onChange={event => setViewSettings(value => ({ ...value, flySpeed: Number(event.target.value) }))} /></label>
        <p>较小视野减少广角拉伸。设置仅保存在当前浏览器。</p>
        <p>右键转向＋WASD飞行，空格/E上移、Ctrl/Q下移，Shift加速；按住右键时滚轮调速。Alt＋左键绕焦点，Alt＋右键缩放。</p>
        <label className="scene-shadow-option"><input type="checkbox" checked={viewSettings.lighting}
          onChange={event => setViewSettings(value => ({ ...value, lighting: event.target.checked }))} />场景光照</label>
        <p>关闭光照后全亮显示，方便查看室内与背面。</p>
        <label className="scene-shadow-option"><input type="checkbox" checked={viewSettings.shadows} disabled={!viewSettings.lighting}
          onChange={event => setViewSettings(value => ({ ...value, shadows: event.target.checked }))} />太阳阴影</label>
        <p>天空与太阳照亮建筑。关闭阴影可降低显卡负载。</p>
        {settingsNotice && <p role="status">{settingsNotice}</p>}
        <button type="button" className="button small quiet" onClick={() => setViewSettings({ ...DEFAULT_SCENE_VIEW })}>恢复视角默认值</button>
      </div>}
      {hoverFace && !quickMenu && <div className="scene-face-hint">指向方块 {hoverFace.voxel.x}, {hoverFace.voxel.y}, {hoverFace.voxel.z} · {faceName(hoverFace.normal)}{hoverFace.approximate ? ' · 模组近似形状' : ''}</div>}
      {quickMenu && canQuickPlace && tool === 'select' && (
        <div ref={quickMenuRef} className="context-menu scene-quick-menu" role="group" aria-label="方块面快捷放置"
          style={{ left: quickMenu.x, top: quickMenu.y }}>
          <div className="scene-quick-coordinates">面外坐标 {quickMenu.hit.block.x}, {quickMenu.hit.block.y}, {quickMenu.hit.block.z}</div>
          <button type="button" autoFocus onClick={() => { onQuickPlace('point', quickMenu.hit.block); setQuickMenu(null); }}>
            <Icon name="point" />在此创建点
          </button>
          <button type="button" onClick={() => { onQuickPlace('region', quickMenu.hit.block); setQuickMenu(null); }}>
            <Icon name="region" />以此开始区域
          </button>
        </div>
      )}
      {regionForHandles && (
        <RegionFaceHandles key={regionForHandles.id + ':' + cameraCommand.id + ':' + viewSettings.fov} region={regionForHandles}
          cameraRef={activeCamera} freeMove={freeMove} onPreview={previewRegion} onDragActive={setRegionDragActive}
          onCommit={onResizeRegion} />
      )}
      <div className="canvas-bottom"><span className="help-line">{topView?'正交俯视 · 右键或中键平移 · 滚轮缩放 · Y 切层 · F 聚焦':'Alt＋左键环绕 · 右键转向＋WASD飞行 · 中键平移/短按放置 · Shift 点选穿透 · F聚焦'}</span></div>
      {!scene && (
        <div className="scene-empty">
          <strong>{props.hasTemplate ? '尚未上传真实场景' : '请选择副本'}</strong>
          <p>{props.hasTemplate ? <>游戏内保存建筑后会自动同步场景，也可执行 <code>/pve admin cluster upload &lt;模板ID&gt;</code> 刷新。</> : '游戏同步模板后可在顶部列表选择。'}</p>
        </div>
      )}
    </div>
  );
}

function faceName(normal: THREE.Vector3): string {
  if (normal.y) return normal.y > 0 ? '顶面 Y+' : '底面 Y−';
  if (normal.x) return normal.x > 0 ? '侧面 X+' : '侧面 X−';
  return normal.z > 0 ? '侧面 Z+' : '侧面 Z−';
}

function disposeVoxelMesh(mesh:THREE.Mesh) {
  mesh.traverse(object=>{if(object instanceof THREE.Mesh){ object.geometry.dispose(); const materials=Array.isArray(object.material)?object.material:[object.material]; materials.forEach(material=>material.dispose()); }});
}

function clearGroup(group: THREE.Group) {
  for (const child of [...group.children]) {
    group.remove(child);
    child.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((value) => value.dispose());
      else if (material) material.dispose();
    });
  }
}

function findSelection(object: THREE.Object3D): Selection | null {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (current.userData?.selection) return current.userData.selection as Selection;
    current = current.parent;
  }
  return null;
}

function boxFromRegion(region: Region): THREE.Box3 {
  const min = new THREE.Vector3(region.min.x, region.min.y, region.min.z);
  const max = new THREE.Vector3(region.max.x + 1, region.max.y + 1, region.max.z + 1);
  return new THREE.Box3(min, max);
}
