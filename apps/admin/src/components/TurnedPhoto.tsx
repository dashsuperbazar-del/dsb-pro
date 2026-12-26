import { useEffect, useState } from 'preact/hooks';

// Owner, 26 Dec: a bill photographed sideways is turned a quarter at a time. Only how it is shown: the photo itself
// is never changed. The floating photo, the one in the form and the full viewer of one bill turn together.
const turns = new Map<Blob | string, number>();
const watchers = new Set<() => void>();

/** Quarter turns to the right (0–3) of a photo, and what its button does: one to the left, which sets a bill
 * photographed from the side upright in one tap. */
export function usePhotoTurn(photo: Blob | string | null | undefined): [number, () => void] {
  const [, changed] = useState(0);
  useEffect(() => {
    const on = () => changed((n) => n + 1);
    watchers.add(on);
    return () => void watchers.delete(on);
  }, []);
  const turn = (photo && turns.get(photo)) || 0;
  return [
    turn,
    () => {
      if (!photo) return;
      turns.set(photo, (turn + 3) % 4);
      watchers.forEach((on) => on());
    },
  ];
}

export function TurnedPhoto(p: { src: string; alt: string; turn: number; width?: string }) {
  // Width ÷ height of the photo as it was taken: a turned photo keeps no room of its own on the page.
  const [ratio, setRatio] = useState(1);
  const side = p.turn % 2 === 1;
  return (
    <span
      class="turned-photo"
      style={{
        width: p.width ?? '100%',
        aspectRatio: p.turn ? String(side ? 1 / ratio : ratio) : 'auto',
      }}
    >
      <img
        src={p.src}
        alt={p.alt}
        onLoad={(e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget as HTMLImageElement;
          if (w && h) setRatio(w / h);
        }}
        style={
          p.turn
            ? {
                position: 'absolute',
                top: '50%',
                left: '50%',
                width: side ? `${ratio * 100}%` : '100%',
                maxHeight: 'none',
                transform: `translate(-50%, -50%) rotate(${p.turn * 90}deg)`,
              }
            : { width: '100%' }
        }
      />
    </span>
  );
}
