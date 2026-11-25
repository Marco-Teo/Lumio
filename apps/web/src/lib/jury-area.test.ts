import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  boundZoom,
  juryAssignmentsSchema,
  juryListingSchema,
  jurySectionPath,
} from './jury-area';

it('keeps discovery and gallery contracts free of additional identity or storage fields', () => {
  const assignment = {
    editionId: randomUUID(),
    editionName: 'Edizione',
    sectionCode: 'S',
    sectionName: 'Paesaggi',
    status: 'available',
    startsAt: null,
    endsAt: null,
    timeZone: null,
  };
  expect(juryAssignmentsSchema.parse([assignment])).toEqual([assignment]);
  expect(() =>
    juryAssignmentsSchema.parse([
      { ...assignment, email: 'private@example.invalid' },
    ]),
  ).toThrow();
  const gallery = {
    items: [
      { code: randomUUID(), photos: [{ position: 1, assetId: randomUUID() }] },
    ],
    next: null,
  };
  expect(juryListingSchema.parse(gallery)).toEqual(gallery);
  expect(() =>
    juryListingSchema.parse({ ...gallery, originalPath: '/private' }),
  ).toThrow();
  expect(() =>
    juryListingSchema.parse({
      items: [{ ...gallery.items[0], title: 'Author' }],
      next: null,
    }),
  ).toThrow();
});
it('bounds zoom and encodes section path segments without changing authorization', () => {
  expect(boundZoom(0.5)).toBe(1);
  expect(boundZoom(7)).toBe(6);
  expect(boundZoom(2.5)).toBe(2.5);
  expect(jurySectionPath('edition', 'S/other')).toBe(
    '/api/jury/editions/edition/sections/S%2Fother',
  );
});
