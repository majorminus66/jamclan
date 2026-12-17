import { useEffect, useState } from 'react';
import { Music2 } from 'lucide-react';

interface AlbumArtProps {
  url: string;
  trackName: string;
  className?: string;
  iconSize?: number;
}

export function AlbumArt({ url, trackName, className = '', iconSize = 20 }: AlbumArtProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  const combinedClass = `track-art ${className}`.trim();

  if (url && !failed) {
    return (
      <img
        src={url}
        alt={`${trackName} album art`}
        className={combinedClass}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div className={`${combinedClass} track-art-fallback`} aria-hidden="true">
      <Music2 size={iconSize} />
    </div>
  );
}
