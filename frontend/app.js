// ============================================================
// Bree Loan Processor — Frontend Application
// ============================================================

// --- Config ---
const API_BASE = '';
const ADMIN_AUTH = 'Basic ' + btoa('admin:password');

// --- State ---
let recentIds = [];
let lastWebhookTxnId = null;

// --- Preset Scenarios (exact PDF test data) ---
const PRESETS = {
  's1_jane_1500': {
    label: 'S1: Jane $1500',
    hint: 'Auto-approve (~97.5)',
    data: {
      applicant_name: 'Jane Doe',
      email: 'jane.doe@example.com',
      loan_amount: 1500,
      stated_monthly_income: 5000,
      employment_status: 'employed',
      documented_monthly_income: 4800,
      bank_ending_balance: 3200,
      bank_has_overdrafts: false,
      bank_has_consistent_deposits: true,
      monthly_withdrawals: 1200,
      monthly_deposits: 4800,
    },
  },
  's2_bob_2000': {
    label: 'S2: Bob $2000',
    hint: 'Auto-deny (~48.85)',
    data: {
      applicant_name: 'Bob Smith',
      email: 'bob.smith@example.com',
      loan_amount: 2000,
      stated_monthly_income: 1400,
      employment_status: 'self-employed',
      documented_monthly_income: 1350,
      bank_ending_balance: 150,
      bank_has_overdrafts: true,
      bank_has_consistent_deposits: false,
      monthly_withdrawals: 1100,
      monthly_deposits: 1350,
    },
  },
  's3_bob_300': {
    label: 'S3: Bob $300',
    hint: 'Flagged (~73.85)',
    data: {
      applicant_name: 'Bob Smith',
      email: 'bob.smith@example.com',
      loan_amount: 300,
      stated_monthly_income: 1400,
      employment_status: 'self-employed',
      documented_monthly_income: 1350,
      bank_ending_balance: 150,
      bank_has_overdrafts: true,
      bank_has_consistent_deposits: false,
      monthly_withdrawals: 1100,
      monthly_deposits: 1350,
    },
  },
  's4_jane_4500': {
    label: 'S4: Jane $4500',
    hint: 'Flagged (~72.5)',
    data: {
      applicant_name: 'Jane Doe',
      email: 'jane.doe@example.com',
      loan_amount: 4500,
      stated_monthly_income: 5000,
      employment_status: 'employed',
      documented_monthly_income: 4800,
      bank_ending_balance: 3200,
      bank_has_overdrafts: false,
      bank_has_consistent_deposits: true,
      monthly_withdrawals: 1200,
      monthly_deposits: 4800,
    },
  },
  's5_carol_null': {
    label: 'S5: Carol $1000',
    hint: 'Flagged (~69.4)',
    data: {
      applicant_name: 'Carol Tester',
      email: 'carol.tester@example.com',
      loan_amount: 1000,
      stated_monthly_income: 8000,
      employment_status: 'employed',
      documented_monthly_income: null,
      bank_ending_balance: null,
      bank_has_overdrafts: null,
      bank_has_consistent_deposits: null,
      monthly_withdrawals: null,
      monthly_deposits: null,
    },
  },
  's6_dave_liar': {
    label: 'S6: Dave $2000',
    hint: 'Auto-deny (~49.14)',
    data: {
      applicant_name: 'Dave Liar',
      email: 'dave.liar@example.com',
      loan_amount: 2000,
      stated_monthly_income: 10000,
      employment_status: 'employed',
      documented_monthly_income: 1400,
      bank_ending_balance: 150,
      bank_has_overdrafts: true,
      bank_has_consistent_deposits: false,
      monthly_withdrawals: 1100,
      monthly_deposits: 1400,
    },
  },
};


// ============================================================
// UTILITIES
// ============================================================

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

function uniqueEmail(base) {
  const ts = Date.now().toString(36);
  const [name, domain] = base.split('@');
  return `${name}+${ts}@${domain}`;
}

async function apiCall(method, path, body, { auth = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) headers['Authorization'] = ADMIN_AUTH;
  const opts = { method, headers };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(API_BASE + path, opts);
  const data = await res.json();
  return { status: res.status, data };
}

// --- JSON Syntax Highlighting ---
function highlightJSON(obj) {
  const json = JSON.stringify(obj, null, 2);
  return json.replace(
    /("(?:\\.|[^"\\])*")\s*:/g,
    '<span class="json-key">$1</span>:'
  ).replace(
    /:\s*("(?:\\.|[^"\\])*")/g,
    ': <span class="json-string">$1</span>'
  ).replace(
    /:\s*(\d+\.?\d*)/g,
    ': <span class="json-number">$1</span>'
  ).replace(
    /:\s*(true|false)/g,
    ': <span class="json-bool">$1</span>'
  ).replace(
    /:\s*(null)/g,
    ': <span class="json-null">$1</span>'
  );
}

function renderResponse(panelId, status, data) {
  const panel = document.getElementById(panelId);
  const statusClass = status < 300 ? 'http-2xx' : status < 500 ? 'http-4xx' : 'http-5xx';
  panel.innerHTML = `
    <div class="response-status">
      <span class="http-status ${statusClass}">${status}</span>
    </div>
    <div class="json-output">${highlightJSON(data)}</div>
  `;

  // Render score bar if present
  if (data.score !== undefined && data.score !== null) {
    const scoreHtml = renderScoreBar(data.score, data.status);
    panel.querySelector('.response-status').insertAdjacentHTML('afterend', scoreHtml);
  }

  // Render status badge if present
  if (data.status) {
    let badge = `<span class="badge badge-${data.status}">${data.status.replace(/_/g, ' ')}</span>`;
    if (data.flagged_reason && data.status === 'flagged_for_review') {
      badge += `<span class="flagged-reason flagged-reason-${data.flagged_reason}">${data.flagged_reason.replace(/_/g, ' ')}</span>`;
    }
    panel.querySelector('.response-status').insertAdjacentHTML('beforeend', badge);
  }
}

function renderScoreBar(score, status) {
  let color = '#ef4444'; // red
  if (score >= 75) color = '#22c55e';       // green
  else if (score >= 50) color = '#f59e0b';  // amber

  return `
    <div class="score-bar-container">
      <div class="score-bar">
        <div class="score-bar-fill" style="width:${Math.min(score, 100)}%;background:${color}"></div>
      </div>
      <div class="score-label">Score: ${score.toFixed(2)} / 100 &mdash;
        ${score >= 75 ? 'Auto-Approved' : score >= 50 ? 'Flagged for Review' : 'Auto-Denied'}
      </div>
    </div>
  `;
}

function showLoading(panelId, message) {
  const panel = document.getElementById(panelId);
  panel.innerHTML = `<p class="placeholder loading">${message || 'Loading...'}</p>`;
}

function addRecentId(id) {
  if (!id) return;
  recentIds = [id, ...recentIds.filter(x => x !== id)].slice(0, 8);
  renderRecentIds();
}

function renderRecentIds() {
  const list = document.getElementById('recent-list');
  if (!recentIds.length) {
    list.innerHTML = '<span style="opacity:0.4;font-size:0.7rem">None yet</span>';
    return;
  }
  list.innerHTML = recentIds.map(id =>
    `<span class="recent-id" title="${id}" onclick="copyId('${id}')">${id.slice(0, 20)}...</span>`
  ).join('');
}

function copyId(id) {
  navigator.clipboard.writeText(id).catch(() => {});
  // Flash feedback — fill any focused lookup/review/webhook input
  const active = document.querySelector('.tab-content.active');
  if (!active) return;
  const input = active.querySelector('input[type="text"]');
  if (input && !input.value) input.value = id;
}


// ============================================================
// TAB NAVIGATION
// ============================================================

function switchTab(tabName) {
  document.querySelectorAll('.nav-tabs li').forEach(li => {
    li.classList.toggle('active', li.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-content').forEach(sec => {
    sec.classList.toggle('active', sec.id === `tab-${tabName}`);
  });
}

document.querySelectorAll('.nav-tabs li').forEach(li => {
  li.addEventListener('click', () => switchTab(li.dataset.tab));
});


// ============================================================
// PRESET BUTTONS
// ============================================================

(function renderPresets() {
  const container = document.getElementById('preset-buttons');
  Object.entries(PRESETS).forEach(([key, preset]) => {
    const btn = document.createElement('button');
    btn.className = 'btn-preset';
    btn.textContent = preset.label;
    btn.title = preset.hint;
    btn.addEventListener('click', () => fillForm(preset.data));
    container.appendChild(btn);
  });
})();

function fillForm(data) {
  document.getElementById('applicant_name').value = data.applicant_name;
  document.getElementById('email').value = data.email;
  document.getElementById('loan_amount').value = data.loan_amount;
  document.getElementById('stated_monthly_income').value = data.stated_monthly_income;
  document.getElementById('employment_status').value = data.employment_status;

  setOptional('documented_monthly_income', data.documented_monthly_income);
  setOptional('bank_ending_balance', data.bank_ending_balance);
  setOptional('monthly_withdrawals', data.monthly_withdrawals);
  setOptional('monthly_deposits', data.monthly_deposits);

  setBoolSelect('bank_has_overdrafts', data.bank_has_overdrafts);
  setBoolSelect('bank_has_consistent_deposits', data.bank_has_consistent_deposits);
}

function setOptional(id, val) {
  document.getElementById(id).value = val !== null && val !== undefined ? val : '';
}

function setBoolSelect(id, val) {
  const el = document.getElementById(id);
  if (val === null || val === undefined) el.value = '';
  else el.value = String(val);
}


// ============================================================
// SUBMIT APPLICATION
// ============================================================

document.getElementById('submit-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  showLoading('submit-response', 'Submitting application...');

  const body = collectFormData();

  try {
    const { status, data } = await apiCall('POST', '/applications', body);
    renderResponse('submit-response', status, data);
    if (data.id) addRecentId(data.id);
  } catch (err) {
    renderResponse('submit-response', 0, { error: err.message });
  }
});

function collectFormData() {
  const body = {
    applicant_name: val('applicant_name'),
    email: val('email'),
    loan_amount: numVal('loan_amount'),
    stated_monthly_income: numVal('stated_monthly_income'),
    employment_status: val('employment_status'),
  };

  // Optional fields — send null if empty
  body.documented_monthly_income = numOrNull('documented_monthly_income');
  body.bank_ending_balance = numOrNull('bank_ending_balance');
  body.monthly_withdrawals = numOrNull('monthly_withdrawals');
  body.monthly_deposits = numOrNull('monthly_deposits');
  body.bank_has_overdrafts = boolOrNull('bank_has_overdrafts');
  body.bank_has_consistent_deposits = boolOrNull('bank_has_consistent_deposits');

  return body;
}

function val(id) { return document.getElementById(id).value.trim(); }

function numVal(id) {
  const v = document.getElementById(id).value;
  return v === '' ? undefined : parseFloat(v);
}

function numOrNull(id) {
  const v = document.getElementById(id).value;
  return v === '' ? null : parseFloat(v);
}

function boolOrNull(id) {
  const v = document.getElementById(id).value;
  if (v === '') return null;
  return v === 'true';
}


// ============================================================
// LOOKUP APPLICATION
// ============================================================

async function lookupApplication() {
  const id = val('lookup-id');
  if (!id) return;
  showLoading('lookup-response', 'Looking up application...');

  try {
    const { status, data } = await apiCall('GET', `/applications/${id}`);
    renderResponse('lookup-response', status, data);
  } catch (err) {
    renderResponse('lookup-response', 0, { error: err.message });
  }
}

// Allow Enter key in lookup input
document.getElementById('lookup-id').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') lookupApplication();
});


// ============================================================
// ADMIN LIST
// ============================================================

async function loadAdminList() {
  const container = document.getElementById('admin-list-container');
  container.innerHTML = '<p class="placeholder loading">Loading applications...</p>';

  const statusFilter = val('status-filter');
  const query = statusFilter ? `?status=${statusFilter}` : '';

  try {
    const { status, data } = await apiCall('GET', `/admin/applications${query}`, null, { auth: true });

    if (status !== 200 || !Array.isArray(data)) {
      container.innerHTML = `<div class="response-panel"><pre class="json-output">${highlightJSON(data)}</pre></div>`;
      return;
    }

    if (data.length === 0) {
      container.innerHTML = '<p class="placeholder">No applications found</p>';
      return;
    }

    const rows = data.map(app => {
      let statusCell = `<span class="badge badge-${app.status}">${app.status.replace(/_/g, ' ')}</span>`;
      if (app.flagged_reason && app.status === 'flagged_for_review') {
        statusCell += `<br><span class="flagged-reason flagged-reason-${app.flagged_reason}">${app.flagged_reason.replace(/_/g, ' ')}</span>`;
      }
      return `
      <tr>
        <td class="id-cell" onclick="viewAdminDetail('${app.id}')" title="${app.id}">${app.id.slice(0, 12)}...</td>
        <td>${app.applicant_name}</td>
        <td>$${Number(app.loan_amount).toLocaleString()}</td>
        <td>${app.score !== null ? app.score.toFixed(2) : '—'}</td>
        <td>${statusCell}</td>
        <td>${new Date(app.created_at).toLocaleString()}</td>
      </tr>`;
    }).join('');

    container.innerHTML = `
      <table class="app-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Applicant</th>
            <th>Amount</th>
            <th>Score</th>
            <th>Status</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  } catch (err) {
    container.innerHTML = `<p class="placeholder">${err.message}</p>`;
  }
}

async function viewAdminDetail(id) {
  // Switch to lookup tab and show the detail there
  switchTab('lookup');
  document.getElementById('lookup-id').value = id;
  await lookupApplication();
}


// ============================================================
// ADMIN REVIEW
// ============================================================

// Show/hide partial amount field based on decision
document.querySelectorAll('input[name="review-decision"]').forEach(radio => {
  radio.addEventListener('change', () => {
    const show = radio.value === 'partially_approved' && radio.checked;
    document.getElementById('partial-amount-group').style.display = show ? 'block' : 'none';
  });
});

async function loadFlagged() {
  const list = document.getElementById('flagged-list');
  list.innerHTML = '<p class="placeholder loading" style="font-size:0.8rem">Loading...</p>';

  try {
    const { data } = await apiCall('GET', '/admin/applications?status=flagged_for_review', null, { auth: true });

    if (!Array.isArray(data) || data.length === 0) {
      list.innerHTML = '<p style="font-size:0.8rem;color:var(--text-muted)">No flagged applications</p>';
      return;
    }

    list.innerHTML = data.map(app => {
      const reason = app.flagged_reason
        ? `<span class="flagged-reason flagged-reason-${app.flagged_reason}" style="margin-left:0.3rem">${app.flagged_reason.replace(/_/g, ' ')}</span>`
        : '';
      return `
      <div class="flagged-card" onclick="selectForReview('${app.id}')">
        <span class="fc-name">${app.applicant_name}</span>
        <span class="fc-id">${app.id.slice(0, 20)}...</span>
        — Score: ${app.score !== null ? app.score.toFixed(2) : '?'}${reason}
      </div>`;
    }).join('');
  } catch (err) {
    list.innerHTML = `<p style="font-size:0.8rem;color:var(--danger)">${err.message}</p>`;
  }
}

async function selectForReview(id) {
  document.getElementById('review-id').value = id;
  showLoading('review-response', 'Loading application details...');
  try {
    const { status, data } = await apiCall('GET', `/admin/applications/${id}`, null, { auth: true });
    renderResponse('review-response', status, data);
  } catch (err) {
    renderResponse('review-response', 0, { error: err.message });
  }
}

async function submitReview() {
  const id = val('review-id');
  if (!id) return;

  const decisionEl = document.querySelector('input[name="review-decision"]:checked');
  if (!decisionEl) {
    renderResponse('review-response', 0, { error: 'Please select a decision' });
    return;
  }

  showLoading('review-response', 'Submitting review...');

  const body = {
    decision: decisionEl.value,
    note: val('review-note') || undefined,
  };

  if (decisionEl.value === 'partially_approved') {
    body.approved_loan_amount = numVal('approved-amount');
  }

  try {
    const { status, data } = await apiCall('POST', `/admin/applications/${id}/review`, body, { auth: true });
    renderResponse('review-response', status, data);
    if (data.id) addRecentId(data.id);
  } catch (err) {
    renderResponse('review-response', 0, { error: err.message });
  }
}


// ============================================================
// WEBHOOK
// ============================================================

// Initialize with a random txn ID
regenerateTxnId();

function regenerateTxnId() {
  document.getElementById('webhook-txn-id').value = 'txn_' + uuid().slice(0, 8);
}

async function sendWebhook() {
  const appId = val('webhook-app-id');
  const status = val('webhook-status');
  const txnId = val('webhook-txn-id');

  if (!appId || !txnId) {
    renderResponse('webhook-response', 0, { error: 'Application ID and Transaction ID are required' });
    return;
  }

  showLoading('webhook-response', 'Sending webhook...');
  lastWebhookTxnId = txnId;

  try {
    const { status: httpStatus, data } = await apiCall('POST', '/webhook/disbursement', {
      application_id: appId,
      transaction_id: txnId,
      status: status,
      timestamp: new Date().toISOString(),
    });
    renderResponse('webhook-response', httpStatus, data);
    regenerateTxnId(); // Prepare next unique ID
  } catch (err) {
    renderResponse('webhook-response', 0, { error: err.message });
  }
}

async function quickWebhook(webhookStatus) {
  const appId = val('webhook-app-id');
  if (!appId) {
    renderResponse('webhook-response', 0, { error: 'Enter an application ID first' });
    return;
  }
  document.getElementById('webhook-status').value = webhookStatus;
  regenerateTxnId();
  await sendWebhook();
}

async function replayLastWebhook() {
  if (!lastWebhookTxnId) {
    renderResponse('webhook-response', 0, { error: 'No previous webhook to replay. Send one first.' });
    return;
  }
  const appId = val('webhook-app-id');
  if (!appId) {
    renderResponse('webhook-response', 0, { error: 'Enter an application ID first' });
    return;
  }

  showLoading('webhook-response', 'Replaying last webhook (idempotency test)...');

  try {
    const { status, data } = await apiCall('POST', '/webhook/disbursement', {
      application_id: appId,
      transaction_id: lastWebhookTxnId,
      status: val('webhook-status'),
      timestamp: new Date().toISOString(),
    });
    renderResponse('webhook-response', status, data);
  } catch (err) {
    renderResponse('webhook-response', 0, { error: err.message });
  }
}


// ============================================================
// ERROR DEMOS
// ============================================================

function clearDemoLog() {
  document.getElementById('demo-log').innerHTML = '';
}

function addDemoStep(label, statusText, statusClass) {
  const log = document.getElementById('demo-log');
  const step = document.createElement('div');
  step.className = 'demo-step';
  step.innerHTML = `
    <div class="step-header">
      <span class="step-label">${label}</span>
      <span class="step-status ${statusClass}">${statusText}</span>
    </div>
    <div class="step-response"></div>
  `;
  log.appendChild(step);
  return step;
}

function updateStepStatus(step, statusText, statusClass) {
  const el = step.querySelector('.step-status');
  el.textContent = statusText;
  el.className = 'step-status ' + statusClass;
}

function setStepResponse(step, status, data) {
  const el = step.querySelector('.step-response');
  const prefix = status ? `[${status}] ` : '';
  el.textContent = prefix + JSON.stringify(data, null, 2);
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// --- Duplicate Submission Demo ---
async function demoDuplicate() {
  clearDemoLog();
  const email = uniqueEmail('demo-dup@example.com');

  // Step 1: First submission
  const step1 = addDemoStep('Step 1: Submit application', 'running', 'step-running');
  const body = {
    applicant_name: 'Demo Duplicate',
    email: email,
    loan_amount: 1000,
    stated_monthly_income: 5000,
    employment_status: 'employed',
    documented_monthly_income: 4800,
    bank_ending_balance: 10000,
    bank_has_overdrafts: false,
    bank_has_consistent_deposits: true,
    monthly_withdrawals: 1000,
    monthly_deposits: 4800,
  };

  try {
    const r1 = await apiCall('POST', '/applications', body);
    setStepResponse(step1, r1.status, r1.data);
    updateStepStatus(step1, r1.status < 300 ? 'done' : 'error', r1.status < 300 ? 'step-done' : 'step-error');
    if (r1.data.id) addRecentId(r1.data.id);

    await sleep(500);

    // Step 2: Same email + amount within window
    const step2 = addDemoStep('Step 2: Resubmit same email + amount', 'running', 'step-running');
    const r2 = await apiCall('POST', '/applications', body);
    setStepResponse(step2, r2.status, r2.data);
    updateStepStatus(step2, r2.status === 409 ? 'done (409)' : `unexpected (${r2.status})`, r2.status === 409 ? 'step-done' : 'step-error');
  } catch (err) {
    addDemoStep('Error', err.message, 'step-error');
  }
}

// --- Invalid State Transition Demo ---
async function demoInvalidTransition() {
  clearDemoLog();

  // Step 1: Submit an app that will be denied (use Dave Fraud scenario)
  const step1 = addDemoStep('Step 1: Submit app (will be auto-denied)', 'running', 'step-running');
  const body = {
    applicant_name: 'Demo Invalid',
    email: uniqueEmail('demo-invalid@example.com'),
    loan_amount: 2000,
    stated_monthly_income: 10000,
    employment_status: 'employed',
    documented_monthly_income: 1400,
    bank_ending_balance: 500,
    bank_has_overdrafts: true,
    bank_has_consistent_deposits: false,
    monthly_withdrawals: 1100,
    monthly_deposits: 1400,
  };

  try {
    const r1 = await apiCall('POST', '/applications', body);
    setStepResponse(step1, r1.status, r1.data);
    updateStepStatus(step1, `done (${r1.data.status})`, 'step-done');
    const appId = r1.data.id;
    if (appId) addRecentId(appId);

    await sleep(500);

    // Step 2: Try to reprocess a denied app (denied → processing)
    const step2 = addDemoStep('Step 2: Attempt denied \u2192 processing (reprocess)', 'running', 'step-running');
    const r2 = await apiCall('POST', `/admin/applications/${appId}/reprocess`, null, { auth: true });
    setStepResponse(step2, r2.status, r2.data);
    updateStepStatus(step2, r2.status === 409 ? 'done (409)' : `unexpected (${r2.status})`, r2.status === 409 ? 'step-done' : 'step-error');
  } catch (err) {
    addDemoStep('Error', err.message, 'step-error');
  }
}

// --- Webhook Replay Demo ---
async function demoWebhookReplay() {
  clearDemoLog();

  // Step 1: Submit an app that auto-approves (Jane $1500)
  const step1 = addDemoStep('Step 1: Submit auto-approve app', 'running', 'step-running');
  const body = {
    applicant_name: 'Demo Replay',
    email: uniqueEmail('demo-replay@example.com'),
    loan_amount: 1500,
    stated_monthly_income: 5000,
    employment_status: 'employed',
    documented_monthly_income: 4800,
    bank_ending_balance: 12000,
    bank_has_overdrafts: false,
    bank_has_consistent_deposits: true,
    monthly_withdrawals: 1200,
    monthly_deposits: 4800,
  };

  try {
    const r1 = await apiCall('POST', '/applications', body);
    setStepResponse(step1, r1.status, r1.data);
    updateStepStatus(step1, `done (${r1.data.status})`, 'step-done');
    const appId = r1.data.id;
    if (appId) addRecentId(appId);

    await sleep(500);

    // Step 2: Send success webhook
    const txnId = 'txn_replay_' + uuid().slice(0, 8);
    const step2 = addDemoStep('Step 2: Send success webhook', 'running', 'step-running');
    const r2 = await apiCall('POST', '/webhook/disbursement', {
      application_id: appId,
      transaction_id: txnId,
      status: 'success',
      timestamp: new Date().toISOString(),
    });
    setStepResponse(step2, r2.status, r2.data);
    updateStepStatus(step2, `done (${r2.status})`, 'step-done');

    await sleep(500);

    // Step 3: Replay same webhook (idempotent — should return 200 with replay notice)
    const step3 = addDemoStep('Step 3: Replay same txn_id (idempotency)', 'running', 'step-running');
    const r3 = await apiCall('POST', '/webhook/disbursement', {
      application_id: appId,
      transaction_id: txnId,
      status: 'success',
      timestamp: new Date().toISOString(),
    });
    setStepResponse(step3, r3.status, r3.data);
    const ok = r3.status === 200 && (r3.data.message || '').toLowerCase().includes('already');
    updateStepStatus(step3, ok ? 'done (idempotent 200)' : `done (${r3.status})`, ok ? 'step-done' : 'step-error');
  } catch (err) {
    addDemoStep('Error', err.message, 'step-error');
  }
}

// --- Validation Error Demo ---
async function demoValidationError() {
  clearDemoLog();

  // Step 1: Submit empty body
  const step1 = addDemoStep('Step 1: Submit empty application', 'running', 'step-running');

  try {
    const r1 = await apiCall('POST', '/applications', {});
    setStepResponse(step1, r1.status, r1.data);
    updateStepStatus(step1, r1.status === 400 ? 'done (400)' : `unexpected (${r1.status})`, r1.status === 400 ? 'step-done' : 'step-error');

    await sleep(500);

    // Step 2: Submit with missing required fields
    const step2 = addDemoStep('Step 2: Submit with partial fields', 'running', 'step-running');
    const r2 = await apiCall('POST', '/applications', {
      applicant_name: 'Only Name',
    });
    setStepResponse(step2, r2.status, r2.data);
    updateStepStatus(step2, r2.status === 400 ? 'done (400)' : `unexpected (${r2.status})`, r2.status === 400 ? 'step-done' : 'step-error');

    await sleep(500);

    // Step 3: Send webhook with missing fields
    const step3 = addDemoStep('Step 3: Webhook with missing fields', 'running', 'step-running');
    const r3 = await apiCall('POST', '/webhook/disbursement', { application_id: 'nonexistent' });
    setStepResponse(step3, r3.status, r3.data);
    updateStepStatus(step3, r3.status === 400 ? 'done (400)' : `unexpected (${r3.status})`, r3.status === 400 ? 'step-done' : 'step-error');
  } catch (err) {
    addDemoStep('Error', err.message, 'step-error');
  }
}


// ============================================================
// AUDIT LOG
// ============================================================

async function loadAuditLog() {
  const container = document.getElementById('audit-log-container');
  container.innerHTML = '<p class="placeholder loading">Loading audit events...</p>';

  const appId = val('audit-app-id');
  const query = appId ? `?application_id=${encodeURIComponent(appId)}` : '';

  try {
    const { status, data } = await apiCall('GET', `/admin/audit-log${query}`, null, { auth: true });

    if (status !== 200 || !Array.isArray(data)) {
      container.innerHTML = `<div class="response-panel"><pre class="json-output">${highlightJSON(data)}</pre></div>`;
      return;
    }

    if (data.length === 0) {
      container.innerHTML = '<p class="placeholder">No audit events found</p>';
      return;
    }

    const rows = data.map(entry => {
      const from = entry.from_status || '—';
      const to = entry.to_status || '—';
      const details = entry.details
        ? JSON.stringify(entry.details)
        : '—';
      const appIdShort = entry.application_id ? entry.application_id.slice(0, 12) + '...' : '—';
      return `
      <tr>
        <td>${new Date(entry.created_at).toLocaleString()}</td>
        <td class="id-cell" onclick="auditAppClick('${entry.application_id}')" title="${entry.application_id}">${appIdShort}</td>
        <td><span class="audit-event-type">${entry.event_type}</span></td>
        <td class="audit-transition">${from} &rarr; ${to}</td>
        <td class="audit-details" title="${escapeHtml(details)}">${escapeHtml(details)}</td>
      </tr>`;
    }).join('');

    container.innerHTML = `
      <table class="audit-table">
        <thead>
          <tr>
            <th>Timestamp</th>
            <th>App ID</th>
            <th>Event</th>
            <th>Transition</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  } catch (err) {
    container.innerHTML = `<p class="placeholder">${err.message}</p>`;
  }
}

function auditAppClick(appId) {
  // Filter audit log by this application ID
  document.getElementById('audit-app-id').value = appId;
  loadAuditLog();
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}


// ============================================================
// INIT
// ============================================================

renderRecentIds();
regenerateTxnId();
