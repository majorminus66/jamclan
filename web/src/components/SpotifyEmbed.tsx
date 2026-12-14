interface SpotifyEmbedProps {
  kind: 'track' | 'playlist';
  spotifyId: string;
  title?: string;
  compact?: boolean;
}

export function SpotifyEmbed({ kind, spotifyId, title, compact = true }: SpotifyEmbedProps) {
  const height = kind === 'playlist' ? 352 : compact ? 152 : 352;
  const src = `https://open.spotify.com/embed/${kind}/${encodeURIComponent(spotifyId)}?utm_source=generator`;

  return (
    <iframe
      title={title || `Spotify ${kind} player`}
      src={src}
      width="100%"
      height={height}
      allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
      loading="lazy"
      style={{
        border: 0,
        borderRadius: 16,
        background: 'rgba(255, 255, 255, 0.5)',
        display: 'block',
        maxWidth: '100%',
      }}
    />
  );
}
