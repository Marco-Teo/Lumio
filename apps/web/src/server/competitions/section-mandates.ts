import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  editionSchema,
  type EditionConfiguration,
} from '../../lib/competitions';

export const sectionKeys = z.array(z.uuid().nullable()).max(100);
export const mandates = z.array(
  z.strictObject({ key: z.uuid(), revision: z.number().int().positive() }),
);

// Indices pair data within ONE immutable snapshot. Only the key links snapshots.
export function nextMandates(
  config: EditionConfiguration,
  keys: z.infer<typeof sectionKeys> | undefined,
  previous: { configuration: unknown; sectionMandates: unknown } | null,
) {
  if (config.regulatoryProfile) return keys ? null : undefined;
  const prior =
    previous?.sectionMandates == null
      ? []
      : mandates.parse(previous.sectionMandates);
  if (
    (!keys && prior.length) ||
    (keys && keys.length !== config.sections.length)
  )
    return null;
  const before =
    prior.length && previous
      ? editionSchema.parse(previous.configuration)
      : null;
  const available = new Map(
    prior.map((m, i) => [m.key, { ...m, section: before?.sections[i] }]),
  );
  if (
    available.size !== prior.length ||
    (before && before.sections.length !== prior.length)
  )
    return null;
  const commonChanged =
    before &&
    (before.votingMethod !== config.votingMethod ||
      before.regulations !==
        editionSchema.shape.regulations.parse(config.regulations) ||
      (before.juryAt ? Date.parse(before.juryAt) : null) !==
        (config.juryAt ? Date.parse(config.juryAt) : null));
  const result: z.infer<typeof mandates> = [];
  for (const [i, section] of config.sections.entries()) {
    const key = keys?.[i];
    if (!key) {
      result.push({ key: randomUUID(), revision: 1 });
      continue;
    }
    const old = available.get(key);
    if (!old?.section) return null;
    available.delete(key);
    const changed =
      commonChanged ||
      (
        ['theme', 'type', 'minImages', 'maxImages', 'specificRules'] as const
      ).some((field) => old.section?.[field] !== section[field]);
    result.push({ key, revision: old.revision + (changed ? 1 : 0) });
  }
  return result;
}
