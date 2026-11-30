/**
 * The venue shell and lighting. The shell is drawn from the scene's room
 * dimensions only (walls, floor, ceiling, house lights) — it is a generic
 * visualisation of that box, never a claim about the real building's finishes.
 *
 * Walls and ceiling face inwards, so from outside you look into the room
 * (dollhouse view) and from inside you are enclosed.
 */
import { Environment, Lightformer } from '@react-three/drei';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Scene, SceneObject } from '../domain/types';
import { focusPoint } from '../engine/walk';

export type RenderStyle = 'design' | 'show';
export type FloorFinish = 'wood' | 'carpet' | 'concrete';

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** Small tiling textures painted on a canvas — no image downloads. */
function makeFloorTexture(finish: FloorFinish): THREE.CanvasTexture {
  const size = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d')!;
  const r = rng(finish.length * 7919);
  if (finish === 'wood') {
    const plank = size / 8;
    for (let row = 0; row < 8; row++) {
      let x = -r() * 200;
      while (x < size) {
        const len = 140 + r() * 180;
        const tone = 96 + r() * 34;
        g.fillStyle = `rgb(${tone + 46}, ${tone + 12}, ${tone - 26})`;
        g.fillRect(x, row * plank, len, plank);
        g.strokeStyle = 'rgba(40, 24, 12, 0.35)';
        g.lineWidth = 1.5;
        g.strokeRect(x, row * plank, len, plank);
        for (let k = 0; k < 5; k++) {
          g.strokeStyle = `rgba(60, 36, 18, ${0.05 + r() * 0.08})`;
          g.beginPath();
          const y = row * plank + r() * plank;
          g.moveTo(x, y);
          g.bezierCurveTo(x + len * 0.3, y + r() * 6 - 3, x + len * 0.7, y + r() * 6 - 3, x + len, y);
          g.stroke();
        }
        x += len;
      }
    }
  } else {
    g.fillStyle = finish === 'carpet' ? '#5b2a33' : '#9c9a96';
    g.fillRect(0, 0, size, size);
    const n = finish === 'carpet' ? 26000 : 9000;
    for (let i = 0; i < n; i++) {
      const v = r();
      g.fillStyle = finish === 'carpet' ? `rgba(${v > 0.5 ? 255 : 0}, ${v > 0.5 ? 200 : 0}, ${v > 0.5 ? 200 : 0}, ${0.03 + r() * 0.05})` : `rgba(${v > 0.5 ? 255 : 0}, ${v > 0.5 ? 255 : 0}, ${v > 0.5 ? 255 : 0}, ${0.02 + r() * 0.05})`;
      g.fillRect(r() * size, r() * size, 1 + r() * 2, 1 + r() * 2);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function Wall({ w, h, p, rotY, color, base }: { w: number; h: number; p: [number, number, number]; rotY: number; color: string; base: string }) {
  return (
    <group position={p} rotation={[0, rotY, 0]}>
      <mesh position={[0, h / 2, 0]} receiveShadow>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial color={color} roughness={0.92} />
      </mesh>
      {/* dado band + skirting give the wall scale */}
      <mesh position={[0, 0.5, 0.004]} receiveShadow>
        <planeGeometry args={[w, 1]} />
        <meshStandardMaterial color={base} roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.06, 0.012]}>
        <boxGeometry args={[w, 0.12, 0.02]} />
        <meshStandardMaterial color="#1f1c22" roughness={0.6} />
      </mesh>
    </group>
  );
}

export function houseLightPositions(room: Scene['room']): [number, number][] {
  const nx = Math.max(1, Math.min(4, Math.round(room.widthM / 6)));
  const nz = Math.max(1, Math.min(5, Math.round(room.depthM / 6)));
  const out: [number, number][] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) out.push([-room.widthM / 2 + ((i + 0.5) * room.widthM) / nx, -room.depthM / 2 + ((j + 0.5) * room.depthM) / nz]);
  return out;
}

export function RoomShell({ room, style, showGrid, finish }: { room: Scene['room']; style: RenderStyle; showGrid: boolean; finish: FloorFinish }) {
  const { widthM: w, depthM: d, heightM: h } = room;
  const show = style === 'show';
  const tex = useMemo(() => makeFloorTexture(finish), [finish]);
  useEffect(() => () => tex.dispose(), [tex]);
  useEffect(() => {
    tex.repeat.set(w / 1.8, d / 1.8);
    tex.needsUpdate = true;
  }, [tex, w, d]);
  const grid = useMemo(() => {
    const pts: number[] = [];
    for (let x = Math.ceil(-w / 2); x <= w / 2; x++) pts.push(x, 0, -d / 2, x, 0, d / 2);
    for (let z = Math.ceil(-d / 2); z <= d / 2; z++) pts.push(-w / 2, 0, z, w / 2, 0, z);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [w, d]);
  const wall = show ? '#24212b' : '#e8e3da';
  const base = show ? '#19171e' : '#cfc8bb';
  const lamps = useMemo(() => houseLightPositions(room), [room]);
  return (
    <group>
      {/* ground outside the room, so the model does not float */}
      {!show && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]} receiveShadow>
          <circleGeometry args={[Math.max(w, d) * 1.6, 64]} />
          <meshStandardMaterial color="#dcd8d0" roughness={1} />
        </mesh>
      )}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow userData={{ walkSurface: 'floor' }}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial map={tex} roughness={finish === 'wood' ? 0.55 : 0.95} metalness={0} color={show ? '#b9b3ad' : '#ffffff'} />
      </mesh>
      {/* floor slab edge */}
      <mesh position={[0, -0.06, 0]}>
        <boxGeometry args={[w + 0.3, 0.1, d + 0.3]} />
        <meshStandardMaterial color={show ? '#141217' : '#bdb6aa'} roughness={0.9} />
      </mesh>
      {showGrid && !show && (
        <lineSegments geometry={grid} position={[0, 0.006, 0]}>
          <lineBasicMaterial color="#3a3340" transparent opacity={0.13} depthWrite={false} />
        </lineSegments>
      )}
      <Wall w={w} h={h} p={[0, 0, -d / 2]} rotY={0} color={wall} base={base} />
      <Wall w={w} h={h} p={[0, 0, d / 2]} rotY={Math.PI} color={wall} base={base} />
      <Wall w={d} h={h} p={[-w / 2, 0, 0]} rotY={Math.PI / 2} color={wall} base={base} />
      <Wall w={d} h={h} p={[w / 2, 0, 0]} rotY={-Math.PI / 2} color={wall} base={base} />
      {/* ceiling, visible from inside only */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, h, 0]}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color={show ? '#0f0e13' : '#d9d5cd'} roughness={1} />
      </mesh>
      {lamps.map(([x, z], i) => (
        <group key={i} position={[x, h - 0.02, z]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.16, 20]} />
            <meshStandardMaterial color="#fff3dc" emissive="#ffdcae" emissiveIntensity={show ? 1.2 : 2.2} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
            <ringGeometry args={[0.16, 0.2, 20]} />
            <meshStandardMaterial color="#2a2830" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

const WASH = ['#ffd9a8', '#ffe9cf', '#ffd0b0', '#cfe0ff'];

/** A stage light: real light + a faint visible beam. Aims at the stage focus point. */
function StageSpot({ from, target, color, intensity, shadow, angle = 0.42, beamVisible = true }: { from: [number, number, number]; target: THREE.Vector3; color: string; intensity: number; shadow: boolean; angle?: number; beamVisible?: boolean }) {
  const light = useRef<THREE.SpotLight>(null);
  const tgt = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => {
    tgt.position.copy(target);
    tgt.updateMatrixWorld();
    if (light.current) light.current.target = tgt;
  }, [tgt, target]);
  const beam = useMemo(() => {
    const a = new THREE.Vector3(...from);
    const dir = target.clone().sub(a);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().normalize());
    return { len, quat, mid: a.clone().add(dir.multiplyScalar(0.5)), radius: Math.tan(angle * 0.55) * len };
  }, [from, target, angle]);
  return (
    <>
      <primitive object={tgt} />
      <spotLight ref={light} position={from} color={color} intensity={intensity} angle={angle} penumbra={0.55} decay={1.6} distance={beam.len * 2.2} castShadow={shadow} shadow-mapSize={[1024, 1024]} shadow-bias={-0.0004} />
      {beamVisible && <mesh position={beam.mid} quaternion={beam.quat} userData={{ noRay: true }} raycast={() => null}>
        <coneGeometry args={[beam.radius, beam.len, 28, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.022} depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
      </mesh>}
    </>
  );
}

export function Lighting({ scene, style, fixtures }: { scene: Scene; style: RenderStyle; fixtures: SceneObject[] }) {
  const room = scene.room;
  const span = Math.max(room.widthM, room.depthM);
  const f = focusPoint(scene);
  const target = useMemo(() => new THREE.Vector3(f.x, f.stage ? f.stage.position[1] + f.stage.size[1] + 0.9 : 1, f.z), [f.x, f.z, f.stage]);
  const all = useMemo(() => houseLightPositions(room), [room]);
  // A few real lights carry the house glow; the rest of the lamps are emissive only (keeps shaders small).
  const lamps = useMemo(() => [all[0], all[Math.floor(all.length / 2)], all[all.length - 1]].filter((v, i, a) => v && a.indexOf(v) === i), [all]);

  if (style === 'design') {
    return (
      <>
        <color attach="background" args={['#e7e4de']} />
        <Environment resolution={64} environmentIntensity={0.55}>
          <Lightformer form="rect" intensity={2.2} color="#ffffff" position={[0, 12, 0]} rotation-x={Math.PI / 2} scale={[30, 30, 1]} />
          <Lightformer form="rect" intensity={1} color="#ffe8cc" position={[-14, 4, 6]} rotation-y={Math.PI / 2} scale={[20, 8, 1]} />
          <Lightformer form="rect" intensity={0.8} color="#d6e6ff" position={[14, 4, -6]} rotation-y={-Math.PI / 2} scale={[20, 8, 1]} />
        </Environment>
        <hemisphereLight args={['#ffffff', '#b9ad99', 0.55]} />
        <directionalLight position={[span * 0.35, span * 1.1, span * 0.5]} intensity={2.1} color="#fff4e2" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0003} shadow-normalBias={0.02} shadow-camera-left={-span * 0.75} shadow-camera-right={span * 0.75} shadow-camera-top={span * 0.75} shadow-camera-bottom={-span * 0.75} shadow-camera-far={span * 3} />
      </>
    );
  }

  // Showtime: house lights low, stage wash on. Uses the scene's own fixtures when there are any;
  // otherwise an illustrative three-light front wash from the ceiling.
  const rig: [number, number, number][] = fixtures.length
    ? fixtures.slice(0, 4).map((o) => [o.position[0], o.position[1] + o.size[1] * 0.4, o.position[2]])
    : f.stage
      ? [-0.3, 0, 0.3].map((k) => [f.x + k * room.widthM, room.heightM - 0.4, Math.min(f.z + Math.max(5, room.depthM * 0.3), room.depthM / 2 - 0.5)] as [number, number, number])
      : [];
  return (
    <>
      <color attach="background" args={['#07060a']} />
      <fog attach="fog" args={['#07060a', span * 1.2, span * 4]} />
      <Environment resolution={32} environmentIntensity={0.14}>
        <Lightformer form="rect" intensity={1} color="#8a94c8" position={[0, 10, 0]} rotation-x={Math.PI / 2} scale={[20, 20, 1]} />
      </Environment>
      <ambientLight intensity={0.26} color="#9aa4d6" />
      {lamps.slice(0, 3).map(([x, z], i) => (
        <pointLight key={i} position={[x, room.heightM - 0.3, z]} color="#ffcf9a" intensity={room.heightM * room.heightM * 1.4} distance={room.heightM * 5} decay={1.8} />
      ))}
      {rig.map((p, i) => (
        <StageSpot key={i} from={p} target={target} color={WASH[i % WASH.length]} intensity={Math.max(120, p[1] * p[1] * 16)} shadow={i < 1} />
      ))}
      {/* cool back light so performers separate from the backdrop */}
      {f.stage && <StageSpot from={[f.x, room.heightM - 0.3, f.stage.position[2] - f.stage.size[2] / 2 + 0.4]} target={target} color="#7fa2ff" intensity={room.heightM * room.heightM * 5} shadow={false} angle={0.6} beamVisible={false} />}
    </>
  );
}
