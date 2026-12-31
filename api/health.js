'use strict';
// GET /health  (vercel.json rewrites /health to this file)
// Evaluators check this to confirm the app is live and built from the repo.
const { sendJson } = require('../lib/http');

module.exports = function handler(req, res) {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA || '';
  sendJson(res, 200, {
    roll_no: '2500320100116',
    problem: 2,
    commit: sha ? sha.slice(0, 7) : 'local'
  });
};
