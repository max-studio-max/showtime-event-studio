/**
 * First-person walkthrough logic, independent of the renderer: where a person
 * can stand, how movement slides along obstacles, what floor level they are
 * on, and the named viewpoints of a scene. Visual aid only — this is not an
 * egress or crowd-safety model.
 *
 * Yaw convention: 0 looks along −z (towards the stage); forward = (−sin yaw, −cos yaw).
 */
import type { Scene, SceneObject } from '../domain/types';
import { footprintOf, pointInPoly, type P2, type Seat } from './geometry';

export const WALK = { radius: 0.22, maxStepM: 0.3, headroomM: 1.8, seatRadius: 0.2, maxDropM: 1.6 };

const PASSABLE = new Set(['zone', 'door', 'seat_block']);
const isDeck = (o: SceneObject) => o.kind === 'stage_deck' || o.kind === 'riser';

export const yawTowards = (px: number, pz: number, tx: number, tz: number) => Math.atan2(-(tx - px), -(tz - pz));

export interface WalkPos {
  x: number;
  z: number;
  floorY: number;
}

export interface WalkWorld {
  scene: Scene;
  seats: Seat[];
  floorAt: (x: number, z: number, fromY: number) => number;
  canStand: (x: number, z: number, floorY: number) => boolean;
  move: (from: WalkPos, dx: number, dz: number) => WalkPos;
}

export function buildWalkWorld(scene: Scene, seats: Seat[]): WalkWorld {
  const objs = scene.objects.filter((o) => !o.hidden);
  const decks = objs.filter(isDeck).map((o) => ({ top: o.position[1] + o.size[1], poly: footprintOf(o).corners }));
  const solid = objs.filter((o) => !PASSABLE.has(o.kind)).map((o) => ({ y0: o.position[1], y1: o.position[1] + o.size[1], poly: footprintOf(o, WALK.radius).corners }));
  const hx = scene.room.widthM / 2 - WALK.radius;
  const hz = scene.room.depthM / 2 - WALK.radius;
  const seatR2 = (WALK.seatRadius + WALK.radius) ** 2;

  /** Highest deck top under the point that can be reached from `fromY` by stepping up at most maxStepM (or dropping). */
  const floorAt = (x: number, z: number, fromY: number) => {
    let y = 0;
    for (const d of decks) if (d.top <= fromY + WALK.maxStepM + 1e-6 && d.top > y && pointInPoly([x, z], d.poly)) y = d.top;
    return y;
  };

  const canStand = (x: number, z: number, floorY: number) => {
    if (Math.abs(x) > hx || Math.abs(z) > hz) return false;
    const lo = floorY + WALK.maxStepM;
    const hi = floorY + WALK.headroomM;
    // An object blocks if it occupies the space between knee and head at this floor level.
    for (const s of solid) if (s.y0 < hi && s.y1 > lo + 1e-6 && pointInPoly([x, z] as P2, s.poly)) return false;
    if (floorY < 0.05) for (const s of seats) if ((s.x - x) ** 2 + (s.z - z) ** 2 < seatR2) return false;
    return true;
  };

  const tryStep = (from: WalkPos, x: number, z: number): WalkPos | null => {
    const floorY = floorAt(x, z, from.floorY);
    if (from.floorY - floorY > WALK.maxDropM) return null;
    return canStand(x, z, floorY) ? { x, z, floorY } : null;
  };

  /** Move with wall sliding: full step, else each axis alone. A walker stuck inside something may always move out. */
  const move = (from: WalkPos, dx: number, dz: number): WalkPos => {
    if (!canStand(from.x, from.z, from.floorY)) {
      const x = Math.max(-hx, Math.min(hx, from.x + dx));
      const z = Math.max(-hz, Math.min(hz, from.z + dz));
      return { x, z, floorY: floorAt(x, z, from.floorY) };
    }
    return tryStep(from, from.x + dx, from.z + dz) ?? tryStep(from, from.x + dx, from.z) ?? tryStep(from, from.x, from.z + dz) ?? from;
  };

  return { scene, seats, floorAt, canStand, move };
}

export interface Viewpoint {
  id: string;
  label: string;
  group: 'house' | 'seat' | 'stage' | 'service';
  x: number;
  z: number;
  floorY: number;
  /** Eye height above the floor level; null = the walker's standing eye height. */
  eye: number | null;
  yaw: number;
  pitch: number;
  seat?: Seat;
}

/** What the audience looks at: front-centre of the main stage at performer height, else the room centre. */
export function focusPoint(scene: Scene): { x: number; y: number; z: number; stage: SceneObject | null } {
  const stage = scene.objects.find((o) => o.kind === 'stage_deck' && !o.hidden) ?? null;
  if (!stage) return { x: 0, y: 1.5, z: 0, stage };
  const f = stage.size[2] / 2 - 0.75;
  return { x: stage.position[0] + f * Math.sin(stage.rotationY), y: stage.position[1] + stage.size[1] + scene.assumptions.performerTargetHeightM, z: stage.position[2] + f * Math.cos(stage.rotationY), stage };
}

/** Nearest standable point to (x, z), searching outwards in rings; falls back to the input. */
export function nearestStandable(world: WalkWorld, x: number, z: number, floorY = 0): { x: number; z: number } {
  if (world.canStand(x, z, floorY)) return { x, z };
  for (let r = 0.3; r <= 4; r += 0.3) {
    for (let a = 0; a < 12; a++) {
      const px = x + r * Math.cos((a * Math.PI) / 6);
      const pz = z + r * Math.sin((a * Math.PI) / 6);
      if (world.canStand(px, pz, floorY)) return { x: px, z: pz };
    }
  }
  return { x, z };
}

export function seatViewpoint(scene: Scene, seat: Seat, blockLabel: string): Viewpoint {
  const f = focusPoint(scene);
  const eye = scene.assumptions.seatedEyeHeightM;
  const dist = Math.hypot(f.x - seat.x, f.z - seat.z) || 1;
  return { id: `seat-${seat.blockId}-${seat.row}-${seat.col}`, label: `${blockLabel} · seat ${seat.label}`, group: 'seat', x: seat.x, z: seat.z, floorY: 0, eye, yaw: yawTowards(seat.x, seat.z, f.x, f.z), pitch: Math.atan2(f.y - eye, dist) * 0.6, seat };
}

/** Named viewpoints for the viewpoint bar and the guided tour, in tour order. */
export function viewpoints(scene: Scene, seats: Seat[], world = buildWalkWorld(scene, seats)): Viewpoint[] {
  const out: Viewpoint[] = [];
  const f = focusPoint(scene);
  const room = scene.room;
  const label = (id: string) => scene.objects.find((o) => o.id === id)?.label ?? 'Seats';
  const stand = (id: string, text: string, group: Viewpoint['group'], x: number, z: number, lookX = f.x, lookZ = f.z) => {
    const p = nearestStandable(world, x, z);
    out.push({ id, label: text, group, x: p.x, z: p.z, floorY: 0, eye: null, yaw: yawTowards(p.x, p.z, lookX, lookZ), pitch: 0 });
  };

  const door = scene.objects.find((o) => o.kind === 'door' && !o.hidden);
  if (door) {
    const len = Math.hypot(door.position[0], door.position[2]) || 1;
    stand(`door-${door.id}`, `Entrance: ${door.label}`, 'house', door.position[0] - (door.position[0] / len) * 1.2, door.position[2] - (door.position[2] / len) * 1.2);
  }
  stand('boh', 'Back of house', 'house', 0, room.depthM / 2 - 1.2);

  if (seats.length) {
    const d = (s: Seat) => Math.hypot(s.x - f.x, s.z - f.z);
    const cx = seats.reduce((a, s) => a + s.x, 0) / seats.length;
    const cz = seats.reduce((a, s) => a + s.z, 0) / seats.length;
    const rear = seats.reduce((a, s) => (d(s) > d(a) ? s : a));
    const mid = seats.reduce((a, s) => (Math.hypot(s.x - cx, s.z - cz) < Math.hypot(a.x - cx, a.z - cz) ? s : a));
    const front = seats.reduce((a, s) => (d(s) < d(a) ? s : a));
    const add = (id: string, text: string, s: Seat) => out.push({ ...seatViewpoint(scene, s, label(s.blockId)), id, label: `${text} (${s.label})` });
    add('seat-rear', 'Back row', rear);
    add('seat-mid', 'Mid-house seat', mid);
    add('seat-front', 'Front row', front);
  }

  for (const o of scene.objects) {
    if (o.hidden || !['bar', 'merch', 'checkin'].includes(o.kind)) continue;
    // Stand on the side facing the room centre, looking at the station.
    const len = Math.hypot(o.position[0], o.position[2]) || 1;
    const off = Math.max(o.size[0], o.size[2]) / 2 + 1.2;
    stand(`svc-${o.id}`, o.label, 'service', o.position[0] - (o.position[0] / len) * off, o.position[2] - (o.position[2] / len) * off, o.position[0], o.position[2]);
  }

  const foh = scene.objects.find((o) => o.kind === 'mixer' && !o.hidden);
  if (foh) {
    const away = Math.hypot(foh.position[0] - f.x, foh.position[2] - f.z) || 1;
    const k = (Math.max(foh.size[0], foh.size[2]) / 2 + 0.7) / away;
    stand('foh', 'Front of house (mix position)', 'service', foh.position[0] + (foh.position[0] - f.x) * k, foh.position[2] + (foh.position[2] - f.z) * k);
  }

  if (f.stage) {
    const s = f.stage;
    const top = s.position[1] + s.size[1];
    const inset = Math.min(1, s.size[2] / 2);
    const fz = s.size[2] / 2 - inset;
    const x = s.position[0] + fz * Math.sin(s.rotationY);
    const z = s.position[2] + fz * Math.cos(s.rotationY);
    // Performer's view: looking out along the stage's front normal.
    out.push({ id: 'stage', label: 'On stage (performer’s view)', group: 'stage', x, z, floorY: top, eye: null, yaw: yawTowards(x, z, x + Math.sin(s.rotationY), z + Math.cos(s.rotationY)), pitch: -0.05 });
  }
  return out;
}

/** Shortest signed angular difference b − a. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
