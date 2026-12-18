import { expect, it } from 'vitest';
import { displayPhotoLimit } from './display-photo-limit';

it.each([
  [5_000_000, '5 MB'],
  [4_999_999, '4.999.999 byte'],
  [25 * 1024 * 1024, '25 MiB'],
  [1, '1 byte'],
])('shows the exact limit of %i bytes', (bytes, label) => {
  expect(displayPhotoLimit(bytes)).toBe(label);
});
