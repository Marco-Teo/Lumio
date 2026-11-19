import { z } from 'zod';

export function validJuryTimeZone(zone: string) {
  if (zone !== 'UTC' && !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)+$/.test(zone))
    return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
export const juryCalendarInput = z
  .object({
    editionVersion: z.number().int().positive(),
    version: z.number().int().nonnegative(),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    timeZone: z
      .string()
      .refine(
        validJuryTimeZone,
        'Indica un fuso IANA valido, per esempio Europe/Rome.',
      ),
    operation: z.enum(['save', 'reopen']),
  })
  .strict()
  .refine(
    (v) => Date.parse(v.startsAt) < Date.parse(v.endsAt),
    'La fine deve seguire l’inizio delle votazioni.',
  );

export function zonedCalendarInput(instant: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

// A DST gap has no corresponding instant; a repeated local time has two.
// Reject both instead of silently choosing an offset for the organizer.
export function calendarInstant(local: string, timeZone: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ||
    !validJuryTimeZone(timeZone)
  )
    throw new Error('Controlla data e fuso orario.');
  const naive = Date.parse(`${local}:00Z`);
  if (
    !Number.isFinite(naive) ||
    new Date(naive).toISOString().slice(0, 16) !== local
  )
    throw new Error('Data non valida.');
  const offsets = new Set<number>();
  for (const day of [-2, -1, 0, 1, 2]) {
    const probe = naive + day * 86400000;
    offsets.add(
      Date.parse(
        `${zonedCalendarInput(new Date(probe).toISOString(), timeZone)}:00Z`,
      ) - probe,
    );
  }
  const matches = [...offsets]
    .map((offset) => new Date(naive - offset).toISOString())
    .filter((iso) => zonedCalendarInput(iso, timeZone) === local);
  if (matches.length !== 1)
    throw new Error(
      'Questo orario è inesistente o ambiguo per il cambio dell’ora. Scegli un altro orario oppure usa UTC.',
    );
  return matches[0];
}

export function juryWindowContains(
  startsAt: string,
  endsAt: string,
  now: number,
) {
  return Date.parse(startsAt) <= now && now < Date.parse(endsAt);
}
