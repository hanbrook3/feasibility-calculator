/* src → index.html 한 파일. 외부 CDN 없이 오프라인에서도 열린다. */
import { build } from 'esbuild';
import fs from 'node:fs';
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const r = await build({ entryPoints: ['src/app.jsx'], bundle: true, minify: true, write: false, format: 'iife', jsx: 'automatic', charset: 'utf8', target: 'es2020',
  alias: { exceljs: './node_modules/exceljs/dist/exceljs.min.js' },
  define: { 'process.env.NODE_ENV': '"production"', __VERSION__: JSON.stringify(version) } });
const js = r.outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const css = fs.readFileSync('src/style.css', 'utf8');
fs.writeFileSync('index.html', `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>공동주택 규모검토·설계개요</title><style>${css}</style></head>
<body><div id="root"></div><script>${js}</script></body></html>
`);
console.log('index.html', Math.round(fs.statSync('index.html').size / 1024), 'KB');
