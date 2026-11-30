/** Plan-view minimap for the walkthrough: room, objects, seats and the walker. Click to go there. */
import { useEffect, useRef } from 'react';
import type { Scene } from '../domain/types';
import { footprintOf, type Seat } from '../engine/geometry';
import type { WalkPose } from './Walk';

const FILL: Record<string, string> = { structure: '#8a8f98', stage: '#4a4257', audio: '#2f6fd6', lighting: '#e0a526', video: '#7b4fd6', service: '#c2593a', decor: '#a0786a' };

export function Minimap({ scene, seats, poseRef, onGo, size = 190 }: { scene: Scene; seats: Seat[]; poseRef: React.MutableRefObject<WalkPose>; onGo: (x: number, z: number) => void; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { widthM: w, depthM: d } = scene.room;
  const scale = (size - 16) / Math.max(w, d);
  const cw = Math.round(w * scale + 16);
  const ch = Math.round(d * scale + 16);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = cw * dpr;
    cv.height = ch * dpr;
    const g = cv.getContext('2d')!;
    const tx = (x: number) => 8 + (x + w / 2) * scale;
    const tz = (z: number) => 8 + (z + d / 2) * scale;

    // Static layer drawn once per scene change, then composited each frame.
    const base = document.createElement('canvas');
    base.width = cv.width;
    base.height = cv.height;
    const b = base.getContext('2d')!;
    b.scale(dpr, dpr);
    b.fillStyle = 'rgba(244, 241, 236, 0.96)';
    b.strokeStyle = '#16131c';
    b.lineWidth = 1.5;
    b.fillRect(8, 8, w * scale, d * scale);
    b.strokeRect(8, 8, w * scale, d * scale);
    for (const o of scene.objects) {
      if (o.hidden || o.kind === 'seat_block' || o.kind === 'zone') continue;
      const c = footprintOf(o).corners;
      b.beginPath();
      c.forEach(([x, z], i) => (i ? b.lineTo(tx(x), tz(z)) : b.moveTo(tx(x), tz(z))));
      b.closePath();
      b.fillStyle = o.kind === 'door' ? '#37a35e' : FILL[o.layer] ?? '#888';
      b.globalAlpha = o.kind === 'stage_deck' ? 0.55 : 0.9;
      b.fill();
      b.globalAlpha = 1;
    }
    b.fillStyle = '#6f9a78';
    const r = Math.max(0.8, 0.2 * scale);
    for (const s of seats) b.fillRect(tx(s.x) - r, tz(s.z) - r, r * 2, r * 2);

    let raf = 0;
    let timer = 0;
    const draw = () => {
      const p = poseRef.current;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cv.width, cv.height);
      g.drawImage(base, 0, 0);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const x = tx(p.x);
      const z = tz(p.z);
      // view cone
      const fx = -Math.sin(p.yaw);
      const fz = -Math.cos(p.yaw);
      g.beginPath();
      g.moveTo(x, z);
      g.arc(x, z, 26, Math.atan2(fz, fx) - 0.55, Math.atan2(fz, fx) + 0.55);
      g.closePath();
      g.fillStyle = 'rgba(224, 165, 38, 0.35)';
      g.fill();
      g.beginPath();
      g.arc(x, z, 4.5, 0, Math.PI * 2);
      g.fillStyle = '#e0a526';
      g.fill();
      g.strokeStyle = '#16131c';
      g.lineWidth = 1.5;
      g.stroke();
    };
    const loop = () => {
      draw();
      raf = requestAnimationFrame(loop);
    };
    loop();
    // rAF pauses in hidden tabs; a slow timer keeps the map from going stale.
    timer = window.setInterval(draw, 500);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
    };
  }, [scene, seats, poseRef, w, d, scale, cw, ch]);

  return (
    <canvas
      ref={ref}
      className="minimap"
      style={{ width: cw, height: ch }}
      role="img"
      aria-label="Plan-view map of the venue showing your position. Click to move there."
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onGo((e.clientX - r.left - 8) / scale - w / 2, (e.clientY - r.top - 8) / scale - d / 2);
      }}
    />
  );
}
