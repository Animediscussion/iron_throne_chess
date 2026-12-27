const getTimeControl = (game) => {
  return (
    game?.timeControl || {
      id: "untimed",
      initialTimeMs: 0,
      incrementMs: 0,
    }
  );
};

export const isTimedGame = (game) => {
  return Number(getTimeControl(game).initialTimeMs) > 0;
};

const getClockField = (color) => {
  if (color === "w") return "whiteTimeMs";
  if (color === "b") return "blackTimeMs";

  throw new Error("Invalid chess color");
};

export const getClockSnapshot = (game, now = Date.now()) => {
  const control = getTimeControl(game);

  if (!isTimedGame(game)) {
    return {
      enabled: false,
      timeControlId: control.id,
      incrementMs: 0,
      whiteMs: null,
      blackMs: null,
      runningColor: null,
      snapshotAt: now,
    };
  }

  let whiteMs = Number(game.whiteTimeMs);
  let blackMs = Number(game.blackTimeMs);

  if (!Number.isFinite(whiteMs)) {
    whiteMs = control.initialTimeMs;
  }

  if (!Number.isFinite(blackMs)) {
    blackMs = control.initialTimeMs;
  }

  if (
    game.status === "active" &&
    game.clockRunningColor &&
    game.clockStartedAt
  ) {
    const elapsed = Math.max(0, now - new Date(game.clockStartedAt).getTime());

    if (game.clockRunningColor === "w") {
      whiteMs -= elapsed;
    } else if (game.clockRunningColor === "b") {
      blackMs -= elapsed;
    }
  }

  return {
    enabled: true,
    timeControlId: control.id,
    incrementMs: control.incrementMs,
    whiteMs: Math.max(0, Math.floor(whiteMs)),
    blackMs: Math.max(0, Math.floor(blackMs)),
    runningColor: game.status === "active" ? game.clockRunningColor : null,
    snapshotAt: now,
  };
};

// Deduct elapsed time from the currently running clock.
// Call before validating and applying a move.
export const settleRunningClock = (game, now = Date.now()) => {
  if (!isTimedGame(game) || game.status !== "active") {
    return {
      enabled: false,
      timedOut: false,
      expiredColor: null,
    };
  }

  const color = game.clockRunningColor;

  if (!color || !game.clockStartedAt) {
    return {
      enabled: true,
      timedOut: false,
      expiredColor: null,
      clockNotRunning: true,
    };
  }

  const field = getClockField(color);

  const elapsed = Math.max(0, now - new Date(game.clockStartedAt).getTime());

  const currentTime = Number(game[field]) || 0;

  const remaining = Math.max(0, currentTime - elapsed);

  game[field] = remaining;

  if (remaining <= 0) {
    game.clockRunningColor = null;
    game.clockStartedAt = null;

    return {
      enabled: true,
      timedOut: true,
      expiredColor: color,
    };
  }

  // Restart the clock from the settled remaining time.
  game.clockStartedAt = new Date(now);

  return {
    enabled: true,
    timedOut: false,
    expiredColor: null,
  };
};

export const startClockForColor = (game, color, now = Date.now()) => {
  if (!isTimedGame(game)) return;

  if (color !== "w" && color !== "b") {
    throw new Error("Invalid clock color");
  }

  game.clockRunningColor = color;
  game.clockStartedAt = new Date(now);
};

export const switchClockAfterMove = (
  game,
  movedColor,
  nextColor,
  now = Date.now(),
) => {
  if (!isTimedGame(game)) return;

  const field = getClockField(movedColor);

  const increment = Number(getTimeControl(game).incrementMs) || 0;

  game[field] = Math.max(0, Number(game[field]) || 0) + increment;

  startClockForColor(game, nextColor, now);
};

export const stopClock = (game) => {
  game.clockRunningColor = null;
  game.clockStartedAt = null;
};
