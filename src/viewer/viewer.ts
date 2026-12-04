// three.js viewport: renders an ACU mesh with the FAF shader port, rigid bone
// skinning, upgrade bone visibility, walk animation, picking and a simple
// glow (bloom) pass driven by the shader's glow output like the game.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { makeAcuMaterial, makeEnvMap, FACTION_INDEX, MAX_BONES } from './material';
import type { FactionKey } from '../lib/acu';
import type { RGBAImage } from '../lib/dds';
import type { ScaAnim } from '../lib/sca';
import { composeTR, mul4, invertRigid, type ScmBone } from '../lib/scm';

export interface RenderMesh {
  bones: ScmBone[];
  pos: Float32Array;
  normal: Float32Array;
  tangent: Float32Array;
  binormal: Float32Array;
  uv: Float32Array;
  bone: Float32Array;
  indices: Uint32Array | Uint16Array;
}

export interface PickResult {
  point: THREE.Vector3; // model space
  normal: THREE.Vector3; // model space
  bone: number;
  /** first vertex of the hit triangle (maps a hit to a part) */
  vertex: number;
  /** interpolated texture coordinate */
  uv: THREE.Vector2;
}

export type ViewName = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom';

/** camera directions (from the target) for the numpad views; the ACU faces +Z */
const VIEW_DIRS: Record<ViewName, [number, number, number]> = {
  front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0],
};
const PERSP_FOV = 32;
const ORTHO_FOV = 1.2;

function toTexture(img: RGBAImage): THREE.DataTexture {
  const t = new THREE.DataTexture(img.data, img.width, img.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Blend colour normally but leave the target's alpha (= glow amount) alone. */
export function keepAlpha<T extends THREE.Material>(m: T): T {
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
}

const blurFrag = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D src;
uniform vec2 dir;
uniform bool extract;
out vec4 o;
vec4 tap(vec2 uv) {
  vec4 c = texture(src, uv);
  return extract ? vec4(c.rgb * c.a, 1.0) : c;
}
void main() {
  vec4 s = tap(vUv) * 0.227027;
  s += (tap(vUv + dir * 1.3846) + tap(vUv - dir * 1.3846)) * 0.3162162;
  s += (tap(vUv + dir * 3.2308) + tap(vUv - dir * 3.2308)) * 0.0702703;
  o = s;
}`;
const quadVert = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const compFrag = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D scene;
uniform sampler2D bloom;
uniform float strength;
out vec4 o;
void main() {
  vec4 c = texture(scene, vUv);
  o = vec4(c.rgb + texture(bloom, vUv).rgb * strength, 1.0);
}`;

export class AcuViewer {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  material: THREE.RawShaderMaterial;
  mesh: THREE.Mesh | null = null;
  root = new THREE.Group();
  overlay = new THREE.Group();
  private restWorld: Float32Array[] = [];
  private restInv: Float32Array[] = [];
  private bones: ScmBone[] = [];
  private visible: boolean[] = [];
  private anim: ScaAnim | null = null;
  private animMap: number[] = [];
  animPlaying = false;
  animSpeed = 1;
  private animTime = 0;
  private textures: THREE.DataTexture[] = [];
  private raf = 0;
  private lastT = 0;
  private ground: THREE.Mesh;
  private rtScene: THREE.WebGLRenderTarget;
  private rtA: THREE.WebGLRenderTarget;
  private rtB: THREE.WebGLRenderTarget;
  private blurMat: THREE.RawShaderMaterial;
  private compMat: THREE.RawShaderMaterial;
  private quad: THREE.Mesh;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  bloomStrength = 1.2;
  onFrame?: () => void;
  private resizeObs: ResizeObserver;
  private scale = 1;
  private height = 1;
  /** fake orthographic view: a very narrow field of view from far away, so picking,
   *  gizmos and overlays keep working with the one perspective camera */
  ortho = false;
  /** ortho was switched on by a numpad view and ends when the user orbits */
  private autoOrtho = false;
  private tween: { t0: number; ms: number; fromDir: THREE.Vector3; rot: THREE.Quaternion; fromDist: number; toDist: number; fromTarget: THREE.Vector3; toTarget: THREE.Vector3 } | null = null;
  onViewChange?: () => void;

  constructor(public container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.05, 200);
    this.camera.position.set(3.2, 2.4, 5.2);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.1, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 0.8;
    this.controls.maxDistance = 25;
    // Blender: middle-drag orbits, Shift+middle pans, Ctrl+middle zooms, wheel zooms.
    // Left-drag on empty space also orbits and right-drag pans, for mice without a usable wheel button.
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      if (e.button === 1) this.controls.mouseButtons.MIDDLE = e.ctrlKey ? THREE.MOUSE.DOLLY : THREE.MOUSE.ROTATE;
    }, true);
    // orbiting out of a numpad view goes back to perspective (Blender's Auto Perspective)
    this.controls.addEventListener('start', () => {
      this.tween = null;
      if (this.autoOrtho && (this.controls as unknown as { state: number }).state === 0) this.setOrtho(false);
    });
    this.material = makeAcuMaterial(makeEnvMap());
    // ground with soft contact shadow
    const gc = document.createElement('canvas');
    gc.width = gc.height = 256;
    const g = gc.getContext('2d')!;
    const grad = g.createRadialGradient(128, 128, 4, 128, 128, 128);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.45, 'rgba(0,0,0,0.25)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const shadowTex = new THREE.CanvasTexture(gc);
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(3, 3),
      keepAlpha(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.scene.add(this.ground);
    const grid = new THREE.GridHelper(12, 24, 0x39424d, 0x2a3138);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.55;
    keepAlpha(grid.material as THREE.Material);
    grid.position.y = -0.001;
    this.scene.add(grid);
    // background gradient drawn first; leaves alpha (= glow) at zero
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), keepAlpha(new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }',
      fragmentShader: 'varying vec2 vUv; void main(){ vec3 top = vec3(0.13,0.15,0.18); vec3 bot = vec3(0.07,0.08,0.10); float v = smoothstep(0.0, 1.0, vUv.y); vec2 c = vUv - vec2(0.5, 0.45); float vig = 1.0 - dot(c, c) * 0.9; gl_FragColor = vec4(mix(bot, top, v) * vig, 1.0); }',
      depthWrite: false, depthTest: false,
    })));
    bg.frustumCulled = false;
    bg.renderOrder = -1000;
    this.scene.add(bg);
    this.scene.add(this.root);
    this.root.add(this.overlay);
    // render targets for bloom
    const rtOpts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat } as const;
    this.rtScene = new THREE.WebGLRenderTarget(1, 1, { ...rtOpts, samples: 4 });
    this.rtA = new THREE.WebGLRenderTarget(1, 1, rtOpts);
    this.rtB = new THREE.WebGLRenderTarget(1, 1, rtOpts);
    this.blurMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: quadVert, fragmentShader: blurFrag,
      uniforms: { src: { value: null }, dir: { value: new THREE.Vector2() }, extract: { value: false } },
      depthTest: false, depthWrite: false,
    });
    this.compMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: quadVert, fragmentShader: compFrag,
      uniforms: { scene: { value: null }, bloom: { value: null }, strength: { value: 1 } },
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio();
    this.rtScene.setSize(w * pr, h * pr);
    this.rtA.setSize((w * pr) >> 2, (h * pr) >> 2);
    this.rtB.setSize((w * pr) >> 2, (h * pr) >> 2);
  }

  setFaction(f: FactionKey, uniformScale: number, height: number) {
    this.material.uniforms.faction.value = FACTION_INDEX[f];
    this.scale = uniformScale;
    this.root.scale.setScalar(uniformScale);
    const h = height * uniformScale;
    this.ground.scale.setScalar(Math.max(1, h * 0.9));
    this.height = height;
    this.setOrtho(false);
    this.tween = null;
    this.controls.target.set(0, h * 0.55, 0);
    const d = h * 2.6 + 1.5;
    this.camera.position.set(d * 0.55, h * 0.9, d * 0.85);
    this.controls.update();
  }

  /** the angled view the editor opens with */
  homeView() {
    const h = this.height * this.scale;
    const d = h * 2.6 + 1.5;
    const dir = new THREE.Vector3(d * 0.55, h * 0.9 - h * 0.55, d * 0.85);
    this.animateTo(dir.clone().normalize(), dir.length() * this.orthoFactor(), new THREE.Vector3(0, h * 0.55, 0));
    if (this.autoOrtho) this.setOrtho(false);
  }

  /** numpad views; they switch to ortho like Blender does */
  view(name: ViewName) {
    const [x, y, z] = VIEW_DIRS[name];
    // a hair off the pole so the orbit controls keep a defined up direction (front of the ACU at the bottom in top view)
    const dir = new THREE.Vector3(x, y, z + (y !== 0 ? 1e-4 : 0)).normalize();
    if (!this.ortho) { this.setOrtho(true); this.autoOrtho = true; }
    this.animateTo(dir, this.camera.position.distanceTo(this.controls.target), this.controls.target.clone());
  }

  /** orbit by angles in radians (numpad 4/6/8/2) */
  orbit(left: number, up: number) {
    if (this.autoOrtho) this.setOrtho(false);
    this.controls.rotateLeft(left);
    this.controls.rotateUp(up);
  }

  zoom(factor: number) {
    if (factor > 1) this.controls.dollyIn(factor); else this.controls.dollyOut(1 / factor);
  }

  /** centre the view on a model-space point and fit a model-space radius */
  frame(point: THREE.Vector3, radius: number) {
    const target = point.clone().multiplyScalar(this.scale);
    const r = Math.max(radius * this.scale, 0.05);
    const fov = (PERSP_FOV * Math.PI) / 180;
    const dist = Math.max(this.controls.minDistance / this.orthoFactor(), (r / Math.sin(fov / 2)) * 1.15);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.animateTo(dir, dist * this.orthoFactor(), target);
  }

  frameAll() {
    const h = this.height;
    this.frame(new THREE.Vector3(0, h * 0.55, 0), h * 0.62);
  }

  private orthoFactor() {
    return this.ortho ? Math.tan((PERSP_FOV * Math.PI) / 360) / Math.tan((ORTHO_FOV * Math.PI) / 360) : 1;
  }

  setOrtho(on: boolean) {
    this.autoOrtho = false;
    if (on === this.ortho) return;
    const before = this.orthoFactor();
    this.ortho = on;
    const k = this.orthoFactor() / before;
    if (this.tween) { this.tween.fromDist *= k; this.tween.toDist *= k; }
    const off = this.camera.position.clone().sub(this.controls.target).multiplyScalar(k);
    this.camera.position.copy(this.controls.target).add(off);
    this.camera.fov = on ? ORTHO_FOV : PERSP_FOV;
    const f = this.orthoFactor();
    this.controls.minDistance = 0.8 * f;
    this.controls.maxDistance = 25 * f;
    this.camera.near = on ? off.length() * 0.2 : 0.05;
    this.camera.far = on ? off.length() * 4 : 200;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.onViewChange?.();
  }

  private animateTo(dir: THREE.Vector3, dist: number, target: THREE.Vector3, ms = 220) {
    const fromDir = this.camera.position.clone().sub(this.controls.target);
    const fromDist = fromDir.length();
    fromDir.normalize();
    this.tween = {
      t0: performance.now(), ms, fromDir, rot: new THREE.Quaternion().setFromUnitVectors(fromDir, dir.clone().normalize()),
      fromDist, toDist: dist, fromTarget: this.controls.target.clone(), toTarget: target.clone(),
    };
  }

  private stepTween() {
    const tw = this.tween;
    if (!tw) return;
    const k = Math.min(1, (performance.now() - tw.t0) / tw.ms);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const q = new THREE.Quaternion().slerp(tw.rot, e);
    const dir = tw.fromDir.clone().applyQuaternion(q);
    const dist = tw.fromDist + (tw.toDist - tw.fromDist) * e;
    this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, e);
    this.camera.position.copy(this.controls.target).addScaledVector(dir, dist);
    if (this.ortho) { this.camera.near = dist * 0.2; this.camera.far = dist * 4; this.camera.updateProjectionMatrix(); }
    if (k >= 1) this.tween = null;
  }

  /** ray through a screen point, in model space */
  rayAt(clientX: number, clientY: number): THREE.Ray {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.camera);
    const inv = this.root.matrixWorld.clone().invert();
    return new THREE.Ray(rc.ray.origin.clone().applyMatrix4(inv), rc.ray.direction.clone().transformDirection(inv));
  }

  /** model-space point to client (page) pixels */
  toClient(p: THREE.Vector3): THREE.Vector2 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const v = this.project(p);
    return new THREE.Vector2(v.x + rect.left, v.y + rect.top);
  }

  /** camera position in model space */
  cameraModel(): THREE.Vector3 {
    return this.camera.position.clone().applyMatrix4(this.root.matrixWorld.clone().invert());
  }

  /** screen pixels per model unit at a model-space point */
  pixelsPerUnit(p: THREE.Vector3): number {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = p.clone().applyMatrix4(this.root.matrixWorld);
    const dist = Math.max(1e-6, w.distanceTo(this.camera.position));
    return (rect.height / (2 * dist * Math.tan((this.camera.fov * Math.PI) / 360))) * this.scale;
  }

  get modelScale() { return this.scale; }

  setMesh(rm: RenderMesh) {
    if (this.mesh) {
      this.root.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(rm.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(rm.normal, 3));
    g.setAttribute('tangent3', new THREE.BufferAttribute(rm.tangent, 3));
    g.setAttribute('binormal3', new THREE.BufferAttribute(rm.binormal, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(rm.uv, 2));
    g.setAttribute('boneIndex', new THREE.BufferAttribute(rm.bone, 1));
    g.setIndex(new THREE.BufferAttribute(rm.indices, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
    const sameSkeleton = this.bones.length === rm.bones.length && this.bones.every((b, i) => b.name === rm.bones[i].name);
    this.bones = rm.bones;
    if (!sameSkeleton) {
      this.restWorld = [];
      for (let i = 0; i < rm.bones.length; i++) {
        const b = rm.bones[i];
        const local = composeTR(b.pos, b.rot);
        this.restWorld.push(b.parent < 0 ? local : mul4(this.restWorld[b.parent], local));
      }
      this.restInv = this.restWorld.map(invertRigid);
      this.visible = rm.bones.map(() => true);
      this.bindAnim();
    }
    this.updateBones();
  }

  setTextures(albedo: RGBAImage, spec: RGBAImage, normals: RGBAImage) {
    this.textures.forEach((t) => t.dispose());
    this.textures = [toTexture(albedo), toTexture(spec), toTexture(normals)];
    this.material.uniforms.albedoMap.value = this.textures[0];
    this.material.uniforms.specularMap.value = this.textures[1];
    this.material.uniforms.normalsMap.value = this.textures[2];
  }

  /** Update texture contents in place (same size) without reallocating. */
  updateTexture(which: 0 | 1 | 2, img: RGBAImage) {
    const t = this.textures[which];
    if (!t || t.image.width !== img.width || t.image.height !== img.height) return false;
    (t.image as { data: Uint8Array }).data = img.data;
    t.needsUpdate = true;
    return true;
  }

  setTeamColor(hex: string) {
    (this.material.uniforms.teamColor.value as THREE.Color).set(hex);
  }

  setViewMode(m: number) { this.material.uniforms.viewMode.value = m; }

  setBoneVisibility(vis: boolean[]) {
    this.visible = vis;
    const arr = this.material.uniforms.boneVisible.value as number[];
    for (let i = 0; i < MAX_BONES; i++) arr[i] = i < vis.length ? (vis[i] ? 1 : 0) : 1;
  }

  setAnimation(anim: ScaAnim | null) {
    this.anim = anim;
    this.animTime = 0;
    this.bindAnim();
    this.updateBones();
  }

  private bindAnim() {
    this.animMap = [];
    if (!this.anim) return;
    const idx = new Map(this.anim.boneNames.map((n, i) => [n.toLowerCase(), i]));
    this.bones.forEach((b, i) => {
      const lower = b.name.toLowerCase().replace(/^lod1_/, '');
      this.animMap[i] = idx.get(lower) ?? -1;
    });
  }

  private updateBones() {
    const mats = this.material.uniforms.bones.value as THREE.Matrix4[];
    const n = this.bones.length;
    if (!this.anim || (!this.animPlaying && this.animTime === 0)) {
      for (let i = 0; i < MAX_BONES; i++) mats[i].identity();
      return;
    }
    const a = this.anim;
    const nb = a.boneNames.length;
    const t = this.animTime % a.duration;
    let f0 = 0;
    while (f0 < a.frameTimes.length - 2 && a.frameTimes[f0 + 1] <= t) f0++;
    const f1 = Math.min(a.frameTimes.length - 1, f0 + 1);
    const span = a.frameTimes[f1] - a.frameTimes[f0];
    const k = span > 0 ? (t - a.frameTimes[f0]) / span : 0;
    const world: Float32Array[] = [];
    const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion();
    for (let i = 0; i < n; i++) {
      const b = this.bones[i];
      let local: Float32Array;
      const ai = this.animMap[i];
      if (ai >= 0 && i > 0) {
        const o0 = (f0 * nb + ai) * 7, o1 = (f1 * nb + ai) * 7;
        const d = a.data;
        const p = [d[o0] + (d[o1] - d[o0]) * k, d[o0 + 1] + (d[o1 + 1] - d[o0 + 1]) * k, d[o0 + 2] + (d[o1 + 2] - d[o0 + 2]) * k];
        q0.set(d[o0 + 4], d[o0 + 5], d[o0 + 6], d[o0 + 3]);
        q1.set(d[o1 + 4], d[o1 + 5], d[o1 + 6], d[o1 + 3]);
        q0.slerp(q1, k);
        local = composeTR(p, [q0.w, q0.x, q0.y, q0.z]);
      } else if (ai >= 0 && i === 0) {
        // keep the root at its rest height so the unit walks in place
        const o0 = (f0 * nb + ai) * 7, o1 = (f1 * nb + ai) * 7;
        const d = a.data;
        q0.set(d[o0 + 4], d[o0 + 5], d[o0 + 6], d[o0 + 3]);
        q1.set(d[o1 + 4], d[o1 + 5], d[o1 + 6], d[o1 + 3]);
        q0.slerp(q1, k);
        const y = d[o0 + 1] + (d[o1 + 1] - d[o0 + 1]) * k;
        local = composeTR([b.pos[0], y, b.pos[2]], [q0.w, q0.x, q0.y, q0.z]);
      } else {
        local = composeTR(b.pos, b.rot);
      }
      world.push(b.parent < 0 ? local : mul4(world[b.parent], local));
    }
    for (let i = 0; i < MAX_BONES; i++) {
      if (i < n) mats[i].fromArray(mul4(world[i], this.restInv[i]));
      else mats[i].identity();
    }
  }

  setAnimPlaying(on: boolean) {
    this.animPlaying = on;
    if (!on) { this.animTime = 0; this.updateBones(); }
  }

  /** Raycast against the rest pose (animation must be paused). */
  pick(clientX: number, clientY: number): PickResult | null {
    if (!this.mesh) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.camera);
    const hits = rc.intersectObject(this.mesh, false);
    const boneAttr = this.mesh.geometry.getAttribute('boneIndex');
    const nAttr = this.mesh.geometry.getAttribute('normal');
    for (const h of hits) {
      if (!h.face) continue;
      const bone = Math.round(boneAttr.getX(h.face.a));
      if (this.visible[bone] === false) continue;
      const p = this.mesh.worldToLocal(h.point.clone());
      // interpolated vertex normal
      const bc = new THREE.Vector3();
      THREE.Triangle.getBarycoord(p,
        new THREE.Vector3().fromBufferAttribute(this.mesh.geometry.getAttribute('position'), h.face.a),
        new THREE.Vector3().fromBufferAttribute(this.mesh.geometry.getAttribute('position'), h.face.b),
        new THREE.Vector3().fromBufferAttribute(this.mesh.geometry.getAttribute('position'), h.face.c), bc);
      const n = new THREE.Vector3()
        .addScaledVector(new THREE.Vector3().fromBufferAttribute(nAttr, h.face.a), bc.x)
        .addScaledVector(new THREE.Vector3().fromBufferAttribute(nAttr, h.face.b), bc.y)
        .addScaledVector(new THREE.Vector3().fromBufferAttribute(nAttr, h.face.c), bc.z)
        .normalize();
      const uvA = this.mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
      const uv = new THREE.Vector2()
        .addScaledVector(new THREE.Vector2().fromBufferAttribute(uvA, h.face.a), bc.x)
        .addScaledVector(new THREE.Vector2().fromBufferAttribute(uvA, h.face.b), bc.y)
        .addScaledVector(new THREE.Vector2().fromBufferAttribute(uvA, h.face.c), bc.z);
      return { point: p, normal: n, bone, vertex: h.face.a, uv };
    }
    return null;
  }

  /** Model-space to screen pixels (for UI handles). */
  project(p: THREE.Vector3): THREE.Vector2 {
    const w = p.clone().applyMatrix4(this.root.matrixWorld).project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2((w.x * 0.5 + 0.5) * rect.width, (-w.y * 0.5 + 0.5) * rect.height);
  }

  private loop(t: number) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (t - this.lastT) / 1000);
    this.lastT = t;
    if (this.animPlaying && this.anim) {
      this.animTime += dt * this.animSpeed;
      this.updateBones();
    }
    this.stepTween();
    this.controls.update();
    // studio lighting: the sun sits above-left behind the camera, so the side
    // you look at is always lit
    const sun = this.material.uniforms.sunDirection.value as THREE.Vector3;
    sun.set(-0.45, 0.65, 0.62).normalize().applyQuaternion(this.camera.quaternion);
    sun.y = Math.max(sun.y, 0.35);
    sun.normalize();
    this.onFrame?.();
    this.render();
  }

  render() {
    const r = this.renderer;
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x1b1f24, 0);
    r.clear();
    r.render(this.scene, this.camera);
    // bloom from alpha-weighted colour
    this.quad.material = this.blurMat;
    this.blurMat.uniforms.src.value = this.rtScene.texture;
    this.blurMat.uniforms.extract.value = true;
    this.blurMat.uniforms.dir.value.set(1 / this.rtA.width, 0);
    r.setRenderTarget(this.rtA); r.render(this.quadScene, this.quadCam);
    this.blurMat.uniforms.extract.value = false;
    for (let i = 0; i < 2; i++) {
      this.blurMat.uniforms.src.value = this.rtA.texture;
      this.blurMat.uniforms.dir.value.set(0, (1 + i) / this.rtA.height);
      r.setRenderTarget(this.rtB); r.render(this.quadScene, this.quadCam);
      this.blurMat.uniforms.src.value = this.rtB.texture;
      this.blurMat.uniforms.dir.value.set((1 + i) / this.rtA.width, 0);
      r.setRenderTarget(this.rtA); r.render(this.quadScene, this.quadCam);
    }
    this.quad.material = this.compMat;
    this.compMat.uniforms.scene.value = this.rtScene.texture;
    this.compMat.uniforms.bloom.value = this.rtA.texture;
    this.compMat.uniforms.strength.value = this.bloomStrength;
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);
  }

  screenshot(): string {
    this.render();
    return this.renderer.domElement.toDataURL('image/png');
  }
}
