import React, { memo } from 'react';
import type { Color, PieceSymbol } from 'chess.js';

type PieceProps = { type: PieceSymbol; color: Color };

const pieceArt = {
  k: <>
    <path className="piece-body" d="M29 20V13h-7V8h7V3h6v5h7v5h-7v7z" />
    <path className="piece-body" d="M21 49C20 39 13 35 13 27c0-6 5-10 11-10 4 0 6 2 8 5 2-3 4-5 8-5 6 0 11 4 11 10 0 8-7 12-8 22z" />
    <path className="piece-shade" d="M39 47c1-9 8-13 8-20a8 8 0 0 0-3-6c3 1 5 3 5 6 0 7-7 12-8 20z" />
    <path className="piece-detail" d="M22 26c1-3 5-3 6 0l4 7 4-7c2-3 5-3 6 0M20 43h24" />
  </>,
  q: <>
    <path className="piece-body" d="M11 26l12 9-4-19 10 12 3-18 3 18 10-12-4 19 12-9-8 23H19z" />
    <path className="piece-shade" d="m42 47 7-16-9 7-3 9z" />
    <path className="piece-detail" d="M21 43h22" />
    <circle className="piece-body" cx="10" cy="24" r="4" />
    <circle className="piece-body" cx="19" cy="14" r="4" />
    <circle className="piece-body" cx="32" cy="10" r="4.5" />
    <circle className="piece-body" cx="45" cy="14" r="4" />
    <circle className="piece-body" cx="54" cy="24" r="4" />
  </>,
  r: <>
    <path className="piece-body" d="M13 12h9v7h6v-7h8v7h6v-7h9l-1 13-6 6 3 18H17l3-18-6-6z" />
    <path className="piece-shade" d="M40 32h3l3 15h-8z" />
    <path className="piece-detail" d="M20 31h24M17 25h30" />
  </>,
  b: <>
    <path className="piece-body" d="M23 49c-6-3-9-8-9-14 0-10 8-17 16-23a4 4 0 0 1 8 2c0 2-1 3-2 4 8 6 14 12 14 20 0 5-4 9-9 11z" />
    <path className="piece-shade" d="M38 22c8 6 10 11 10 16 0 4-3 7-7 9h-6c9-5 10-12 3-25z" />
    <path className="piece-detail piece-mitre" d="m35 22-7 12" />
  </>,
  n: <>
    <path className="piece-body" d="M19 49c0-7 6-12 11-17-3 1-6 1-8 0l-6 6-8-4 3-7 9-11 2-8 7 5c14 0 24 10 24 23 0 5-1 10-3 13z" />
    <path className="piece-shade" d="M33 16c12 2 18 10 18 20 0 5-1 9-3 11h-7c5-9 5-22-8-31z" />
    <path className="piece-detail" d="M37 21c6 4 10 12 9 20" />
    <circle className="piece-ink" cx="23" cy="23" r="2.2" />
  </>,
  p: <>
    <path className="piece-body" d="M16 55v-4c0-6 6-10 11-13l1-6h-5v-5h18v5h-5l1 6c5 3 11 7 11 13v4z" />
    <path className="piece-shade" d="M36 35l2 4c5 3 9 7 9 12v3h-8v-3c0-5-4-10-5-16z" />
    <circle className="piece-body" cx="32" cy="21" r="8.5" />
    <path className="piece-detail" d="M27 20a5 5 0 0 1 4-4M23 50h15" />
  </>,
} satisfies Record<PieceSymbol, React.ReactElement>;

/** Used by the board, promotion dialog, and arena tour to show MateX's chess pieces. */
export const Piece = memo(function Piece({ type, color }: PieceProps) {
  return <svg className={`piece piece-side-${color}`} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    {pieceArt[type]}
    {type !== 'p' && <>
      <path className="piece-body" d="M17 49h30c5 0 8 3 8 7v2H9v-2c0-4 3-7 8-7z" />
      <path className="piece-detail" d="M16 54h32" />
    </>}
  </svg>;
});
