import React, { useEffect, useRef } from 'react';
import { ArrowDown, ArrowRight, BookOpen, Crosshair, Swords, Trophy } from 'lucide-react';
import { Chess } from 'chess.js';
import type { Square } from 'chess.js';
import { Piece } from '@/modules/board';
import type { LandingSection } from '@/shared/types';
import type { createArenaTourScene } from '@/modules/arena/arenaTourScene';
import '@/modules/arena/ArenaTour.css';

const CHAPTERS = {
  play: {
    label: 'Play', title: 'Make your first move.', icon: Swords,
    description: 'Get paired for a rated match, challenge a friend, or warm up against the computer.',
    ply: 2, highlights: ['e7', 'e5'], preview: 'The opening', detail: '1. e4 e5',
  },
  training: {
    label: 'Training', title: 'Spot the tactic.', icon: Crosshair,
    description: 'Solve chess puzzles and turn missed chances from your own games into targeted practice.',
    ply: 6, highlights: ['h5', 'f7'], preview: 'White to move', detail: 'Mate in one',
  },
  review: {
    label: 'Review', title: 'Find the better move.', icon: BookOpen,
    description: 'Replay a match or import a PGN. Use AI Analyze to see the moves that mattered and what you could play next time.',
    ply: 7, highlights: ['f7', 'e8'], preview: 'Checkmate', detail: '4. Qxf7#',
  },
  leaderboard: {
    label: 'Leaderboard', title: 'See where you stand.', icon: Trophy,
    description: 'Compare ratings and wins across the arena. Play rated matches to climb the leaderboard.',
    ply: 0, highlights: [], preview: 'Example rating', detail: '1,162',
  },
} satisfies Record<LandingSection, {
  label: string; title: string; description: string; icon: typeof Swords;
  ply: number; highlights: string[]; preview: string; detail: string;
}>;
const SECTION_IDS = Object.keys(CHAPTERS) as LandingSection[];
const DEMO_LINE = ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'];

function loadDemoPositions() {
  const chess = new Chess();
  const startingSquares = new Map<Square, Square>(chess.board().flatMap((rank) =>
    rank.flatMap((piece) => piece ? [[piece.square, piece.square]] : [])));

  function position() {
    return chess.board().flatMap((rank, row) => rank.flatMap((piece, column) =>
      piece ? [{ ...piece, id: startingSquares.get(piece.square)!, row, column }] : []));
  }

  return [position(), ...DEMO_LINE.map((san) => {
    const { from, to } = chess.move(san);
    // Keep each piece's starting square as its key so the same piece slides between frames.
    startingSquares.set(to, startingSquares.get(from)!);
    startingSquares.delete(from);
    return position();
  })];
}

const POSITIONS = loadDemoPositions();
const CHAPTER_POSITIONS = SECTION_IDS.map((id) => POSITIONS[CHAPTERS[id].ply]!);
const CHAPTER_HIGHLIGHTS = SECTION_IDS.map((id) => CHAPTERS[id].highlights);

type ArenaTourProps = {
  activeSection: LandingSection | null;
  onSectionChange: (section: LandingSection | null) => void;
  onOnline: () => void;
  onComputer: () => void;
  onTraining: () => void;
  onArchive: () => void;
  onLeaderboard: () => void;
};

/** Used by ArenaLanding to take players through the arena’s four destinations. */
export function ArenaTour({ activeSection, onSectionChange, onOnline, onComputer, onTraining, onArchive, onLeaderboard }: ArenaTourProps) {
  const tour = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const displayedSection = activeSection ?? 'play';
  const chapter = CHAPTERS[displayedSection];
  const actions = { play: onOnline, training: onTraining, review: onArchive, leaderboard: onLeaderboard };
  const actionLabels = { play: 'Play online', training: 'Open training', review: 'Open review', leaderboard: 'View leaderboard' };

  useEffect(() => {
    const sectionList = tour.current;
    const visual = stage.current;
    const surface = canvas.current;
    if (!sectionList || !visual || !surface) return;

    const chapters = [...sectionList.querySelectorAll<HTMLElement>('[data-tour-chapter]')];
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let scene: ReturnType<typeof createArenaTourScene> = null;
    let attempted = false;
    let disposed = false;
    let frame = 0;
    let phase = 0;
    let visible: LandingSection | null = null;

    function update() {
      frame = 0;
      const height = visual!.clientHeight;
      if (!height) return;
      const inset = Number.parseFloat(getComputedStyle(chapters[0]!).scrollMarginTop) || 0;
      const { top, bottom } = sectionList!.getBoundingClientRect();

      // Use the actual anchor offsets so chapter jumps also align at short heights and high zoom.
      const anchors = chapters.map((element) => element.getBoundingClientRect().top);
      const index = Math.max(0, anchors.filter((offset) => offset <= inset).length - 1);
      const from = anchors[index]!;
      const to = anchors[index + 1];
      phase = to === undefined ? index : index + Math.min(1, Math.max(0, (inset - from) / (to - from)));
      const current = anchors[0]! <= inset + height * .52 && bottom > inset + height * .45
        ? SECTION_IDS[Math.round(phase)]! : null;
      if (current !== visible) {
        visible = current;
        onSectionChange(current);
      }
      if (!motion.matches) {
        visual!.style.setProperty('--tour-progress', String(phase / (SECTION_IDS.length - 1)));
        visual!.style.setProperty('--tour-orbit', `${Math.sin(phase * 1.5) * 19 - 13}deg`);
        visual!.style.setProperty('--tour-pitch', `${45 - Math.sin(phase * 1.5) * 11}deg`);
        if (current) scene?.render(phase);
      }

      if (!attempted && !motion.matches && top < window.innerHeight * 1.25 && bottom > inset) {
        attempted = true;
        void import('@/modules/arena/arenaTourScene').then(({ createArenaTourScene }) => {
          if (disposed || motion.matches) return;
          scene = createArenaTourScene(surface!, CHAPTER_POSITIONS, CHAPTER_HIGHLIGHTS, {
            onFrame() {
              if (!disposed && !motion.matches && !visual!.hasAttribute('data-rendered')) {
                visual!.dataset.rendered = 'true';
              }
            },
            onFailure: fallback,
          });
          scene?.render(phase);
        }).catch(() => {
          if (!disposed) fallback();
        });
      }
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }

    function preferMotion() {
      if (motion.matches) {
        visual!.style.removeProperty('--tour-orbit');
        visual!.style.removeProperty('--tour-pitch');
        visual!.style.removeProperty('--tour-progress');
        delete visual!.dataset.rendered;
      } else if (scene) {
        scene.redraw();
      } else {
        attempted = false;
      }
      schedule();
    }

    function fallback() {
      delete visual!.dataset.rendered;
      scene?.dispose();
      scene = null;
    }

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    motion.addEventListener('change', preferMotion);
    surface.addEventListener('webglcontextlost', fallback);
    update();

    return () => {
      disposed = true;
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      motion.removeEventListener('change', preferMotion);
      surface.removeEventListener('webglcontextlost', fallback);
      cancelAnimationFrame(frame);
      fallback();
      onSectionChange(null);
    };
  }, [onSectionChange]);

  return <div className="arena-tour" ref={tour}>
    <aside ref={stage} className="arena-tour-stage" data-section={displayedSection} aria-label="Chess demo and chapter links">
      <div className="arena-tour-stage-inner">
        <div className="arena-tour-stage-header">
          <span>Explore MateX</span>
          <span className="arena-tour-scroll"><ArrowDown size={14} aria-hidden="true" /> Scroll to explore</span>
        </div>
        <figure className="arena-tour-demo">
          <div className="arena-tour-visual" aria-hidden="true">
            <div className="arena-tour-grid" />
            <div className="arena-tour-orbit" />
            <div className="arena-tour-fallback">
              <div className="arena-tour-board-frame">
                <div className="arena-tour-board">
                  {chapter.highlights.map((square) => <span className="arena-tour-square" key={square} style={{
                    left: `${(square.charCodeAt(0) - 97) * 12.5}%`, top: `${(8 - Number(square[1])) * 12.5}%`,
                  }} />)}
                  {POSITIONS[chapter.ply]!.map(({ id, row, column, type, color }) =>
                    <span key={id} className="arena-tour-piece" style={{ transform: `translate(${column * 100}%, ${row * 100}%)` }}>
                      <Piece type={type} color={color} />
                    </span>)}
                </div>
              </div>
            </div>
            <canvas ref={canvas} />
          </div>
          <figcaption className="arena-tour-caption" key={displayedSection}>
            <span>{chapter.preview}</span>
            <strong>{chapter.detail} {displayedSection === 'leaderboard' && <small>+162</small>}</strong>
          </figcaption>
        </figure>
        <nav className="arena-tour-links" aria-label="Explore MateX chapters">
          {SECTION_IDS.map((id) => <a key={id} href={`#tour-${id}`} aria-current={displayedSection === id ? 'location' : undefined}>
            {CHAPTERS[id].label}
          </a>)}
        </nav>
      </div>
    </aside>
    <div className="arena-tour-story">
      {SECTION_IDS.map((id) => {
        const { label, title, description, icon: Icon } = CHAPTERS[id];
        return <section key={id} id={`tour-${id}`} data-tour-chapter={id} className="arena-tour-section" aria-labelledby={`tour-${id}-title`}>
          <div className="arena-tour-copy">
            <p className="arena-tour-label"><Icon size={17} aria-hidden="true" />{label}</p>
            <h2 id={`tour-${id}-title`}>{title}</h2>
            <p className="arena-tour-description">{description}</p>
            <div className="arena-tour-actions">
              <button className="primary-button" type="button" onClick={actions[id]}>
                {actionLabels[id]} <ArrowRight size={16} aria-hidden="true" />
              </button>
              {id === 'play' && <button className="text-button" type="button" onClick={onComputer}>Play computer</button>}
            </div>
          </div>
        </section>;
      })}
    </div>
  </div>;
}
