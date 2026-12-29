import React from 'react';

const HONORIFIC_REGEX = /\s*\((sa|as|ra|rh|aba|atba|aa)\)/gi;

export function normalizeHonorificToken(raw: string): string {
  const cleaned = raw.trim().replace(/^\(/, '').replace(/\)$/, '').trim().toLowerCase();
  if (cleaned === 'atba' || cleaned === 'aa') return 'aba';
  return cleaned;
}

export function renderHonorificText(text: string): React.ReactNode {
  if (!text || !text.includes('(')) return text;

  HONORIFIC_REGEX.lastIndex = 0;
  let match = HONORIFIC_REGEX.exec(text);
  if (!match) return text;

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <React.Fragment key={`t-${keyIdx}`}>
          {text.slice(lastIndex, match.index)}
        </React.Fragment>
      );
    }
    const token = normalizeHonorificToken(match[1]);
    parts.push(
      <sup key={`h-${keyIdx++}`} className="honorific-sup">
        {token}
      </sup>
    );
    lastIndex = match.index + match[0].length;
    match = HONORIFIC_REGEX.exec(text);
  }

  if (lastIndex < text.length) {
    parts.push(
      <React.Fragment key={`t-${keyIdx}`}>
        {text.slice(lastIndex)}
      </React.Fragment>
    );
  }

  return parts;
}

export function HonorificText({ text }: { text: string }): React.ReactElement {
  return <>{renderHonorificText(text)}</>;
}

export default HonorificText;
