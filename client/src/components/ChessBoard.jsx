import { useMemo } from "react";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];

const PIECES = {
  w: {
    k: "♔",
    q: "♕",
    r: "♖",
    b: "♗",
    n: "♘",
    p: "♙",
  },
  b: {
    k: "♚",
    q: "♛",
    r: "♜",
    b: "♝",
    n: "♞",
    p: "♟",
  },
};

const ChessBoard = ({
  game,
  selectedSquare,
  legalMoves,
  lastMove,
  orientation,
  onSquareClick,
}) => {
  const squares = useMemo(() => {
    const files = orientation === "white" ? FILES : [...FILES].reverse();

    const ranks =
      orientation === "white"
        ? [8, 7, 6, 5, 4, 3, 2, 1]
        : [1, 2, 3, 4, 5, 6, 7, 8];

    return ranks.flatMap((rank) =>
      files.map((file) => ({
        square: `${file}${rank}`,
        file,
        rank,
      })),
    );
  }, [orientation]);

  return (
    <div className="chess-board" aria-label="Chessboard">
      {squares.map(({ square, file, rank }) => {
        const piece = game.get(square);

        const fileIndex = FILES.indexOf(file);

        // a1 is light, a8 is dark.
        const isLight = (fileIndex + rank) % 2 === 1;

        const isSelected = selectedSquare === square;

        const isLegalTarget = legalMoves.some((move) => move.to === square);

        const isLastMove = lastMove?.from === square || lastMove?.to === square;

        const isCheckedKing =
          piece?.type === "k" && piece.color === game.turn() && game.isCheck();

        const showRank = orientation === "white" ? file === "a" : file === "h";

        const showFile = orientation === "white" ? rank === 1 : rank === 8;

        const classes = [
          "chess-square",
          isLight ? "square-light" : "square-dark",
          isSelected && "square-selected",
          isLastMove && "square-last-move",
          isCheckedKing && "square-check",
        ]
          .filter(Boolean)
          .join(" ");

        const pieceName = piece
          ? `${piece.color === "w" ? "White" : "Black"} ${piece.type}`
          : "empty";

        return (
          <button
            key={square}
            type="button"
            className={classes}
            onClick={() => onSquareClick(square)}
            aria-label={`${square}, ${pieceName}`}
          >
            {showRank && (
              <span className="square-coordinate rank-coordinate">{rank}</span>
            )}

            {piece && (
              <span
                className={`chess-piece ${
                  piece.color === "w" ? "white-piece" : "black-piece"
                }`}
                aria-hidden="true"
              >
                {PIECES[piece.color][piece.type]}
              </span>
            )}

            {isLegalTarget && (
              <span
                className={piece ? "legal-capture" : "legal-dot"}
                aria-hidden="true"
              />
            )}

            {showFile && (
              <span className="square-coordinate file-coordinate">{file}</span>
            )}
          </button>
        );
      })}
    </div>
  );
};

export default ChessBoard;
