import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { Chess } from "chess.js";

import User from "../models/User.js";
import Game from "../models/Game.js";
import { randomBytes } from "node:crypto";
import { resolveTimeControl } from "../utils/timeControls.js";
import {
  getClockSnapshot,
  settleRunningClock,
  startClockForColor,
  switchClockAfterMove,
} from "../utils/gameClock.js";

import { createClockScheduler } from "./clockScheduler.js";

const PROMOTIONS = ["q", "r", "b", "n"];
const ROOM_CODE_PATTERN = /^[A-F0-9]{10}$/;
const SQUARE_PATTERN = /^[a-h][1-8]$/;

// In-memory serialization of moves per room.
// This prevents simultaneous moves from racing on one server instance.
const roomLocks = new Map();

// Tracks multiple sockets belonging to the same player.
const roomPresence = new Map();

class SocketActionError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const respond = (socket, ack, response) => {
  if (typeof ack === "function") {
    ack(response);
  } else {
    socket.emit("server:error", response);
  }
};

const handleError = (socket, ack, error) => {
  if (error instanceof SocketActionError) {
    return respond(socket, ack, {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  console.error("Socket action error:", error);

  return respond(socket, ack, {
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "Unable to complete this action.",
    },
  });
};

const normalizeRoomCode = (value) => {
  if (typeof value !== "string") return null;

  const code = value.trim().toUpperCase();

  return ROOM_CODE_PATTERN.test(code) ? code : null;
};

const getId = (value) => {
  if (!value) return null;

  return value._id ? value._id.toString() : value.toString();
};

const getPlayerColor = (document, userId) => {
  if (getId(document.whitePlayer) === userId) {
    return "w";
  }

  if (getId(document.blackPlayer) === userId) {
    return "b";
  }

  return null;
};

const validateRoomPlayer = (socket, roomCode, document) => {
  if (
    !roomCode ||
    socket.data.gameRoom !== roomCode ||
    !socket.rooms.has(roomCode)
  ) {
    throw new SocketActionError(
      "NOT_IN_ROOM",
      "You must be inside this game room.",
    );
  }

  const playerColor = getPlayerColor(document, socket.data.user.id);

  if (!playerColor) {
    throw new SocketActionError(
      "NOT_A_PLAYER",
      "You are not a player in this game.",
    );
  }

  return playerColor;
};

const generateRoomCode = () => {
  return randomBytes(5).toString("hex").toUpperCase();
};

// Reconstruct a complete game from its saved move history.
const replayGame = (gameDocument) => {
  const chess = new Chess();

  for (const savedMove of gameDocument.moves) {
    const move = chess.move({
      from: savedMove.from,
      to: savedMove.to,
      ...(savedMove.promotion ? { promotion: savedMove.promotion } : {}),
    });

    if (!move) {
      throw new Error(`Invalid saved move: ${savedMove.from}-${savedMove.to}`);
    }
  }

  // Detect an inconsistent database record.
  if (gameDocument.fen && chess.fen() !== gameDocument.fen) {
    throw new Error(
      `Saved FEN does not match move history for room ${gameDocument.roomCode}`,
    );
  }

  return chess;
};

const playerSummary = (player) => {
  if (!player) return null;

  return {
    id: player._id.toString(),
    username: player.username,
  };
};

// A safe state object to send to connected clients.
const makeGameState = (document, chess) => {
  const moves = document.moves.map((move) => ({
    from: move.from,
    to: move.to,
    promotion: move.promotion || null,
    san: move.san,
    color: move.color,
    captured: move.captured || null,
    clock: getClockSnapshot(document),
  }));

  return {
    roomCode: document.roomCode,
    status: document.status,

    fen: document.fen,
    pgn: document.pgn,

    turn: chess.turn(),
    inCheck: chess.isCheck(),
    isCheckmate: chess.isCheckmate(),
    isStalemate: chess.isStalemate(),
    isDraw: chess.isDraw(),

    result: document.result,
    endReason: document.endReason,

    players: {
      white: playerSummary(document.whitePlayer),
      black: playerSummary(document.blackPlayer),
    },

    moves,
    lastMove: moves.length ? moves[moves.length - 1] : null,

    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    drawOffer: document.drawOfferBy
      ? {
          playerId: getId(document.drawOfferBy),
          username: document.drawOfferBy.username || null,
          offeredAt: document.drawOfferAt,
        }
      : null,
    completedAt: document.completedAt || null,
    rematchOffer: document.rematchOfferBy
      ? {
          playerId: getId(document.rematchOfferBy),
          username: document.rematchOfferBy.username || null,
          offeredAt: document.rematchOfferAt,
        }
      : null,

    rematchGameId: getId(document.rematchGame) || null,

    previousGameId: getId(document.previousGame) || null,
  };
};

const populateGame = async (roomCode) => {
  return Game.findOne({ roomCode })
    .populate("whitePlayer", "username")
    .populate("blackPlayer", "username")
    .populate("drawOfferBy", "username")
    .populate("rematchOfferBy", "username");
};
// Determine the final result after a move.
const updateGameOutcome = (document, chess) => {
  if (chess.isCheckmate()) {
    document.status = "completed";

    document.result = chess.turn() === "w" ? "black_wins" : "white_wins";

    document.endReason = "checkmate";
    return;
  }

  if (chess.isStalemate()) {
    document.status = "completed";
    document.result = "draw";
    document.endReason = "stalemate";
    return;
  }

  if (chess.isThreefoldRepetition()) {
    document.status = "completed";
    document.result = "draw";
    document.endReason = "threefold_repetition";
    return;
  }

  if (chess.isInsufficientMaterial()) {
    document.status = "completed";
    document.result = "draw";
    document.endReason = "insufficient_material";
    return;
  }

  if (chess.isDraw()) {
    document.status = "completed";
    document.result = "draw";
    document.endReason = "draw";
  }
};

// Serialize operations for one room within this Node process.
const withRoomLock = async (roomCode, operation) => {
  const previous = roomLocks.get(roomCode) || Promise.resolve();

  const current = previous.catch(() => {}).then(operation);

  roomLocks.set(roomCode, current);

  try {
    return await current;
  } finally {
    if (roomLocks.get(roomCode) === current) {
      roomLocks.delete(roomCode);
    }
  }
};

// Track whether a player has at least one connected socket.
const addPresence = (roomCode, userId, socketId) => {
  if (!roomPresence.has(roomCode)) {
    roomPresence.set(roomCode, new Map());
  }

  const users = roomPresence.get(roomCode);

  if (!users.has(userId)) {
    users.set(userId, new Set());
  }

  const sockets = users.get(userId);
  const wasOffline = sockets.size === 0;

  sockets.add(socketId);

  return wasOffline;
};

const removePresence = (roomCode, userId, socketId) => {
  const users = roomPresence.get(roomCode);

  if (!users) return false;

  const sockets = users.get(userId);

  if (!sockets) return false;

  sockets.delete(socketId);

  if (sockets.size > 0) return false;

  users.delete(userId);

  if (users.size === 0) {
    roomPresence.delete(roomCode);
  }

  return true;
};

const attachPresence = (io, socket, roomCode) => {
  const userId = socket.data.user.id;

  const becameOnline = addPresence(roomCode, userId, socket.id);

  if (becameOnline) {
    io.to(roomCode).emit("player:connection", {
      userId,
      online: true,
    });
  }
};

const leaveSocketRoom = (io, socket) => {
  const roomCode = socket.data.gameRoom;

  if (!roomCode) return;

  const userId = socket.data.user.id;

  socket.leave(roomCode);

  const becameOffline = removePresence(roomCode, userId, socket.id);

  socket.data.gameRoom = null;
  socket.data.playerColor = null;

  if (becameOffline) {
    io.to(roomCode).emit("player:connection", {
      userId,
      online: false,
    });
  }
};

const requireValidSession = (socket) => {
  const expiresAt = socket.data.tokenExpiresAt;

  if (expiresAt && Date.now() >= expiresAt) {
    throw new SocketActionError(
      "TOKEN_EXPIRED",
      "Your login session has expired. Please log in again.",
    );
  }

  if (!socket.data.user?.id) {
    throw new SocketActionError("UNAUTHORIZED", "Authentication required.");
  }
};

const generateUniqueRoomCode = async () => {
  for (let attempt = 0; attempt < 8; attempt++) {
    const roomCode = randomBytes(3).toString("hex").toUpperCase();

    const existingGame = await Game.exists({
      roomCode,
    });

    if (!existingGame) {
      return roomCode;
    }
  }

  throw new SocketActionError(
    "ROOM_CODE_GENERATION_FAILED",
    "Could not generate a unique room code.",
  );
};

const initializeSocket = async (io) => {
  // Authenticate each Socket.IO connection using its JWT.
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;

      if (typeof token !== "string" || !token) {
        throw new Error("Authentication token missing.");
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET, {
        algorithms: ["HS256"],
      });

      if (typeof decoded !== "object" || !decoded.sub || !decoded.exp) {
        throw new Error("Invalid authentication token.");
      }

      const user = await User.findById(decoded.sub).select("_id username");

      if (!user) {
        throw new Error("Account not found.");
      }

      socket.data.user = {
        id: user._id.toString(),
        username: user.username,
      };

      socket.data.tokenExpiresAt = decoded.exp * 1000;

      next();
    } catch {
      const error = new Error("Socket authentication failed.");

      error.data = {
        code: "UNAUTHORIZED",
      };

      next(error);
    }
  });

  const completeGame = (document, result, endReason) => {
    document.status = "completed";
    document.result = result;
    document.endReason = endReason;
    document.completedAt = new Date();

    document.drawOfferBy = null;
    document.drawOfferAt = null;

    // Stop the clock permanently.
    document.clockRunningColor = null;
    document.clockStartedAt = null;
  };

  const updateGameOutcome = (document, chess) => {
    if (chess.isCheckmate()) {
      const winner = chess.turn() === "w" ? "black_wins" : "white_wins";

      completeGame(document, winner, "checkmate");

      return;
    }

    if (chess.isStalemate()) {
      completeGame(document, "draw", "stalemate");

      return;
    }

    if (chess.isThreefoldRepetition()) {
      completeGame(document, "draw", "threefold_repetition");

      return;
    }

    if (chess.isInsufficientMaterial()) {
      completeGame(document, "draw", "insufficient_material");

      return;
    }

    if (chess.isDraw()) {
      completeGame(document, "draw", "draw");
    }
  };

  io.on("connection", (socket) => {
    console.log(`Authenticated player connected: ${socket.data.user.username}`);

    // ----------------------------------
    // CREATE ROOM
    // ----------------------------------

    socket.on("room:create", async (_payload, ack) => {
      try {
        requireValidSession(socket);

        if (socket.data.gameRoom) {
          throw new SocketActionError(
            "ALREADY_IN_ROOM",
            "Leave your current room before creating another.",
          );
        }

        let document = null;

        // Retry only in the extremely unlikely event of a code collision.
        for (let attempt = 0; attempt < 5; attempt++) {
          const roomCode = generateRoomCode();

          try {
            document = await Game.create({
              roomCode,
              createdBy: socket.data.user.id,
              whitePlayer: socket.data.user.id,
              blackPlayer: null,
              status: "waiting",
              moves: [],
              timeControl: {
                id: selectedTimeControl.id,
                initialTimeMs: selectedTimeControl.initialTimeMs,
                incrementMs: selectedTimeControl.incrementMs,
              },

              whiteTimeMs: selectedTimeControl.initialTimeMs,
              blackTimeMs: selectedTimeControl.initialTimeMs,

              clockRunningColor: null,
              clockStartedAt: null,
            });

            break;
          } catch (error) {
            if (error.code !== 11000 || attempt === 4) {
              throw error;
            }
          }
        }

        if (!document) {
          throw new Error("Could not create a unique room.");
        }

        const roomCode = document.roomCode;

        await socket.join(roomCode);

        socket.data.gameRoom = roomCode;
        socket.data.playerColor = "w";

        attachPresence(io, socket, roomCode);

        const populated = await populateGame(roomCode);
        const chess = replayGame(populated);
        const state = makeGameState(populated, chess);

        io.to(roomCode).emit("game:state", state);

        respond(socket, ack, {
          ok: true,
          roomCode,
          color: "w",
          game: state,
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });

    // ----------------------------------
    // JOIN OR REJOIN ROOM
    // ----------------------------------

    socket.on("room:join", async (payload, ack) => {
      try {
        requireValidSession(socket);

        const roomCode = normalizeRoomCode(payload?.roomCode);

        if (!roomCode) {
          throw new SocketActionError(
            "INVALID_ROOM_CODE",
            "Please provide a valid room code.",
          );
        }

        if (socket.data.gameRoom && socket.data.gameRoom !== roomCode) {
          throw new SocketActionError(
            "ALREADY_IN_ROOM",
            "Leave your current room before joining another.",
          );
        }

        let document = await Game.findOne({ roomCode });

        if (!document) {
          throw new SocketActionError(
            "ROOM_NOT_FOUND",
            "This room does not exist.",
          );
        }

        const userId = socket.data.user.id;

        let color = null;

        if (getId(document.whitePlayer) === userId) {
          color = "w";
        } else if (getId(document.blackPlayer) === userId) {
          color = "b";
        } else if (document.status === "waiting" && !document.blackPlayer) {
          // Atomic seat assignment: only one player can claim Black.
          const claimed = await Game.findOneAndUpdate(
            {
              _id: document._id,
              status: "waiting",
              blackPlayer: null,
              whitePlayer: { $ne: userId },
            },
            {
              $set: {
                blackPlayer: userId,
                status: "active",
              },
            },
            {
              new: true,
              runValidators: true,
            },
          );

          if (claimed) {
            document = claimed;
            color = "b";
          } else {
            // Another player may have claimed the seat first.
            document = await Game.findOne({ roomCode });

            if (document && getId(document.blackPlayer) === userId) {
              color = "b";
            }
          }
        }

        if (!color) {
          throw new SocketActionError(
            "ROOM_UNAVAILABLE",
            "This room is full or unavailable.",
          );
        }

        await socket.join(roomCode);

        socket.data.gameRoom = roomCode;
        socket.data.playerColor = color;

        attachPresence(io, socket, roomCode);

        const populated = await populateGame(roomCode);
        const chess = replayGame(populated);
        const state = makeGameState(populated, chess);

        io.to(roomCode).emit("game:state", state);

        respond(socket, ack, {
          ok: true,
          roomCode,
          color,
          game: state,
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });

    // ----------------------------------
    // MAKE A MOVE
    // ----------------------------------

    socket.on("game:move", async (payload, ack) => {
      try {
        requireValidSession(socket);

        const roomCode = normalizeRoomCode(payload?.roomCode);

        if (
          !roomCode ||
          socket.data.gameRoom !== roomCode ||
          !socket.rooms.has(roomCode)
        ) {
          throw new SocketActionError(
            "NOT_IN_ROOM",
            "Join the game room before making a move.",
          );
        }

        const state = await withRoomLock(roomCode, async () => {
          const document = await Game.findOne({
            roomCode,
          });

          if (!document) {
            throw new SocketActionError(
              "ROOM_NOT_FOUND",
              "Game room not found.",
            );
          }

          if (document.status !== "active") {
            throw new SocketActionError(
              "GAME_NOT_ACTIVE",
              "This game is not currently active.",
            );
          }

          const userId = socket.data.user.id;

          let playerColor = null;

          if (getId(document.whitePlayer) === userId) {
            playerColor = "w";
          } else if (getId(document.blackPlayer) === userId) {
            playerColor = "b";
          }

          if (!playerColor) {
            throw new SocketActionError(
              "NOT_A_PLAYER",
              "You are not a player in this game.",
            );
          }

          const chess = replayGame(document);

          // Enforce whose turn it is.
          if (chess.turn() !== playerColor) {
            throw new SocketActionError(
              "NOT_YOUR_TURN",
              "It is not your turn.",
            );
          }

          const from = payload?.from;
          const to = payload?.to;
          const promotion = payload?.promotion;

          if (
            typeof from !== "string" ||
            typeof to !== "string" ||
            !SQUARE_PATTERN.test(from) ||
            !SQUARE_PATTERN.test(to)
          ) {
            throw new SocketActionError(
              "INVALID_MOVE",
              "Invalid chess square.",
            );
          }

          // Validate the destination using the chess engine.
          const candidate = chess
            .moves({
              square: from,
              verbose: true,
            })
            .find((move) => move.to === to);

          if (!candidate) {
            throw new SocketActionError(
              "ILLEGAL_MOVE",
              "That move is not legal.",
            );
          }

          // A promotion choice must be explicit.
          if (candidate.promotion && !PROMOTIONS.includes(promotion)) {
            throw new SocketActionError(
              "PROMOTION_REQUIRED",
              "Choose a piece for pawn promotion.",
            );
          }

          if (
            !candidate.promotion &&
            promotion !== undefined &&
            promotion !== null
          ) {
            throw new SocketActionError(
              "INVALID_PROMOTION",
              "Promotion is not valid for this move.",
            );
          }

          const move = chess.move({
            from,
            to,
            ...(promotion ? { promotion } : {}),
          });

          // Persist the validated move.
          document.moves.push({
            from: move.from,
            to: move.to,
            promotion: move.promotion,
            san: move.san,
            color: move.color,
            captured: move.captured || null,
          });

          document.fen = chess.fen();
          document.pgn = chess.pgn();

          updateGameOutcome(document, chess);

          await document.save();

          const populated = await populateGame(roomCode);
          const gameState = makeGameState(populated, chess);

          // Broadcast the authoritative state to both players.
          io.to(roomCode).emit("game:state", gameState);

          return gameState;
        });

        respond(socket, ack, {
          ok: true,
          game: state,
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });

    // ----------------------------------
    // LEAVE ROOM
    // ----------------------------------

    socket.on("room:leave", (_payload, ack) => {
      try {
        requireValidSession(socket);

        leaveSocketRoom(io, socket);

        respond(socket, ack, {
          ok: true,
          message: "You left the room.",
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });

    // ----------------------------------
    // DISCONNECT
    // ----------------------------------

    socket.on("disconnect", (reason) => {
      leaveSocketRoom(io, socket);

      console.log(`Player disconnected: ${socket.data.user.username}`, reason);
    });
    socket.on("game:draw-offer", async (payload, ack) => {
      try {
        requireValidSession(socket);

        const roomCode = normalizeRoomCode(payload?.roomCode);

        const state = await withRoomLock(roomCode, async () => {
          const document = await Game.findOne({
            roomCode,
          });

          if (!document) {
            throw new SocketActionError(
              "ROOM_NOT_FOUND",
              "Game room not found.",
            );
          }

          const playerColor = validateRoomPlayer(socket, roomCode, document);

          if (document.status !== "active") {
            throw new SocketActionError(
              "GAME_NOT_ACTIVE",
              "This game is not active.",
            );
          }

          const chess = replayGame(document);

          // A draw offer must follow the player's move.
          if (chess.turn() === playerColor) {
            throw new SocketActionError(
              "INVALID_DRAW_TIMING",
              "Offer a draw after making your move.",
            );
          }

          if (document.drawOfferBy) {
            throw new SocketActionError(
              "DRAW_ALREADY_OFFERED",
              "A draw offer is already pending.",
            );
          }

          document.drawOfferBy = socket.data.user.id;
          document.drawOfferAt = new Date();

          await document.save();

          const populated = await populateGame(roomCode);

          return makeGameState(populated, replayGame(populated));
        });

        io.to(roomCode).emit("game:state", state);

        respond(socket, ack, {
          ok: true,
          game: state,
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });
    socket.on("game:draw-accept", async (payload, ack) => {
      try {
        requireValidSession(socket);

        const roomCode = normalizeRoomCode(payload?.roomCode);

        const state = await withRoomLock(roomCode, async () => {
          const document = await Game.findOne({
            roomCode,
          });

          if (!document) {
            throw new SocketActionError(
              "ROOM_NOT_FOUND",
              "Game room not found.",
            );
          }

          validateRoomPlayer(socket, roomCode, document);

          if (document.status !== "active") {
            throw new SocketActionError(
              "GAME_NOT_ACTIVE",
              "This game is not active.",
            );
          }

          if (!document.drawOfferBy) {
            throw new SocketActionError(
              "NO_DRAW_OFFER",
              "There is no pending draw offer.",
            );
          }

          if (getId(document.drawOfferBy) === socket.data.user.id) {
            throw new SocketActionError(
              "CANNOT_ACCEPT_OWN_OFFER",
              "You cannot accept your own draw offer.",
            );
          }

          completeGame(document, "draw", "agreed_draw");

          await document.save();

          const populated = await populateGame(roomCode);

          return makeGameState(populated, replayGame(populated));
        });

        io.to(roomCode).emit("game:state", state);

        respond(socket, ack, {
          ok: true,
          game: state,
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });
    socket.on("game:draw-decline", async (payload, ack) => {
      try {
        requireValidSession(socket);

        const roomCode = normalizeRoomCode(payload?.roomCode);

        const state = await withRoomLock(roomCode, async () => {
          const document = await Game.findOne({
            roomCode,
          });

          if (!document) {
            throw new SocketActionError(
              "ROOM_NOT_FOUND",
              "Game room not found.",
            );
          }

          validateRoomPlayer(socket, roomCode, document);

          if (document.status !== "active") {
            throw new SocketActionError(
              "GAME_NOT_ACTIVE",
              "This game is not active.",
            );
          }

          if (!document.drawOfferBy) {
            throw new SocketActionError(
              "NO_DRAW_OFFER",
              "There is no pending draw offer.",
            );
          }

          if (getId(document.drawOfferBy) === socket.data.user.id) {
            throw new SocketActionError(
              "CANNOT_DECLINE_OWN_OFFER",
              "You cannot decline your own draw offer.",
            );
          }

          document.drawOfferBy = null;
          document.drawOfferAt = null;

          await document.save();

          const populated = await populateGame(roomCode);

          return makeGameState(populated, replayGame(populated));
        });

        io.to(roomCode).emit("game:state", state);

        respond(socket, ack, {
          ok: true,
          game: state,
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });
    socket.on("game:resign", async (payload, ack) => {
      try {
        requireValidSession(socket);

        const roomCode = normalizeRoomCode(payload?.roomCode);

        const state = await withRoomLock(roomCode, async () => {
          const document = await Game.findOne({
            roomCode,
          });

          if (!document) {
            throw new SocketActionError(
              "ROOM_NOT_FOUND",
              "Game room not found.",
            );
          }

          const playerColor = validateRoomPlayer(socket, roomCode, document);

          if (document.status !== "active") {
            throw new SocketActionError(
              "GAME_NOT_ACTIVE",
              "This game is not active.",
            );
          }

          const result = playerColor === "w" ? "black_wins" : "white_wins";

          completeGame(document, result, "resignation");

          await document.save();

          const populated = await populateGame(roomCode);

          return makeGameState(populated, replayGame(populated));
        });

        io.to(roomCode).emit("game:state", state);

        respond(socket, ack, {
          ok: true,
          game: state,
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });
    socket.on("game:rematch-offer", async (payload, ack) => {
      try {
        requireValidSession(socket);

        const roomCode = normalizeRoomCode(payload?.roomCode);

        const state = await withRoomLock(roomCode, async () => {
          const document = await Game.findOne({
            roomCode,
          });

          if (!document) {
            throw new SocketActionError(
              "ROOM_NOT_FOUND",
              "Game room not found.",
            );
          }

          validateRoomPlayer(socket, roomCode, document);

          if (document.status !== "completed") {
            throw new SocketActionError(
              "GAME_NOT_COMPLETED",
              "A rematch can only be requested after the game ends.",
            );
          }

          if (document.rematchGame) {
            throw new SocketActionError(
              "REMATCH_ALREADY_CREATED",
              "A rematch has already been created.",
            );
          }

          if (document.rematchOfferBy) {
            throw new SocketActionError(
              "REMATCH_ALREADY_OFFERED",
              "A rematch request is already pending.",
            );
          }

          document.rematchOfferBy = socket.data.user.id;

          document.rematchOfferAt = new Date();

          await document.save();

          const populated = await populateGame(roomCode);

          return makeGameState(populated, replayGame(populated));
        });

        io.to(roomCode).emit("game:state", state);

        respond(socket, ack, {
          ok: true,
          game: state,
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });
    socket.on("game:rematch-decline", async (payload, ack) => {
      try {
        requireValidSession(socket);

        const roomCode = normalizeRoomCode(payload?.roomCode);

        const state = await withRoomLock(roomCode, async () => {
          const document = await Game.findOne({
            roomCode,
          });

          if (!document) {
            throw new SocketActionError(
              "ROOM_NOT_FOUND",
              "Game room not found.",
            );
          }

          validateRoomPlayer(socket, roomCode, document);

          if (document.status !== "completed") {
            throw new SocketActionError(
              "GAME_NOT_COMPLETED",
              "The game is not completed.",
            );
          }

          if (!document.rematchOfferBy) {
            throw new SocketActionError(
              "NO_REMATCH_OFFER",
              "There is no pending rematch request.",
            );
          }

          if (getId(document.rematchOfferBy) === socket.data.user.id) {
            throw new SocketActionError(
              "CANNOT_DECLINE_OWN_OFFER",
              "You cannot decline your own rematch request.",
            );
          }

          document.rematchOfferBy = null;
          document.rematchOfferAt = null;

          await document.save();

          const populated = await populateGame(roomCode);

          return makeGameState(populated, replayGame(populated));
        });

        io.to(roomCode).emit("game:state", state);

        respond(socket, ack, {
          ok: true,
          game: state,
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });
    socket.on("game:rematch-accept", async (payload, ack) => {
      try {
        requireValidSession(socket);

        const roomCode = normalizeRoomCode(payload?.roomCode);

        const result = await withRoomLock(roomCode, async () => {
          const document = await Game.findOne({
            roomCode,
          });

          if (!document) {
            throw new SocketActionError(
              "ROOM_NOT_FOUND",
              "Game room not found.",
            );
          }

          validateRoomPlayer(socket, roomCode, document);

          if (document.status !== "completed") {
            throw new SocketActionError(
              "GAME_NOT_COMPLETED",
              "The current game has not finished.",
            );
          }

          if (!document.rematchOfferBy) {
            throw new SocketActionError(
              "NO_REMATCH_OFFER",
              "There is no pending rematch request.",
            );
          }

          if (getId(document.rematchOfferBy) === socket.data.user.id) {
            throw new SocketActionError(
              "CANNOT_ACCEPT_OWN_OFFER",
              "You cannot accept your own rematch request.",
            );
          }

          if (document.rematchGame) {
            throw new SocketActionError(
              "REMATCH_ALREADY_CREATED",
              "A rematch already exists.",
            );
          }

          const newRoomCode = await generateUniqueRoomCode();

          // Swap the players' colors.
          const newGame = await Game.create({
            roomCode: newRoomCode,

            createdBy: document.createdBy,

            whitePlayer: document.blackPlayer,

            blackPlayer: document.whitePlayer,

            status: "active",

            previousGame: document._id,
          });

          // Link the completed game to its rematch.
          document.rematchGame = newGame._id;

          document.rematchOfferBy = null;
          document.rematchOfferAt = null;

          await document.save();

          const populatedNewGame = await populateGame(newRoomCode);

          const newGameState = makeGameState(
            populatedNewGame,
            replayGame(populatedNewGame),
          );

          const populatedOldGame = await populateGame(roomCode);

          const oldGameState = makeGameState(
            populatedOldGame,
            replayGame(populatedOldGame),
          );

          return {
            newRoomCode,
            newGameState,
            oldGameState,
            newGame: populatedNewGame,
          };
        });

        const clockScheduler = createClockScheduler({
          io,
          withRoomLock,
          replayGame,
          completeGame,
          populateGame,
          makeGameState,
        });

        // Update both players' old game screens.
        io.to(roomCode).emit("game:state", result.oldGameState);

        // Notify each player individually with their new color.
        const playerSockets = await io.in(roomCode).fetchSockets();

        for (const playerSocket of playerSockets) {
          const userId = playerSocket.data.user?.id;

          if (!userId) continue;

          const color = getPlayerColor(result.newGame, userId);

          if (!color) continue;

          playerSocket.emit("game:rematch-ready", {
            roomCode: result.newRoomCode,
            color,
            game: result.newGameState,
          });
        }

        respond(socket, ack, {
          ok: true,
          game: result.oldGameState,
          roomCode: result.newRoomCode,
        });
      } catch (error) {
        handleError(socket, ack, error);
      }
    });
  });
  await clockScheduler.restore();
};
const selectedTimeControl = resolveTimeControl(
  payload?.timeControlId ?? "untimed",
);

if (!selectedTimeControl) {
  throw new SocketActionError(
    "INVALID_TIME_CONTROL",
    "The selected time control is not supported.",
  );
}

export default initializeSocket;
