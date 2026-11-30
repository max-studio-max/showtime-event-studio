/** Heads-up display for the walkthrough: where you are, viewpoints, guided tour, minimap and controls. */
import { useMemo, useState } from 'react';
import type { Scene } from '../domain/types';
import type { Seat } from '../engine/geometry';
import { viewpoints } from '../engine/walk';
import { Minimap } from './Minimap';
import type { WalkHandle, WalkPose, WalkStatus } from './Walk';

interface Props {
  scene: Scene;
  seats: Seat[];
  status: WalkStatus;
  walkRef: React.RefObject<WalkHandle>;
  poseRef: React.MutableRefObject<WalkPose>;
  eye: number;
  setEye: (v: number) => void;
  speed: number;
  setSpeed: (v: number) => void;
  mouseLook: boolean;
  setMouseLook: (v: boolean) => void;
  fmtLen: (m: number) => string;
  onExit: () => void;
}

const GROUP_ICON = { house: '◎', seat: '▣', stage: '★', service: '◆' } as const;

export function WalkOverlay({ scene, seats, status, walkRef, poseRef, eye, setEye, speed, setSpeed, mouseLook, setMouseLook, fmtLen, onExit }: Props) {
  const points = useMemo(() => viewpoints(scene, seats), [scene, seats]);
  const [help, setHelp] = useState(true);
  const [settings, setSettings] = useState(false);
  const touring = !!status.tour;
  return (
    <div className="walk-ui">
      <div className="walk-top">
        <div className="walk-where" role="status" aria-live="polite">
          {status.tour ? (
            <>
              <b>Tour {status.tour.index}/{status.tour.total}</b> {status.tour.label}
            </>
          ) : status.seat ? (
            <>
              <b>Seated</b> {status.seat.label}
              <span className={status.seat.flagged ? 'pill warn' : 'pill ok'}>{status.seat.flagged ? '◔ sightline flagged by screening' : '✔ no obstruction found by screening'}</span>
            </>
          ) : (
            <>
              <b>Walking</b> {status.at ?? 'free roam'}
            </>
          )}
        </div>
        <div className="walk-actions">
          <button className={`wbtn ${touring ? 'on' : ''}`} onClick={() => (touring ? walkRef.current?.stopTour() : walkRef.current?.startTour())} disabled={points.length < 2}>
            {touring ? '■ Stop tour' : '▶ Guided tour'}
          </button>
          <button className={`wbtn ${mouseLook ? 'on' : ''}`} onClick={() => setMouseLook(!mouseLook)} title="Capture the mouse for continuous look (Esc releases)">
            {mouseLook ? 'Mouse-look on' : 'Mouse-look'}
          </button>
          <button className={`wbtn ${settings ? 'on' : ''}`} onClick={() => setSettings(!settings)} aria-expanded={settings}>Settings</button>
          <button className="wbtn" onClick={onExit}>Exit walk</button>
        </div>
      </div>

      {settings && (
        <div className="walk-settings">
          <label>
            Eye height <b>{fmtLen(eye)}</b>
            <input type="range" min={1} max={2.1} step={0.05} value={eye} onChange={(e) => setEye(Number(e.target.value))} />
          </label>
          <label>
            Walking speed <b>{speed.toFixed(1)} m/s</b>
            <input type="range" min={0.6} max={5} step={0.2} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
          </label>
          <p>Seated views use the scene’s seated eye height ({fmtLen(scene.assumptions.seatedEyeHeightM)}).</p>
        </div>
      )}

      {mouseLook && <div className="walk-crosshair" aria-hidden />}

      {help && (
        <div className="walk-help">
          <button className="walk-help-x" onClick={() => setHelp(false)} aria-label="Hide controls">✕</button>
          <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk · <kbd>Shift</kbd> faster · <kbd>←</kbd><kbd>→</kbd> turn</div>
          <div><b>Drag</b> to look · <b>click the floor</b> to walk there</div>
          <div><b>Click a seat</b> to sit in it · <b>click the stage</b> to step up</div>
        </div>
      )}

      <div className="walk-bottom">
        <div className="walk-points" role="toolbar" aria-label="Viewpoints">
          {points.map((v) => (
            <button key={v.id} className={`chip ${status.at === v.label || status.seat?.label === v.label ? 'on' : ''}`} onClick={() => walkRef.current?.goTo(v)} title={`Go to ${v.label}`}>
              <span aria-hidden>{GROUP_ICON[v.group]}</span> {v.label}
            </button>
          ))}
        </div>
        <div className="walk-map">
          <Minimap scene={scene} seats={seats} poseRef={poseRef} onGo={(x, z) => walkRef.current?.goToPoint(x, z)} />
        </div>
      </div>
      <p className="walk-note">Visual aid from an {scene.room.source === 'user_measured' ? 'organizer-measured' : 'illustrative'} room model. Not an egress, sightline or code-compliance certification.</p>
    </div>
  );
}
