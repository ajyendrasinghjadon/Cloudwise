'use strict';
const CONFIG = {
  targetUtilisation: 0.70,   // 70% per instance
  minimumInstances: 1,       // at least 1 instance at every hour
  scaleUpDelayHours: 1,      // a new instance serves traffic from the next hour
  daysInMonth: 30,
  hoursInMonth: 720,         // 30 days x 24 hours

  iaasSizes: [
    { id: 'small',  name: 'IaaS VM Small (2 vCPU, 4 GB)',  pricePerHour: 4,  capacityRps: 100 },
    { id: 'medium', name: 'IaaS VM Medium (4 vCPU, 8 GB)', pricePerHour: 8,  capacityRps: 200 },
    { id: 'large',  name: 'IaaS VM Large (8 vCPU, 16 GB)', pricePerHour: 16, capacityRps: 400 }
  ],
  reservedDiscount: 0.40,            // 40% off, charged for all 720 hours
  paas: { name: 'PaaS app instance', pricePerHour: 6, capacityRps: 150 },
  saas: { name: 'SaaS subscription', pricePerUserPerMonth: 150 }, // unlimited capacity
  onPremise: {
    name: 'On-premise server (= VM Large)',
    oneTimeCost: 240000,             // Rs 2,40,000, spread over 36 months
    spreadMonths: 36,
    monthlyUpkeep: 3000,             // power and upkeep per month
    capacityRps: 400
  },
  storagePricePerGbMonth: 2,         // Rs 2 per GB-month
  transferOutPricePerGb: 5           // Rs 5 per GB data out
};

const TEMPLATES = {
  collegeErp:   [5,3,2,2,2,5,20,60,140,220,260,240,180,200,230,210,150,90,60,40,30,20,12,8],
  foodDelivery: [15,8,5,3,3,5,15,35,60,80,120,220,320,260,140,90,110,180,300,380,340,220,110,45],
  ecommerce:    [40,30,25,20,20,30,60,120,220,340,460,560,620,580,520,500,540,600,660,620,480,320,180,90],
  steadyOffice: [10,8,8,8,10,15,40,90,150,170,180,175,140,165,180,170,150,110,70,40,25,18,14,12]
};

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function normalizeWorkload(input) {
  const w = input || {};
  let traffic = Array.isArray(w.traffic) ? w.traffic.map(function (v) { return num(v, 0); }) : [];
  if (traffic.length !== 24) {
    // Accept a comma/space separated string too.
    if (typeof w.traffic === 'string') {
      traffic = w.traffic.split(/[\s,]+/).filter(Boolean).map(function (v) { return num(v, 0); });
    }
  }
  if (traffic.length !== 24) traffic = TEMPLATES.collegeErp.slice();
  return {
    name: typeof w.name === 'string' && w.name.trim() ? w.name.trim().slice(0, 80) : 'My scenario',
    users: Math.round(num(w.users, 100)),
    traffic: traffic,
    storageGb: num(w.storageGb, 0),
    dataOutGb: num(w.dataOutGb, 0),
    osControl: !!w.osControl,
    dataOnCampus: !!w.dataOnCampus,
    readyMadeAvailable: !!w.readyMadeAvailable,
    sharedByManyOrgs: !!w.sharedByManyOrgs
  };
}


function instancesNeeded(rps, capacityRps) {
  const usable = capacityRps * CONFIG.targetUtilisation;
  return Math.max(CONFIG.minimumInstances, Math.ceil(rps / usable));
}

function hourlyInstances(traffic, capacityRps) {
  return traffic.map(function (rps) { return instancesNeeded(rps, capacityRps); });
}

function sum(arr) { return arr.reduce(function (a, b) { return a + b; }, 0); }
function round2(n) { return Math.round(n * 100) / 100; }

// Elastic (pay-as-you-go) compute cost: instances follow the traffic curve.
function elasticCompute(traffic, pricePerHour, capacityRps) {
  const hourly = hourlyInstances(traffic, capacityRps);
  const instanceHoursPerDay = sum(hourly);
  return {
    hourlyInstances: hourly,
    peakInstances: Math.max.apply(null, hourly),
    instanceHoursPerDay: instanceHoursPerDay,
    monthlyCompute: instanceHoursPerDay * CONFIG.daysInMonth * pricePerHour
  };
}

function option(id, name, detail, compute, storage, transfer) {
  return {
    id: id, name: name, detail: detail,
    compute: round2(compute), storage: round2(storage), transfer: round2(transfer),
    total: round2(compute + storage + transfer)
  };
}

// Monthly cost of all five options, compute/storage/transfer separate.
function compareCosts(w) {
  const storageCost = w.storageGb * CONFIG.storagePricePerGbMonth;
  const transferCost = w.dataOutGb * CONFIG.transferOutPricePerGb;

  // 1) On-demand IaaS: try every VM size, keep the cheapest elastic bill.
  let bestOnDemand = null;
  CONFIG.iaasSizes.forEach(function (size) {
    const e = elasticCompute(w.traffic, size.pricePerHour, size.capacityRps);
    if (!bestOnDemand || e.monthlyCompute < bestOnDemand.elastic.monthlyCompute) {
      bestOnDemand = { size: size, elastic: e };
    }
  });

  // 2) Reserved IaaS: peak count fixed all month, 40% off, all 720 hours.
  let bestReserved = null;
  CONFIG.iaasSizes.forEach(function (size) {
    const peak = Math.max.apply(null, hourlyInstances(w.traffic, size.capacityRps));
    const compute = peak * size.pricePerHour * (1 - CONFIG.reservedDiscount) * CONFIG.hoursInMonth;
    if (!bestReserved || compute < bestReserved.compute) {
      bestReserved = { size: size, peakInstances: peak, compute: compute };
    }
  });

  // 3) PaaS: elastic, one instance at a time.
  const paasElastic = elasticCompute(w.traffic, CONFIG.paas.pricePerHour, CONFIG.paas.capacityRps);

  // 4) SaaS: per user per month, unlimited, storage/transfer included.
  const saasCompute = w.users * CONFIG.saas.pricePerUserPerMonth;

  // 5) On-premise: servers for the peak, price spread over 36 months + upkeep.
  const servers = Math.max.apply(null, hourlyInstances(w.traffic, CONFIG.onPremise.capacityRps));
  const onPremMonthlyPerServer =
    CONFIG.onPremise.oneTimeCost / CONFIG.onPremise.spreadMonths + CONFIG.onPremise.monthlyUpkeep;
  const onPremCompute = servers * onPremMonthlyPerServer;

  const options = [
    option('ondemand', 'On-demand IaaS',
      bestOnDemand.size.name + ', scales with traffic (' +
        bestOnDemand.elastic.instanceHoursPerDay + ' instance-hours/day)',
      bestOnDemand.elastic.monthlyCompute, storageCost, transferCost),
    option('reserved', 'Reserved IaaS',
      bestReserved.size.name + ' x ' + bestReserved.peakInstances +
        ' fixed all month, 40% off, 720 hours',
      bestReserved.compute, storageCost, transferCost),
    option('paas', 'PaaS',
      CONFIG.paas.name + ' (150 req/s each), scales one at a time',
      paasElastic.monthlyCompute, storageCost, transferCost),
    option('saas', 'SaaS',
      'Rs 150 x ' + w.users + ' users, unlimited capacity, storage and transfer included',
      saasCompute, 0, 0),
    option('onpremise', 'On-premise',
      servers + ' server(s) for the peak; Rs 2,40,000 over 36 months + Rs 3,000/month each; storage and transfer included',
      onPremCompute, 0, 0)
  ];

  let cheapest = options[0];
  options.forEach(function (o) { if (o.total < cheapest.total) cheapest = o; });
  options.forEach(function (o) { o.isCheapest = o.id === cheapest.id; });

  return {
    options: options,
    cheapestId: cheapest.id,
    storageCost: round2(storageCost),
    transferCost: round2(transferCost),
    chosenIaasSize: bestOnDemand.size,
    onDemandElastic: bestOnDemand.elastic,
    paasElastic: paasElastic,
    onPremiseServers: servers
  };
}

// Recommendation rules. Every rule is also listed on the "How we decide" page.
function recommend(w) {
  const peakRps = Math.max.apply(null, w.traffic);
  const reasons = [];
  let serviceModel;

  // Service model rules, checked in this order:
  if (w.osControl) {
    serviceModel = 'IaaS';
    reasons.push('You need OS-level control, so IaaS: you rent the VM and manage the operating system yourself. PaaS and SaaS do not give OS control.');
  } else if (w.readyMadeAvailable && !w.dataOnCampus) {
    serviceModel = 'SaaS';
    reasons.push('A ready-made software already exists and data does not have to stay on campus, so SaaS: just subscribe per user, nothing to install or maintain.');
  } else {
    serviceModel = 'PaaS';
    reasons.push('No OS-level control is needed and you are building your own app, so PaaS: you deploy code and the platform handles servers, patching and scaling.');
    if (w.readyMadeAvailable && w.dataOnCampus) {
      reasons.push('Ready-made SaaS was not chosen because your data must stay on campus.');
    }
  }

  // Deployment model rules, checked in this order (data safety first):
  let deploymentModel;
  const isLarge = peakRps >= 400 || w.users >= 1000;
  if (w.dataOnCampus && isLarge) {
    deploymentModel = 'Hybrid';
    reasons.push('Data must stay on campus but the workload is large (peak ' + peakRps + ' req/s, ' + w.users + ' users), so Hybrid: sensitive data stays in a private/on-campus cloud, extra public-cloud capacity handles peaks.');
  } else if (w.dataOnCampus) {
    deploymentModel = 'Private';
    reasons.push('Data must stay on campus and the workload is small, so Private cloud: dedicated infrastructure on campus keeps full control of the data.');
  } else if (w.sharedByManyOrgs) {
    deploymentModel = 'Community';
    reasons.push('Several colleges/organisations share this workload, so Community cloud: shared infrastructure for a group with common needs, cost is split.');
  } else {
    deploymentModel = 'Public';
    reasons.push('No on-campus data restriction and a single organisation, so Public cloud: cheapest, most elastic, pay-as-you-go.');
  }

  return { serviceModel: serviceModel, deploymentModel: deploymentModel, reasons: reasons, peakRps: peakRps };
}

/*
 * Elasticity simulator (uses the chosen on-demand VM size).
 * Fixed provisioning = peak instances running all 24 hours.
 * Scale-up delay: instances available in hour h = instances needed in
 * hour h-1 (wrapping from hour 23 to hour 0). If available < needed,
 * that hour is an SLA breach.
 */
function elasticity(w, size) {
  const needed = hourlyInstances(w.traffic, size.capacityRps);
  const peak = Math.max.apply(null, needed);
  const elasticHours = sum(needed);
  const fixedHours = peak * 24;
  const wastePercent = fixedHours === 0 ? 0 : ((fixedHours - elasticHours) / fixedHours) * 100;
  const moneySavedPerMonth =
    (fixedHours - elasticHours) * CONFIG.daysInMonth * size.pricePerHour;

  const available = needed.map(function (_, h) {
    return needed[(h - 1 + 24) % 24]; // 1-hour scale-up delay
  });
  const breaches = [];
  for (let h = 0; h < 24; h++) {
    if (available[h] < needed[h]) {
      breaches.push({
        hour: h,
        trafficRps: w.traffic[h],
        instancesNeeded: needed[h],
        instancesAvailable: available[h],
        note: 'Traffic jumped; new instances started this hour only serve from the next hour.'
      });
    }
  }

  return {
    vmSize: size.name,
    capacityRps: size.capacityRps,
    pricePerHour: size.pricePerHour,
    trafficRps: w.traffic,
    instancesNeededPerHour: needed,
    instancesAvailablePerHour: available,
    fixedPeakInstances: peak,
    elasticInstanceHoursPerDay: elasticHours,
    fixedInstanceHoursPerDay: fixedHours,
    overProvisioningWastePercent: round2(wastePercent),
    moneySavedPerMonth: round2(moneySavedPerMonth),
    slaBreachHours: breaches
  };
}

/*
 * Bonus: mixed plan. Reserve B instances for the base load (40% off,
 * all 720 hours) and run the rest on-demand. Try every B from 0 to the
 * peak and keep the cheapest mix automatically.
 */
function mixedPlan(w, size, storageCost, transferCost) {
  const needed = hourlyInstances(w.traffic, size.capacityRps);
  const peak = Math.max.apply(null, needed);
  let best = null;
  for (let base = 0; base <= peak; base++) {
    const reservedCost = base * size.pricePerHour * (1 - CONFIG.reservedDiscount) * CONFIG.hoursInMonth;
    const extraHoursPerDay = sum(needed.map(function (n) { return Math.max(0, n - base); }));
    const onDemandCost = extraHoursPerDay * CONFIG.daysInMonth * size.pricePerHour;
    const compute = reservedCost + onDemandCost;
    if (!best || compute < best.compute) {
      best = { reservedBaseInstances: base, compute: compute, reservedCost: reservedCost, onDemandCost: onDemandCost };
    }
  }
  const pureOnDemandCompute = sum(needed) * CONFIG.daysInMonth * size.pricePerHour;
  return {
    vmSize: size.name,
    reservedBaseInstances: best.reservedBaseInstances,
    peakInstances: peak,
    reservedCost: round2(best.reservedCost),
    onDemandCost: round2(best.onDemandCost),
    compute: round2(best.compute),
    total: round2(best.compute + storageCost + transferCost),
    pureOnDemandCompute: round2(pureOnDemandCompute),
    savingVsPureOnDemand: round2(pureOnDemandCompute - best.compute)
  };
}

/*
 * Bonus: break-even. Cumulative on-premise cost (buy servers once +
 * monthly upkeep) vs cumulative cheapest-cloud monthly bill.
 * Report the first month (up to 60) where on-premise becomes cheaper.
 */
function breakEven(costs) {
  const cloudOptions = costs.options.filter(function (o) { return o.id !== 'onpremise'; });
  let cheapestCloud = cloudOptions[0];
  cloudOptions.forEach(function (o) { if (o.total < cheapestCloud.total) cheapestCloud = o; });

  const servers = costs.onPremiseServers;
  const upfront = servers * CONFIG.onPremise.oneTimeCost;
  const monthlyUpkeep = servers * CONFIG.onPremise.monthlyUpkeep;

  const months = [];
  let breakEvenMonth = null;
  for (let m = 0; m <= 60; m++) {
    const cloudCumulative = m * cheapestCloud.total;
    const onPremCumulative = upfront + m * monthlyUpkeep;
    months.push({ month: m, cloudCumulative: round2(cloudCumulative), onPremiseCumulative: round2(onPremCumulative) });
    if (breakEvenMonth === null && m > 0 && onPremCumulative < cloudCumulative) breakEvenMonth = m;
  }

  return {
    cheapestCloudOption: cheapestCloud.name,
    cheapestCloudMonthly: cheapestCloud.total,
    onPremiseServers: servers,
    onPremiseUpfront: upfront,
    onPremiseMonthlyUpkeep: monthlyUpkeep,
    breakEvenMonth: breakEvenMonth,
    verdict: breakEvenMonth
      ? 'On-premise becomes cheaper than ' + cheapestCloud.name + ' from month ' + breakEvenMonth + '.'
      : 'On-premise does not become cheaper than ' + cheapestCloud.name + ' within 60 months for this workload.',
    cumulativeByMonth: months
  };
}

// One call that returns everything: used by POST /api/estimate and the UI.
function estimate(input) {
  const w = normalizeWorkload(input);
  const recommendation = recommend(w);
  const costs = compareCosts(w);
  const sim = elasticity(w, costs.chosenIaasSize);
  const mixed = mixedPlan(w, costs.chosenIaasSize, costs.storageCost, costs.transferCost);
  const be = breakEven(costs);

  return {
    workload: w,
    parameters: {
      targetUtilisation: CONFIG.targetUtilisation,
      minimumInstances: CONFIG.minimumInstances,
      scaleUpDelayHours: CONFIG.scaleUpDelayHours,
      formula: 'instances = ceil(requestsPerSecond / (instanceCapacity x 0.70)), minimum 1'
    },
    recommendation: recommendation,
    monthlyCosts: costs.options,
    cheapestOptionId: costs.cheapestId,
    elasticity: sim,
    mixedPlan: mixed,
    breakEven: be
  };
}

module.exports = {
  CONFIG: CONFIG,
  TEMPLATES: TEMPLATES,
  normalizeWorkload: normalizeWorkload,
  instancesNeeded: instancesNeeded,
  estimate: estimate
};
