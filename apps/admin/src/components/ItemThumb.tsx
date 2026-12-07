// Item photo thumbnail that downloads only once the card is near the screen (a long list never fetches every image).
import { getItemImage } from '@dsb-pro/adapters';
import { useEffect, useRef, useState } from 'preact/hooks';

export function ItemThumb({ path, name }: { path: string | null | undefined; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!path || near) return;
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [path, near]);
  useEffect(() => {
    if (!path || !near) return;
    let alive = true;
    let u = '';
    getItemImage(path).then(
      (b) => {
        u = URL.createObjectURL(b);
        if (alive) setUrl(u);
        else URL.revokeObjectURL(u);
      },
      () => undefined,
    );
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
      setUrl('');
    };
  }, [path, near]);
  if (!path) return null;
  return (
    <div ref={box} class="item-thumb">
      {url && <img src={url} alt={name} loading="lazy" />}
    </div>
  );
}
