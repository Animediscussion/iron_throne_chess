import { useRef, useState } from "react";
import { Chess } from "chess.js";

import {
  Alert,
  Badge,
  Button,
  Container,
  Group,
  Modal,
  Paper,
  ScrollArea,
  Stack,
  Text,
  Title,
} from "@mantine/core";

import { Link } from "react-router-dom";

import ChessBoard from "../components/ChessBoard";
import { useAuth } from "../context/AuthContext";

const PIECES = {
  w: {
    q: "♕",
    r: "♖",
    b: "♗",
    n: "♘",
  },
  b: {
    q: "♛",
    r: "♜",
    b: "♝",
    n: "♞",
  },
};

const getGameStatus = (game) => {
  const turn = game.turn() === "w" ? "White" : "Black";

  if (game.isCheckmate()) {
    const winner = game.turn() === "w" ? "Black" : "White";

    return {
      label: `Checkmate — ${winner} wins!`,
      color: "green",
      over: true,
    };
  }

  if (game.isStalemate()) {
    return {
      label: "Stalemate — Draw!",
      color: "gray",
      over: true,
    };
  }

  if (game.isThreefoldRepetition()) {
    return {
      label: "Threefold repetition — Draw!",
      color: "gray",
      over: true,
    };
  }

  if (game.isInsufficientMaterial()) {
    return {
      label: "Insufficient material — Draw!",
      color: "gray",
      over: true,
    };
  }

  if (game.isDraw()) {
    return {
      label: "Draw!",
      color: "gray",
      over: true,
    };
  }

  if (game.isCheck()) {
    return {
      label: `${turn} is in check!`,
      color: "red",
      over: false,
    };
  }

  return {
    label: `${turn} to move`,
    color: "yellow",
    over: false,
  };
};

const GamePage = () => {
  const { user } = useAuth();

  // Maintain one chess instance across React renders.
  const gameRef = useRef(null);

  if (!gameRef.current) {
    gameRef.current = new Chess();
  }

  const game = gameRef.current;

  const [fen, setFen] = useState(game.fen());

  const [history, setHistory] = useState([]);
  const [lastMove, setLastMove] = useState(null);

  const [selectedSquare, setSelectedSquare] = useState(null);
  const [legalMoves, setLegalMoves] = useState([]);

  const [orientation, setOrientation] = useState("white");

  const [pendingPromotion, setPendingPromotion] = useState(null);

  const [status, setStatus] = useState(() => getGameStatus(game));

  const [error, setError] = useState("");

  // Refresh the interface after every chess operation.
  const refreshBoard = () => {
    const moves = game.history({ verbose: true });

    setFen(game.fen());
    setHistory(moves);

    setLastMove(moves.length > 0 ? moves[moves.length - 1] : null);

    setStatus(getGameStatus(game));
    setSelectedSquare(null);
    setLegalMoves([]);
  };

  // Execute a move using chess.js.
  const makeMove = ({ from, to, promotion }) => {
    try {
      const move = game.move({
        from,
        to,
        ...(promotion ? { promotion } : {}),
      });

      if (!move) {
        return;
      }

      setError("");
      setPendingPromotion(null);

      refreshBoard();
    } catch (err) {
      console.error("Chess move error:", err);

      setError("That move is not legal.");
    }
  };

  // Select a piece or move it to a destination.
  const handleSquareClick = (square) => {
    if (status.over || pendingPromotion) {
      return;
    }

    // Clicking the selected square deselects it.
    if (selectedSquare === square) {
      setSelectedSquare(null);
      setLegalMoves([]);
      return;
    }

    // Check whether the clicked square is a legal destination.
    if (selectedSquare) {
      const matchingMoves = game
        .moves({
          square: selectedSquare,
          verbose: true,
        })
        .filter((move) => move.to === square);

      if (matchingMoves.length > 0) {
        // Promotion requires choosing a piece.
        if (matchingMoves[0].promotion) {
          setPendingPromotion({
            from: selectedSquare,
            to: square,
            color: game.turn(),
          });

          return;
        }

        makeMove({
          from: selectedSquare,
          to: square,
        });

        return;
      }
    }

    // Select a piece belonging to the player whose turn it is.
    const clickedPiece = game.get(square);

    if (clickedPiece && clickedPiece.color === game.turn()) {
      setSelectedSquare(square);

      setLegalMoves(
        game.moves({
          square,
          verbose: true,
        }),
      );

      setError("");

      return;
    }

    setSelectedSquare(null);
    setLegalMoves([]);
  };

  // Finish a pawn promotion.
  const handlePromotion = (promotion) => {
    if (!pendingPromotion) {
      return;
    }

    makeMove({
      from: pendingPromotion.from,
      to: pendingPromotion.to,
      promotion,
    });
  };

  // Undo one half-move.
  const handleUndo = () => {
    const undoneMove = game.undo();

    if (!undoneMove) {
      return;
    }

    setError("");
    setPendingPromotion(null);

    refreshBoard();
  };

  // Restart the chess game.
  const handleReset = () => {
    game.reset();

    setPendingPromotion(null);
    setError("");

    refreshBoard();
  };

  // Change which side of the board is at the bottom.
  const flipBoard = () => {
    setOrientation((current) => (current === "white" ? "black" : "white"));
  };

  // Group white and black moves into numbered turns.
  const moveRows = [];

  for (let i = 0; i < history.length; i += 2) {
    moveRows.push({
      number: Math.floor(i / 2) + 1,
      white: history[i],
      black: history[i + 1],
    });
  }

  return (
    <main className="game-page">
      <Container size="xl" py="xl">
        <Stack gap="lg">
          <Group justify="between" align="center">
            <div>
              <Text className="brand-name">♜ IRON THRONE</Text>

              <Text size="xs" c="dimmed">
                THE ROYAL CHESS CHAMBER
              </Text>
            </div>

            <Button
              component={Link}
              to="/play"
              variant="outline"
              color="yellow"
            >
              Exit Game
            </Button>
          </Group>

          <div>
            <Title order={1}>The Battlefield</Title>

            <Text c="dimmed" mt={5}>
              Every move changes the fate of the realm.
            </Text>
          </div>

          <div className="game-layout">
            <Stack gap="md">
              <Paper className="game-panel" p="md" radius="lg">
                <Group justify="between" align="center">
                  <div>
                    <Text fw={700}>{user?.username || "Player"}</Text>

                    <Text size="xs" c="dimmed">
                      Local chess match
                    </Text>
                  </div>

                  <Badge color={status.color} size="lg">
                    {status.label}
                  </Badge>
                </Group>
              </Paper>

              <ChessBoard
                game={game}
                selectedSquare={selectedSquare}
                legalMoves={legalMoves}
                lastMove={lastMove}
                orientation={orientation}
                onSquareClick={handleSquareClick}
              />

              {error && <Alert color="red">{error}</Alert>}

              <Group justify="center">
                <Button
                  variant="outline"
                  color="yellow"
                  onClick={handleUndo}
                  disabled={history.length === 0}
                >
                  Undo Move
                </Button>

                <Button variant="outline" color="gray" onClick={flipBoard}>
                  Flip Board
                </Button>

                <Button color="red" variant="subtle" onClick={handleReset}>
                  Reset Game
                </Button>
              </Group>
            </Stack>

            <Stack gap="md">
              <Paper className="game-panel" p="lg" radius="lg">
                <Title order={3}>Battle Status</Title>

                <Text size="sm" c="dimmed" mt="xs">
                  {status.label}
                </Text>

                <Text size="xs" c="dimmed" mt="md">
                  Current turn
                </Text>

                <Title order={2} c="yellow" mt={4}>
                  {game.turn() === "w" ? "White" : "Black"}
                </Title>

                <Text size="xs" c="dimmed" mt="md">
                  Position: {history.length} half-moves played
                </Text>
              </Paper>

              <Paper className="game-panel" p="lg" radius="lg">
                <Group justify="between" mb="md">
                  <Title order={3}>Move History</Title>

                  <Badge variant="outline" color="yellow">
                    {history.length} moves
                  </Badge>
                </Group>

                <ScrollArea h={320}>
                  {moveRows.length === 0 ? (
                    <Text size="sm" c="dimmed">
                      No moves yet. Make the first move.
                    </Text>
                  ) : (
                    <Stack gap="xs">
                      {moveRows.map((row) => (
                        <Group
                          key={row.number}
                          className="move-row"
                          justify="between"
                        >
                          <Text size="sm" c="dimmed" w={32}>
                            {row.number}.
                          </Text>

                          <Text size="sm" fw={600} flex={1}>
                            {row.white?.san || "—"}
                          </Text>

                          <Text size="sm" fw={600} flex={1}>
                            {row.black?.san || ""}
                          </Text>
                        </Group>
                      ))}
                    </Stack>
                  )}
                </ScrollArea>
              </Paper>

              <Paper className="game-panel" p="lg" radius="lg">
                <Title order={4}>Rules of the Realm</Title>

                <Text size="sm" c="dimmed" mt="xs">
                  All moves are validated by the chess rules engine. Illegal
                  moves are rejected. Checkmate and draw conditions are detected
                  automatically.
                </Text>
              </Paper>
            </Stack>
          </div>
        </Stack>
      </Container>

      <Modal
        opened={Boolean(pendingPromotion)}
        onClose={() => {
          setPendingPromotion(null);
          setSelectedSquare(null);
          setLegalMoves([]);
        }}
        title="Choose Your Promotion"
        centered
        classNames={{
          content: "promotion-modal",
        }}
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            Your pawn has reached the final rank. Choose its new form.
          </Text>

          <Group grow>
            {["q", "r", "b", "n"].map((piece) => (
              <Button
                key={piece}
                color="yellow"
                variant="outline"
                size="xl"
                onClick={() => handlePromotion(piece)}
              >
                <span className="promotion-piece">
                  {pendingPromotion
                    ? PIECES[pendingPromotion.color][piece]
                    : ""}
                </span>
              </Button>
            ))}
          </Group>

          <Text size="xs" c="dimmed">
            Queen, Rook, Bishop, or Knight
          </Text>
        </Stack>
      </Modal>
    </main>
  );
};

export default GamePage;
