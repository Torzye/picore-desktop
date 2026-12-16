export const mascotBodies = {
  mochi: '麻薯',
  cursor: '圆角光标',
  core: '方脑袋',
  orbit: '行星',
};

export function mascotFace(face, body) {
  if (face === 'black' || face === 'white') return face;
  return body === 'mochi' || body === 'core' ? 'black' : 'white';
}

export const mascotExpressions = {
  smile: '弯眼笑',
  curious: '侧眼惊讶',
  smirk: '挑眉坏笑',
  sparkle: '星眼大笑',
};

export const legacyExpressions = {
  neutral: '自然',
  happy: '开心',
  wink: '眨眼',
  sleep: '睡觉',
  focus: '专注',
  surprise: '惊讶',
};
