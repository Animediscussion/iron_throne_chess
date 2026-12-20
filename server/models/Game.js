import mongoose from "mongoose";

const moveSchema = new mongoose.Schema(
  {
    from: {
      type: String,
      required: true,
      match: /^[a-h][1-8]$/,
    },

    to: {
      type: String,
      required: true,
      match: /^[a-h][1-8]$/,
    },

    promotion: {
      type: String,
      enum: ["q", "r", "b", "n"],
    },

    san: {
      type: String,
      required: true,
    },

    color: {
      type: String,
      enum: ["w", "b"],
      required: true,
    },

    captured: {
      type: String,
      default: null,
    },
  },
  {
    _id: false,
  },
);

const gameSchema = new mongoose.Schema(
  {
    roomCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    whitePlayer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    blackPlayer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    status: {
      type: String,
      enum: ["waiting", "active", "completed"],
      default: "waiting",
    },

    fen: {
      type: String,
      default: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    },

    pgn: {
      type: String,
      default: "",
    },

    moves: {
      type: [moveSchema],
      default: [],
    },

    result: {
      type: String,
      enum: ["white_wins", "black_wins", "draw"],
      default: null,
    },

    endReason: {
      type: String,
      enum: [
        "checkmate",
        "stalemate",
        "threefold_repetition",
        "insufficient_material",
        "draw",
        "agreed_draw",
        "resignation",
      ],
      default: null,
    },

    drawOfferBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    drawOfferAt: {
      type: Date,
      default: null,
    },

    completedAt: {
      type: Date,
      default: null,
    },
    // Rematch request
    rematchOfferBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    rematchOfferAt: {
      type: Date,
      default: null,
    },

    // Links the old and new games
    rematchGame: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Game",
      default: null,
    },

    previousGame: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Game",
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

gameSchema.index({ createdBy: 1, createdAt: -1 });
gameSchema.index({ status: 1, createdAt: -1 });

const Game = mongoose.model("Game", gameSchema);

export default Game;
