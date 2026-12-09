import { Chess } from "chess.js";

const game = new Chess();

const moves = ["f3", "e5", "g4", "Qh4#"];

for (const move of moves) {
  game.move(move);
}

console.log("FEN:", game.fen());
console.log("Checkmate:", game.isCheckmate());
console.log("Game over:", game.isGameOver());
