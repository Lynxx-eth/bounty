// Writes public/favicon.svg from the shared logo paths. Run: node scripts/gen-favicon.mjs
import { writeFileSync } from 'node:fs';
import { logoSVG } from '../src/js/core/logo.js';
const svg = logoSVG({ size: 64 })
  .replace('<svg class="bmark"', '<svg xmlns="http://www.w3.org/2000/svg"')
  .replace(/ role="img" aria-label="BOUNTY"/, '')
  .replace('<g >', '<rect x="4" y="0" width="167" height="150" rx="36" fill="#030714"/><g transform="translate(8 6) scale(.9)">');
writeFileSync(new URL('../public/favicon.svg', import.meta.url), svg);
console.log('favicon written');
