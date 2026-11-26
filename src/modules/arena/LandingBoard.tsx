import React, { useEffect, useRef, useState } from 'react';
import { Rotate3D } from 'lucide-react';

const DEFAULT_HEADING = .16;
const DEFAULT_ELEVATION = .53;
const FULL_TURN = Math.PI * 2;
const LOW_ANGLE = .26;
const HIGH_ANGLE = .83;

/** Used by ArenaLanding to provide a mouse, touch, and keyboard orbit around the display board. */
export function LandingBoard() {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // Show the existing artwork until the renderer produces a frame or when WebGL is unavailable.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = stage.current;
    const surface = canvas.current;
    const landing = element?.closest('main');
    if (!element || !surface || !landing || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let cancelled = false;
    let cleanup = () => {};
    void import('@/modules/arena/landingBoardScene').then(({ createLandingBoardScene }) => {
      if (cancelled) return;
      let heading = DEFAULT_HEADING;
      let elevation = DEFAULT_ELEVATION;
      const scene = createLandingBoardScene(surface, heading, elevation);
      if (!scene) return;
      let drag: { id: number; x: number; y: number } | null = null;
      let contextLost = false;

      function orbit(yaw: number, pitch: number) {
        heading = yaw;
        elevation = Math.min(HIGH_ANGLE, Math.max(LOW_ANGLE, pitch));
        if (!contextLost) scene?.orient(heading, elevation);
      }

      function follow(event: PointerEvent) {
        if (drag?.id === event.pointerId) {
          orbit(heading + (event.clientX - drag.x) * .013, elevation - (event.clientY - drag.y) * .005);
          drag.x = event.clientX;
          drag.y = event.clientY;
        } else if (!drag && event.pointerType === 'mouse') {
          const bounds = landing!.getBoundingClientRect();
          const x = (event.clientX - bounds.left) / bounds.width;
          const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height));
          const yaw = DEFAULT_HEADING + (x - .5) * FULL_TURN;
          // Pick the nearest equivalent heading so crossing the 360° seam does not spin backwards.
          orbit(yaw + Math.round((heading - yaw) / FULL_TURN) * FULL_TURN, HIGH_ANGLE - y * (HIGH_ANGLE - LOW_ANGLE));
        }
      }

      function begin(event: PointerEvent) {
        if (drag || event.button !== 0) return;
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
        element!.setPointerCapture(event.pointerId);
      }

      function finish(event: PointerEvent) {
        if (drag?.id === event.pointerId) drag = null;
      }

      function keyboard(event: KeyboardEvent) {
        switch (event.key) {
          case 'ArrowLeft': orbit(heading - Math.PI / 12, elevation); break;
          case 'ArrowRight': orbit(heading + Math.PI / 12, elevation); break;
          case 'ArrowUp': orbit(heading, elevation + .09); break;
          case 'ArrowDown': orbit(heading, elevation - .09); break;
          case 'Home': orbit(DEFAULT_HEADING, DEFAULT_ELEVATION); break;
          default: return;
        }
        event.preventDefault();
      }

      function fallback() {
        contextLost = true;
        setReady(false);
      }

      landing.addEventListener('pointermove', follow, { passive: true });
      element.addEventListener('pointerdown', begin);
      element.addEventListener('lostpointercapture', finish);
      element.addEventListener('keydown', keyboard);
      surface.addEventListener('webglcontextlost', fallback);
      cleanup = () => {
        landing.removeEventListener('pointermove', follow);
        element.removeEventListener('pointerdown', begin);
        element.removeEventListener('lostpointercapture', finish);
        element.removeEventListener('keydown', keyboard);
        surface.removeEventListener('webglcontextlost', fallback);
        scene.dispose();
      };
      setReady(true);
    }).catch(() => {
      if (!cancelled) setReady(false);
    });

    return () => { cancelled = true; cleanup(); };
  }, []);

  return <div className="landing-board" ref={stage} data-ready={ready || undefined}
    role={ready ? 'group' : undefined} aria-label={ready ? 'Interactive 3D chessboard' : undefined}
    aria-describedby={ready ? 'landing-board-controls' : undefined} tabIndex={ready ? 0 : undefined}>
    <canvas ref={canvas} aria-hidden="true" />
    {ready && <>
      <p id="landing-board-controls" className="visually-hidden">Hover or drag to rotate. Use the arrow keys to turn or tilt the board and Home to reset.</p>
      <div className="landing-board-hint" aria-hidden="true"><Rotate3D size={15} />
        <span className="landing-board-mouse">Move your mouse to rotate</span>
        <span className="landing-board-touch">Drag to rotate</span>
      </div>
    </>}
  </div>;
}
