import { createServer } from 'http';
import { readFile } from 'fs/promises';
import { extname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PORT = 3000;

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mjs': 'application/javascript',
  '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',
};

const server = createServer(async (req, res) => {
  let urlPath = req.url.split('?')[0];
  // Same as the rewrites in vercel.json: the tracking page lives on the booking page.
  if (urlPath === '/track') urlPath = '/book.html';
  let filePath = join(__dirname, urlPath === '/' ? 'index.html' : urlPath);

  // If no extension, try adding .html (mimic Vercel cleanUrls)
  if (!extname(filePath)) {
    filePath += '.html';
  }

  try {
    const content = await readFile(filePath);
    const ext = extname(filePath).toLowerCase();
    const contentType = mimeTypes[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404 Not Found');
  }
});

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
