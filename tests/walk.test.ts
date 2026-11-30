import { describe, expect, it } from 'vitest';
import { baseScene, mainStage, makeObject, seatBlock } from '../src/domain/factory';
import type { Scene } from '../src/domain/types';
import { computeSeating } from '../src/engine/geometry';
import { angleDelta, buildWalkWorld, focusPoint, nearestStandable, viewpoints, WALK, yawTowards } from '../src/engine/walk';

function scene(): Scene {
  const s = baseScene();
  s.room = { widthM: 12, depthM: 20, heightM: 6, source: 'user_proposed', note: '' };
  // Stage 6 × 4 × 0.6 against the back wall (z from −10 to −6); seats centred at z = 2.
  s.objects = [mainStage(s.room, 6, 4, 0.6), seatBlock('House', 6, 8, [0, 0, 2])];
  return s;
}
const world = (s: Scene) => buildWalkWorld(s, computeSeating(s).usable);

describe('walk: orientation helpers', () => {
  it('yaw 0 looks towards −z, and angles wrap the short way', () => {
    expect(yawTowards(0, 5, 0, -5)).toBeCloseTo(0, 9);
    expect(Math.abs(yawTowards(0, -5, 0, 5))).toBeCloseTo(Math.PI, 9);
    expect(yawTowards(0, 0, -3, 0)).toBeCloseTo(Math.PI / 2, 9); // turn left to face −x
    expect(angleDelta(3, -3)).toBeCloseTo(Math.PI * 2 - 6, 9);
    expect(angleDelta(0.1, 0.3)).toBeCloseTo(0.2, 9);
  });
});

describe('walk: collisions and floor levels', () => {
  it('walks freely on open floor and stops at the walls', () => {
    const w = world(scene());
    expect(w.move({ x: 4, z: 8, floorY: 0 }, 0.5, 0)).toEqual({ x: 4.5, z: 8, floorY: 0 });
    const atWall = w.move({ x: 5.7, z: 8, floorY: 0 }, 0.5, 0);
    expect(atWall.x).toBe(5.7); // blocked: 6 − radius
  });
  it('a 0.6 m stage blocks from the floor but slides along its face', () => {
    const w = world(scene());
    const p = { x: 0, z: -5.7, floorY: 0 };
    expect(w.canStand(0, -5.9, 0)).toBe(false); // inside stage + radius
    const slid = w.move(p, 0.2, -0.3);
    expect(slid.z).toBe(-5.7); // z blocked
    expect(slid.x).toBeCloseTo(0.2, 9); // x slides
  });
  it('walks on the deck, off its front edge (drop), and cannot step back up', () => {
    const w = world(scene());
    let p = { x: 0, z: -7, floorY: 0.6 };
    p = w.move(p, 0, 0.5);
    expect(p).toEqual({ x: 0, z: -6.5, floorY: 0.6 });
    p = w.move({ x: 0, z: -6.1, floorY: 0.6 }, 0, 0.5); // crosses z = −6 → floor
    expect(p.floorY).toBe(0);
    expect(w.move(p, 0, -0.5)).toEqual(p); // 0.6 m is more than one step
  });
  it('a low riser is stepped onto; a tall drop is refused', () => {
    const s = scene();
    s.objects.push(makeObject('riser', 'Step', [2, 0.25, 2], [4, 0, 6]));
    const w = world(s);
    expect(w.move({ x: 2.7, z: 6, floorY: 0 }, 0.5, 0).floorY).toBe(0.25);
    const tall = scene();
    tall.objects[0] = mainStage(tall.room, 6, 4, 2.5);
    expect(world(tall).move({ x: 0, z: -6.1, floorY: 2.5 }, 0, 0.5).floorY).toBe(2.5);
  });
  it('seats block on the floor; overhead truss and zones do not', () => {
    const s = scene();
    s.objects.push(makeObject('truss', 'Truss', [6, 0.3, 0.3], [0, 4, 8]), makeObject('zone', 'VIP', [3, 0.02, 3], [4, 0, 8]));
    const w = world(s);
    const seat = w.seats[0];
    expect(w.canStand(seat.x, seat.z, 0)).toBe(false);
    expect(w.canStand(0, 8, 0)).toBe(true); // under the truss
    expect(w.canStand(4, 8, 0)).toBe(true); // inside the zone
  });
  it('objects on the deck block on the deck but not from another level', () => {
    const s = scene();
    s.objects.push(makeObject('podium', 'Lectern', [0.6, 1.15, 0.5], [0, 0.6, -8]));
    const w = world(s);
    expect(w.canStand(0, -8, 0.6)).toBe(false);
    expect(w.canStand(1.5, -8, 0.6)).toBe(true);
  });
  it('a walker stuck inside an object can always move out; nearestStandable finds free floor', () => {
    const w = world(scene());
    const seat = w.seats[10];
    const out = w.move({ x: seat.x, z: seat.z, floorY: 0 }, 0.4, 0);
    expect(out.x).toBeCloseTo(seat.x + 0.4, 9);
    const p = nearestStandable(w, seat.x, seat.z);
    expect(w.canStand(p.x, p.z, 0)).toBe(true);
    expect(WALK.radius).toBeLessThan(0.3);
  });
});

describe('walk: viewpoints', () => {
  it('lists house, seat and stage viewpoints with sensible orientation', () => {
    const s = scene();
    s.objects.push(makeObject('bar', 'Bar', [3, 1.1, 0.8], [-4, 0, 8.5]), makeObject('mixer', 'FOH', [0.8, 0.9, 0.6], [0, 0, 7]), makeObject('door', 'Main doors', [1.8, 2.1, 0.1], [0, 0, 9.95]));
    const seats = computeSeating(s).usable;
    const w = buildWalkWorld(s, seats);
    const v = viewpoints(s, seats, w);
    const ids = v.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(['boh', 'seat-rear', 'seat-mid', 'seat-front', 'foh', 'stage']));
    expect(ids[0]).toMatch(/^door-/);
    const by = (id: string) => v.find((x) => x.id === id)!;
    // Audience positions face the stage (−z): yaw near 0. Performer faces the house: |yaw| near π.
    expect(Math.abs(by('boh').yaw)).toBeLessThan(0.3);
    expect(Math.abs(Math.abs(by('stage').yaw) - Math.PI)).toBeLessThan(1e-6);
    expect(by('stage').floorY).toBe(0.6);
    expect(by('seat-front').eye).toBe(s.assumptions.seatedEyeHeightM);
    expect(by('seat-front').z).toBeLessThan(by('seat-rear').z);
    // Standing viewpoints are on free floor.
    for (const p of v.filter((x) => x.group !== 'seat' && x.group !== 'stage')) expect(w.canStand(p.x, p.z, 0)).toBe(true);
    // FOH viewpoint is behind the console relative to the stage.
    expect(by('foh').z).toBeGreaterThan(7);
  });
  it('works with no stage and no seats', () => {
    const s = baseScene();
    expect(focusPoint(s).stage).toBeNull();
    expect(viewpoints(s, []).map((x) => x.id)).toEqual(['boh']);
  });
});
