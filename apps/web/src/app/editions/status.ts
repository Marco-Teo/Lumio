import { registrationOpen } from '../../lib/participants';
export function enrollmentState(
  dates: { opensAt: string | null; closesAt: string | null },
  now: number,
) {
  return registrationOpen(dates, now)
    ? 'aperte'
    : dates.opensAt && Date.parse(dates.opensAt) > now
      ? 'future'
      : 'chiuse';
}
export const labels = {
  aperte: 'Iscrizioni aperte',
  future: 'Iscrizioni non ancora aperte',
  chiuse: 'Iscrizioni chiuse',
};
