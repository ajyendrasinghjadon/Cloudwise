# CloudWise

## 1. Project overview

- **Project name:** CloudWise
- **Student:** Ajyendra Singh Jadon
- **University roll number:** 2500320100116
- **Section:** TODO_SECTION
- **Problem chosen:** Problem 2 — CloudWise (ABES Cloud Hackathon 2026, Fundamental Cloud Computing 25VA302)
- **Summary (15 words or fewer):** Recommends cloud model, compares monthly costs, simulates 24-hour elastic scaling for startups.

CloudWise helps a startup decide how to run its workload on the cloud. The user enters users,
a 24-hour traffic curve (requests per second, or a template such as College ERP / Food delivery),
storage GB, data-out GB, whether OS-level control is needed, and whether data must stay on campus.
The app recommends one service model (IaaS / PaaS / SaaS) and one deployment model
(public / private / hybrid / community) with reasons, compares the monthly cost of on-demand IaaS,
reserved IaaS, PaaS, SaaS and on-premise with compute/storage/transfer shown separately, and
simulates elastic scaling over 24 hours against fixed peak provisioning, including over-provisioning
waste %, money saved by scaling, and every SLA breach hour caused by the 1-hour scale-up delay.
Scenarios can be saved with a shareable `/scenario/{id}` URL and any two saved scenarios can be
compared side by side. Bonus features: mixed reserved + on-demand plan with the cheapest mix found
automatically, on-premise vs cloud break-even chart (60 months), PDF report export (print), and
plain-English form filling with a rule-based parser (no AI API key needed).

## 2. System parameters

All system parameters and the full ABES Cloud rate card live in **one config file:
[`lib/cloudwise.js`](lib/cloudwise.js)** (the `CONFIG` object at the top). Change a value there and
the whole app — UI and API — uses the new value.

| Parameter | Value |
|---|---|
| Target utilisation | 70% per instance |
| Minimum instances | 1, at every hour |
| Scale-up delay | 1 hour: a new instance serves traffic only from the next hour |
| Month | 30 days = 720 hours |

**Formula:** `instances needed in an hour = ceiling(requests per second ÷ (instance capacity × 0.70))`, never below 1.

**ABES Cloud rate card (fictional, as given):** IaaS Small ₹4/hr, 100 req/s · Medium ₹8/hr, 200 req/s ·
Large ₹16/hr, 400 req/s · Reserved any size 40% off, charged for all 720 hours · PaaS ₹6/hr, 150 req/s,
scales one instance at a time · SaaS ₹150/user/month, unlimited · On-premise server (= VM Large)
₹2,40,000 one-time over 36 months + ₹3,000/month power and upkeep, 400 req/s · Storage ₹2/GB-month ·
Data transfer out ₹5/GB.

**Cost assumptions (documented so every number can be checked by hand):**

- On-demand IaaS tries all three VM sizes and uses the cheapest elastic bill
  (instance-hours from the 24-hour curve × 30 days × price/hour).
- Reserved IaaS fixes the peak instance count for all 720 hours at 60% of the hourly price,
  cheapest size wins.
- PaaS is elastic like on-demand, at 150 req/s per instance.
- SaaS = users × ₹150; storage and transfer are included (shown as ₹0 · included).
- On-premise servers = peak instances at Large capacity (400 req/s);
  monthly cost per server = ₹2,40,000 ÷ 36 + ₹3,000; storage and transfer included.
- Storage (₹2/GB-month) and transfer out (₹5/GB) are added to on-demand IaaS, reserved IaaS and PaaS.
- Elasticity waste % = (fixed peak instance-hours − elastic instance-hours) ÷ fixed × 100.
  SLA breach: instances available in hour *h* = instances needed in hour *h−1* (wrapping);
  breach when available < needed.
- Mixed plan tries every reserved base count from 0 to the peak and keeps the cheapest total.
- Break-even compares cumulative on-premise cost (upfront + upkeep) with the cheapest cloud
  monthly bill, up to 60 months.

## 3. Technical architecture

![CloudWise architecture](architecture.png)

Also available as [`architecture.svg`](architecture.svg).

| Layer | What runs | Where it runs | Service model and why |
|---|---|---|---|
| Frontend | `public/` — vanilla HTML/CSS/JS, canvas charts, no libraries | Vercel (static hosting) | **PaaS** — Vercel manages servers, HTTPS and scaling; I only deploy files. No OS control needed. |
| Backend | `api/` — Node.js serverless functions (`estimate`, `scenarios`, `health`); shared engine in `lib/cloudwise.js` | Vercel serverless functions | **PaaS** — functions scale automatically per request and scale to zero when idle, so nothing costs anything while idle. Stateless: nothing important lives in server memory or disk. |
| Database | Neon Postgres, `scenarios` table (id, name, workload JSONB, created_at) | Neon free tier | **DBaaS (SaaS-like)** — managed database; no server to patch or back up myself. Connected only through the `DATABASE_URL` environment variable. |
| Code | Public GitHub repository | GitHub | **SaaS** — ready-made hosted Git; Vercel auto-deploys from it, and `/health` reports the deployed commit. |
| Object storage | Not needed | — | The app stores only small scenario JSON rows, no files. |

**Saved scenarios:** in production `DATABASE_URL` is set in Vercel and scenarios are stored in
the Neon cloud database, as required. For local development without a database, and as
resilience if the database is unreachable, the app can encode the scenario JSON into the
shareable link itself (stateless, prefixed `e_`) and keep the saved list in browser
localStorage, so a user's scenario link is never lost. This fallback is not a substitute for
the cloud database in the deployed app.

## 4. Proof of zero cost

- **Vercel Hobby (free)** — frontend + serverless functions. Over the free limit the project
  pauses; it is never billed.
- **Neon Free** — Postgres for saved scenarios (1 GB storage, scales to zero when idle).
- **GitHub Free** — public repository.
- No other services are used. The plain-English fill is a rule-based parser in my own code,
  so no AI API key or paid API is needed.

**No credit or debit card was entered anywhere, and no paid plan or trial was started.**
All cloud costs shown inside the app are simulated from the fictional ABES Cloud rate card;
nothing is really charged.

## 5. Scaling to 800 users

If all 800 students open CloudWise at once:

- The frontend is static files on Vercel's CDN, so page loads scale almost without limit.
- Each calculation is one short serverless function call (`POST /api/estimate`) doing simple
  arithmetic on 24 numbers. Vercel starts more function instances automatically — this is
  elasticity: capacity follows demand, and it scales back to zero when everyone leaves.
- **What fails first:** the database. Neon free tier has limited compute and connections, and
  every save/load of a scenario hits it. The free Vercel function quota for the month is the
  next limit. The calculation itself would not fail — it is stateless and tiny.
- **How elasticity handles it:** more serverless instances for the API, CDN caching for the
  static frontend, and the database scaling its compute up while busy. Because the app is
  stateless (no data in server memory), any instance can answer any request. The encoded-link
  fallback also means scenario sharing keeps working even if the database is saturated.

## 6. Setup and API

### Run locally

```bash
npm start          # zero-dependency local server (server.js)
# open http://localhost:3000
```

Node.js 18+ is the only requirement. `npm install` is only needed if you want to test the Neon
database path locally (it installs `@neondatabase/serverless`); without `DATABASE_URL` the app
runs with no installed dependencies at all.

### Environment variables

Variable names are listed in [`.env.example`](.env.example) (names only, never real values):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon Postgres connection string. **Required in production** so saved scenarios are stored in the cloud database. Set the real value only in Vercel → Project Settings → Environment Variables, never in code or GitHub. |

### API endpoints

| Endpoint | What it does |
|---|---|
| `GET /health` | Liveness + identity check for evaluators. |
| `POST /api/estimate` | Workload JSON in → full cost breakdown JSON out. |
| `POST /api/scenarios` | Save a scenario → `{ id, url, storage }` with shareable `/scenario/{id}` URL. |
| `GET /api/scenarios?id={id}` | Load one saved scenario. |
| `GET /api/scenarios` | List saved scenarios (database mode). |

**`GET /health`** response:

```json
{ "roll_no": "2500320100116", "problem": 2, "commit": "a1b2c3d" }
```

(`commit` is the short Vercel git commit SHA of the deployed build, or `"local"` when running locally.)

**`POST /api/estimate`** request example:

```json
{
  "name": "Food delivery demo",
  "users": 500,
  "traffic": [15,8,5,3,3,5,15,35,60,80,120,220,320,260,140,90,110,180,300,380,340,220,110,45],
  "storageGb": 100,
  "dataOutGb": 200,
  "osControl": false,
  "dataOnCampus": false,
  "readyMadeAvailable": false,
  "sharedByManyOrgs": false
}
```

Response (abridged — the real response also contains hourly instance arrays, SLA breach details,
the mixed plan, and cumulative break-even data for months 0–60):

```json
{
  "recommendation": { "serviceModel": "PaaS", "deploymentModel": "Public", "reasons": ["..."], "peakRps": 380 },
  "monthlyCosts": [
    { "id": "ondemand",  "name": "On-demand IaaS", "compute": 6960,    "storage": 200, "transfer": 1000, "total": 8160,     "isCheapest": true },
    { "id": "reserved",  "name": "Reserved IaaS",  "compute": 10368,   "storage": 200, "transfer": 1000, "total": 11568 },
    { "id": "paas",      "name": "PaaS",           "compute": 8280,    "storage": 200, "transfer": 1000, "total": 9480 },
    { "id": "saas",      "name": "SaaS",           "compute": 75000,   "storage": 0,   "transfer": 0,    "total": 75000 },
    { "id": "onpremise", "name": "On-premise",     "compute": 19333.33,"storage": 0,   "transfer": 0,    "total": 19333.33 }
  ],
  "cheapestOptionId": "ondemand",
  "elasticity": {
    "vmSize": "IaaS VM Small (2 vCPU, 4 GB)",
    "fixedPeakInstances": 6,
    "elasticInstanceHoursPerDay": 58,
    "fixedInstanceHoursPerDay": 144,
    "overProvisioningWastePercent": 59.72,
    "moneySavedPerMonth": 10320,
    "slaBreachHours": [ { "hour": 9, "...": "..." } ]
  },
  "mixedPlan": { "reservedBaseInstances": 1, "total": 7008, "savingVsPureOnDemand": 1152 },
  "breakEven": { "breakEvenMonth": null, "verdict": "On-premise does not become cheaper than On-demand IaaS within 60 months for this workload." }
}
```

Hand check for the example: Small VM usable capacity = 100 × 70% = 70 req/s. Peak 380 req/s →
ceil(380/70) = 6 instances. Elastic instance-hours/day = 58, so on-demand compute =
58 × 30 × ₹4 = ₹6,960; storage 100 × ₹2 = ₹200; transfer 200 × ₹5 = ₹1,000; total ₹8,160. ✔

## 7. Important links

- **Live demo:** TODO_LIVE_DEMO_URL
- **Health endpoint:** TODO_LIVE_DEMO_URL/health
- **GitHub repository:** TODO_GITHUB_REPO_URL
- **Demo video (2–3 min):** TODO_DEMO_VIDEO_URL

## 8. Declaration

This is my own individual work for Problem 2 (CloudWise), done within the hackathon window,
and I can explain every part of it.

**AI tools used (declared as required):** Muse (AI assistant) was used for coding assistance. No AI API is used inside the running app itself; the plain-English form fill
is a rule-based parser in my own code. All deployment accounts, GitHub commits and the final
submission are from my own accounts.
