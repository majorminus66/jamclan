import { useState, type CSSProperties } from 'react';
import { avatarBackground, getInitials } from '../lib/format';

interface AvatarChipProps {
  name: string;
  avatarHue: number;
  avatarUrl?: string | null;
  size?: number;
  fontSize?: string;
  noBorder?: boolean;
  title?: string;
}

export function AvatarChip({
  name,
  avatarHue,
  avatarUrl,
  size = 30,
  fontSize = '0.74rem',
  noBorder = false,
  title,
}: AvatarChipProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const baseStyle: CSSProperties = {
    width: size,
    height: size,
    fontSize,
    border: noBorder ? 'none' : undefined,
    background: avatarBackground(avatarHue),
    overflow: 'hidden',
    flexShrink: 0,
  };

  if (avatarUrl && !imgFailed) {
    return (
      <span className="avatar-chip" style={baseStyle} title={title ?? name}>
        <img
          src={avatarUrl}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      </span>
    );
  }

  return (
    <span className="avatar-chip" style={baseStyle} title={title ?? name}>
      {getInitials(name)}
    </span>
  );
}
