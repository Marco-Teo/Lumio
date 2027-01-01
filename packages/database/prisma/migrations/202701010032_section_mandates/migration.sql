-- Ordered alongside configuration.sections in this immutable revision only.
-- Historical revisions and regulated editions have no inferred mandates.
ALTER TABLE public.edition_revision
  ADD COLUMN "sectionMandates" jsonb,
  ADD CONSTRAINT edition_revision_mandates_shape CHECK (
    "sectionMandates" IS NULL OR (
      jsonb_typeof("sectionMandates") = 'array'
      AND jsonb_array_length("sectionMandates") = jsonb_array_length(configuration->'sections')
      AND configuration ? 'sections'
      AND NOT (configuration ? 'regulatoryProfile')
    )
  );
