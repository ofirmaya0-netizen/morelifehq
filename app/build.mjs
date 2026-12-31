// Puts the app's pages together in www/: the site's member page and entry pass, their styles, fonts and pictures, and src/.
// ML_HOME: the server (the live site unless given). ML_TOUR: a member's key; that build shows its own tabs, for pictures only.
import fs from 'node:fs'; import path from 'node:path'; import { build } from 'esbuild';
const here = import.meta.dirname, site = path.join(here, '../site'), www = path.join(here, 'www'), HOME = process.env.ML_HOME || 'https://morelife.events', TOUR = process.env.ML_TOUR || '';
fs.rmSync(www, { recursive: true, force: true }); fs.mkdirSync(www, { recursive: true });
for (const p of ['css/fonts.css', 'css/club.css', 'css/club-app.css', 'css/site.css', 'css/guest.css', 'fonts', 'js/guests.js', 'js/gmap.js', 'js/vendor', 'img/logo.svg', 'img/keys.svg', 'img/photos', 'favicon.svg']) if (fs.existsSync(path.join(site, p))) fs.cpSync(path.join(site, p), path.join(www, p), { recursive: true });
fs.rmSync(path.join(www, 'js/vendor/jsQR.js'), { force: true });
const HEAD = '<link rel="stylesheet" href="/app.css">\n<script src="/native.js"></script>\n</head>';
const page = (from, to, edits) => {
  let s = fs.readFileSync(from, 'utf8');
  for (const [a, b, n] of edits.concat([['</head>', HEAD, 1]])) { const k = s.split(a).length - 1; if (n ? k !== n : !k) throw new Error(path.basename(from) + ': expected ' + (n || 'some') + ' of "' + a + '", found ' + k); s = s.split(a).join(b); }
  fs.writeFileSync(path.join(www, to), s);
};
// a code or a link made in the app must carry the site's address, not the app's
page(path.join(site, 'member.html'), 'member.html', [['<link rel="stylesheet" href="/css/club-desk.css" media="(min-width: 1024px)">\n', '', 1], ['location.origin', 'MLApp.home'], ["mf.rel = 'manifest'; mf.href = '/api/public/club/manifest?t=' + encodeURIComponent(t); document.head.appendChild(mf);", '', 1], ["history.replaceState(null, '', '/member?t='", "history.replaceState(null, '', '/member.html?t='", 1]]);
page(path.join(site, 'pass.html'), 'pass.html', [['location.origin', 'MLApp.home'], ['initial-scale=1"', 'initial-scale=1, viewport-fit=cover"', 1]]);
page(path.join(here, 'src/start.html'), 'index.html', []);
fs.copyFileSync(path.join(here, 'src/app.css'), path.join(www, 'app.css'));
await build({ entryPoints: [path.join(here, 'src/native.js')], outfile: path.join(www, 'native.js'), bundle: true, format: 'iife', minify: true, target: 'safari16', define: { __HOME__: JSON.stringify(HOME), __TOUR__: JSON.stringify(TOUR) } });
console.log('www ready · ' + HOME + (TOUR ? ' · tour' : ''));
