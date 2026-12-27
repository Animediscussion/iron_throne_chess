export const TIME_CONTROLS = Object.freeze({
  untimed: Object.freeze({
    id: "untimed",
    label: "Untimed",
    initialTimeMs: 0,
    incrementMs: 0,
  }),

  bullet_1_0: Object.freeze({
    id: "bullet_1_0",
    label: "1 + 0 Bullet",
    initialTimeMs: 60_000,
    incrementMs: 0,
  }),

  blitz_3_2: Object.freeze({
    id: "blitz_3_2",
    label: "3 + 2 Blitz",
    initialTimeMs: 180_000,
    incrementMs: 2_000,
  }),

  blitz_5_0: Object.freeze({
    id: "blitz_5_0",
    label: "5 + 0 Blitz",
    initialTimeMs: 300_000,
    incrementMs: 0,
  }),

  rapid_10_0: Object.freeze({
    id: "rapid_10_0",
    label: "10 + 0 Rapid",
    initialTimeMs: 600_000,
    incrementMs: 0,
  }),

  rapid_15_10: Object.freeze({
    id: "rapid_15_10",
    label: "15 + 10 Rapid",
    initialTimeMs: 900_000,
    incrementMs: 10_000,
  }),
});

export const resolveTimeControl = (id = "untimed") => {
  const control = TIME_CONTROLS[id];

  return control ? { ...control } : null;
};
