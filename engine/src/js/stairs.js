/* Split longer courses into balanced flights of at most 16 steps. */

const FLIGHT_MAX = 16;
const FLIGHT_RISE = 88;
const RISE_RANGE = [4, 24];

/* Preserve unit boundaries while keeping step height within the readable range. */
export function stairPlan(units) {
  const flights = Math.ceil(units.length / FLIGHT_MAX);
  const size = Math.ceil(units.length / flights);
  const [lowest, highest] = RISE_RANGE;
  return {
    flights,
    size,
    rise: Math.max(lowest, Math.min(highest, Math.floor(FLIGHT_RISE / size))),
    steps: units.map((unit, index) => {
      const level = index % size;
      const last = level === size - 1 || index === units.length - 1;
      return { level, landing: !last && units[index + 1] !== unit };
    })
  };
}
