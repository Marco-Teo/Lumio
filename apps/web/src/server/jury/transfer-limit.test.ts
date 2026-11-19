import { expect, it } from 'vitest';
import { reserveJuryTransfer } from './transfer-limit';

it('bounds per-user transfers and releases each slot only once', () => {
  const first = reserveJuryTransfer('same-user'),
    second = reserveJuryTransfer('same-user');
  try {
    expect(() => reserveJuryTransfer('same-user')).toThrow();
  } finally {
    first();
    first();
    second();
  }
  const again = reserveJuryTransfer('same-user');
  again();
});
it('bounds total transfers across distinct users without retaining released actors', () => {
  const release = Array.from({ length: 8 }, (_, index) =>
    reserveJuryTransfer(`user-${index}`),
  );
  try {
    expect(() => reserveJuryTransfer('overflow')).toThrow();
  } finally {
    release.forEach((free) => free());
  }
  const again = reserveJuryTransfer('new-user');
  again();
});
