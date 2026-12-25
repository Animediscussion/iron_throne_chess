import { useEffect, useMemo, useRef, useState } from "react";

import { Chess } from "chess.js";
import { io } from "socket.io-client";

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
  TextInput,
  Title,
} from "@mantine/core";

import { Link } from "react-router-dom";

import ChessBoard from "../components/ChessBoard";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

const PROMOTION_PIECES = {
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
const [lifecycleBusy, setLifecycleBusy] = useState(false);
const [confirmResign, setConfirmResign] = useState(false);

// Reusable Socket.IO acknowledgement helper.
const emitWithAck = (socket, event, payload = {}) => {
  return new Promise((resolve, reject) => {
    if (!socket?.connected) {
      reject(new Error("Server connection is unavailable."));
      return;
    }

    socket.timeout(8000).emit(event, payload, (timeoutError, response) => {
      if (timeoutError) {
        reject(new Error("Server response timed out."));
        return;
      }

      if (!response?.ok) {
        reject(
          new Error(
            response?.error?.message || "The server rejected this request.",
          ),
        );
        return;
      }

      resolve(response);
    });
  });
};

const getStatus = (game) => {
  if (!game) {
    return {
      label: "Waiting for a game",
      color: "gray",
    };
  }

  if (game.status === "waiting") {
    return {
      label: "Waiting for opponent",
      color: "yellow",
    };
  }

  if (game.status === "completed") {
    if (game.result === "white_wins") {
      return {
        label: "White wins!",
        color: "green",
      };
    }

    if (game.result === "black_wins") {
      return {
        label: "Black wins!",
        color: "green",
      };
    }

    return {
      label: "Draw!",
      color: "gray",
    };
  }

  if (game.inCheck) {
    return {
      label: "King in check!",
      color: "red",
    };
  }

  return {
    label: `${game.turn === "w" ? "White" : "Black"} to move`,
    color: "yellow",
  };
};

const OnlineGamePage = () => {
  const socketRef = useRef(null);
  const activeRoomRef = useRef("");

  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);

  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [roomCode, setRoomCode] = useState("");

  const [playerColor, setPlayerColor] = useState(null);

  const [gameState, setGameState] = useState(null);

  const [selectedSquare, setSelectedSquare] = useState(null);
  const [legalMoves, setLegalMoves] = useState([]);

  const [pendingPromotion, setPendingPromotion] = useState(null);
  const [pendingMove, setPendingMove] = useState(false);

  const [presence, setPresence] = useState({});

  const [error, setError] = useState("");

  // Reconstruct the visual chess position from the
  // server-provided FEN. The server remains authoritative.
  const chess = useMemo(() => {
    if (!gameState?.fen) return null;

    try {
      return new Chess(gameState.fen);
    } catch (err) {
      console.error("Invalid server FEN:", err);
      return null;
    }
  }, [gameState?.fen]);

  // ------------------------------------
  // SOCKET CONNECTION
  // ------------------------------------

  useEffect(() => {
    const token = sessionStorage.getItem("itc_token");

    if (!token) {
      setError("Please log in before playing online.");
      return;
    }

    const socket = io(API_URL, {
      autoConnect: false,
      auth: {
        token,
      },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    socketRef.current = socket;

    const handleConnect = () => {
      setConnected(true);
      setError("");

      // If this is a reconnection, rejoin the previous room.
      const existingRoom = activeRoomRef.current;

      if (!existingRoom) return;

      socket.timeout(8000).emit(
        "room:join",
        {
          roomCode: existingRoom,
        },
        (timeoutError, response) => {
          if (timeoutError || !response?.ok) {
            setError(
              response?.error?.message || "Could not reconnect to your game.",
            );
            return;
          }

          setPlayerColor(response.color);
          setGameState(response.game);
        },
      );
    };

    const handleDisconnect = () => {
      setConnected(false);
      setPendingMove(false);
    };

    const handleConnectError = (err) => {
      setConnected(false);
      setError(err.message || "Unable to connect to the game server.");
    };

    const handleGameState = (state) => {
      // Ignore events for a different room.
      if (activeRoomRef.current && state.roomCode !== activeRoomRef.current) {
        return;
      }

      setGameState(state);
      setPendingMove(false);
      setSelectedSquare(null);
      setLegalMoves([]);
      setPendingPromotion(null);
    };

    const handlePlayerConnection = ({ userId, online }) => {
      setPresence((current) => ({
        ...current,
        [userId]: online,
      }));
    };

    const handleServerError = (response) => {
      setError(
        response?.error?.message || "An unexpected server error occurred.",
      );
    };

    const handleRematchReady = async ({ roomCode: newRoomCode, color }) => {
      if (!newRoomCode || !color) return;

      // Switch the active room immediately.
      activeRoomRef.current = newRoomCode;

      setRoomCode(newRoomCode);
      setRoomCodeInput(newRoomCode);
      setPlayerColor(color);

      setSelectedSquare(null);
      setLegalMoves([]);
      setPendingPromotion(null);
      setPendingMove(false);

      setPresence({});
      setError("");

      try {
        const response = await emitWithAck(socket, "room:join", {
          roomCode: newRoomCode,
        });

        setGameState(response.game);
        setPlayerColor(response.color);
      } catch (err) {
        setError(
          "The rematch was created, but reconnecting failed: " + err.message,
        );
      }
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);

    socket.on("game:state", handleGameState);

    socket.on("player:connection", handlePlayerConnection);

    socket.on("server:error", handleServerError);
    socket.on("game:rematch-ready", handleRematchReady);

    socket.connect();

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("connect_error", handleConnectError);

      socket.off("game:state", handleGameState);
      socket.off("player:connection", handlePlayerConnection);

      socket.off("server:error", handleServerError);
      socket.off("game:rematch-ready", handleRematchReady);

      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  // ------------------------------------
  // CREATE ROOM
  // ------------------------------------

  const handleCreateRoom = async () => {
    setBusy(true);
    setError("");

    try {
      const response = await emitWithAck(socketRef.current, "room:create", {});

      activeRoomRef.current = response.roomCode;

      setRoomCode(response.roomCode);
      setRoomCodeInput(response.roomCode);

      setPlayerColor(response.color);
      setGameState(response.game);

      setPresence({});
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // ------------------------------------
  // JOIN ROOM
  // ------------------------------------

  const handleJoinRoom = async () => {
    const code = roomCodeInput.trim().toUpperCase();

    if (!code) {
      setError("Enter a room code first.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const response = await emitWithAck(socketRef.current, "room:join", {
        roomCode: code,
      });

      activeRoomRef.current = response.roomCode;

      setRoomCode(response.roomCode);
      setPlayerColor(response.color);
      setGameState(response.game);

      setPresence({});
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // ------------------------------------
  // SEND MOVE TO SERVER
  // ------------------------------------

  const submitMove = async ({ from, to, promotion }) => {
    setPendingMove(true);
    setError("");

    try {
      const response = await emitWithAck(socketRef.current, "game:move", {
        roomCode: activeRoomRef.current,
        from,
        to,
        ...(promotion ? { promotion } : {}),
      });

      // Never optimistically modify the chess position.
      // Use the state validated and returned by the server.
      setGameState(response.game);

      setSelectedSquare(null);
      setLegalMoves([]);
    } catch (err) {
      setError(err.message);
    } finally {
      setPendingMove(false);
    }
  };

  const runGameAction = async (eventName) => {
    setLifecycleBusy(true);
    setError("");

    try {
      const response = await emitWithAck(socketRef.current, eventName, {
        roomCode: activeRoomRef.current,
      });

      setGameState(response.game);

      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setLifecycleBusy(false);
    }
  };

  const handleOfferDraw = () => {
    return runGameAction("game:draw-offer");
  };

  const handleAcceptDraw = () => {
    return runGameAction("game:draw-accept");
  };

  const handleDeclineDraw = () => {
    return runGameAction("game:draw-decline");
  };

  const handleResign = async () => {
    const success = await runGameAction("game:resign");

    if (success) {
      setConfirmResign(false);
    }
  };

  // ------------------------------------
  // SELECT SQUARE / MOVE PIECES
  // ------------------------------------

  const handleSquareClick = (square) => {
    if (
      !chess ||
      !gameState ||
      gameState.status !== "active" ||
      gameState.turn !== playerColor ||
      pendingMove ||
      pendingPromotion
    ) {
      return;
    }

    if (selectedSquare === square) {
      setSelectedSquare(null);
      setLegalMoves([]);
      return;
    }

    if (selectedSquare) {
      const candidate = legalMoves.find((move) => move.to === square);

      if (candidate) {
        if (candidate.promotion) {
          setPendingPromotion({
            from: selectedSquare,
            to: square,
            color: playerColor,
          });

          return;
        }

        submitMove({
          from: selectedSquare,
          to: square,
        });

        return;
      }
    }

    const piece = chess.get(square);

    if (piece && piece.color === playerColor) {
      setSelectedSquare(square);

      setLegalMoves(
        chess.moves({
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

  // ------------------------------------
  // PAWN PROMOTION
  // ------------------------------------

  const handlePromotion = (piece) => {
    if (!pendingPromotion) return;

    const move = {
      from: pendingPromotion.from,
      to: pendingPromotion.to,
      promotion: piece,
    };

    setPendingPromotion(null);

    submitMove(move);
  };

  // ------------------------------------
  // LEAVE ROOM
  // ------------------------------------

  const handleLeaveRoom = async () => {
    if (!activeRoomRef.current) return;

    setBusy(true);

    try {
      await emitWithAck(socketRef.current, "room:leave", {});

      activeRoomRef.current = "";

      setRoomCode("");
      setRoomCodeInput("");
      setPlayerColor(null);
      setGameState(null);

      setSelectedSquare(null);
      setLegalMoves([]);
      setPendingPromotion(null);

      setPresence({});
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleOfferRematch = () => {
    return runGameAction("game:rematch-offer");
  };

  const handleAcceptRematch = () => {
    return runGameAction("game:rematch-accept");
  };

  const handleDeclineRematch = () => {
    return runGameAction("game:rematch-decline");
  };
  // ------------------------------------
  // MOVE HISTORY
  // ------------------------------------

  const moves = gameState?.moves || [];

  const moveRows = [];

  for (let i = 0; i < moves.length; i += 2) {
    moveRows.push({
      number: Math.floor(i / 2) + 1,
      white: moves[i],
      black: moves[i + 1],
    });
  }

  const status = getStatus(gameState);

  const getPlayerPresence = (player) => {
    if (!player) return "Waiting";

    const value = presence[player.id];

    if (value === true) return "Online";
    if (value === false) return "Offline";

    return "Connecting";
  };

  const lastMove = gameState?.lastMove || null;
  const currentPlayer =
    playerColor === "w" ? gameState?.players?.white : gameState?.players?.black;

  const ownDrawOffer = gameState?.drawOffer?.playerId === currentPlayer?.id;

  const canOfferDraw =
    gameState?.status === "active" &&
    gameState?.turn !== playerColor &&
    !gameState?.drawOffer &&
    !pendingMove &&
    !lifecycleBusy;

  const ownRematchOffer =
    gameState?.rematchOffer?.playerId === currentPlayer?.id;

  return (
    <main className="game-page">
      <Container size="xl" py="xl">
        <Stack gap="lg">
          {/* HEADER */}

          <Group justify="between" align="center">
            <div>
              <Text className="brand-name">♜ IRON THRONE</Text>

              <Text size="xs" c="dimmed">
                THE ROYAL MULTIPLAYER CHAMBER
              </Text>
            </div>

            <Group gap="xs">
              <Badge color={connected ? "green" : "red"} variant="light">
                {connected ? "Server connected" : "Disconnected"}
              </Badge>

              <Button
                component={Link}
                to="/play"
                variant="outline"
                color="yellow"
              >
                War Room
              </Button>
            </Group>
          </Group>

          <div>
            <Title order={1}>The Battlefield</Title>

            <Text c="dimmed" mt={5}>
              Two kingdoms. One board. One throne.
            </Text>
          </div>

          {/* ROOM LOBBY */}

          {!gameState && (
            <Paper className="game-panel" radius="lg" p="lg">
              <Stack gap="md">
                <Title order={3}>Enter the Battle</Title>

                <Text c="dimmed" size="sm">
                  Create a room to invite another player, or enter an existing
                  room code.
                </Text>

                <Button
                  color="yellow"
                  onClick={handleCreateRoom}
                  loading={busy}
                  disabled={!connected}
                >
                  Create New Room
                </Button>

                <TextInput
                  label="Room Code"
                  placeholder="Enter your opponent's room code"
                  value={roomCodeInput}
                  onChange={(event) =>
                    setRoomCodeInput(event.currentTarget.value.toUpperCase())
                  }
                  maxLength={10}
                />

                <Button
                  variant="outline"
                  color="yellow"
                  onClick={handleJoinRoom}
                  loading={busy}
                  disabled={!connected || !roomCodeInput.trim()}
                >
                  Join Room
                </Button>
              </Stack>
            </Paper>
          )}

          {/* GAME ROOM */}

          {gameState && (
            <>
              <Paper className="game-panel" radius="lg" p="md">
                <Group justify="between" align="center">
                  <div>
                    <Text size="xs" c="dimmed">
                      ROOM CODE
                    </Text>

                    <Title order={2} c="yellow">
                      {roomCode}
                    </Title>

                    <Text size="xs" c="dimmed">
                      Your side: {playerColor === "w" ? "White" : "Black"}
                    </Text>
                  </div>

                  <Stack align="end" gap="xs">
                    <Badge color={status.color} size="lg">
                      {status.label}
                    </Badge>

                    <Button
                      size="xs"
                      color="red"
                      variant="subtle"
                      onClick={handleLeaveRoom}
                      loading={busy}
                    >
                      Leave Room
                    </Button>
                  </Stack>
                </Group>
              </Paper>

              <div className="game-layout">
                {/* CHESSBOARD */}

                <Stack gap="md">
                  <Paper className="game-panel" radius="lg" p="md">
                    <Group justify="between">
                      <div>
                        <Text fw={700}>White Kingdom</Text>

                        <Text size="xs" c="dimmed">
                          {gameState.players.white?.username ||
                            "Waiting for player"}
                        </Text>
                      </div>

                      <Badge
                        color={
                          getPlayerPresence(gameState.players.white) ===
                          "Online"
                            ? "green"
                            : "gray"
                        }
                      >
                        {getPlayerPresence(gameState.players.white)}
                      </Badge>
                    </Group>
                  </Paper>

                  {chess && (
                    <div
                      style={{
                        opacity: pendingMove ? 0.7 : 1,
                      }}
                    >
                      <ChessBoard
                        game={chess}
                        selectedSquare={selectedSquare}
                        legalMoves={legalMoves}
                        lastMove={lastMove}
                        orientation={playerColor === "b" ? "black" : "white"}
                        onSquareClick={handleSquareClick}
                      />
                    </div>
                  )}

                  {pendingMove && (
                    <Text size="sm" c="yellow" ta="center">
                      Sending move to the server...
                    </Text>
                  )}

                  <Paper className="game-panel" radius="lg" p="md">
                    <Group justify="between">
                      <div>
                        <Text fw={700}>Black Kingdom</Text>

                        <Text size="xs" c="dimmed">
                          {gameState.players.black?.username ||
                            "Waiting for player"}
                        </Text>
                      </div>

                      <Badge
                        color={
                          getPlayerPresence(gameState.players.black) ===
                          "Online"
                            ? "green"
                            : "gray"
                        }
                      >
                        {getPlayerPresence(gameState.players.black)}
                      </Badge>
                    </Group>
                  </Paper>
                </Stack>

                {/* GAME INFORMATION */}

                <Stack gap="md">
                  <Paper className="game-panel" radius="lg" p="lg">
                    <Title order={3}>Battle Status</Title>
                    {gameState.status === "completed" && (
                      <Alert color="green" mt="md">
                        <Text fw={700}>
                          {gameState.result === "white_wins"
                            ? "White Kingdom Victorious!"
                            : gameState.result === "black_wins"
                              ? "Black Kingdom Victorious!"
                              : "The Battle Ends in a Draw!"}
                        </Text>

                        <Text size="xs" mt="xs">
                          Reason: {gameState.endReason?.replaceAll("_", " ")}
                        </Text>
                      </Alert>
                    )}

                    <Text size="sm" c="dimmed" mt="sm">
                      {status.label}
                    </Text>

                    <Text size="xs" c="dimmed" mt="lg">
                      Current turn
                    </Text>

                    <Title order={2} c="yellow">
                      {gameState.turn === "w" ? "White" : "Black"}
                    </Title>

                    <Text size="xs" c="dimmed" mt="lg">
                      Your side
                    </Text>

                    <Text fw={700}>
                      {playerColor === "w" ? "White" : "Black"}
                    </Text>

                    <Text size="xs" c="dimmed" mt="lg">
                      Total half-moves
                    </Text>

                    <Text fw={700}>{moves.length}</Text>
                  </Paper>

                  <Paper className="game-panel" radius="lg" p="lg">
                    <Group justify="between" mb="md">
                      <Title order={3}>Move History</Title>

                      <Badge color="yellow">{moves.length}</Badge>
                    </Group>

                    <ScrollArea h={300}>
                      {moveRows.length === 0 ? (
                        <Text size="sm" c="dimmed">
                          No moves yet.
                        </Text>
                      ) : (
                        <Stack gap="xs">
                          {moveRows.map((row) => (
                            <Group
                              key={row.number}
                              className="move-row"
                              justify="between"
                            >
                              <Text size="sm" c="dimmed" w={30}>
                                {row.number}.
                              </Text>

                              <Text size="sm" fw={600} flex={1}>
                                {row.white?.san}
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

                  <Paper className="game-panel" radius="lg" p="lg">
                    <Title order={4}>The King's Rules</Title>

                    <Text size="sm" c="dimmed" mt="xs">
                      Moves are validated by the server. Both kingdoms receive
                      the same accepted board position.
                    </Text>
                  </Paper>

                  {gameState.status === "active" && (
                    <Stack gap="sm" mt="lg">
                      <Text fw={700} size="sm">
                        Game Actions
                      </Text>

                      {!gameState.drawOffer && (
                        <>
                          <Button
                            color="yellow"
                            variant="outline"
                            disabled={!canOfferDraw}
                            loading={lifecycleBusy}
                            onClick={handleOfferDraw}
                          >
                            Offer Draw
                          </Button>

                          {!canOfferDraw && (
                            <Text size="xs" c="dimmed">
                              You can offer a draw after making your move.
                            </Text>
                          )}
                        </>
                      )}

                      {gameState.drawOffer && ownDrawOffer && (
                        <Alert color="yellow" variant="light">
                          Your draw offer is waiting for your opponent.
                        </Alert>
                      )}

                      {gameState.drawOffer && !ownDrawOffer && (
                        <Paper p="sm" radius="md" withBorder>
                          <Text fw={600} size="sm">
                            Your opponent offered a draw.
                          </Text>

                          <Group grow mt="sm">
                            <Button
                              color="green"
                              loading={lifecycleBusy}
                              onClick={handleAcceptDraw}
                            >
                              Accept
                            </Button>

                            <Button
                              color="red"
                              variant="outline"
                              loading={lifecycleBusy}
                              onClick={handleDeclineDraw}
                            >
                              Decline
                            </Button>
                          </Group>
                        </Paper>
                      )}

                      <Button
                        color="red"
                        variant="light"
                        disabled={lifecycleBusy}
                        onClick={() => setConfirmResign(true)}
                      >
                        Resign Game
                      </Button>
                    </Stack>
                  )}
                </Stack>
              </div>
            </>
          )}

          {gameState.status === "completed" && (
            <Paper className="game-panel" radius="lg" p="lg">
              <Title order={3}>Another Battle?</Title>

              <Text size="sm" c="dimmed" mt="xs">
                Challenge your opponent again. The kingdoms will switch sides.
              </Text>

              {gameState.rematchGameId ? (
                <Alert color="green" mt="md">
                  A rematch has been created. Both players are being transferred
                  to the new battlefield.
                </Alert>
              ) : !gameState.rematchOffer ? (
                <Button
                  fullWidth
                  color="yellow"
                  variant="outline"
                  mt="md"
                  loading={lifecycleBusy}
                  onClick={handleOfferRematch}
                >
                  Request Rematch
                </Button>
              ) : ownRematchOffer ? (
                <Alert color="yellow" mt="md">
                  Your rematch request is waiting for your opponent.
                </Alert>
              ) : (
                <Stack mt="md" gap="sm">
                  <Alert color="blue">
                    Your opponent wants another battle!
                  </Alert>

                  <Button
                    color="green"
                    loading={lifecycleBusy}
                    onClick={handleAcceptRematch}
                  >
                    Accept Rematch
                  </Button>

                  <Button
                    color="red"
                    variant="outline"
                    loading={lifecycleBusy}
                    onClick={handleDeclineRematch}
                  >
                    Decline Rematch
                  </Button>
                </Stack>
              )}
            </Paper>
          )}

          {error && (
            <Alert
              color="red"
              title="Battle notification"
              withCloseButton
              onClose={() => setError("")}
            >
              {error}
            </Alert>
          )}
        </Stack>
      </Container>

      {/* PROMOTION MODAL */}

      <Modal
        opened={Boolean(pendingPromotion)}
        onClose={() => setPendingPromotion(null)}
        title="Choose Your Promotion"
        centered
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
                disabled={pendingMove}
                onClick={() => handlePromotion(piece)}
              >
                <span className="promotion-piece">
                  {pendingPromotion
                    ? PROMOTION_PIECES[pendingPromotion.color][piece]
                    : ""}
                </span>
              </Button>
            ))}
          </Group>

          <Text size="xs" c="dimmed">
            Queen · Rook · Bishop · Knight
          </Text>
        </Stack>
      </Modal>
      <Modal
        opened={confirmResign}
        onClose={() => setConfirmResign(false)}
        title="Abandon the Battlefield?"
        centered
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            Resigning will immediately end this match and award victory to your
            opponent.
          </Text>

          <Group justify="flex-end">
            <Button
              variant="default"
              onClick={() => setConfirmResign(false)}
              disabled={lifecycleBusy}
            >
              Cancel
            </Button>

            <Button color="red" loading={lifecycleBusy} onClick={handleResign}>
              Confirm Resignation
            </Button>
          </Group>
        </Stack>
      </Modal>
    </main>
  );
};

export default OnlineGamePage;
