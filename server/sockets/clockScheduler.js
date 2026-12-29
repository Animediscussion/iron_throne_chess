import Game from "../models/Game.js";

import { getClockSnapshot, settleRunningClock } from "../utils/gameClock.js";

export const createClockScheduler = ({
  io,
  withRoomLock,
  replayGame,
  completeGame,
  populateGame,
  makeGameState,
}) => {
  const timers = new Map();

  const clear = (roomCode) => {
    const timer = timers.get(roomCode);

    if (timer) {
      clearTimeout(timer);
      timers.delete(roomCode);
    }
  };

  const schedule = (roomCode, game) => {
    clear(roomCode);

    if (
      !game ||
      game.status !== "active" ||
      !game.clockStartedAt ||
      !game.clockRunningColor ||
      Number(game.timeControl?.initialTimeMs) <= 0
    ) {
      return;
    }

    const snapshot = getClockSnapshot(game);

    const remaining =
      game.clockRunningColor === "w" ? snapshot.whiteMs : snapshot.blackMs;

    const timer = setTimeout(
      async () => {
        if (timers.get(roomCode) === timer) {
          timers.delete(roomCode);
        }

        try {
          const outcome = await withRoomLock(roomCode, async () => {
            const current = await Game.findOne({
              roomCode,
            });

            if (
              !current ||
              current.status !== "active" ||
              !current.clockRunningColor ||
              !current.clockStartedAt
            ) {
              return null;
            }

            const settled = settleRunningClock(current);

            if (!settled.timedOut) {
              await current.save();

              return {
                reschedule: true,
              };
            }

            const chess = replayGame(current);

            const winner =
              settled.expiredColor === "w" ? "black_wins" : "white_wins";

            // If the opponent has insufficient material,
            // a timeout is a draw rather than a win.
            const result = chess.isInsufficientMaterial() ? "draw" : winner;

            completeGame(current, result, "timeout");

            await current.save();

            const populated = await populateGame(roomCode);

            return {
              state: makeGameState(populated, replayGame(populated)),
            };
          });

          if (outcome?.state) {
            io.to(roomCode).emit("game:state", outcome.state);
          }

          if (outcome?.reschedule) {
            const latest = await Game.findOne({
              roomCode,
            });

            schedule(roomCode, latest);
          }
        } catch (error) {
          console.error(
            `Clock scheduler error for ${roomCode}:`,
            error.message,
          );
        }
      },
      Math.max(1, remaining + 50),
    );

    timer.unref?.();

    timers.set(roomCode, timer);
  };

  const restore = async () => {
    const activeGames = await Game.find({
      status: "active",
      clockRunningColor: {
        $in: ["w", "b"],
      },
      clockStartedAt: {
        $ne: null,
      },
      "timeControl.initialTimeMs": {
        $gt: 0,
      },
    });

    for (const game of activeGames) {
      schedule(game.roomCode, game);
    }

    console.log(`Restored clocks for ${activeGames.length} active games`);
  };

  return {
    schedule,
    clear,
    restore,
  };
};
