/**
 * Procedural, unbranded models for every scene object kind. Each model is
 * drawn inside the object's width × height × depth box, so what you see never
 * exceeds the footprint the clearance checks use. Origin = footprint centre at
 * the base; local +z is the object's front (towards the audience by default).
 */
import { RoundedBox } from '@react-three/drei';
import { useMemo } from 'react';
import * as THREE from 'three';
import type { SceneObject } from '../domain/types';

type V3 = [number, number, number];

interface MatProps {
  c: string;
  m?: number;
  r?: number;
  e?: string;
  ei?: number;
  o?: number;
}
const Mat = ({ c, m = 0.05, r = 0.75, e, ei = 1, o }: MatProps) => <meshStandardMaterial color={c} metalness={m} roughness={r} emissive={e ?? '#000000'} emissiveIntensity={e ? ei : 0} transparent={o != null} opacity={o ?? 1} />;

const Bx = ({ s, p, rot, shadow = true, ...mat }: { s: V3; p: V3; rot?: V3; shadow?: boolean } & MatProps) => (
  <mesh position={p} rotation={rot} castShadow={shadow} receiveShadow>
    <boxGeometry args={s} />
    <Mat {...mat} />
  </mesh>
);

const Cy = ({ rt, rb, h, p, rot, seg = 20, shadow = true, ...mat }: { rt: number; rb?: number; h: number; p: V3; rot?: V3; seg?: number; shadow?: boolean } & MatProps) => (
  <mesh position={p} rotation={rot} castShadow={shadow} receiveShadow>
    <cylinderGeometry args={[rt, rb ?? rt, h, seg]} />
    <Mat {...mat} />
  </mesh>
);

/** A rod between two points (truss diagonals, tripod legs). */
function Rod({ a, b, rad, ...mat }: { a: V3; b: V3; rad: number } & MatProps) {
  const { pos, quat, len } = useMemo(() => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    return { pos: va.clone().add(vb).multiplyScalar(0.5), quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()), len: dir.length() };
  }, [a, b]);
  return (
    <mesh position={pos} quaternion={quat} castShadow>
      <cylinderGeometry args={[rad, rad, len, 8]} />
      <Mat {...mat} />
    </mesh>
  );
}

/** Extrude a side profile (points in z/y, front = +z) across the object's width. */
function Prism({ profile, w, ...mat }: { profile: [number, number][]; w: number } & MatProps) {
  const geo = useMemo(() => {
    const shape = new THREE.Shape();
    // Shape x maps to world −z after the 90° turn, so mirror z here.
    profile.forEach(([z, y], i) => (i ? shape.lineTo(-z, y) : shape.moveTo(-z, y)));
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
    g.translate(0, 0, -w / 2);
    g.rotateY(Math.PI / 2);
    return g;
  }, [profile, w]);
  return (
    <mesh geometry={geo} castShadow receiveShadow>
      <Mat {...mat} />
    </mesh>
  );
}

const BLACK = '#17161a';
const STEEL = '#8d9299';
const ALU = '#b9bdc4';

function StageDeck({ w, h, d, riser }: { w: number; h: number; d: number; riser?: boolean }) {
  const top = Math.min(0.06, h * 0.4);
  return (
    <group>
      {/* skirt */}
      <Bx s={[w - 0.04, Math.max(h - top, 0.01), d - 0.04]} p={[0, (h - top) / 2, 0]} c={riser ? '#26242b' : '#121116'} r={0.95} />
      {/* deck surface — marked as a walkable surface for the walkthrough */}
      <mesh position={[0, h - top / 2, 0]} castShadow receiveShadow userData={{ walkSurface: 'deck' }}>
        <boxGeometry args={[w, top, d]} />
        <Mat c={riser ? '#4a4850' : '#2b2622'} r={riser ? 0.95 : 0.55} m={0.02} />
      </mesh>
      {/* aluminium nosing along the front edge */}
      <Bx s={[w, 0.02, 0.03]} p={[0, h - 0.01, d / 2 - 0.015]} c={ALU} m={0.8} r={0.35} shadow={false} />
    </group>
  );
}

function MicStand({ w, h, d }: { w: number; h: number; d: number }) {
  const r = Math.min(w, d) / 2;
  const poleH = h * 0.86;
  return (
    <group>
      <Cy rt={r * 0.9} rb={r} h={0.03} p={[0, 0.015, 0]} c={BLACK} m={0.6} r={0.45} seg={28} />
      <Cy rt={0.011} h={poleH} p={[0, poleH / 2, 0]} c={'#2a2a2e'} m={0.85} r={0.3} seg={10} />
      <Cy rt={0.016} h={0.07} p={[0, poleH * 0.62, 0]} c={BLACK} m={0.4} r={0.6} seg={10} />
      {/* clip + microphone, angled up towards the performer (upstage, −z) */}
      <group position={[0, poleH, 0]} rotation={[0.9, 0, 0]}>
        <Cy rt={0.019} rb={0.014} h={Math.min(0.15, h * 0.1)} p={[0, 0.06, 0]} c={'#3a3a40'} m={0.7} r={0.35} seg={12} />
        <mesh position={[0, 0.06 + Math.min(0.15, h * 0.1) / 2 + 0.018, 0]} castShadow>
          <sphereGeometry args={[0.026, 14, 12]} />
          <Mat c={'#9a9da3'} m={0.9} r={0.45} />
        </mesh>
      </group>
    </group>
  );
}

function Speaker({ w, h, d }: { w: number; h: number; d: number }) {
  const onStand = h > 1.2;
  const cabH = onStand ? Math.min(h * 0.42, 0.85) : h;
  const y0 = h - cabH;
  const hub = y0 * 0.45;
  const spread = Math.min(w, d) * 0.48;
  return (
    <group>
      {onStand && (
        <>
          {[0, 1, 2].map((i) => {
            const a = (i * Math.PI * 2) / 3 + Math.PI / 6;
            return <Rod key={i} a={[Math.cos(a) * spread, 0.01, Math.sin(a) * spread]} b={[0, hub, 0]} rad={0.012} c={BLACK} m={0.7} r={0.4} />;
          })}
          <Cy rt={0.018} h={y0} p={[0, y0 / 2, 0]} c={'#222226'} m={0.8} r={0.35} seg={10} />
        </>
      )}
      <group position={[0, y0, 0]}>
        <RoundedBox args={[w, cabH, d]} radius={Math.min(0.03, w * 0.08)} smoothness={3} position={[0, cabH / 2, 0]} castShadow receiveShadow>
          <Mat c={BLACK} r={0.85} />
        </RoundedBox>
        {/* perforated grille, woofer and horn on the front (+z) */}
        <Bx s={[w * 0.86, cabH * 0.9, 0.012]} p={[0, cabH / 2, d / 2 + 0.002]} c={'#26262b'} m={0.75} r={0.5} shadow={false} />
        <Cy rt={Math.min(w, cabH) * 0.3} h={0.012} p={[0, cabH * 0.36, d / 2 + 0.009]} rot={[Math.PI / 2, 0, 0]} c={'#0c0c0e'} r={0.9} seg={28} shadow={false} />
        <Bx s={[w * 0.5, cabH * 0.16, 0.012]} p={[0, cabH * 0.8, d / 2 + 0.009]} c={'#0c0c0e'} r={0.9} shadow={false} />
      </group>
    </group>
  );
}

function Sub({ w, h, d }: { w: number; h: number; d: number }) {
  return (
    <group>
      <RoundedBox args={[w, h - 0.03, d]} radius={0.025} smoothness={3} position={[0, (h - 0.03) / 2 + 0.03, 0]} castShadow receiveShadow>
        <Mat c={BLACK} r={0.85} />
      </RoundedBox>
      <Bx s={[w * 0.9, (h - 0.03) * 0.86, 0.012]} p={[0, h / 2 + 0.015, d / 2 + 0.002]} c={'#232327'} m={0.75} r={0.5} shadow={false} />
      <Cy rt={Math.min(w, h) * 0.36} h={0.012} p={[0, h / 2 + 0.015, d / 2 + 0.009]} rot={[Math.PI / 2, 0, 0]} c={'#0b0b0d'} r={0.9} seg={32} shadow={false} />
      {[-1, 1].map((sx) => [-1, 1].map((sz) => <Cy key={`${sx}${sz}`} rt={0.025} h={0.03} p={[sx * (w / 2 - 0.06), 0.015, sz * (d / 2 - 0.06)]} c={'#333'} seg={10} />))}
    </group>
  );
}

function Wedge({ w, h, d }: { w: number; h: number; d: number }) {
  // Slanted grille faces +z; stage presets turn wedges to face the performer.
  const profile = useMemo<[number, number][]>(() => [[-d / 2, 0], [d / 2, 0], [d / 2, h * 0.3], [-d * 0.1, h], [-d / 2, h]], [d, h]);
  const slope = Math.atan2(h * 0.7, d * 0.6);
  return (
    <group>
      <Prism profile={profile} w={w} c={BLACK} r={0.85} />
      <Bx s={[w * 0.86, Math.hypot(h * 0.7, d * 0.6) * 0.84, 0.01]} p={[0, h * 0.65 + 0.004, d * 0.2 + 0.004]} rot={[-(Math.PI / 2 - slope), 0, 0]} c={'#25252a'} m={0.75} r={0.5} shadow={false} />
    </group>
  );
}

function Console({ w, h, d, show }: { w: number; h: number; d: number; show: boolean }) {
  const profile = useMemo<[number, number][]>(() => [[-d / 2, 0], [d / 2, 0], [d / 2, h * 0.35], [-d / 2 + d * 0.18, h], [-d / 2, h]], [d, h]);
  const slope = Math.atan2(h * 0.65, d * 0.82);
  const len = Math.hypot(h * 0.65, d * 0.82);
  const n = Math.max(4, Math.min(16, Math.round(w / 0.07)));
  return (
    <group>
      <Prism profile={profile} w={w} c={'#1d1d22'} m={0.3} r={0.6} />
      <group position={[0, h * 0.675 + 0.004, d * 0.09]} rotation={[-(Math.PI / 2 - slope), 0, 0]}>
        <Bx s={[w * 0.94, len * 0.9, 0.006]} p={[0, 0, 0]} c={'#2c2c33'} m={0.4} r={0.5} shadow={false} />
        {Array.from({ length: n }, (_, i) => (
          <Bx key={i} s={[(w * 0.86) / n / 2.4, len * 0.42, 0.008]} p={[-w * 0.43 + ((i + 0.5) * w * 0.86) / n, -len * 0.18, 0.004]} c={'#0e0e11'} e={show ? '#3fd0ff' : undefined} ei={0.5} shadow={false} />
        ))}
        <Bx s={[w * 0.5, len * 0.22, 0.008]} p={[0, len * 0.28, 0.004]} c={'#0a1220'} e={'#2f6fd6'} ei={show ? 1.4 : 0.5} shadow={false} />
      </group>
    </group>
  );
}

function Mixer({ w, h, d, show }: { w: number; h: number; d: number; show: boolean }) {
  if (h <= 0.7) return <Console w={w} h={h} d={d} show={show} />;
  // Tall footprint = a mix position: table with the console on top.
  const tableH = Math.min(0.78, h * 0.7);
  const cw = Math.min(w * 0.7, 1.4);
  const cd = Math.min(d * 0.5, 0.7);
  return (
    <group>
      <Bx s={[w * 0.92, 0.04, d * 0.6]} p={[0, tableH - 0.02, 0]} c={'#1b1b1f'} r={0.6} />
      {[-1, 1].map((sx) => [-1, 1].map((sz) => <Bx key={`${sx}${sz}`} s={[0.04, tableH - 0.04, 0.04]} p={[sx * (w * 0.46 - 0.04), (tableH - 0.04) / 2, sz * (d * 0.3 - 0.04)]} c={STEEL} m={0.8} r={0.4} />))}
      <Bx s={[w * 0.92, 0.5, 0.02]} p={[0, tableH - 0.3, -d * 0.3 + 0.01]} c={'#121216'} r={0.9} />
      <group position={[0, tableH, 0]}>
        <Console w={cw} h={Math.min(h - tableH, 0.28)} d={cd} show={show} />
      </group>
    </group>
  );
}

function LightFixture({ w, h, d, show }: { w: number; h: number; d: number; show: boolean }) {
  const r = Math.min(w, d) * 0.4;
  const len = h * 0.72;
  return (
    <group>
      {/* clamp + yoke hang from the top of the box */}
      <Bx s={[0.05, h * 0.12, 0.05]} p={[0, h - h * 0.06, 0]} c={STEEL} m={0.8} r={0.4} />
      <Bx s={[r * 2.3, 0.02, 0.04]} p={[0, h * 0.86, 0]} c={BLACK} m={0.6} r={0.5} />
      {[-1, 1].map((s) => <Bx key={s} s={[0.02, h * 0.4, 0.04]} p={[s * r * 1.15, h * 0.66, 0]} c={BLACK} m={0.6} r={0.5} />)}
      <group position={[0, h * 0.48, 0]} rotation={[0.6, 0, 0]}>
        <Cy rt={r * 0.85} rb={r} h={len} p={[0, 0, 0]} c={'#1a1a1e'} m={0.5} r={0.5} seg={20} />
        <Cy rt={r * 0.9} h={0.012} p={[0, -len / 2 - 0.004, 0]} c={'#fff6dd'} e={'#ffd9a0'} ei={show ? 6 : 0.6} seg={20} shadow={false} />
      </group>
    </group>
  );
}

function Truss({ w, h, d }: { w: number; h: number; d: number }) {
  const cr = Math.min(0.025, h * 0.1);
  const hy = h / 2 - cr;
  const hz = d / 2 - cr;
  const bays = Math.max(2, Math.round(w / Math.max(h, 0.3)));
  const bay = w / bays;
  const rods: { a: V3; b: V3 }[] = [];
  for (let i = 0; i < bays; i++) {
    const x0 = -w / 2 + i * bay;
    const x1 = x0 + bay;
    const flip = i % 2 === 0;
    rods.push({ a: [x0, h / 2 + (flip ? -hy : hy), hz], b: [x1, h / 2 + (flip ? hy : -hy), hz] });
    rods.push({ a: [x0, h / 2 + (flip ? -hy : hy), -hz], b: [x1, h / 2 + (flip ? hy : -hy), -hz] });
    rods.push({ a: [x0, h / 2 + hy, flip ? -hz : hz], b: [x1, h / 2 + hy, flip ? hz : -hz] });
    rods.push({ a: [x0, h / 2 - hy, flip ? -hz : hz], b: [x1, h / 2 - hy, flip ? hz : -hz] });
  }
  return (
    <group>
      {[-1, 1].map((sy) => [-1, 1].map((sz) => <Cy key={`${sy}${sz}`} rt={cr} h={w} p={[0, h / 2 + sy * hy, sz * hz]} rot={[0, 0, Math.PI / 2]} c={ALU} m={0.85} r={0.35} seg={10} />))}
      {rods.map((r, i) => <Rod key={i} a={r.a} b={r.b} rad={cr * 0.5} c={ALU} m={0.85} r={0.35} />)}
    </group>
  );
}

function Screen({ w, h, d, show }: { w: number; h: number; d: number; show: boolean }) {
  const sh = Math.min(h * 0.72, (w * 9) / 16);
  const y = h - sh / 2;
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s}>
          <Bx s={[0.04, h - sh * 0.5, 0.04]} p={[s * (w / 2 - 0.02), (h - sh * 0.5) / 2, 0]} c={BLACK} m={0.6} r={0.5} />
          <Bx s={[0.06, 0.03, Math.max(d, 0.4)]} p={[s * (w / 2 - 0.02), 0.015, 0]} c={BLACK} m={0.6} r={0.5} />
        </group>
      ))}
      <Bx s={[w, sh, Math.min(d, 0.04)]} p={[0, y, 0]} c={'#101014'} r={0.6} />
      <Bx s={[w - 0.08, sh - 0.08, 0.004]} p={[0, y, Math.min(d, 0.04) / 2 + 0.002]} c={'#f4f4f1'} r={0.95} e={'#dfe8ff'} ei={show ? 1.1 : 0.05} shadow={false} />
    </group>
  );
}

function Projector({ w, h, d, show }: { w: number; h: number; d: number; show: boolean }) {
  return (
    <group>
      <RoundedBox args={[w, h * 0.85, d]} radius={Math.min(0.03, h * 0.2)} smoothness={3} position={[0, h * 0.5, 0]} castShadow receiveShadow>
        <Mat c={'#e9e9ea'} r={0.5} />
      </RoundedBox>
      <Cy rt={h * 0.3} h={0.06} p={[w * 0.22, h * 0.5, d / 2 + 0.02]} rot={[Math.PI / 2, 0, 0]} c={'#15151a'} m={0.6} r={0.3} seg={20} />
      <Cy rt={h * 0.22} h={0.01} p={[w * 0.22, h * 0.5, d / 2 + 0.052]} rot={[Math.PI / 2, 0, 0]} c={'#bfd8ff'} e={'#cfe2ff'} ei={show ? 4 : 0.3} seg={20} shadow={false} />
    </group>
  );
}

function Podium({ w, h, d }: { w: number; h: number; d: number }) {
  const profile = useMemo<[number, number][]>(() => [[-d / 2, h * 0.86], [d / 2, h * 0.86], [d / 2, h * 0.92], [-d / 2, h]], [d, h]);
  return (
    <group>
      <Bx s={[w * 0.9, 0.04, d * 0.9]} p={[0, 0.02, 0]} c={'#2a1c14'} r={0.5} />
      <Bx s={[w * 0.78, h * 0.84, d * 0.62]} p={[0, h * 0.44, d * 0.08]} c={'#5b3a26'} r={0.45} />
      <Bx s={[w * 0.6, h * 0.6, 0.012]} p={[0, h * 0.46, d * 0.39 + 0.004]} c={'#6b452e'} r={0.4} shadow={false} />
      <Prism profile={profile} w={w} c={'#3d2618'} r={0.45} />
    </group>
  );
}

function Bar({ w, h, d, show }: { w: number; h: number; d: number; show: boolean }) {
  const slats = Math.max(4, Math.round(w / 0.3));
  return (
    <group>
      <Bx s={[w - 0.06, h - 0.05, d * 0.72]} p={[0, (h - 0.05) / 2, -d * 0.1]} c={'#2b1d15'} r={0.55} />
      {Array.from({ length: slats }, (_, i) => <Bx key={i} s={[(w / slats) * 0.5, h * 0.7, 0.015]} p={[-w / 2 + ((i + 0.5) * w) / slats, h * 0.45, d * 0.26 + 0.008]} c={'#4a3122'} r={0.5} shadow={false} />)}
      <Bx s={[w, 0.05, d]} p={[0, h - 0.025, 0]} c={'#d8d2c6'} r={0.25} m={0.05} />
      {/* under-counter glow and foot rail on the guest side */}
      <Bx s={[w - 0.1, 0.02, 0.02]} p={[0, h - 0.07, d * 0.27]} c={'#fff'} e={'#ffb866'} ei={show ? 3 : 0.4} shadow={false} />
      <Cy rt={0.018} h={w - 0.1} p={[0, 0.16, d / 2 - 0.03]} rot={[0, 0, Math.PI / 2]} c={'#c9a25a'} m={0.9} r={0.3} seg={10} />
    </group>
  );
}

function ClothTable({ w, h, d, color }: { w: number; h: number; d: number; color: string }) {
  return (
    <group>
      <Bx s={[w - 0.02, h - 0.03, d - 0.02]} p={[0, (h - 0.03) / 2, 0]} c={color} r={0.95} />
      <Bx s={[w, 0.03, d]} p={[0, h - 0.015, 0]} c={color} r={0.9} />
      {/* table-top sign holder */}
      <Bx s={[Math.min(0.3, w * 0.3), 0.21, 0.01]} p={[w * 0.28, h + 0.105, 0]} rot={[-0.2, 0, 0]} c={'#f3f0ea'} r={0.6} />
    </group>
  );
}

function RoundTable({ w, h }: { w: number; h: number }) {
  const r = w / 2;
  return (
    <group>
      <Cy rt={r * 0.985} rb={r * 0.9} h={h - 0.12} p={[0, (h - 0.12) / 2 + 0.1, 0]} c={'#efe9dd'} r={0.95} seg={40} />
      <Cy rt={r} h={0.025} p={[0, h - 0.0125, 0]} c={'#f6f1e6'} r={0.9} seg={40} />
      <Cy rt={0.05} h={0.1} p={[0, 0.05, 0]} c={STEEL} m={0.8} r={0.4} seg={12} />
      <Cy rt={0.1} h={0.12} p={[0, h + 0.06, 0]} c={'#3f5e44'} r={0.8} seg={12} />
    </group>
  );
}

function Barrier({ w, h, d }: { w: number; h: number; d: number }) {
  const n = Math.max(3, Math.round(w / 0.13));
  return (
    <group>
      {[-1, 1].map((s) => <Bx key={s} s={[0.05, 0.02, d]} p={[s * (w / 2 - 0.15), 0.01, 0]} c={STEEL} m={0.85} r={0.4} />)}
      <Cy rt={0.02} h={w} p={[0, h - 0.02, 0]} rot={[0, 0, Math.PI / 2]} c={STEEL} m={0.85} r={0.35} seg={10} />
      <Cy rt={0.015} h={w} p={[0, 0.18, 0]} rot={[0, 0, Math.PI / 2]} c={STEEL} m={0.85} r={0.35} seg={10} />
      {Array.from({ length: n + 1 }, (_, i) => <Cy key={i} rt={i === 0 || i === n ? 0.02 : 0.008} h={i === 0 || i === n ? h - 0.02 : h - 0.2} p={[-w / 2 + 0.02 + (i * (w - 0.04)) / n, i === 0 || i === n ? (h - 0.02) / 2 : 0.18 + (h - 0.2) / 2, 0]} c={STEEL} m={0.85} r={0.35} seg={8} />)}
    </group>
  );
}

function Door({ w, h, d, show }: { w: number; h: number; d: number; show: boolean }) {
  const leafH = h - 0.28;
  const double = w > 1.3;
  return (
    <group>
      {[-1, 1].map((s) => <Bx key={s} s={[0.07, leafH + 0.07, Math.max(d, 0.1)]} p={[s * (w / 2 - 0.035), (leafH + 0.07) / 2, 0]} c={'#3a3531'} r={0.6} />)}
      <Bx s={[w, 0.07, Math.max(d, 0.1)]} p={[0, leafH + 0.035, 0]} c={'#3a3531'} r={0.6} />
      {(double ? [-1, 1] : [0]).map((s) => {
        const lw = double ? (w - 0.14) / 2 - 0.005 : w - 0.14;
        return (
          <group key={s}>
            <Bx s={[lw, leafH, 0.045]} p={[s * (lw / 2 + 0.0025), leafH / 2, 0]} c={'#6a4a35'} r={0.5} />
            <Bx s={[0.03, 0.3, 0.07]} p={[s === 0 ? lw * 0.38 : s * 0.09, leafH * 0.48, 0]} c={ALU} m={0.9} r={0.3} />
          </group>
        );
      })}
      {/* illuminated exit marker above the door */}
      <Bx s={[Math.min(0.5, w * 0.5), 0.16, 0.06]} p={[0, h - 0.09, 0]} c={'#0e3b1e'} e={'#37e07a'} ei={show ? 3 : 0.8} shadow={false} />
    </group>
  );
}

function Column({ w, h, d }: { w: number; h: number; d: number }) {
  const r = Math.min(w, d) / 2;
  return (
    <group>
      <Cy rt={r} h={0.12} p={[0, 0.06, 0]} c={'#bdb6aa'} r={0.8} seg={28} />
      <Cy rt={r * 0.84} h={h - 0.24} p={[0, h / 2, 0]} c={'#d3cdc2'} r={0.85} seg={28} />
      <Cy rt={r} h={0.12} p={[0, h - 0.06, 0]} c={'#bdb6aa'} r={0.8} seg={28} />
    </group>
  );
}

const ZONE_COLOR: Record<string, string> = { queue: '#e0a526', VIP: '#b06ad6', bar: '#c2593a', 'emergency path': '#3fb86a', production: '#2f6fd6', backstage: '#2f6fd6', 'accessible seating': '#2a8fd6' };

function Zone({ o, show }: { o: SceneObject; show: boolean }) {
  const [w, , d] = o.size;
  const c = ZONE_COLOR[o.zoneType ?? ''] ?? '#2aa198';
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.001, d)), [w, d]);
  return (
    <group>
      <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} userData={{ walkSurface: 'floor' }}>
        <planeGeometry args={[w, d]} />
        <meshBasicMaterial color={c} transparent opacity={show ? 0.07 : 0.16} depthWrite={false} />
      </mesh>
      <lineSegments geometry={edges} position={[0, 0.02, 0]}>
        <lineBasicMaterial color={c} />
      </lineSegments>
    </group>
  );
}

/** Translucent stand-in for items whose dimensions are unknown — deliberately not a detailed model. */
function Ghost({ w, h, d }: { w: number; h: number; d: number }) {
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)), [w, h, d]);
  return (
    <group position={[0, h / 2, 0]}>
      <mesh>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color="#d04545" transparent opacity={0.22} depthWrite={false} />
      </mesh>
      <lineSegments geometry={edges}>
        <lineDashedMaterial color="#d04545" dashSize={0.12} gapSize={0.08} />
      </lineSegments>
    </group>
  );
}

export function ObjectModel({ o, show }: { o: SceneObject; show: boolean }) {
  const [w, h, d] = o.size;
  if (o.dimsSource === 'visual_only') return <Ghost w={w} h={h} d={d} />;
  switch (o.kind) {
    case 'stage_deck':
      return <StageDeck w={w} h={h} d={d} />;
    case 'riser':
      return <StageDeck w={w} h={h} d={d} riser />;
    case 'mic_stand':
      return <MicStand w={w} h={h} d={d} />;
    case 'di_box':
      return <Bx s={[w, h, d]} p={[0, h / 2, 0]} c={'#3c5a8a'} m={0.7} r={0.4} />;
    case 'speaker':
      return <Speaker w={w} h={h} d={d} />;
    case 'sub':
      return <Sub w={w} h={h} d={d} />;
    case 'wedge':
      return <Wedge w={w} h={h} d={d} />;
    case 'mixer':
      return <Mixer w={w} h={h} d={d} show={show} />;
    case 'light_fixture':
      return <LightFixture w={w} h={h} d={d} show={show} />;
    case 'truss':
      return <Truss w={w} h={h} d={d} />;
    case 'screen':
      return <Screen w={w} h={h} d={d} show={show} />;
    case 'projector':
      return <Projector w={w} h={h} d={d} show={show} />;
    case 'podium':
      return <Podium w={w} h={h} d={d} />;
    case 'bar':
      return <Bar w={w} h={h} d={d} show={show} />;
    case 'merch':
      return <ClothTable w={w} h={h} d={d} color="#1f4e4a" />;
    case 'checkin':
      return <ClothTable w={w} h={h} d={d} color="#2a2a31" />;
    case 'table_round':
      return <RoundTable w={w} h={h} />;
    case 'barrier':
      return <Barrier w={w} h={h} d={d} />;
    case 'door':
      return <Door w={w} h={h} d={d} show={show} />;
    case 'column':
      return <Column w={w} h={h} d={d} />;
    case 'zone':
      return <Zone o={o} show={show} />;
    default:
      return (
        <RoundedBox args={[w, h, d]} radius={Math.min(0.04, Math.min(w, h, d) * 0.2)} smoothness={3} position={[0, h / 2, 0]} castShadow receiveShadow>
          <Mat c={'#8f8a82'} r={0.7} />
        </RoundedBox>
      );
  }
}

/** One auditorium chair (seat pad, back, side frames) as a single geometry for instancing. Faces −z. */
export function chairGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    parts.push(g.toNonIndexed());
  };
  box(0.44, 0.07, 0.4, 0, 0.43, 0); // seat pad
  box(0.44, 0.48, 0.06, 0, 0.7, 0.2, 0.12); // back, leaning away from the stage
  box(0.03, 0.56, 0.36, -0.225, 0.28, 0.02); // side frames / armrests
  box(0.03, 0.56, 0.36, 0.225, 0.28, 0.02);
  const pos: number[] = [];
  const nor: number[] = [];
  for (const g of parts) {
    pos.push(...(g.getAttribute('position').array as Float32Array));
    nor.push(...(g.getAttribute('normal').array as Float32Array));
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
