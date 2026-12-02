// Builds a single self-contained copy of styleguide.html for review as a hosted page.
// Swaps the self-hosted font imports for Google Fonts and inlines keyring.css.
// The live site never uses this; it self-hosts fonts via Vite.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const html = readFileSync('styleguide.html', 'utf8');
const css = readFileSync('src/styles/keyring.css', 'utf8');
const fonts =
  '<link rel="preconnect" href="https://fonts.googleapis.com">\n' +
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&family=Figtree:wght@400..800&display=swap">';

let out = html
  .replace(/<!--KEYRING:STYLES-->[\s\S]*?<!--\/KEYRING:STYLES-->/, `${fonts}\n<style>\n${css}\n</style>`)
  // The host wraps the page in its own document skeleton.
  .replace(/<!doctype html>\s*/i, '')
  .replace(/<\/?html[^>]*>\s*/gi, '')
  .replace(/<\/?head>\s*/gi, '')
  .replace(/<\/?body>\s*/gi, '')
  .replace(/<meta charset[^>]*>\s*/i, '')
  .replace(/<meta name="viewport"[^>]*>\s*/i, '');

mkdirSync('build', { recursive: true });
writeFileSync('build/keyring-styleguide.html', out);
console.log('wrote build/keyring-styleguide.html', out.length, 'bytes');
