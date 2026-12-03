import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { AcuViewer } from '../viewer/viewer';
import { useStore, store, editSkin, toast } from './store';
import { engine, ensureSkin } from './actions';
import { FACTIONS, hiddenRoots, boneVisibility, type UpgradeState } from '../lib/acu';
import { emptySkin, uid, type Part, type Stroke } from '../lib/skin';
import { paint as makePaint } from '../lib/factory';
import { partLocalMesh } from '../lib/parts/place';
import { Icon } from './icons';
import { Segmented } from './controls';
import { BrushSettings } from './Properties';
import type { ScmMesh } from '../lib/scm';

const TEAM_COLOURS = ['#e8452c', '#2c6ce8', '#3aa63a', '#e8c62c', '#8b3ae8', '#e87b2c', '#2cc8e8', '#e83a9c', '#f0f0f0', '#555555'];

export function Viewport() {
  const host = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<AcuViewer | null>(null);
  const [ready, setReady] = useState(false);
  const faction = useStore((s) => s.faction);
  const info = useStore((s) => s.info[s.faction]);
  const skin = useStore((s) => s.pack[s.faction]);
  const lod = useStore((s) => s.lod);
  const lastBake = useStore((s) => s.lastBake);
  const teamColor = useStore((s) => s.teamColor);
  const viewMode = useStore((s) => s.viewMode);
  const upgrades = useStore((s) => s.upgrades[s.faction]);
  const walk = useStore((s) => s.walk);
  const tool = useStore((s) => s.tool);
  const baking = useStore((s) => s.baking);
  const selection = useStore((s) => s.selection);
  const [showUpgrades, setShowUpgrades] = useState(false);
  const [gizmoMode, setGizmoMode] = useState<'translate' | 'rotate' | 'scale'>('translate');
  const meshSig = useRef('');
  // W / E / R switch the part gizmo like in most 3D tools
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') || e.ctrlKey || e.metaKey) return;
      if (store.get().selection?.kind !== 'part') return;
      const m = ({ w: 'translate', e: 'rotate', r: 'scale' } as const)[e.key.toLowerCase() as 'w' | 'e' | 'r'];
      if (m) { setGizmoMode(m); store.set({ tool: 'orbit' }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // create viewer
  useEffect(() => {
    const v = new AcuViewer(host.current!);
    viewerRef.current = v;
    (window as unknown as { __acuViewer: AcuViewer }).__acuViewer = v;
    setReady(true);
    return () => { v.dispose(); viewerRef.current = null; };
  }, []);

  // faction framing
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !info) return;
    v.setFaction(faction, FACTIONS[faction].uniformScale, info.height);
    meshSig.current = '';
  }, [ready, faction, info]);

  // request bakes
  useEffect(() => {
    if (!info) return;
    const t = setTimeout(() => engine.bake(faction, lod, skin ?? emptySkin(faction, 'Stock')), 25);
    return () => clearTimeout(t);
  }, [faction, lod, skin, info]);

  // show bake results
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !lastBake || lastBake.faction !== faction) return;
    const m = lastBake.mesh;
    v.setMesh({ bones: m.bones, pos: m.pos, normal: m.normal, tangent: m.tangent, binormal: m.binormal, uv: m.uv, bone: m.bone, indices: m.indices });
    const sameSize = v.updateTexture(0, lastBake.albedo) && v.updateTexture(1, lastBake.spec) && v.updateTexture(2, lastBake.normals);
    if (!sameSize) v.setTextures(lastBake.albedo, lastBake.spec, lastBake.normals);
    if (lastBake.warnings.length) toast(lastBake.warnings.join(' '), 'error');
  }, [lastBake, faction]);

  // upgrades -> bone visibility
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !lastBake) return;
    const def = FACTIONS[faction];
    const vis = boneVisibility({ bones: lastBake.mesh.bones } as ScmMesh, new Set([...hiddenRoots(def, upgrades)].map((x) => x)));
    // LOD1 bones may carry a lod1_ prefix on the root only; names otherwise match
    v.setBoneVisibility(vis);
  }, [lastBake, upgrades, faction]);

  useEffect(() => { viewerRef.current?.setTeamColor(teamColor); }, [teamColor, ready]);
  useEffect(() => { viewerRef.current?.setViewMode(viewMode); }, [viewMode, ready]);
  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    v.setAnimation(walk && info?.walk ? info.walk : null);
    v.animSpeed = FACTIONS[faction].walkRate / 2;
    v.setAnimPlaying(walk);
  }, [walk, info, faction, ready]);
  // painting and placing need the rest pose
  useEffect(() => { if ((tool === 'paint' || tool === 'decal') && store.get().walk) store.set({ walk: false }); }, [tool]);

  // ---------------------------------------------------------------- tools
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !info) return;
    const el = host.current!;
    const height = info.height;
    // brush cursor
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }));
    ring.renderOrder = 10;
    ring.visible = false;
    v.overlay.add(ring);
    // live stroke preview
    const maxDabs = 2000;
    const dabs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }), maxDabs);
    dabs.count = 0;
    dabs.frustumCulled = false;
    v.overlay.add(dabs);
    const tmpM = new THREE.Matrix4();
    let stroke: { pts: number[]; last: THREE.Vector3 | null } | null = null;
    let decalDrag = false;

    const paintLayerId = (): string => {
      const s = store.get();
      const sk = s.pack[s.faction];
      const sel = s.selection;
      if (sel?.kind === 'layer' && sk?.layers.find((l) => l.id === sel.id)?.type === 'paint') return sel.id;
      const top = sk?.layers.slice().reverse().find((l) => l.type === 'paint');
      if (top) { store.set({ selection: { kind: 'layer', id: top.id } }); return top.id; }
      ensureSkin();
      const l = makePaint('Paint');
      editSkin((x) => { x.layers.push(l); });
      store.set({ selection: { kind: 'layer', id: l.id }, leftTab: 'layers' });
      return l.id;
    };

    const placeDecal = (hit: { point: THREE.Vector3; normal: THREE.Vector3 }, coalesce: string) => {
      const s = store.get();
      const sel = s.selection;
      if (sel?.kind !== 'layer') return;
      const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(v.camera.quaternion);
      editSkin((sk) => {
        const l = sk.layers.find((x) => x.id === sel.id);
        if (!l || l.type !== 'decal') return;
        l.position = [hit.point.x, hit.point.y, hit.point.z];
        l.normal = [hit.normal.x, hit.normal.y, hit.normal.z];
        l.up = [camUp.x, camUp.y, camUp.z];
      }, coalesce);
    };

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const s = store.get();
      if (s.tool === 'paint') {
        const hit = v.pick(e.clientX, e.clientY);
        if (!hit) return;
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        stroke = { pts: [], last: null };
        dabs.count = 0;
        (dabs.material as THREE.MeshBasicMaterial).color.set(s.brush.erase ? '#ffffff' : s.brush.color);
        addPoint(hit);
      } else if (s.tool === 'decal') {
        const hit = v.pick(e.clientX, e.clientY);
        if (!hit) return;
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        decalDrag = true;
        placeDecal(hit, 'decal-drag-' + uid());
      }
    };
    let dragKey = '';
    const addPoint = (hit: { point: THREE.Vector3; normal: THREE.Vector3 }) => {
      if (!stroke) return;
      const r = store.get().brush.radius * height;
      if (stroke.last && stroke.last.distanceTo(hit.point) < r * 0.3) return;
      stroke.pts.push(hit.point.x, hit.point.y, hit.point.z, hit.normal.x, hit.normal.y, hit.normal.z);
      stroke.last = hit.point.clone();
      if (dabs.count < maxDabs) {
        tmpM.makeScale(r, r, r).setPosition(hit.point);
        dabs.setMatrixAt(dabs.count++, tmpM);
        dabs.instanceMatrix.needsUpdate = true;
      }
    };
    const move = (e: PointerEvent) => {
      const s = store.get();
      if (s.tool === 'paint') {
        const hit = v.pick(e.clientX, e.clientY);
        if (hit) {
          const r = s.brush.radius * height;
          ring.visible = true;
          ring.position.copy(hit.point).addScaledVector(hit.normal, r * 0.05);
          ring.lookAt(hit.point.clone().add(hit.normal));
          ring.scale.setScalar(r);
          if (stroke) addPoint(hit);
        } else ring.visible = false;
      } else ring.visible = false;
      if (decalDrag) {
        const hit = v.pick(e.clientX, e.clientY);
        if (hit) { if (!dragKey) dragKey = 'decal-drag-' + uid(); placeDecal(hit, dragKey); }
      }
    };
    const up = () => {
      if (stroke && stroke.pts.length) {
        const s = store.get();
        const b = s.brush;
        const st: Stroke = { color: b.color, finish: b.finish, glow: b.glow, radius: b.radius * height, hardness: b.hardness, opacity: b.opacity, erase: b.erase, points: stroke.pts, mirror: b.mirror };
        const id = paintLayerId();
        editSkin((sk) => { const l = sk.layers.find((x) => x.id === id); if (l && l.type === 'paint') l.strokes.push(st); });
      }
      stroke = null;
      decalDrag = false;
      dragKey = '';
      // keep the preview until the bake lands
      setTimeout(() => { dabs.count = 0; }, 900);
    };
    el.addEventListener('pointerdown', down, true);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', () => { ring.visible = false; });
    return () => {
      el.removeEventListener('pointerdown', down, true);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      v.overlay.remove(ring); v.overlay.remove(dabs);
    };
  }, [ready, info]);

  // decal frame + part gizmo
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !info || !skin || !selection) return;
    const objs: THREE.Object3D[] = [];
    let cleanup = () => {};
    if (selection.kind === 'layer') {
      const l = skin.layers.find((x) => x.id === selection.id);
      if (l?.type === 'decal') {
        const w = l.size, h = l.size / (l.aspect || 1);
        const frames = [[l.position, l.normal, l.up]];
        if (l.mirror) frames.push([[-l.position[0], l.position[1], l.position[2]], [-l.normal[0], l.normal[1], l.normal[2]], [-l.up[0], l.up[1], l.up[2]]]);
        for (const [p, n, u] of frames) {
          const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-w / 2, -h / 2, 0), new THREE.Vector3(w / 2, -h / 2, 0), new THREE.Vector3(w / 2, h / 2, 0), new THREE.Vector3(-w / 2, h / 2, 0)]);
          const line = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false, transparent: true }));
          line.renderOrder = 11;
          const N = new THREE.Vector3(...n).normalize();
          let U = new THREE.Vector3(...u);
          U.addScaledVector(N, -U.dot(N)).normalize();
          if (U.lengthSq() < 0.5) U = new THREE.Vector3(0, 1, 0);
          const R = new THREE.Vector3().crossVectors(U, N);
          const rot = (l.rotation * Math.PI) / 180;
          const R2 = R.clone().multiplyScalar(Math.cos(rot)).addScaledVector(U, Math.sin(rot));
          const U2 = U.clone().multiplyScalar(Math.cos(rot)).addScaledVector(R, -Math.sin(rot));
          line.matrixAutoUpdate = false;
          line.matrix.makeBasis(R2, U2, N).setPosition(new THREE.Vector3(...p).addScaledVector(N, w * 0.02));
          v.overlay.add(line);
          objs.push(line);
        }
      }
    } else {
      const part = skin.parts.find((x) => x.id === selection.id);
      if (part && store.get().tool === 'orbit') cleanup = attachGizmo(v, part, info.anchors, gizmoMode, skin.meshes, skin.partScale ?? 1);
    }
    return () => { objs.forEach((o) => v.overlay.remove(o)); cleanup(); };
  }, [ready, info, skin, selection, gizmoMode, tool]);

  const def = FACTIONS[faction];
  const upCount = Object.values(upgrades).filter(Boolean).length;
  const setUp = (slot: string, val: string) => store.set({ upgrades: { ...store.get().upgrades, [faction]: { ...upgrades, [slot]: val } as UpgradeState } });
  const isPart = selection?.kind === 'part';

  return (
    <div className="viewport">
      <div ref={host} className={'viewport-canvas' + (tool === 'paint' ? ' painting' : tool === 'decal' ? ' placing' : '')} />
      <div className="vp-toolbar">
        <div className="vp-group">
          <button className={'icon-btn' + (tool === 'orbit' ? ' active' : '')} title="Move the camera / part gizmo (Esc)" onClick={() => store.set({ tool: 'orbit' })}><Icon.cursor /></button>
          <button className={'icon-btn' + (tool === 'paint' ? ' active' : '')} title="Paint brush" onClick={() => store.set({ tool: tool === 'paint' ? 'orbit' : 'paint' })}><Icon.brush /></button>
        </div>
        {isPart && tool === 'orbit' && (
          <div className="vp-group">
            <button className={'icon-btn' + (gizmoMode === 'translate' ? ' active' : '')} title="Move part (W)" onClick={() => setGizmoMode('translate')}><Icon.move /></button>
            <button className={'icon-btn' + (gizmoMode === 'rotate' ? ' active' : '')} title="Rotate part (E)" onClick={() => setGizmoMode('rotate')}><Icon.rotate /></button>
            <button className={'icon-btn' + (gizmoMode === 'scale' ? ' active' : '')} title="Resize part (R). Centre handle keeps proportions" onClick={() => setGizmoMode('scale')}><Icon.scale /></button>
          </div>
        )}
        <div className="vp-group team">
          <span className="vp-label">Team</span>
          {TEAM_COLOURS.map((c) => <button key={c} className={'sw' + (c === teamColor ? ' on' : '')} style={{ background: c }} title="Preview this player colour" onClick={() => store.set({ teamColor: c })} />)}
        </div>
        <div className="vp-group">
          <button className={showUpgrades ? 'on' : ''} onClick={() => setShowUpgrades(!showUpgrades)} title="Preview with upgrades">Upgrades{upCount ? ` (${upCount})` : ''}</button>
          {def.lods === 2 && <Segmented value={String(lod) as '0' | '1'} options={[{ id: '0', name: 'Close', title: 'Close-up model' }, { id: '1', name: 'Far', title: 'Model the game uses when zoomed out' }]} onChange={(x) => store.set({ lod: x === '1' ? 1 : 0 })} />}
          <button className={'icon-btn' + (walk ? ' active' : '')} title="Walk animation" onClick={() => store.set({ walk: !walk, tool: 'orbit' })}>{walk ? <Icon.pause /> : <Icon.play />}</button>
        </div>
        <div className="vp-group">
          <Segmented value={String(viewMode) as '0' | '1' | '2' | '3'} options={[{ id: '0', name: 'Shaded' }, { id: '1', name: 'Albedo', title: 'Raw colour texture' }, { id: '2', name: 'Team', title: 'Team colour mask' }, { id: '3', name: 'Glow', title: 'Glow mask' }]} onChange={(x) => store.set({ viewMode: +x as 0 | 1 | 2 | 3 })} />
          <button className="icon-btn" title="Save a screenshot" onClick={() => { const a = document.createElement('a'); a.href = viewerRef.current!.screenshot(); a.download = 'acu-skin.png'; a.click(); }}><Icon.camera /></button>
          <button className="icon-btn" title="Reset camera" onClick={() => info && viewerRef.current?.setFaction(faction, def.uniformScale, info.height)}><Icon.reset /></button>
        </div>
      </div>
      {showUpgrades && (
        <div className="upgrades-pop">
          <h4>Preview upgrades</h4>
          {def.slots.map((sl) => (
            <label key={sl.id} className="ctl select">
              <span className="ctl-label">{sl.name}</span>
              <select value={upgrades[sl.id] ?? ''} onChange={(e) => setUp(sl.id, e.target.value)}>
                <option value="">None</option>
                {sl.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
          ))}
          <button onClick={() => store.set({ upgrades: { ...store.get().upgrades, [faction]: {} } })}>Clear</button>
        </div>
      )}
      {tool === 'paint' && <div className="brush-bar"><BrushSettings compact /></div>}
      <div className="vp-status">
        {baking ? <><div className="spinner small" /> Updating…</> : lastBake ? <span className="muted">{Math.round(lastBake.ms)} ms</span> : <><div className="spinner small" /> Loading…</>}
      </div>
      {tool === 'paint' && <div className="vp-hint">Left-drag on the model paints · right-drag rotates · wheel zooms · Esc to stop</div>}
      {tool === 'decal' && <div className="vp-hint">Click or drag on the model to place the decal · Esc when done</div>}
    </div>
  );
}

/** TransformControls on a helper at the part's placement; writes back offset / rotation / scale. */
function attachGizmo(v: AcuViewer, part: Part, anchors: import('../lib/parts/place').Anchors, mode: 'translate' | 'rotate' | 'scale', meshes: import('../lib/skin').MeshAsset[], globalScale: number) {
  const a = anchors[part.anchor === 'bone' ? 'headTop' : part.anchor];
  const helper = new THREE.Object3D();
  helper.rotation.order = 'ZYX';
  const s = a.size;
  helper.position.set(a.pos[0] + part.offset[0] * s, a.pos[1] + part.offset[1] * s, a.pos[2] + part.offset[2] * s);
  helper.rotation.set((part.rotation[0] * Math.PI) / 180, (part.rotation[1] * Math.PI) / 180, (part.rotation[2] * Math.PI) / 180);
  const gs = part.scale * globalScale * s;
  helper.scale.set(gs * part.stretch[0], gs * part.stretch[1], gs * part.stretch[2]);
  v.overlay.add(helper);
  // ghost of the part shown while dragging
  const local = partLocalMesh(part, meshes);
  let ghost: THREE.Mesh | null = null;
  if (local) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(local.mesh.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(local.mesh.nrm, 3));
    g.setIndex(local.mesh.idx);
    ghost = new THREE.Mesh(g, new THREE.MeshNormalMaterial({ transparent: true, opacity: 0.6 }));
    ghost.visible = false;
    helper.add(ghost);
  }
  const tc = new TransformControls(v.camera, v.renderer.domElement);
  tc.setMode(mode);
  tc.setSpace('local');
  tc.setSize(0.8);
  tc.attach(helper);
  const gizmo = tc.getHelper();
  v.scene.add(gizmo);
  const key = 'gizmo-' + uid();
  tc.addEventListener('dragging-changed', (ev) => {
    v.controls.enabled = !(ev as unknown as { value: boolean }).value;
    if (ghost) ghost.visible = (ev as unknown as { value: boolean }).value;
  });
  tc.addEventListener('objectChange', () => {
    const off: [number, number, number] = [(helper.position.x - a.pos[0]) / s, (helper.position.y - a.pos[1]) / s, (helper.position.z - a.pos[2]) / s];
    const rot: [number, number, number] = [helper.rotation.x, helper.rotation.y, helper.rotation.z].map((r) => +((r * 180) / Math.PI).toFixed(2)) as [number, number, number];
    editSkin((sk) => {
      const p = sk.parts.find((x) => x.id === part.id);
      if (!p) return;
      p.offset = off.map((x) => +x.toFixed(4)) as [number, number, number];
      p.rotation = rot;
      if (mode === 'scale') {
        // uniform drag (centre handle) changes size, axis handles stretch
        const sx = helper.scale.x / gs, sy = helper.scale.y / gs, sz = helper.scale.z / gs;
        const uniform = Math.abs(sx - sy) < 1e-3 && Math.abs(sy - sz) < 1e-3;
        if (uniform) p.scale = +(part.scale * sx).toFixed(3);
        else p.stretch = [+sx.toFixed(3), +sy.toFixed(3), +sz.toFixed(3)];
      }
    }, key);
  });
  return () => {
    tc.detach();
    v.scene.remove(gizmo);
    tc.dispose();
    v.overlay.remove(helper);
    v.controls.enabled = true;
  };
}
