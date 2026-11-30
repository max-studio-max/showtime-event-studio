/**
 * The canonical 3D design surface. Orbit, orthographic plan and the eye-level
 * walkthrough are cameras inside the same scene — never separate drawings.
 * Models are drawn inside each object's true width × height × depth.
 */
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, OrbitControls, PerformanceMonitor, OrthographicCamera, PerspectiveCamera, TransformControls } from '@react-three/drei';
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { Scene, SceneLayer, SceneObject } from '../domain/types';
import type { Seat } from '../engine/geometry';
import { Lighting, RoomShell, type FloorFinish, type RenderStyle } from './environment';
import { chairGeometry, ObjectModel } from './models';
import { WalkController, type WalkHandle, type WalkPose, type WalkStatus } from './Walk';

export type CameraMode = 'perspective' | 'top' | 'walk';
export type ViewPreset = 'iso' | 'front' | 'side' | 'stage';
export interface ViewCommand {
  preset?: ViewPreset;
  focusId?: string;
  nonce: number;
}

interface Props {
  scene: Scene;
  cameraMode: CameraMode;
  style: RenderStyle;
  quality: 'high' | 'standard';
  showGrid: boolean;
  selected: string[];
  onSelect: (id: string | null, additive: boolean) => void;
  onMove: (id: string, x: number, z: number) => void;
  onRotate: (id: string, rotY: number) => void;
  usableSeats: Seat[];
  lostSeats: Seat[];
  blockedSeats: Set<string>;
  sightTarget: [number, number, number] | null;
  showLabels: boolean;
  hiddenLayers: Set<SceneLayer>;
  transformMode: 'translate' | 'rotate';
  viewCmd: ViewCommand;
  fmtLen: (m: number) => string;
  walkSpeed: number;
  eyeHeight: number;
  mouseLook: boolean;
  reducedMotion: boolean;
  walkRef: React.RefObject<WalkHandle>;
  poseRef: React.MutableRefObject<WalkPose>;
  onWalkStatus: (s: WalkStatus) => void;
  onMouseLookEnd: () => void;
  canvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
}

const SNAP = 0.25;
const snap = (v: number) => Math.round(v / SNAP) * SNAP;

function SelectionBox({ size, color, opacity = 1 }: { size: [number, number, number]; color: string; opacity?: number }) {
  const [w, h, d] = size;
  const hh = Math.max(h, 0.06);
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.06, hh + 0.04, d + 0.06)), [w, hh, d]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <lineSegments geometry={geo} position={[0, hh / 2, 0]} raycast={() => null} userData={{ noRay: true }}>
      <lineBasicMaterial color={color} transparent opacity={opacity} depthTest={false} />
    </lineSegments>
  );
}

interface ObjProps {
  o: SceneObject;
  show: boolean;
  selected: boolean;
  hovered: boolean;
  interactive: boolean;
  draggable: boolean;
  onSelect: Props['onSelect'];
  onMove: Props['onMove'];
  onHover: (id: string | null) => void;
}

/** One scene object: model, selection/hover outline, click-to-select and drag-on-the-floor. */
function ObjectGroup({ o, show, selected, hovered, interactive, draggable, onSelect, onMove, onHover }: ObjProps) {
  const group = useRef<THREE.Group>(null);
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  const drag = useRef<{ plane: THREE.Plane; ox: number; oz: number; moved: boolean } | null>(null);
  const hit = useMemo(() => new THREE.Vector3(), []);

  const down = (e: ThreeEvent<PointerEvent>) => {
    if (!interactive || e.button !== 0) return;
    e.stopPropagation();
    onSelect(o.id, e.shiftKey);
    if (!draggable || e.shiftKey) return;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -e.point.y);
    drag.current = { plane, ox: e.point.x - o.position[0], oz: e.point.z - o.position[2], moved: false };
    (e.target as Element).setPointerCapture(e.pointerId);
    if (controls) controls.enabled = false;
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d || !group.current) return;
    if (!e.ray.intersectPlane(d.plane, hit)) return;
    const x = e.altKey ? hit.x - d.ox : snap(hit.x - d.ox);
    const z = e.altKey ? hit.z - d.oz : snap(hit.z - d.oz);
    if (Math.abs(x - o.position[0]) > 1e-6 || Math.abs(z - o.position[2]) > 1e-6) d.moved = true;
    group.current.position.x = x;
    group.current.position.z = z;
  };
  const up = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    (e.target as Element).releasePointerCapture?.(e.pointerId);
    if (controls) controls.enabled = true;
    if (d.moved && group.current) onMove(o.id, group.current.position.x, group.current.position.z);
  };

  const isBlock = o.kind === 'seat_block';
  return (
    <group
      ref={group}
      name={o.id}
      position={o.position}
      rotation={[0, o.rotationY, 0]}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerOver={(e) => interactive && (e.stopPropagation(), onHover(o.id))}
      onPointerOut={() => interactive && onHover(null)}
    >
      {isBlock ? (
        // Seats are instanced separately; the block itself is a selectable floor pad.
        <mesh position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]} userData={{ walkSurface: 'floor' }}>
          <planeGeometry args={[o.size[0], o.size[2]]} />
          <meshBasicMaterial color="#5d7a63" transparent opacity={show ? 0 : selected || hovered ? 0.22 : 0.08} depthWrite={false} />
        </mesh>
      ) : (
        <ObjectModel o={o} show={show} />
      )}
      {selected && <SelectionBox size={o.size} color="#f2b33d" />}
      {hovered && !selected && <SelectionBox size={o.size} color="#ffffff" opacity={0.7} />}
    </group>
  );
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);

function Seats({ usable, lost, blocked, blocks, show, onSelect, interactive }: { usable: Seat[]; lost: Seat[]; blocked: Set<string>; blocks: Map<string, SceneObject>; show: boolean; onSelect: Props['onSelect']; interactive: boolean }) {
  const chairs = useRef<THREE.InstancedMesh>(null);
  const marks = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => chairGeometry(), []);
  useEffect(() => () => geo.dispose(), [geo]);

  useLayoutEffect(() => {
    const mesh = chairs.current;
    if (!mesh) return;
    usable.forEach((s, i) => {
      _q.setFromAxisAngle(_up, blocks.get(s.blockId)?.rotationY ?? 0);
      mesh.setMatrixAt(i, _m.compose(_p.set(s.x, 0, s.z), _q, _s));
      const flagged = blocked.has(`${s.blockId}:${s.row}:${s.col}`);
      // Showtime: upholstery. Design: analysis colours (flagged sightlines in amber).
      mesh.setColorAt(i, _c.set(show ? '#7c1f2c' : flagged ? '#e0a526' : '#5f8f6c'));
    });
    mesh.count = usable.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [usable, blocked, blocks, show]);

  useLayoutEffect(() => {
    const mesh = marks.current;
    if (!mesh) return;
    lost.forEach((s, i) => mesh.setMatrixAt(i, _m.compose(_p.set(s.x, 0.012, s.z), _q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), _s)));
    mesh.count = lost.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [lost]);

  return (
    <>
      {usable.length > 0 && (
        <instancedMesh
          ref={chairs}
          key={`c${usable.length}`}
          args={[geo, undefined, usable.length]}
          castShadow
          receiveShadow
          userData={{ seatList: usable }}
          onPointerDown={(e) => {
            if (!interactive || e.instanceId == null || !usable[e.instanceId]) return;
            e.stopPropagation();
            onSelect(usable[e.instanceId].blockId, e.shiftKey);
          }}
        >
          <meshStandardMaterial roughness={0.85} />
        </instancedMesh>
      )}
      {/* Seats removed by clearances: flat red markers, design view only. */}
      {!show && lost.length > 0 && (
        <instancedMesh ref={marks} key={`l${lost.length}`} args={[undefined, undefined, lost.length]} raycast={() => null} userData={{ noRay: true }}>
          <ringGeometry args={[0.1, 0.18, 16]} />
          <meshBasicMaterial color="#d04545" transparent opacity={0.85} side={THREE.DoubleSide} />
        </instancedMesh>
      )}
    </>
  );
}

function RotateGizmo({ id, onRotate }: { id: string; onRotate: Props['onRotate'] }) {
  const { scene } = useThree();
  const [target, setTarget] = useState<THREE.Object3D | null>(null);
  useEffect(() => setTarget(scene.getObjectByName(id) ?? null), [id, scene]);
  if (!target) return null;
  return <TransformControls object={target} mode="rotate" showX={false} showZ={false} rotationSnap={Math.PI / 24} onMouseUp={() => onRotate(id, target.rotation.y)} />;
}

/** Orbit camera with animated view presets and focus-on-object. */
function OrbitRig({ room, cmd, objects }: { room: Scene['room']; cmd: ViewCommand; objects: SceneObject[] }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const camera = useThree((s) => s.camera);
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const span = Math.max(room.widthM, room.depthM);

  useEffect(() => {
    if (!cmd.nonce) return;
    const c = controls.current;
    if (cmd.focusId) {
      const o = objects.find((x) => x.id === cmd.focusId);
      if (!o || !c) return;
      const target = new THREE.Vector3(o.position[0], o.position[1] + o.size[1] / 2, o.position[2]);
      const dir = camera.position.clone().sub(c.target).normalize();
      goal.current = { target, pos: target.clone().add(dir.multiplyScalar(Math.max(...o.size) * 1.6 + 4)) };
      return;
    }
    const y = room.heightM * 0.5 + span * 0.35;
    const k = span * 0.95;
    const pos: Record<ViewPreset, [number, number, number]> = { iso: [span * 0.75, span * 0.7, span * 0.85], front: [0, y, room.depthM / 2 + k], side: [room.widthM / 2 + k, y, 0], stage: [0, y, -room.depthM / 2 - k] };
    goal.current = { pos: new THREE.Vector3(...pos[cmd.preset ?? 'iso']), target: new THREE.Vector3(0, room.heightM * 0.2, 0) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmd.nonce]);

  useFrame((_, dt) => {
    const g = goal.current;
    const c = controls.current;
    if (!g || !c) return;
    const a = 1 - Math.exp(-Math.min(dt, 0.1) * 6);
    camera.position.lerp(g.pos, a);
    c.target.lerp(g.target, a);
    c.update();
    if (camera.position.distanceTo(g.pos) < 0.02) goal.current = null;
  });

  return (
    <>
      <PerspectiveCamera makeDefault position={[span * 0.75, span * 0.7, span * 0.85]} fov={42} near={0.1} far={span * 12} />
      <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.12} target={[0, room.heightM * 0.2, 0]} maxPolarAngle={Math.PI / 2 - 0.03} minDistance={1.5} maxDistance={span * 5} onStart={() => (goal.current = null)} />
    </>
  );
}

function PlanRig({ room }: { room: Scene['room'] }) {
  const size = useThree((s) => s.size);
  const zoom = Math.max(4, Math.min(size.width / (room.widthM + 3), size.height / (room.depthM + 3)));
  return (
    <>
      <OrthographicCamera makeDefault position={[0, 80, 0.001]} zoom={zoom} near={0.1} far={300} />
      <OrbitControls makeDefault enableRotate={false} enableDamping dampingFactor={0.15} target={[0, 0, 0]} />
    </>
  );
}

/**
 * Light post-processing only: bloom on emissive lamps/screens, a vignette and
 * filmic tone mapping. Screen-space ambient occlusion was tried and removed —
 * its shader takes Direct3D drivers minutes to compile and freezes the page.
 */
function Effects({ show }: { show: boolean }) {
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom luminanceThreshold={1} luminanceSmoothing={0.25} intensity={show ? 0.9 : 0.25} resolutionScale={0.5} />
      <Vignette offset={0.3} darkness={show ? 0.7 : 0.25} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}

const NO_SEATS: Seat[] = [];
const LABELLED = new Set(['stage_deck', 'seat_block', 'bar', 'merch', 'checkin', 'mixer', 'zone', 'screen', 'door']);

export function Viewport(p: Props) {
  const [hovered, setHovered] = useState<string | null>(null);
  // Drops to a lighter pipeline by itself if the frame rate stays low (integrated GPUs, big scenes).
  const [lite, setLite] = useState(false);
  const show = p.style === 'show';
  const walk = p.cameraMode === 'walk';
  const visible = useMemo(() => p.scene.objects.filter((o) => !o.hidden && !p.hiddenLayers.has(o.layer)), [p.scene.objects, p.hiddenLayers]);
  const blocks = useMemo(() => new Map(p.scene.objects.filter((o) => o.kind === 'seat_block').map((o) => [o.id, o])), [p.scene.objects]);
  const fixtures = useMemo(() => visible.filter((o) => o.kind === 'light_fixture'), [visible]);
  const seatsOn = !p.hiddenLayers.has('seating');
  const primary = p.selected.length === 1 ? p.scene.objects.find((o) => o.id === p.selected[0]) : undefined;
  const finish: FloorFinish = p.scene.room.finish ?? 'wood';

  useEffect(() => {
    const el = p.canvasRef.current;
    if (el) el.style.cursor = walk ? 'crosshair' : hovered ? (p.transformMode === 'translate' ? 'grab' : 'pointer') : 'default';
  }, [hovered, walk, p.transformMode, p.canvasRef]);
  useEffect(() => {
    if (walk) setHovered(null);
  }, [walk]);

  return (
    <Canvas
      shadows="percentage"
      dpr={p.quality === 'high' && !lite ? [1, 1.5] : 1}
      gl={{ preserveDrawingBuffer: true, antialias: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        p.canvasRef.current = gl.domElement;
        gl.toneMapping = THREE.ACESFilmicToneMapping;
      }}
      onPointerMissed={(e) => e.button === 0 && !walk && p.onSelect(null, false)}
      aria-label="3D scene viewport"
    >
      <PerformanceMonitor ms={300} iterations={6} threshold={0.8} bounds={() => [28, 50]} onDecline={() => setLite(true)} />
      <Lighting scene={p.scene} style={p.style} fixtures={fixtures} />
      {p.cameraMode === 'perspective' && <OrbitRig room={p.scene.room} cmd={p.viewCmd} objects={p.scene.objects} />}
      {p.cameraMode === 'top' && <PlanRig room={p.scene.room} />}
      {walk && (
        <>
          <PerspectiveCamera makeDefault fov={72} near={0.05} far={400} />
          <WalkController ref={p.walkRef} scene={p.scene} seats={seatsOn ? p.usableSeats : []} blockedSeats={p.blockedSeats} speed={p.walkSpeed} eye={p.eyeHeight} mouseLook={p.mouseLook} reducedMotion={p.reducedMotion} poseRef={p.poseRef} onStatus={p.onWalkStatus} onMouseLookEnd={p.onMouseLookEnd} />
        </>
      )}

      <RoomShell room={p.scene.room} style={p.style} showGrid={p.showGrid && !walk} finish={finish} />
      {visible.map((o) => (
        <ObjectGroup key={o.id} o={o} show={show} selected={!walk && p.selected.includes(o.id)} hovered={hovered === o.id} interactive={!walk} draggable={p.transformMode === 'translate' && !o.locked} onSelect={p.onSelect} onMove={p.onMove} onHover={setHovered} />
      ))}
      {seatsOn && <Seats usable={p.usableSeats} lost={walk ? NO_SEATS : p.lostSeats} blocked={p.blockedSeats} blocks={blocks} show={show} onSelect={p.onSelect} interactive={!walk} />}

      {p.sightTarget && !walk && !show && (
        <mesh position={p.sightTarget} raycast={() => null}>
          <sphereGeometry args={[0.1, 16, 16]} />
          <meshBasicMaterial color="#f2b33d" />
        </mesh>
      )}
      {p.showLabels && !walk &&
        visible
          .filter((o) => LABELLED.has(o.kind) && o.id !== primary?.id)
          .map((o) => (
            <Html key={`l-${o.id}`} position={[o.position[0], o.position[1] + o.size[1] + 0.35, o.position[2]]} center className={`scene-label ${show ? 'dark' : ''}`} zIndexRange={[10, 0]}>
              {o.label}
            </Html>
          ))}
      {primary && !walk && (
        <Html position={[primary.position[0], primary.position[1] + primary.size[1] + 0.45, primary.position[2]]} center className="scene-label sel" zIndexRange={[11, 0]}>
          <b>{primary.label}</b>
          <span>
            {p.fmtLen(primary.size[0])} × {p.fmtLen(primary.size[2])} × {p.fmtLen(primary.size[1])} h
          </span>
        </Html>
      )}
      {primary && !primary.locked && p.cameraMode === 'perspective' && p.transformMode === 'rotate' && <RotateGizmo key={`${primary.id}-${primary.position.join(',')}-${primary.rotationY}`} id={primary.id} onRotate={p.onRotate} />}
      {p.quality === 'high' && !lite && <Effects show={show} />}
    </Canvas>
  );
}
