'use strict';
var TEMPLATES = {
  collegeErp:   [5,3,2,2,2,5,20,60,140,220,260,240,180,200,230,210,150,90,60,40,30,20,12,8],
  foodDelivery: [15,8,5,3,3,5,15,35,60,80,120,220,320,260,140,90,110,180,300,380,340,220,110,45],
  ecommerce:    [40,30,25,20,20,30,60,120,220,340,460,560,620,580,520,500,540,600,660,620,480,320,180,90],
  steadyOffice: [10,8,8,8,10,15,40,90,150,170,180,175,140,165,180,170,150,110,70,40,25,18,14,12]
};
var TEMPLATE_NAMES = {
  collegeErp: 'College ERP', foodDelivery: 'Food delivery',
  ecommerce: 'E-commerce sale day', steadyOffice: 'Steady office app'
};

function $(id) { return document.getElementById(id); }

function rupees(n) {
  return '₹' + Math.round(n).toLocaleString('en-IN');
}
function hourLabel(h) {
  var suffix = h < 12 ? 'AM' : 'PM';
  var hour12 = h % 12 === 0 ? 12 : h % 12;
  return hour12 + ' ' + suffix;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function setTraffic(values, label) {
  $('traffic').value = values.join(', ');
  updateTrafficHint(label);
}
function parseTraffic() {
  return $('traffic').value.split(/[\s,]+/).filter(Boolean).map(Number);
}
function updateTrafficHint(label) {
  var values = parseTraffic();
  var valid = values.length === 24 && values.every(function (v) { return Number.isFinite(v) && v >= 0; });
  $('trafficHint').textContent = valid
    ? (label ? label + ' template loaded. ' : '') +
      '24 values ✓ · peak ' + Math.max.apply(null, values) + ' req/s · average ' +
      Math.round(values.reduce(function (a, b) { return a + b; }, 0) / 24) + ' req/s'
    : 'Please enter exactly 24 numbers (one per hour). You have ' + values.length + '.';
  return valid;
}

function readWorkload() {
  return {
    name: $('name').value.trim() || 'My scenario',
    users: Number($('users').value),
    traffic: parseTraffic(),
    storageGb: Number($('storageGb').value),
    dataOutGb: Number($('dataOutGb').value),
    osControl: $('osControl').checked,
    dataOnCampus: $('dataOnCampus').checked,
    readyMadeAvailable: $('readyMadeAvailable').checked,
    sharedByManyOrgs: $('sharedByManyOrgs').checked
  };
}

function fillForm(w) {
  $('name').value = w.name || 'My scenario';
  $('users').value = w.users;
  $('storageGb').value = w.storageGb;
  $('dataOutGb').value = w.dataOutGb;
  $('osControl').checked = !!w.osControl;
  $('dataOnCampus').checked = !!w.dataOnCampus;
  $('readyMadeAvailable').checked = !!w.readyMadeAvailable;
  $('sharedByManyOrgs').checked = !!w.sharedByManyOrgs;
  setTraffic(w.traffic);
}

function validate(w) {
  if (!Number.isFinite(w.users) || w.users < 0) return 'Users must be 0 or more.';
  if (w.traffic.length !== 24 || w.traffic.some(function (v) { return !Number.isFinite(v) || v < 0; })) {
    return 'Traffic needs exactly 24 numbers (requests per second for each hour). Pick a template if unsure.';
  }
  if (!Number.isFinite(w.storageGb) || w.storageGb < 0) return 'Storage must be 0 or more GB.';
  if (!Number.isFinite(w.dataOutGb) || w.dataOutGb < 0) return 'Data out must be 0 or more GB.';
  return '';
}

// ---------- API calls ----------
function postJson(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then(function (r) {
    return r.json().then(function (data) {
      if (!r.ok) throw new Error(data.error || ('Request failed: ' + r.status));
      return data;
    });
  });
}
function estimate(workload) { return postJson('/api/estimate', workload); }

// ---------- Rendering results ----------
var lastEstimate = null;

function render(result) {
  lastEstimate = result;
  $('results').hidden = false;

  $('recService').textContent = result.recommendation.serviceModel;
  $('recDeployment').textContent = result.recommendation.deploymentModel;
  $('recReasons').innerHTML = result.recommendation.reasons.map(function (r) {
    return '<li>' + escapeHtml(r) + '</li>';
  }).join('');

  var tbody = $('costTable').querySelector('tbody');
  tbody.innerHTML = result.monthlyCosts.map(function (o) {
    var included = (o.id === 'saas' || o.id === 'onpremise');
    return '<tr' + (o.isCheapest ? ' class="cheapest"' : '') + '>' +
      '<td>' + escapeHtml(o.name) +
        (o.isCheapest ? '<span class="cheapest-tag">CHEAPEST</span>' : '') + '</td>' +
      '<td>' + escapeHtml(o.detail) + '</td>' +
      '<td class="num">' + rupees(o.compute) + '</td>' +
      '<td class="num">' + (included ? '₹0 · included' : rupees(o.storage)) + '</td>' +
      '<td class="num">' + (included ? '₹0 · included' : rupees(o.transfer)) + '</td>' +
      '<td class="num"><strong>' + rupees(o.total) + '</strong></td></tr>';
  }).join('');

  var e = result.elasticity;
  $('elasticSummary').innerHTML =
    'Using <strong>' + escapeHtml(e.vmSize) + '</strong> (' + e.capacityRps +
    ' req/s each, usable ' + Math.round(e.capacityRps * 0.7) + ' req/s at 70% target utilisation). ' +
    'Elastic scaling uses <strong>' + e.elasticInstanceHoursPerDay + ' instance-hours/day</strong>; ' +
    'fixed peak provisioning would run ' + e.fixedPeakInstances + ' instances all day = <strong>' +
    e.fixedInstanceHoursPerDay + ' instance-hours/day</strong>.';
  $('wasteStat').textContent = e.overProvisioningWastePercent + '%';
  $('savedStat').textContent = rupees(e.moneySavedPerMonth) + ' / month';
  $('peakStat').textContent = e.fixedPeakInstances + ' instances';

  $('breachList').innerHTML = e.slaBreachHours.length
    ? e.slaBreachHours.map(function (b) {
        return '<li><strong>' + hourLabel(b.hour) + '</strong> — traffic ' + b.trafficRps +
          ' req/s needs ' + b.instancesNeeded + ' instances, but only ' + b.instancesAvailable +
          ' are available because of the 1-hour scale-up delay.</li>';
      }).join('')
    : '<li class="ok">No SLA breach hours — traffic never jumps faster than instances can start.</li>';

  drawElasticChart(e);

  var m = result.mixedPlan;
  $('mixedSummary').innerHTML =
    'Cheapest mix found automatically: reserve <strong>' + m.reservedBaseInstances +
    '</strong> × ' + escapeHtml(m.vmSize) + ' for the base load (' + rupees(m.reservedCost) +
    '/month) and run peaks on-demand (' + rupees(m.onDemandCost) + '/month). ' +
    'Total <strong>' + rupees(m.total) + '/month</strong> including storage and transfer — saves <strong>' +
    rupees(m.savingVsPureOnDemand) + '/month</strong> versus pure on-demand compute (' +
    rupees(m.pureOnDemandCompute) + ').';

  var be = result.breakEven;
  $('breakEvenSummary').innerHTML =
    'Cheapest cloud: <strong>' + escapeHtml(be.cheapestCloudOption) + '</strong> at ' +
    rupees(be.cheapestCloudMonthly) + '/month. On-premise: ' + be.onPremiseServers +
    ' server(s), ' + rupees(be.onPremiseUpfront) + ' upfront + ' + rupees(be.onPremiseMonthlyUpkeep) +
    '/month upkeep. <strong>' + escapeHtml(be.verdict) + '</strong>';
  drawBreakEvenChart(be);
}

// ---------- Charts (plain canvas, no chart library) ----------
function setupCanvas(canvas) {
  var ratio = window.devicePixelRatio || 1;
  var width = canvas.width, height = canvas.height;
  canvas.width = width * ratio; canvas.height = height * ratio;
  var ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.font = '12px system-ui, sans-serif';
  return { ctx: ctx, width: width, height: height };
}

function drawElasticChart(e) {
  var canvas = $('elasticChart');
  canvas.width = 960; canvas.height = 340;
  var s = setupCanvas(canvas), ctx = s.ctx;
  var padL = 44, padR = 14, padT = 18, padB = 36;
  var plotW = s.width - padL - padR, plotH = s.height - padT - padB;
  var maxY = Math.max(e.fixedPeakInstances, 1);
  var slot = plotW / 24, barW = slot * 0.62;
  var breachHours = {};
  e.slaBreachHours.forEach(function (b) { breachHours[b.hour] = true; });

  // Gridlines + y labels
  ctx.strokeStyle = '#dbe7f3'; ctx.fillStyle = '#5b6b7c'; ctx.lineWidth = 1;
  var steps = Math.min(maxY, 6);
  for (var i = 0; i <= steps; i++) {
    var value = Math.round((maxY / steps) * i);
    var y = padT + plotH - (value / maxY) * plotH;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillText(String(value), padL - 7, y + 4);
  }
  ctx.textAlign = 'left'; ctx.fillText('instances', padL, 12);

  // Bars: instances needed each hour
  e.instancesNeededPerHour.forEach(function (n, h) {
    var barH = (n / maxY) * plotH;
    var x = padL + h * slot + (slot - barW) / 2;
    var y = padT + plotH - barH;
    ctx.fillStyle = '#2f7fc4';
    ctx.fillRect(x, y, barW, barH);
    if (breachHours[h]) {
      ctx.fillStyle = '#b3261e';
      ctx.beginPath(); ctx.arc(x + barW / 2, y - 8, 5, 0, Math.PI * 2); ctx.fill();
    }
    if (h % 3 === 0) {
      ctx.fillStyle = '#5b6b7c'; ctx.textAlign = 'center';
      ctx.fillText(hourLabel(h), padL + h * slot + slot / 2, s.height - 14);
    }
  });

  // Dashed line: fixed provisioning for the peak
  var peakY = padT + plotH - (e.fixedPeakInstances / maxY) * plotH;
  ctx.strokeStyle = '#e07b24'; ctx.lineWidth = 2.5; ctx.setLineDash([8, 6]);
  ctx.beginPath(); ctx.moveTo(padL, peakY); ctx.lineTo(padL + plotW, peakY); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#e07b24'; ctx.textAlign = 'right';
  ctx.fillText('fixed peak = ' + e.fixedPeakInstances, padL + plotW, peakY - 7);
}

function drawBreakEvenChart(be) {
  var canvas = $('breakEvenChart');
  canvas.width = 460; canvas.height = 240;
  var s = setupCanvas(canvas), ctx = s.ctx;
  var padL = 58, padR = 12, padT = 14, padB = 30;
  var plotW = s.width - padL - padR, plotH = s.height - padT - padB;
  var data = be.cumulativeByMonth;
  var maxY = Math.max(data[60].cloudCumulative, data[60].onPremiseCumulative, 1);

  ctx.strokeStyle = '#dbe7f3'; ctx.fillStyle = '#5b6b7c'; ctx.lineWidth = 1;
  for (var i = 0; i <= 4; i++) {
    var value = (maxY / 4) * i;
    var y = padT + plotH - (value / maxY) * plotH;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText('₹' + Math.round(value / 100000) + 'L', padL - 6, y + 4);
  }
  [0, 12, 24, 36, 48, 60].forEach(function (m) {
    ctx.textAlign = 'center';
    ctx.fillText('m' + m, padL + (m / 60) * plotW, s.height - 10);
  });

  function line(key, color) {
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.beginPath();
    data.forEach(function (point, idx) {
      var x = padL + (point.month / 60) * plotW;
      var y = padT + plotH - (point[key] / maxY) * plotH;
      if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
  line('cloudCumulative', '#2f7fc4');
  line('onPremiseCumulative', '#e07b24');

  if (be.breakEvenMonth) {
    var bx = padL + (be.breakEvenMonth / 60) * plotW;
    ctx.strokeStyle = '#137547'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(bx, padT); ctx.lineTo(bx, padT + plotH); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#137547'; ctx.textAlign = 'center';
    ctx.fillText('break-even m' + be.breakEvenMonth, bx, padT + 2);
  }
}

// ---------- Saved scenarios (cloud DB + local list cache) ----------
var STORAGE_KEY = 'cloudwise-scenarios';
var savedScenarios = [];

function loadLocalSaved() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
  catch (e) { return []; }
}
function storeLocalSaved() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(savedScenarios)); } catch (e) { /* private mode */ }
}

function renderSaved() {
  var list = $('savedList');
  if (!savedScenarios.length) {
    list.innerHTML = '<p class="hint">No saved scenarios yet — fill the form and press “Save scenario”.</p>';
  } else {
    list.innerHTML = savedScenarios.map(function (s, i) {
      var url = window.location.origin + '/scenario/' + s.id;
      return '<div class="saved-item"><div class="grow"><strong>' + escapeHtml(s.name) + '</strong><br>' +
        '<a href="/scenario/' + encodeURIComponent(s.id) + '">' + escapeHtml(url) + '</a></div>' +
        '<button type="button" class="btn chip" data-load="' + i + '">Load</button>' +
        '<button type="button" class="btn chip" data-copy="' + i + '">Copy link</button>' +
        '<button type="button" class="btn chip" data-delete="' + i + '">Delete</button></div>';
    }).join('');
  }
  var options = savedScenarios.map(function (s, i) {
    return '<option value="' + i + '">' + escapeHtml(s.name) + '</option>';
  }).join('');
  $('compareA').innerHTML = options;
  $('compareB').innerHTML = options;
  if (savedScenarios.length > 1) $('compareB').selectedIndex = 1;
}

function refreshSavedFromServer() {
  savedScenarios = loadLocalSaved();
  renderSaved();
  // If a cloud database is configured, merge in scenarios saved there.
  fetch('/api/scenarios').then(function (r) { return r.json(); }).then(function (data) {
    if (data.scenarios && data.scenarios.length) {
      var known = {};
      savedScenarios.forEach(function (s) { known[s.id] = true; });
      data.scenarios.forEach(function (s) {
        if (!known[s.id]) savedScenarios.push(s);
      });
      storeLocalSaved();
      renderSaved();
    }
  }).catch(function () { /* offline / fallback mode: local list is enough */ });
}

function saveScenario() {
  var workload = readWorkload();
  var problem = validate(workload);
  if (problem) { $('formError').textContent = problem; return; }
  $('formError').textContent = '';
  $('saveHint').textContent = 'Saving…';
  postJson('/api/scenarios', { name: workload.name, workload: workload })
    .then(function (data) {
      savedScenarios = savedScenarios.filter(function (s) { return s.id !== data.id; });
      savedScenarios.unshift({
        id: data.id, name: workload.name, workload: workload,
        createdAt: new Date().toISOString()
      });
      storeLocalSaved();
      renderSaved();
      var url = window.location.origin + data.url;
      $('saveHint').innerHTML = '✅ Saved (' +
        (data.storage === 'neon-postgres' ? 'cloud database' : 'stateless shareable link') +
        '). Share this link: <a href="' + escapeHtml(data.url) + '">' + escapeHtml(url) + '</a>';
    })
    .catch(function (err) { $('saveHint').textContent = 'Could not save: ' + err.message; });
}

function compareScenarios() {
  var a = savedScenarios[Number($('compareA').value)];
  var b = savedScenarios[Number($('compareB').value)];
  if (!a || !b) { $('compareTable').innerHTML = '<tr><td>Save at least two scenarios first.</td></tr>'; return; }
  $('compareTable').innerHTML = '<tr><td>Comparing…</td></tr>';
  Promise.all([estimate(a.workload), estimate(b.workload)]).then(function (results) {
    var ra = results[0], rb = results[1];
    function cost(r, id) {
      var found = r.monthlyCosts.filter(function (o) { return o.id === id; })[0];
      return rupees(found.total);
    }
    var rows = [
      ['Users', ra.workload.users, rb.workload.users],
      ['Peak traffic (req/s)', ra.recommendation.peakRps, rb.recommendation.peakRps],
      ['Storage (GB)', ra.workload.storageGb, rb.workload.storageGb],
      ['Data out (GB/month)', ra.workload.dataOutGb, rb.workload.dataOutGb],
      ['Recommendation',
        ra.recommendation.serviceModel + ' + ' + ra.recommendation.deploymentModel,
        rb.recommendation.serviceModel + ' + ' + rb.recommendation.deploymentModel],
      ['On-demand IaaS / month', cost(ra, 'ondemand'), cost(rb, 'ondemand')],
      ['Reserved IaaS / month', cost(ra, 'reserved'), cost(rb, 'reserved')],
      ['PaaS / month', cost(ra, 'paas'), cost(rb, 'paas')],
      ['SaaS / month', cost(ra, 'saas'), cost(rb, 'saas')],
      ['On-premise / month', cost(ra, 'onpremise'), cost(rb, 'onpremise')],
      ['Mixed plan / month', rupees(ra.mixedPlan.total), rupees(rb.mixedPlan.total)],
      ['Over-provisioning waste', ra.elasticity.overProvisioningWastePercent + '%',
        rb.elasticity.overProvisioningWastePercent + '%'],
      ['Saved by scaling / month', rupees(ra.elasticity.moneySavedPerMonth),
        rupees(rb.elasticity.moneySavedPerMonth)],
      ['SLA breach hours', ra.elasticity.slaBreachHours.length, rb.elasticity.slaBreachHours.length]
    ];
    $('compareTable').innerHTML =
      '<thead><tr><th></th><th>' + escapeHtml(a.name) + '</th><th>' + escapeHtml(b.name) + '</th></tr></thead>' +
      '<tbody>' + rows.map(function (row) {
        return '<tr><th>' + escapeHtml(row[0]) + '</th><td>' + escapeHtml(row[1]) +
          '</td><td>' + escapeHtml(row[2]) + '</td></tr>';
      }).join('') + '</tbody>';
  }).catch(function (err) {
    $('compareTable').innerHTML = '<tr><td>Comparison failed: ' + escapeHtml(err.message) + '</td></tr>';
  });
}

function parsePlainEnglish(text) {
  var t = ' ' + text.toLowerCase() + ' ';
  var found = [];
  function numberBefore(words) {
    for (var i = 0; i < words.length; i++) {
      var match = t.match(new RegExp('([\\d,]+)\\s*(?:gb\\s*)?(?:of\\s*)?' + words[i]));
      if (match) return Number(match[1].replace(/,/g, ''));
    }
    return null;
  }
  var users = numberBefore(['users', 'students', 'customers', 'people']);
  if (users !== null) { $('users').value = users; found.push(users + ' users'); }

  var storage = t.match(/([\d,]+)\s*gb\s*(?:of\s*)?(?:storage|space|data stored)/) ||
                t.match(/storage[^0-9]*([\d,]+)\s*gb/);
  if (storage) { $('storageGb').value = Number(storage[1].replace(/,/g, '')); found.push(storage[1] + ' GB storage'); }

  var dataOut = t.match(/([\d,]+)\s*gb\s*(?:of\s*)?(?:data out|transfer|bandwidth|download)/) ||
                t.match(/(?:data out|transfer|bandwidth)[^0-9]*([\d,]+)\s*gb/);
  if (dataOut) { $('dataOutGb').value = Number(dataOut[1].replace(/,/g, '')); found.push(dataOut[1] + ' GB data out'); }

  var template = null;
  if (/food|restaurant|delivery/.test(t)) template = 'foodDelivery';
  else if (/college|erp|student|university|campus app/.test(t)) template = 'collegeErp';
  else if (/shop|e-?commerce|sale|store/.test(t)) template = 'ecommerce';
  else if (/office|steady|internal/.test(t)) template = 'steadyOffice';
  if (template) { setTraffic(TEMPLATES[template], TEMPLATE_NAMES[template]); found.push(TEMPLATE_NAMES[template] + ' traffic'); }

  if (/on campus|stay on campus|inside campus|private data|sensitive/.test(t)) {
    $('dataOnCampus').checked = true; found.push('data must stay on campus');
  }
  if (/os control|own os|custom os|install my own|root access|kernel/.test(t)) {
    $('osControl').checked = true; found.push('OS-level control');
  }
  if (/ready.?made|already exists|existing software|off.the.shelf/.test(t)) {
    $('readyMadeAvailable').checked = true; found.push('ready-made software exists');
  }
  if (/multiple colleges|many colleges|shared|several organisations|several organizations/.test(t)) {
    $('sharedByManyOrgs').checked = true; found.push('shared by many organisations');
  }
  return found;
}

// ---------- Wire everything up ----------
function runEstimate(scroll) {
  var workload = readWorkload();
  var problem = validate(workload);
  if (problem) { $('formError').textContent = problem; return; }
  $('formError').textContent = '';
  estimate(workload).then(function (result) {
    render(result);
    if (scroll) $('results').scrollIntoView({ behavior: 'smooth' });
  }).catch(function (err) {
    $('formError').textContent = 'Could not calculate: ' + err.message +
      ' (is the server running? Locally use: npm start)';
  });
}

document.addEventListener('DOMContentLoaded', function () {
  setTraffic(TEMPLATES.foodDelivery, 'Food delivery');
  refreshSavedFromServer();

  document.querySelectorAll('[data-template]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.getAttribute('data-template');
      setTraffic(TEMPLATES[key], TEMPLATE_NAMES[key]);
    });
  });
  $('traffic').addEventListener('input', function () { updateTrafficHint(); });

  $('workloadForm').addEventListener('submit', function (event) {
    event.preventDefault();
    runEstimate(true);
  });
  $('saveBtn').addEventListener('click', saveScenario);
  $('printBtn').addEventListener('click', function () {
    if (!lastEstimate) runEstimate(false);
    setTimeout(function () { window.print(); }, lastEstimate ? 0 : 600);
  });
  $('compareBtn').addEventListener('click', compareScenarios);

  $('plainFillBtn').addEventListener('click', function () {
    var found = parsePlainEnglish($('plainText').value);
    $('plainHint').textContent = found.length
      ? 'Filled from your sentence: ' + found.join(' · ') + '. Check the form, then press the big button.'
      : 'I could not spot numbers or keywords. Try: "Food delivery app, 800 users, 200 GB storage".';
    if (found.length) runEstimate(false);
  });

  $('savedList').addEventListener('click', function (event) {
    var load = event.target.getAttribute('data-load');
    var copy = event.target.getAttribute('data-copy');
    var del = event.target.getAttribute('data-delete');
    if (load !== null) {
      fillForm(savedScenarios[Number(load)].workload);
      runEstimate(true);
    } else if (copy !== null) {
      var url = window.location.origin + '/scenario/' + savedScenarios[Number(copy)].id;
      if (navigator.clipboard) navigator.clipboard.writeText(url);
      $('saveHint').textContent = 'Link copied: ' + url;
    } else if (del !== null) {
      savedScenarios.splice(Number(del), 1);
      storeLocalSaved();
      renderSaved();
    }
  });

  var match = window.location.pathname.match(/^\/scenario\/(.+)$/);
  if (match) {
    var id = decodeURIComponent(match[1]);
    fetch('/api/scenarios?id=' + encodeURIComponent(id))
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error); return d; }); })
      .then(function (data) {
        fillForm(data.workload);
        $('saveHint').textContent = 'Loaded shared scenario: ' + data.name;
        runEstimate(true);
      })
      .catch(function (err) {
        $('formError').textContent = 'Could not load this scenario link: ' + err.message;
        runEstimate(false);
      });
  } else {
    runEstimate(false); 
  }
});
