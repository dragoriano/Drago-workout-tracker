const PLATE_SCALE = 1_000;
const EPS = 1e-6;

type LoadDirection = 'nearest' | 'up' | 'down';

export function cleanPlateSizes(plates: readonly number[]): number[] {
  return [...new Set(plates
    .filter((plate) => Number.isFinite(plate) && plate > 0)
    .map((plate) => Math.round(plate * PLATE_SCALE))
    .filter((scaled) => Number.isSafeInteger(scaled) && scaled > 0))]
    .sort((a, b) => b - a)
    .map((scaled) => scaled / PLATE_SCALE);
}

function greatestCommonDivisor(a: number, b: number): number {
  while (b > 0) {
    [a, b] = [b, a % b];
  }
  return a;
}

/** Each selected plate size is available in pairs. Plate counts are per side. */
export function findPlateLoad(
  targetWeight: number,
  baseWeight: number,
  availablePlates: readonly number[],
  direction: LoadDirection,
  options?: { strict?: boolean; includePlates?: boolean },
): { weight: number; platesPerSide: Array<{ weight: number; count: number }> } {
  const plates = cleanPlateSizes(availablePlates);
  if (targetWeight < baseWeight || plates.length === 0) {
    return { weight: baseWeight, platesPerSide: [] };
  }

  const scaledSizes = plates.map((plate) => Math.round(plate * PLATE_SCALE));
  const common = scaledSizes.reduce(greatestCommonDivisor);
  const pairUnit = 2 * common / PLATE_SCALE;
  const target = (targetWeight - baseWeight) / pairUnit;
  if (!Number.isSafeInteger(Math.ceil(target))) {
    return { weight: baseWeight, platesPerSide: [] };
  }

  const tolerance = EPS / pairUnit;
  const delta = options?.strict ? -tolerance : tolerance;
  const down = Math.floor(target + delta);
  const up = Math.ceil(target - delta);
  const choose = (lower: number, upper: number) => {
    if (direction === 'down') return lower;
    if (direction === 'up') return upper;
    return target - lower < upper - target - tolerance ? lower : upper;
  };
  const loadWeight = (units: number) => baseWeight + units * (2 * common) / PLATE_SCALE;
  const sizes = scaledSizes.map((size) => size / common);
  const smallest = sizes[sizes.length - 1];
  if (up <= smallest && down < smallest) {
    const units = choose(0, up === 0 ? 0 : smallest);
    return {
      weight: loadWeight(units),
      platesPerSide: options?.includePlates && units > 0
        ? [{ weight: plates[plates.length - 1], count: 1 }]
        : [],
    };
  }
  if (smallest === 1 && !options?.includePlates) {
    return { weight: loadWeight(choose(Math.max(0, down), up)), platesPerSide: [] };
  }

  // A minimum-plate solution with at least `largest` plates must include a
  // largest plate: otherwise two prefix sums share a residue modulo `largest`,
  // and that group of lighter plates can be replaced by fewer largest plates.
  // Remove the largest plates forced by this bound before solving the remainder.
  const largest = sizes[0];
  const bulkCount = Math.max(0, Math.floor(down / largest) - largest + 1);
  const bulk = bulkCount * largest;
  const start = Math.max(0, down - bulk);
  const end = Math.max(start, up - bulk);
  const counts = [0];
  const choices = [-1];
  let lower = 0;
  let upper = 0;
  const limit = direction === 'down' || end === 0 ? start : end + smallest - 1;
  for (let amount = 1; amount <= limit; amount++) {
    let bestCount = Infinity;
    let bestPlate = -1;
    for (let i = 0; i < sizes.length; i++) {
      const remainder = amount - sizes[i];
      const count = remainder >= 0 ? counts[remainder] + 1 : Infinity;
      if (count < bestCount) {
        bestCount = count;
        bestPlate = i;
      }
    }
    counts.push(bestCount);
    choices.push(bestPlate);
    if (bestPlate === -1) continue;
    if (amount <= start) lower = amount;
    if (direction !== 'down' && amount >= end) {
      upper = amount;
      break;
    }
  }

  let remainder = choose(bulk + lower, bulk + upper) - bulk;
  const weight = loadWeight(bulk + remainder);
  if (!options?.includePlates) return { weight, platesPerSide: [] };

  const perSideCounts = sizes.map(() => 0);
  perSideCounts[0] = bulkCount;
  while (remainder > 0) {
    const plate = choices[remainder];
    perSideCounts[plate]++;
    remainder -= sizes[plate];
  }
  return {
    weight,
    platesPerSide: plates.flatMap((plate, i) =>
      perSideCounts[i] > 0 ? [{ weight: plate, count: perSideCounts[i] }] : []),
  };
}
