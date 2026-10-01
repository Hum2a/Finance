import { useState } from 'react';
import { bankForName } from '../providers/options';
import logos from '../providers/bank-logos.json';

export function BankLogo({
  name,
  bankId,
  size = 'small',
}: {
  name: string;
  bankId?: string;
  size?: 'small' | 'large';
}) {
  const id = bankId ?? bankForName(name)?.id;
  const src = id ? (logos as Record<string, string>)[id] : undefined;
  const [failed, setFailed] = useState<string | null>(null);
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word[0])
      .join('')
      .toUpperCase() || '?';
  return (
    <span className={`bank-logo bank-logo--${size}`} aria-hidden="true">
      {src && failed !== src ? (
        <img
          src={src}
          alt=""
          width={40}
          height={40}
          loading="lazy"
          onError={() => setFailed(src)}
        />
      ) : (
        <span className="bank-initials">{initials}</span>
      )}
    </span>
  );
}
