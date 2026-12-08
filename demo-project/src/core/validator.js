export function validatePayload(input) {
  return Boolean(input && typeof input === 'object');
}
