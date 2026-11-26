import React, { memo, useEffect, useId, useRef } from 'react';
import { ListOrdered } from 'lucide-react';
import type { Color } from 'chess.js';
import '@/modules/board/MoveNotation.css';

type MoveNotationProps = {
  moves: readonly { san: string }[];
  firstTurn?: number;
  firstColor?: Color;
  selectedPly?: number;
  onSelectPly?: (ply: number) => void;
};

/** Used by live play and review to show SAN by turn and keep the current half-move visible. */
export const MoveNotation = memo(function MoveNotation({
  moves, firstTurn = 1, firstColor = 'w', selectedPly = moves.length, onSelectPly,
}: MoveNotationProps) {
  const headingId = useId();
  const list = useRef<HTMLDivElement>(null);
  const firstPlyOffset = firstColor === 'b' ? 1 : 0;
  const rowCount = Math.ceil((moves.length + firstPlyOffset) / 2);

  useEffect(() => {
    const viewport = list.current;
    if (!viewport) return;
    if (!onSelectPly || selectedPly === 0) {
      viewport.scrollTop = onSelectPly ? 0 : viewport.scrollHeight;
      return;
    }
    const active = viewport.querySelector('[data-current]');
    if (!active) return;
    const bounds = viewport.getBoundingClientRect();
    const cell = active.getBoundingClientRect();
    const headerHeight = viewport.querySelector('thead')?.offsetHeight ?? 0;
    if (cell.top < bounds.top + headerHeight) viewport.scrollTop += cell.top - bounds.top - headerHeight;
    else if (cell.bottom > bounds.bottom) viewport.scrollTop += cell.bottom - bounds.bottom;
  }, [moves, onSelectPly, selectedPly]);

  function cell(ply: number, turn: number, color: Color) {
    const move = moves[ply - 1];
    if (!move) return <td />;
    const current = ply === selectedPly;
    return <td data-current={current || undefined}>
      {onSelectPly ? <button type="button" aria-current={current ? 'step' : undefined}
        aria-label={`${turn}. ${color === 'w' ? 'White' : 'Black'} ${move.san}`}
        onClick={() => onSelectPly(ply)}>{move.san}</button> :
        <span aria-current={current ? 'step' : undefined}>{move.san}</span>}
    </td>;
  }

  return <section className="panel moves-panel" aria-labelledby={headingId}>
    <div className="panel-title">
      <ListOrdered size={17} aria-hidden="true" />
      <h2 id={headingId}>Move notation</h2>
      <span className="move-count">{moves.length} {moves.length === 1 ? 'move' : 'moves'}</span>
    </div>
    <div className="moves-list" ref={list} tabIndex={moves.length && !onSelectPly ? 0 : undefined}>
      <table aria-labelledby={headingId}>
        <thead><tr><th scope="col"><span className="visually-hidden">Turn</span>#</th>
          <th scope="col"><i className="notation-side notation-white" aria-hidden="true" />White</th>
          <th scope="col"><i className="notation-side" aria-hidden="true" />Black</th></tr></thead>
        <tbody>{moves.length ? Array.from({ length: rowCount }, (_, index) => {
          const turn = firstTurn + index;
          const whitePly = index * 2 - firstPlyOffset + 1;
          return <tr key={turn}><th scope="row">{turn}.</th>
            {cell(whitePly, turn, 'w')}{cell(whitePly + 1, turn, 'b')}
          </tr>;
        }) : <tr><td className="moves-empty" colSpan={3}>No moves yet</td></tr>}</tbody>
      </table>
    </div>
  </section>;
});
