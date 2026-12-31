'use strict';
// POST /api/estimate
// Body: workload JSON (users, traffic[24], storageGb, dataOutGb,
//       osControl, dataOnCampus, readyMadeAvailable, sharedByManyOrgs)
// Returns: recommendation, all 5 monthly costs with compute/storage/
//          transfer split, elasticity simulation, mixed plan, break-even.
const { estimate } = require('../lib/cloudwise');
const { sendJson, readJsonBody } = require('../lib/http');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Use POST /api/estimate with a JSON workload body.' });
  }
  try {
    const body = await readJsonBody(req);
    return sendJson(res, 200, estimate(body));
  } catch (e) {
    return sendJson(res, 400, { error: 'Invalid JSON body: ' + e.message });
  }
};
