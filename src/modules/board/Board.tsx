import React, { memo, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { Chess, Color, Piece as ChessPiece, Square } from 'chess.js';
import type { MoveInput } from '@/shared/types';
import { Dialog } from '@/shared/ui/Dialog';
import { Piece } from '@/modules/board/Piece';
import '@/modules/board/Board.css';

const names = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const directions: Partial<Record<string, readonly [number, number]>> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
const whiteFiles = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const whiteRanks = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;
const blackFiles = [...whiteFiles].reverse();
const blackRanks = [...whiteRanks].reverse();
const promotionPieces = ['q', 'r', 'b', 'n'] as const;
type BoardMove = Pick<MoveInput, 'from' | 'to'>;

type BoardProps = {
  chess: Chess;
  lastMove?: BoardMove | null;
  color: Color;
  playColor: Color;
  canMove: boolean;
  onMove: (move: MoveInput) => void;
};

/** Used by the arena, training, and review to render playable and read-only positions. */
export const Board = memo(function Board({ chess, lastMove, color, playColor, canMove, onMove }: BoardProps) {
  const instructionsId = useId();
  // A selected piece exposes its legal destinations until the next selection or move.
  const [selected, setSelected] = useState<Square | null>(null);
  // Promotion holds the move until the player chooses a piece.
  const [promotion, setPromotion] = useState<MoveInput | null>(null);
  const dragging = useRef<Square | null>(null);
  // Keep the board a single tab stop while allowing arrow-key navigation between squares.
  const [focusedSquare, setFocusedSquare] = useState<Square>(playColor === 'w' ? 'e2' : 'e7');
  const squares = useRef(new Map<Square, HTMLButtonElement>());
  const legal = canMove && selected ? chess.moves({ square: selected, verbose: true }) : [];
  const files = color === 'w' ? whiteFiles : blackFiles;
  const ranks = color === 'w' ? whiteRanks : blackRanks;
  const checked = chess.inCheck();
  const piecesBySquare = new Map(chess.board().flat().filter((piece) => piece !== null).map((piece) => [piece.square, piece]));

  function choose(from: Square | null, to: Square) {
    if (!canMove || !from) return false;
    const option = chess.moves({ square: from, verbose: true }).find((move) => move.to === to);
    if (!option) return false;
    if (option.promotion) setPromotion({ from, to });
    else onMove({ from, to });
    setSelected(null);
    return true;
  }

  function click(square: Square, piece: ChessPiece | undefined) {
    if (!canMove || promotion || choose(selected, square)) return;
    setSelected(piece?.color === playColor && square !== selected ? square : null);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, row: number, col: number) {
    if (event.key === 'Escape') {
      setSelected(null);
      return;
    }
    const direction = directions[event.key];
    if (!direction) return;

    event.preventDefault();
    const [vertical, horizontal] = direction;
    const file = files[col + horizontal];
    const rank = ranks[row + vertical];
    if (file && rank) squares.current.get(`${file}${rank}`)?.focus();
  }

  return (
    <div className="board-scene">
      <div className="board-frame">
        <div className="board-ranks" aria-hidden="true">{ranks.map((rank) => <span key={rank}>{rank}</span>)}</div>
        <div className="board" role="group" aria-label="Chessboard" aria-describedby={instructionsId}>
          <span id={instructionsId} className="visually-hidden">Use the arrow keys to navigate the board. Press Enter or Space to select a piece or square.</span>
          {ranks.flatMap((rank, row) => files.map((file, col) => {
            const square: Square = `${file}${rank}`;
            const piece = piecesBySquare.get(square);
            const last = lastMove?.from === square || lastMove?.to === square;
            const target = legal.find((move) => move.to === square);
            const inCheck = checked && piece?.type === 'k' && piece.color === chess.turn();
            const className = [
              'square', (row + col) % 2 ? 'dark' : 'light', last && 'last',
              selected === square && 'selected', target && 'target', target?.captured && 'capture', inCheck && 'in-check',
            ].filter(Boolean).join(' ');
            return (
              <button type="button" key={square} className={className}
                ref={(element) => { if (element) squares.current.set(square, element); else squares.current.delete(square); }}
                tabIndex={square === focusedSquare ? 0 : -1}
                aria-label={piece ? `${square}, ${piece.color === 'w' ? 'white' : 'black'} ${names[piece.type]}${inCheck ? ', in check' : ''}` : square}
                aria-pressed={selected === square}
                onFocus={() => setFocusedSquare(square)}
                onKeyDown={(event) => navigate(event, row, col)}
                draggable={Boolean(canMove && piece?.color === playColor && !promotion)}
                onDragStart={(event) => {
                  event.dataTransfer.setData('text/plain', square);
                  event.dataTransfer.effectAllowed = 'move';
                  setSelected(square);
                  dragging.current = square;
                }}
                onDragEnd={() => { dragging.current = null; }}
                onDragOver={(event) => { if (target) event.preventDefault(); }}
                onDrop={(event) => { event.preventDefault(); choose(dragging.current, square); dragging.current = null; }}
                onClick={() => click(square, piece)}>
                {piece && <Piece type={piece.type} color={piece.color} />}
              </button>
            );
          }))}
        </div>
        <div className="board-files" aria-hidden="true">{files.map((file) => <span key={file}>{file}</span>)}</div>
      </div>
      {promotion && (
        <Dialog className="promotion" label="Choose a promotion piece" onDismiss={() => setPromotion(null)}>
          <h2>Promote your pawn</h2>
          <div className="promotion-pieces">{promotionPieces.map((type) => <button type="button" key={type} aria-label={names[type]}
            onClick={() => { onMove({ ...promotion, promotion: type }); setPromotion(null); }}>
            <Piece type={type} color={playColor} />
          </button>)}</div>
          <button type="button" className="text-button" onClick={() => setPromotion(null)}>Cancel</button>
        </Dialog>
      )}
    </div>
  );
});
