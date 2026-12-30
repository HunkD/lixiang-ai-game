import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = path.join(projectRoot, 'site');
const maxRawBytes = 200 * 1024;
const maxGzipBytes = 48 * 1024;
const maxFiles = 12;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.name === '.DS_Store') return [];
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const files = walk(siteDir).sort();
const contents = files.map((file) => ({
  file,
  relative: path.relative(projectRoot, file),
  buffer: fs.readFileSync(file),
}));
const totalRaw = contents.reduce((sum, item) => sum + item.buffer.length, 0);
const totalGzip = contents.reduce((sum, item) => sum + gzipSync(item.buffer, { level: 9 }).length, 0);

test('deployable front end stays inside its raw and compressed size budget', () => {
  assert.ok(
    totalRaw <= maxRawBytes,
    `site is ${totalRaw} raw bytes; budget is ${maxRawBytes}`,
  );
  assert.ok(
    totalGzip <= maxGzipBytes,
    `site is ${totalGzip} gzip bytes; budget is ${maxGzipBytes}`,
  );
  assert.ok(files.length <= maxFiles, `site has ${files.length} files; budget is ${maxFiles}`);
  assert.ok(totalRaw > 0 && totalGzip > 0);
});

test('runtime ships only static files with no backend or third-party endpoints', () => {
  for (const item of contents) {
    assert.match(item.relative, /^site\//);
    assert.ok(
      !/\.(png|jpe?g|webp|gif|mp3|wav|ogg|woff2?|ttf|otf)$/i.test(item.file),
      `unexpected binary asset: ${item.relative}`,
    );
  }

  const textFiles = contents.filter((item) => /\.(html|css|js|svg)$/.test(item.file));
  for (const item of textFiles) {
    const text = item.buffer.toString('utf8');
    // The SVG namespace is an identifier, never fetched. Everything else must
    // stay local so the page never needs a backend or a CDN.
    const urls = (text.match(/https?:\/\/[^\s"'<>]+/g) || []).filter(
      (url) => url !== 'http://www.w3.org/2000/svg',
    );
    assert.deepEqual(urls, [], `external URL in ${item.relative}: ${urls.join(', ')}`);
    assert.doesNotMatch(
      text,
      /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b|navigator\.serviceWorker/,
      `network or service-worker API in ${item.relative}`,
    );
  }

  const html = fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<script[^>]+src=["']https?:/i);
  assert.doesNotMatch(html, /<link[^>]+href=["']https?:/i);
});

test('source and runtime answer stay separated: docs and screenshots are not part of site', () => {
  assert.ok(!files.some((file) => file.includes(`${path.sep}docs${path.sep}`)));
  assert.ok(!files.some((file) => file.includes(`${path.sep}node_modules${path.sep}`)));
  assert.ok(files.some((file) => file.endsWith(path.join('site', 'index.html'))));
  assert.ok(files.some((file) => file.endsWith(path.join('site', 'src', 'wave-core.js'))));
});
