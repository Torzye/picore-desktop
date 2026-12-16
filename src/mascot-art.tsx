import React from 'react';
import { mascotFace } from '../shared/mascots.ts';

const silhouettes = {
  mochi:
    'M12 70C12 57 25 40 39 30C46 25 49 18 60 18C69 18 74 23 71 31C81 39 89 53 89 68C89 81 76 86 50 86C25 86 12 81 12 70Z',
  cursor: 'M17 24C17 15 27 11 34 15L83 42C90 46 90 54 83 59L34 87C26 92 17 87 17 78Z',
  core: 'M19 38H13Q8 38 8 44V57Q8 63 13 63H19ZM81 38H87Q92 38 92 44V57Q92 63 87 63H81Z',
};

const anchors = {
  mochi: 'translate(50 61)',
  cursor: 'translate(46 51) scale(.87)',
  core: 'translate(50 52)',
  orbit: 'translate(50 51)',
};

function Face({ expression }) {
  const eyes = (
    <>
      <ellipse cx="-10" cy="-5" rx="4" ry="5.5" />
      <ellipse cx="10" cy="-5" rx="4" ry="5.5" />
    </>
  );
  const line = (d, strokeWidth = 4) => (
    <path d={d} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" />
  );
  switch (expression) {
    case 'smile':
      return line('M-16 -4Q-11 -13 -5 -4M5 -4Q11 -13 16 -4M-6 5Q0 12 6 5');
    case 'curious':
      return (
        <>
          <path d="M-12-15C-6-15-4-9-4-6C-4-0-7 2-12 2C-17 2-19-2-19-6C-19-11-16-15-12-15ZM10-15C16-15 18-9 18-6C18-1 15 2 10 2C5 2 3-1 3-6C3-11 6-15 10-15Z" />
          <g fill="var(--mascot-pupil, #fff)">
            <ellipse cx="-7" cy="-7" rx="4" ry="5" />
            <ellipse cx="15" cy="-7" rx="4" ry="5" />
          </g>
          <ellipse cx="0" cy="10" rx="4" ry="5" />
        </>
      );
    case 'smirk':
      return (
        <>
          <rect x="-17" y="-5" width="13" height="8" rx="4" />
          <rect x="5" y="-5" width="13" height="8" rx="4" />
          {line('M6 -10Q11 -15 17 -14M0 10Q6 13 11 7')}
        </>
      );
    case 'sparkle':
      return (
        <>
          <path d="M-10-16Q-8-9-2-7Q-8-5-10 2Q-12-5-18-7Q-12-9-10-16ZM-7 7Q0 10 9 7Q8 16 1 16Q-6 16-7 7Z" />
          <circle cx="11" cy="-7" r="5.3" />
        </>
      );
    case 'happy':
      return (
        <>
          {eyes}
          <path d="M-8 6H8Q7 16 0 16Q-7 16-8 6Z" />
        </>
      );
    case 'wink':
      return (
        <>
          <ellipse cx="-10" cy="-5" rx="4" ry="5.5" />
          {line('M6-4Q10-10 15-4M-5 6Q0 12 5 6')}
        </>
      );
    case 'sleep':
      return line('M-15-5Q-10 1-5-5M5-5Q10 1 15-5M-3 9H3');
    case 'focus':
      return <>{line('M-15-8L-6-5M6-5L15-8M-4 8H4', 5)}</>;
    case 'surprise':
      return (
        <>
          {eyes}
          <circle cy="9" r="4.5" />
        </>
      );
    default:
      return (
        <>
          {eyes}
          {line('M-4 8H4')}
        </>
      );
  }
}

export function MascotArtwork({ body, expression, face = 'auto', faceOnly = false }) {
  const darkFace = (faceOnly && face === 'auto' ? 'black' : mascotFace(face, body)) === 'black';
  const ink = 'var(--art-ink, #121212)';
  const foreground = darkFace ? '#121212' : '#fff';
  const background = 'color-mix(in srgb, var(--art-ink, #121212) 40%, #aeb5c0)';
  const faceTransform = faceOnly
    ? 'translate(50 50) scale(1.52)'
    : anchors[body] || 'translate(50 54)';
  return (
    <svg className="mascot-art" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      {!faceOnly && (
        <g fill={ink}>
          {silhouettes[body] && (
            <path d={silhouettes[body]} fill={body === 'cursor' ? background : ink} />
          )}
          {body === 'orbit' && (
            <>
              <ellipse cx="50" cy="57" rx="44" ry="15" fill="none" stroke={ink} strokeWidth="6" />
              <circle cx="50" cy="50" r="32" fill={background} stroke={ink} strokeWidth="5" />
            </>
          )}
          {body === 'mochi' && (
            <path
              fill={background}
              d="M19 69C19 52 35 41 50 41C66 41 82 54 82 69C82 78 71 79 50 79C30 79 19 76 19 69Z"
            />
          )}
          {body === 'core' && (
            <rect
              x="17"
              y="15"
              width="66"
              height="70"
              rx="22"
              fill={background}
              stroke={ink}
              strokeWidth="5"
            />
          )}
        </g>
      )}
      {expression && (
        <g
          transform={faceTransform}
          fill="currentColor"
          style={{
            color: foreground,
            '--mascot-pupil': faceOnly ? '#fff' : body ? background : undefined,
          }}
        >
          <Face expression={expression} />
        </g>
      )}
    </svg>
  );
}
