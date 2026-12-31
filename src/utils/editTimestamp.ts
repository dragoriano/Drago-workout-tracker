let lastEditTimestamp = 0;

export function getEditTimestamp(record?: { updatedAt?: number; date?: number; createdAt?: number }): number {
  const updatedAt = record?.updatedAt;
  if (typeof updatedAt === 'number' && Number.isFinite(updatedAt)) return updatedAt;
  const legacyTimestamp = record?.date ?? record?.createdAt;
  return typeof legacyTimestamp === 'number' && Number.isFinite(legacyTimestamp) ? legacyTimestamp : 0;
}

function validTimestamp(value: number | undefined): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < Number.MAX_SAFE_INTEGER
    ? value
    : 0;
}

export function nextEditTimestamp(previousUpdatedAt?: number): number {
  lastEditTimestamp = Math.max(Date.now(), lastEditTimestamp + 1, validTimestamp(previousUpdatedAt) + 1);
  return lastEditTimestamp;
}

export function stampLocalEdit<T extends { updatedAt?: number }>(record: T, previousUpdatedAt?: number): T {
  const previous = Math.max(validTimestamp(record.updatedAt), validTimestamp(previousUpdatedAt));
  return { ...record, updatedAt: nextEditTimestamp(previous) };
}
