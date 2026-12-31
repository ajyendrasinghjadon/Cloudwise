'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const health = require('./api/health');
const estimate = require('./api/estimate');
const scenarios = require('./api/scenarios');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function serveFile(res, filePath) {
  fs.readFile(filePath, function (err, data) {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(function (req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  if (pathname === '/health' || pathname === '/api/health') return health(req, res);
  if (pathname === '/api/estimate') return estimate(req, res);
  if (pathname === '/api/scenarios') return scenarios(req, res);

  if (pathname.indexOf('/scenario/') === 0 || pathname === '/') {
    return serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
  }

  const safePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (safePath.indexOf(PUBLIC_DIR) !== 0) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }
  return serveFile(res, safePath);
});

const port = process.env.PORT || 3000;
server.listen(port, function () {
  console.log('CloudWise running at http://localhost:' + port);
});
