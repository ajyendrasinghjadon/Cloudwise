'use strict';

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(status).json(data);
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise(function (resolve, reject) {
    // Vercel may already parse the JSON body for us.
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    if (typeof req.body === 'string' && req.body.trim()) {
      try { return resolve(JSON.parse(req.body)); } catch (e) { return reject(e); }
    }
    let raw = '';
    req.on('data', function (chunk) {
      raw += chunk;
      if (raw.length > 1000000) req.destroy(); // 1 MB safety limit
    });
    req.on('end', function () {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function queryParam(req, name) {
  try {
    const url = new URL(req.url, 'http://localhost');
    return url.searchParams.get(name);
  } catch (e) {
    return null;
  }
}

module.exports = { sendJson: sendJson, readJsonBody: readJsonBody, queryParam: queryParam };
