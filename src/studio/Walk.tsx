/**
 * First-person walkthrough controller. Keys to walk, drag (or optional mouse
 * capture) to look, click the floor to walk there, click a seat to sit in it,
 * click the stage to step up. Named viewpoints and a guided tour glide the
 * camera. Movement rules live in engine/walk.ts.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Scene } from '../domain/types';
import type { Seat } from '../engine/geometry';
import { angleDelta, buildWalkWorld, seatViewpoint, viewpoints, type Viewpoint } from '../engine/walk';

export interface WalkPose {
  x: number;
  z: number;
  yaw: number;
  floorY: number;
}

export interface WalkStatus {
  seat: { label: string; flagged: boolean } | null;
  tour: { index: number; total: number; label: string } | null;
  at: string | null;
}

export interface WalkHandle {
  goTo: (v: Viewpoint) => void;
  goToPoint: (x: number, z: number) => void;
  startTour: () => void;
  stopTour: () => void;
}

interface Props {
  scene: Scene;
  seats: Seat[];
  blockedSeats: Set<string>;
  speed: number;
  eye: number;
  mouseLook: boolean;
  reducedMotion: boolean;
  poseRef: React.MutableRefObject<WalkPose>;
  onStatus: (s: WalkStatus) => void;
  onMouseLookEnd: () => void;
}

interface Glide {
  fx: number; fz: number; fy: number; fyaw: number; fpitch: number;
  tx: number; tz: number; ty: number; tyaw: number; tpitch: number;
  t: number; dur: number;
  floorY: number;
  seated: boolean;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const typing = (e: KeyboardEvent) => ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName);
const TOUR_HOLD = 3.2;

export const WalkController = forwardRef<WalkHandle, Props>(function WalkController({ scene, seats, blockedSeats, speed, eye, mouseLook, reducedMotion, poseRef, onStatus, onMouseLookEnd }, ref) {
  const { camera, gl, scene: three } = useThree();
  const world = useMemo(() => buildWalkWorld(scene, seats), [scene, seats]);
  const points = useMemo(() => viewpoints(scene, seats, world), [scene, seats, world]);
  const blockLabel = (id: string) => scene.objects.find((o) => o.id === id)?.label ?? 'Seats';

  const st = useRef({ x: 0, z: 0, floorY: 0, floorSmooth: 0, eyeNow: eye, yaw: 0, pitch: 0, vx: 0, vz: 0, seated: false, bob: 0, glide: null as Glide | null, tour: null as { i: number; hold: number } | null, started: false });
  const keys = useRef(new Set<string>());
  const status = useRef<WalkStatus>({ seat: null, tour: null, at: null });
  // Latest values for use inside event handlers and the frame loop.
  const live = useRef({ world, points, eye, onStatus, blockedSeats, scene });
  live.current = { world, points, eye, onStatus, blockedSeats, scene };

  const setStatus = (patch: Partial<WalkStatus>) => {
    status.current = { ...status.current, ...patch };
    live.current.onStatus(status.current);
  };

  const glideTo = (v: Viewpoint, dur?: number) => {
    const s = st.current;
    const eyeH = v.eye ?? live.current.eye;
    const dist = Math.hypot(v.x - s.x, v.z - s.z);
    s.glide = {
      fx: s.x, fz: s.z, fy: s.floorSmooth + s.eyeNow, fyaw: s.yaw, fpitch: s.pitch,
      tx: v.x, tz: v.z, ty: v.floorY + eyeH, tyaw: s.yaw + angleDelta(s.yaw, v.yaw), tpitch: v.pitch,
      t: 0, dur: reducedMotion ? 0.001 : dur ?? Math.min(2.4, 0.7 + dist * 0.09),
      floorY: v.floorY, seated: !!v.seat,
    };
    s.vx = s.vz = 0;
    setStatus({ seat: v.seat ? { label: v.label, flagged: live.current.blockedSeats.has(`${v.seat.blockId}:${v.seat.row}:${v.seat.col}`) } : null, at: v.label });
  };

  const nextTourStop = () => {
    const s = st.current;
    const list = live.current.points;
    if (!s.tour) return;
    if (s.tour.i >= list.length) {
      s.tour = null;
      setStatus({ tour: null });
      return;
    }
    const v = list[s.tour.i];
    setStatus({ tour: { index: s.tour.i + 1, total: list.length, label: v.label } });
    glideTo(v, reducedMotion ? undefined : 2.6);
  };

  useImperativeHandle(ref, () => ({
    goTo: (v) => {
      st.current.tour = null;
      setStatus({ tour: null });
      glideTo(v);
    },
    goToPoint: (x, z) => {
      const s = st.current;
      const w = live.current.world;
      const floorY = w.floorAt(x, z, 99);
      if (!w.canStand(x, z, floorY)) return;
      s.tour = null;
      setStatus({ tour: null });
      glideTo({ id: 'pt', label: '', group: 'house', x, z, floorY, eye: null, yaw: s.yaw, pitch: 0 });
      setStatus({ at: null });
    },
    startTour: () => {
      st.current.tour = { i: 0, hold: 0 };
      nextTourStop();
    },
    stopTour: () => {
      st.current.tour = null;
      setStatus({ tour: null });
    },
  }));

  // Start at the first viewpoint (the entrance if there is a door, else the back of house).
  useEffect(() => {
    const s = st.current;
    if (s.started) return;
    s.started = true;
    const v = points.find((p) => p.id === 'boh') ?? points[0];
    Object.assign(s, { x: v.x, z: v.z, floorY: v.floorY, floorSmooth: v.floorY, yaw: v.yaw, pitch: 0, eyeNow: eye });
    setStatus({ at: v.label });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = gl.domElement;
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        keys.current.add(k);
        if (k.startsWith('arrow')) e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    const blur = () => keys.current.clear();

    let drag: { x: number; y: number; moved: number } | null = null;
    const pd = (e: PointerEvent) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, moved: 0 };
      el.setPointerCapture?.(e.pointerId);
    };
    const look = (dx: number, dy: number) => {
      const s = st.current;
      if (s.glide) return;
      s.yaw -= dx * 0.0032;
      s.pitch = Math.max(-1.25, Math.min(1.25, s.pitch - dy * 0.0032));
    };
    const pm = (e: PointerEvent) => {
      if (document.pointerLockElement === el) return look(e.movementX, e.movementY);
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      // Dragging the view feels like grabbing the scene: drag right → look left.
      look(-dx * 1.4, -dy * 1.4);
    };
    const ray = new THREE.Raycaster();
    const pu = (e: PointerEvent) => {
      const wasDrag = drag ? drag.moved > 6 : false;
      drag = null;
      if (e.button !== 0 || wasDrag) return;
      const locked = document.pointerLockElement === el;
      const r = el.getBoundingClientRect();
      const ndc = locked ? new THREE.Vector2(0, 0) : new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(three.children, true).find((h) => !h.object.userData.noRay && h.object.visible);
      if (!hit) return;
      const s = st.current;
      const seatList = hit.object.userData.seatList as Seat[] | undefined;
      if (seatList && hit.instanceId != null && seatList[hit.instanceId]) {
        const seat = seatList[hit.instanceId];
        s.tour = null;
        setStatus({ tour: null });
        return glideTo(seatViewpoint(live.current.scene, seat, blockLabel(seat.blockId)));
      }
      const surface = hit.object.userData.walkSurface as string | undefined;
      if (!surface) return;
      const floorY = surface === 'deck' ? hit.point.y : 0;
      if (!live.current.world.canStand(hit.point.x, hit.point.z, floorY)) return;
      s.tour = null;
      glideTo({ id: 'click', label: '', group: 'house', x: hit.point.x, z: hit.point.z, floorY, eye: null, yaw: s.yaw, pitch: s.pitch * 0.5 });
      setStatus({ tour: null, at: surface === 'deck' ? 'On stage' : null });
    };
    const lockChange = () => {
      if (document.pointerLockElement !== el) onMouseLookEnd();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    el.addEventListener('pointerdown', pd);
    el.addEventListener('pointermove', pm);
    el.addEventListener('pointerup', pu);
    document.addEventListener('pointerlockchange', lockChange);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      el.removeEventListener('pointerdown', pd);
      el.removeEventListener('pointermove', pm);
      el.removeEventListener('pointerup', pu);
      document.removeEventListener('pointerlockchange', lockChange);
      if (document.pointerLockElement === el) document.exitPointerLock();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, camera, three]);

  // Optional mouse capture for continuous look.
  useEffect(() => {
    const el = gl.domElement;
    if (mouseLook && document.pointerLockElement !== el) {
      try {
        const p = el.requestPointerLock() as unknown as Promise<void> | undefined;
        p?.catch?.(() => onMouseLookEnd());
      } catch {
        onMouseLookEnd();
      }
    } else if (!mouseLook && document.pointerLockElement === el) document.exitPointerLock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mouseLook, gl]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const s = st.current;
    const k = keys.current;
    const fwd = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
    const strafe = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0);
    const turn = (k.has('q') || k.has('arrowleft') ? 1 : 0) - (k.has('e') || k.has('arrowright') ? 1 : 0);

    if (s.glide && (fwd || strafe) && !s.tour) s.glide = null; // moving cancels a glide
    if (s.tour && (fwd || strafe || turn)) {
      s.tour = null;
      s.glide = null;
      setStatus({ tour: null });
    }

    if (s.glide) {
      const g = s.glide;
      g.t = Math.min(1, g.t + dt / g.dur);
      const e = ease(g.t);
      s.x = g.fx + (g.tx - g.fx) * e;
      s.z = g.fz + (g.tz - g.fz) * e;
      s.yaw = g.fyaw + (g.tyaw - g.fyaw) * e;
      s.pitch = g.fpitch + (g.tpitch - g.fpitch) * e;
      const y = g.fy + (g.ty - g.fy) * e;
      camera.position.set(s.x, y, s.z);
      if (g.t >= 1) {
        s.floorY = s.floorSmooth = g.floorY;
        s.eyeNow = g.ty - g.floorY;
        s.seated = g.seated;
        s.glide = null;
        if (s.tour) s.tour.hold = TOUR_HOLD;
      }
    } else {
      if (s.tour) {
        s.tour.hold -= dt;
        if (s.tour.hold <= 0) {
          s.tour.i++;
          nextTourStop();
        }
      }
      s.yaw += turn * dt * 1.7;
      const run = k.has('shift') ? 1.8 : 1;
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      const rx = Math.cos(s.yaw);
      const rz = -Math.sin(s.yaw);
      const len = Math.hypot(fwd, strafe) || 1;
      const wantX = ((fx * fwd + rx * strafe) / len) * speed * run;
      const wantZ = ((fz * fwd + rz * strafe) / len) * speed * run;
      const a = 1 - Math.exp(-dt * 10);
      s.vx += (wantX - s.vx) * a;
      s.vz += (wantZ - s.vz) * a;
      const moving = Math.hypot(s.vx, s.vz) > 0.05;
      if (moving) {
        if (s.seated) {
          s.seated = false;
          setStatus({ seat: null, at: null });
        } else if (status.current.at && (fwd || strafe)) setStatus({ at: null });
        const next = live.current.world.move({ x: s.x, z: s.z, floorY: s.floorY }, s.vx * dt, s.vz * dt);
        if (next.x === s.x) s.vx = 0;
        if (next.z === s.z) s.vz = 0;
        s.x = next.x;
        s.z = next.z;
        s.floorY = next.floorY;
        s.bob += dt * Math.hypot(s.vx, s.vz) * 3.4;
      }
      const targetEye = s.seated ? live.current.scene.assumptions.seatedEyeHeightM : live.current.eye;
      s.eyeNow += (targetEye - s.eyeNow) * (1 - Math.exp(-dt * 8));
      s.floorSmooth += (s.floorY - s.floorSmooth) * (1 - Math.exp(-dt * 12));
      const bob = moving && !reducedMotion ? Math.sin(s.bob) * 0.018 : 0;
      camera.position.set(s.x, s.floorSmooth + s.eyeNow + bob, s.z);
    }
    camera.rotation.set(s.pitch, s.yaw, 0, 'YXZ');
    const p = poseRef.current;
    p.x = s.x;
    p.z = s.z;
    p.yaw = s.yaw;
    p.floorY = s.floorY;
  });

  return null;
});
