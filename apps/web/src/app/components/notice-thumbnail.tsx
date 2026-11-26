'use client';
import { useState } from 'react';

export function NoticeThumbnail({
  id,
  available,
}: {
  id: string;
  available: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return available && !failed ? (
    <img
      className="notice-thumbnail"
      src={`/api/account/notifications/${id}/thumbnail`}
      alt="Miniatura privata dell’opera"
      loading="lazy"
      onError={() => setFailed(true)}
    />
  ) : (
    <span className="notice-thumbnail notice-placeholder">
      Anteprima non disponibile
    </span>
  );
}
