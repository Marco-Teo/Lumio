import { CompetitionError } from '../competitions';

const active = new Map<string, number>();
let total = 0;
// Per web replica: bounded descriptors/hash IO and streaming, not authorization.
export function reserveJuryTransfer(userId: string) {
  const count = active.get(userId) ?? 0;
  if (count >= 2 || total >= 8)
    throw new CompetitionError(
      429,
      'Sono già in corso altri trasferimenti. Attendi prima di riprovare.',
    );
  active.set(userId, count + 1);
  total++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = (active.get(userId) ?? 1) - 1;
    if (remaining) active.set(userId, remaining);
    else active.delete(userId);
    total--;
  };
}
