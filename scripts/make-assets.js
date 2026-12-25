/* Regenerates every SVG asset: npm run assets */
const fs = require('fs');
const path = require('path');
const out = (f, s) => fs.writeFileSync(path.join(__dirname, '../public/assets', f), s);
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const gold = id => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b3"/><stop offset=".45" stop-color="#d4af37"/><stop offset="1" stop-color="#8a6a14"/></linearGradient>`;

/* Suit shapes drawn as paths on a 100x100 box, so they look the same on every device. */
const SHAPES = {
  spades: '<path d="M50 4C36 26 8 38 8 62c0 20 24 27 38 13-1 9-5 15-11 21h30c-6-6-10-12-11-21 14 14 38 7 38-13C92 38 64 26 50 4z"/>',
  hearts: '<path d="M50 93C26 72 6 55 6 32 6 17 17 7 30 7c9 0 16 5 20 13 4-8 11-13 20-13 13 0 24 10 24 25 0 23-20 40-44 61z"/>',
  clubs: '<circle cx="50" cy="28" r="22"/><circle cx="27" cy="60" r="22"/><circle cx="73" cy="60" r="22"/><path d="M45 45h10l2 22c1 14 5 22 10 29H33c5-7 9-15 10-29z"/>',
  diamonds: '<path d="M50 3C62 22 74 36 90 50 74 64 62 78 50 97 38 78 26 64 10 50 26 36 38 22 50 3z"/>'
};
const COLOR = { spades: '#141a2e', clubs: '#141a2e', hearts: '#c01f33', diamonds: '#c01f33' };
const at = (suit, x, y, size) => `<g fill="${COLOR[suit]}" transform="translate(${x} ${y}) scale(${size / 100})">${SHAPES[suit]}</g>`;

for (const suit of Object.keys(SHAPES)) {
  out(`cards/${suit}.svg`, svg(200, 290, `<defs>${gold('g')}</defs>
<rect x="3" y="3" width="194" height="284" rx="18" fill="#fbf6e6" stroke="url(#g)" stroke-width="6"/>
<rect x="14" y="14" width="172" height="262" rx="10" fill="none" stroke="#c9a53a" stroke-width="1.5"/>
${at(suit, 22, 22, 36)}<g transform="rotate(180 100 145)">${at(suit, 22, 22, 36)}</g>
${at(suit, 48, 93, 104)}`));
}

const lattice = Array.from({ length: 19 }, (_, i) => {
  const o = i * 28 - 252;
  return `<path d="M${o} 0l290 290M${o + 290} 0L${o} 290" stroke="#d4af37" stroke-opacity=".28" fill="none"/>`;
}).join('');
out('cards/back.svg', svg(200, 290, `<defs>${gold('g')}<clipPath id="c"><rect x="14" y="14" width="172" height="262" rx="10"/></clipPath></defs>
<rect x="3" y="3" width="194" height="284" rx="18" fill="#0a0d18" stroke="url(#g)" stroke-width="6"/>
<g clip-path="url(#c)">${lattice}</g>
<rect x="14" y="14" width="172" height="262" rx="10" fill="none" stroke="url(#g)" stroke-width="2"/>
<circle cx="100" cy="145" r="60" fill="#0b1026" stroke="url(#g)" stroke-width="4"/>
<text x="100" y="152" text-anchor="middle" font-family="Georgia,serif" font-size="52" font-weight="bold" fill="url(#g)">16</text>
<text x="100" y="178" text-anchor="middle" font-family="Georgia,serif" font-size="18" letter-spacing="3" fill="url(#g)">PATTI</text>`));

out('logo/logo.svg', svg(420, 200, `<defs>${gold('g')}</defs>
<g transform="translate(150 6) scale(.3)">${at('spades', 0, 0, 100).replace('#141a2e', '#d4af37')}${at('hearts', 100, 0, 100)}${at('clubs', 200, 0, 100).replace('#141a2e', '#d4af37')}${at('diamonds', 300, 0, 100)}</g>
<text x="210" y="112" text-anchor="middle" font-family="Georgia,serif" font-size="92" font-weight="bold" fill="url(#g)">16</text>
<text x="215" y="170" text-anchor="middle" font-family="Georgia,serif" font-size="54" letter-spacing="10" fill="url(#g)">PATTI</text>
<path d="M60 188h300" stroke="url(#g)" stroke-width="2"/>`));

/* Eight avatars: same face, different colours and accessories. */
const BG = ['#1d3a6e', '#6e1d33', '#1d6e50', '#5a2d82', '#8a5a14', '#14707a', '#7a2f14', '#2f3550'];
const SKIN = ['#f1c7a3', '#c98d65', '#8d5a3b', '#e6b08a', '#a86f4a', '#f3d2b3', '#76492f', '#d9a078'];
const HAT = [
  '<path d="M24 38c2-30 50-30 52 0-16-10-36-10-52 0z" fill="#111"/>',
  '<path d="M26 30l6-22 12 14 6-18 6 18 12-14 6 22z" fill="#e8c45a"/>',
  '<path d="M22 45C16 8 84 8 78 45L72 70 68 36C56 30 40 30 32 36l-4 34z" fill="#2b1a12"/>',
  '<path d="M20 36h60v-8c-10-20-50-20-60 0z" fill="#c01f33"/>',
  '<path d="M25 40c0-32 55-32 50 0-8-18-30-6-50 0z" fill="#d4af37"/>',
  '<circle cx="50" cy="14" r="10" fill="#111"/><path d="M25 40c2-28 48-28 50 0-16-12-34-12-50 0z" fill="#111"/>',
  '<path d="M22 40C22 2 78 2 78 40c-18-8-38-8-56 0z" fill="#e9e4d4"/>',
  '<path d="M26 36l8-16 10 6 8-12 6 12 14-4 2 16c-14-8-34-8-48-2z" fill="#6b3b17"/>'
];
BG.forEach((bg, i) => out(`avatars/avatar-${i}.svg`, svg(100, 100, `<circle cx="50" cy="50" r="50" fill="${bg}"/>
<path d="M18 92c4-30 60-30 64 0-18 11-46 11-64 0z" fill="#0b1026"/>
<circle cx="50" cy="47" r="24" fill="${SKIN[i]}"/>
<circle cx="41" cy="47" r="3" fill="#151515"/><circle cx="59" cy="47" r="3" fill="#151515"/>
<path d="M41 58q9 7 18 0" stroke="#151515" stroke-width="3" fill="none" stroke-linecap="round"/>${HAT[i]}
<circle cx="50" cy="50" r="48" fill="none" stroke="#d4af37" stroke-width="3"/>`)));
