type Exercise = {
  title: string;
  task: string;
  fen?: string;
  openingMoves?: number;
  line: string[];
  clues: string[];
  takeaway: string;
};

/** Original positions and guided opening lines used by the training board. */
export const exercises: Record<'tactics' | 'openings', Exercise[]> = {
  tactics: [
    {
      title: 'Back-rank mate', task: 'Deliver checkmate in one with White.',
      fen: '6k1/r4ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1', line: ['Re8#'],
      clues: ['Use the open e-file to reach Black’s back rank.'],
      takeaway: 'The king’s own pawns block every escape square. The rook controls the rest of the back rank.',
    },
    {
      title: 'Smothered mate', task: 'Deliver checkmate in one with White.',
      fen: '6rk/6pp/8/4N3/8/8/6PP/6K1 w - - 0 1', line: ['Nf7#'],
      clues: ['From f7, the knight can attack the king in the corner.'],
      takeaway: 'A knight’s check cannot be blocked. The rook and pawns leave the king with no room.',
    },
    {
      title: 'Knight fork', task: 'Win the queen with Black. Start with a check.',
      fen: '7k/8/8/3n4/2K3Q1/8/8/8 b - - 0 1', line: ['Ne3+', 'Kb3', 'Nxg4'],
      clues: ['From e3 the knight attacks c4 and g4.', 'The queen is still on g4.'],
      takeaway: 'Check forces the king to respond, leaving the other target available for capture.',
    },
  ],
  openings: [
    {
      title: 'Italian Game', task: 'Play White and develop the bishop to c4.',
      line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
      clues: ['Move the e-pawn two squares to claim the center.', 'Develop the g1 knight to attack e5.', 'Bring the f1 bishop to c4 to put pressure on f7.'],
      takeaway: 'With two kingside pieces developed, White can prepare to castle and decide how to support the center.',
    },
    {
      title: 'Queen’s Gambit', task: 'Play White and challenge Black’s pawn on d5.',
      line: ['d4', 'd5', 'c4'],
      clues: ['Move the d-pawn two squares.', 'Advance the c-pawn to c4 to challenge d5.'],
      takeaway: 'If Black takes on c4, White can try to build a stronger center and recover the pawn later.',
    },
    {
      title: 'Caro–Kann Defense', task: 'Play Black and challenge White’s e4 pawn.',
      openingMoves: 1,
      line: ['e4', 'c6', 'd4', 'd5'],
      clues: ['Play c6 to prepare a supported advance to d5.', 'Now play d5 to challenge White’s center.'],
      takeaway: 'Black creates a pawn on d5 while keeping the light-squared bishop free to develop.',
    },
  ],
};
