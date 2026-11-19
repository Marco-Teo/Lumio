import { expect, it } from 'vitest';
import {
  calendarInstant,
  zonedCalendarInput,
  juryCalendarInput,
  juryWindowContains,
} from './jury-calendar';
it('converts local times using the chosen zone, independent of the browser zone', () => {
  expect(calendarInstant('2027-01-10T12:00', 'Europe/Rome')).toBe(
    '2027-01-10T11:00:00.000Z',
  );
  expect(calendarInstant('2027-07-10T12:00', 'Europe/Rome')).toBe(
    '2027-07-10T10:00:00.000Z',
  );
  expect(zonedCalendarInput('2027-07-10T10:00:00Z', 'Europe/Rome')).toBe(
    '2027-07-10T12:00',
  );
});
it('rejects DST gaps, ambiguous repeated times and invalid dates rather than guessing', () => {
  expect(() => calendarInstant('2027-03-28T02:30', 'Europe/Rome')).toThrow(
    /ambiguo/,
  );
  expect(() => calendarInstant('2027-10-31T02:30', 'Europe/Rome')).toThrow(
    /ambiguo/,
  );
  expect(() => calendarInstant('2027-02-30T12:00', 'Europe/Rome')).toThrow();
  expect(calendarInstant('2027-10-31T02:30', 'UTC')).toBe(
    '2027-10-31T02:30:00.000Z',
  );
});
it('requires explicit offsets, zone, coherent range and a distinct reopen action', () => {
  const input = {
    editionVersion: 1,
    version: 0,
    startsAt: '2027-01-10T10:00:00Z',
    endsAt: '2027-01-11T10:00:00Z',
    timeZone: 'Europe/Rome',
    operation: 'save',
  };
  expect(juryCalendarInput.safeParse(input).success).toBe(true);
  for (const patch of [
    { startsAt: '2027-01-10T10:00:00' },
    { timeZone: 'local' },
    { endsAt: input.startsAt },
    { finalizedAt: null },
    { operation: 'auto' },
  ])
    expect(juryCalendarInput.safeParse({ ...input, ...patch }).success).toBe(
      false,
    );
});
it('uses an inclusive start and exclusive end', () => {
  const start = '2027-01-10T10:00:00Z',
    end = '2027-01-11T10:00:00Z';
  expect(juryWindowContains(start, end, Date.parse(start) - 1)).toBe(false);
  expect(juryWindowContains(start, end, Date.parse(start))).toBe(true);
  expect(juryWindowContains(start, end, Date.parse(end) - 1)).toBe(true);
  expect(juryWindowContains(start, end, Date.parse(end))).toBe(false);
});
