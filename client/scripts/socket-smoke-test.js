import { io } from "socket.io-client";

const API_URL = process.env.API_URL || "http://localhost:5000";

const requiredVariables = [
  "TEST_WHITE_EMAIL",
  "TEST_WHITE_PASSWORD",
  "TEST_BLACK_EMAIL",
  "TEST_BLACK_PASSWORD",
];

for (const variable of requiredVariables) {
  if (!process.env[variable]) {
    throw new Error(`Missing environment variable: ${variable}`);
  }
}

const login = async (email, password) => {
  const response = await fetch(`${API_URL}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      password,
    }),
  });

  const data = await response.json();

  if (!response.ok || !data.token) {
    throw new Error(data.message || "Test account login failed.");
  }

  return data.token;
};

const connectPlayer = (token) => {
  return new Promise((resolve, reject) => {
    const socket = io(API_URL, {
      auth: { token },
      transports: ["websocket"],
    });

    socket.once("connect", () => resolve(socket));

    socket.once("connect_error", (error) => {
      socket.disconnect();
      reject(error);
    });
  });
};

const request = (socket, event, payload = {}) => {
  return new Promise((resolve, reject) => {
    socket.timeout(5000).emit(event, payload, (timeoutError, response) => {
      if (timeoutError) {
        reject(new Error(`${event} acknowledgement timed out.`));
        return;
      }

      resolve(response);
    });
  });
};

const assertSuccess = (response, description) => {
  if (!response?.ok) {
    throw new Error(
      `${description}: ${response?.error?.message || "Unknown failure"}`,
    );
  }
};

let whiteSocket;
let blackSocket;

try {
  console.log("Logging in both test accounts...");

  const [whiteToken, blackToken] = await Promise.all([
    login(process.env.TEST_WHITE_EMAIL, process.env.TEST_WHITE_PASSWORD),
    login(process.env.TEST_BLACK_EMAIL, process.env.TEST_BLACK_PASSWORD),
  ]);

  whiteSocket = await connectPlayer(whiteToken);
  blackSocket = await connectPlayer(blackToken);

  console.log("Both players connected.");

  // White creates the room.
  const created = await request(whiteSocket, "room:create");

  assertSuccess(created, "Room creation");

  console.log("Created room:", created.roomCode);

  // Black joins the room.
  const joined = await request(blackSocket, "room:join", {
    roomCode: created.roomCode,
  });

  assertSuccess(joined, "Black joining room");

  if (joined.color !== "b") {
    throw new Error("Second player was not assigned Black.");
  }

  console.log("Black joined successfully.");

  // White plays e4.
  const whiteMove = await request(whiteSocket, "game:move", {
    roomCode: created.roomCode,
    from: "e2",
    to: "e4",
  });

  assertSuccess(whiteMove, "White's e2-e4 move");

  console.log("White played e2-e4.");

  // Black tries an illegal move.
  const invalidMove = await request(blackSocket, "game:move", {
    roomCode: created.roomCode,
    from: "e7",
    to: "e4",
  });

  if (invalidMove?.ok) {
    throw new Error("Server accepted an illegal chess move.");
  }

  console.log("Illegal move correctly rejected.");

  // Black plays e5.
  const blackMove = await request(blackSocket, "game:move", {
    roomCode: created.roomCode,
    from: "e7",
    to: "e5",
  });

  assertSuccess(blackMove, "Black's e7-e5 move");

  const finalGame = blackMove.game;

  if (finalGame.moves.length !== 2) {
    throw new Error("Expected exactly two moves in game history.");
  }

  if (finalGame.turn !== "w") {
    throw new Error("Expected White to move after e7-e5.");
  }

  console.log("--------------------------------");
  console.log("MULTIPLAYER SMOKE TEST PASSED");
  console.log("--------------------------------");
  console.log("Room:", finalGame.roomCode);
  console.log("Moves:", finalGame.moves.length);
  console.log("Next turn:", finalGame.turn);
  console.log("FEN:", finalGame.fen);
} catch (error) {
  console.error("MULTIPLAYER TEST FAILED:", error.message);
  process.exitCode = 1;
} finally {
  whiteSocket?.disconnect();
  blackSocket?.disconnect();
}
