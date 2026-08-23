/**
 * popup.js — Extension toolbar popup logic.
 * Polls background.js for current engine state and renders it.
 */

'use strict';

const STATUS_LABELS = {
  idle:    { text: 'Idle — no session', cls: 'stopped' },
  running: { text: 'Running…',          cls: 'running' },
  paused:  { text: 'Paused',            cls: 'paused'  },
  stopped: { text: 'Stopped',           cls: 'stopped' },
};

const STATUS_CSS = {
  'queued':           's-queued',
  'opened':           's-opened',
  'in-progress':      's-in-progress',
  'needs-user-input': 's-needs-user-input',
  'submitted':        's-submitted',
  'failed':           's-failed',
  'skipped':          's-skipped',
};

const STATUS_LABELS_JOB = {
  'queued':           'Queued',
  'opened':           'Opening…',
  'in-progress':      'Filling…',
  'needs-user-input': 'Needs Input ⚠️',
  'submitted':        '✓ Submitted',
  'failed':           '✗ Failed',
  'skipped':          'Skipped',
};

// ── DOM refs ─────────────────────────────────────────────────────────────────
const $statusDot    = document.getElementById('statusDot');
const $statusText   = document.getElementById('statusText');
const $statTotal    = document.getElementById('statTotal');
const $statSub      = document.getElementById('statSubmitted');
const $statPending  = document.getElementById('statPending');
const $progressBar  = document.getElementById('progressBar');
const $controls     = document.getElementById('controls');
const $emptyState   = document.getElementById('emptyState');
const $queueTitle   = document.getElementById('queueTitle');
const $queueList    = document.getElementById('queueList');

// ── Render ────────────────────────────────────────────────────────────────────
function render(state) {
  if (!state || !state.running && state.queue?.length === 0) {
    $statusDot.className  = 'status-dot stopped';
    $statusText.textContent = STATUS_LABELS.idle.text;
    $statTotal.textContent  = '—';
    $statSub.textContent    = '—';
    $statPending.textContent = '—';
    $progressBar.style.width = '0%';
    $emptyState.style.display = '';
    $queueTitle.classList.add('hidden');
    $queueList.innerHTML = '';
    renderIdleControls();
    return;
  }

  const phase = state.paused ? 'paused' : state.running ? 'running' : 'stopped';
  $statusDot.className  = 'status-dot ' + (STATUS_LABELS[phase]?.cls || 'stopped');
  $statusText.textContent = STATUS_LABELS[phase]?.text || 'Idle';

  const total     = state.queue?.length || 0;
  const done      = (state.currentJobIndex || 0);
  const submitted = state.queue?.filter(e => e.status === 'submitted').length || 0;
  const pending   = total - done;

  $statTotal.textContent   = total;
  $statSub.textContent     = submitted;
  $statPending.textContent = pending;

  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  $progressBar.style.width = pct + '%';

  $emptyState.style.display = 'none';
  $queueTitle.classList.remove('hidden');

  // Show last 6 queue entries
  const recent = [...(state.queue || [])].slice(-6).reverse();
  $queueList.innerHTML = recent.map(entry => {
    const job    = entry.job || {};
    const css    = STATUS_CSS[entry.status] || 's-queued';
    const label  = STATUS_LABELS_JOB[entry.status] || entry.status;
    const step   = entry.stepsDone && entry.stepsTotal
                 ? `${entry.stepsDone}/${entry.stepsTotal}` : '';
    return `
      <div class="queue-item">
        <div class="qi-info">
          <div class="qi-title">${esc(job.title || 'Unknown')}</div>
          <div class="qi-sub">${esc(job.company || '')}${step ? ' · Step ' + step : ''}</div>
        </div>
        <div class="qi-status ${css}">${label}</div>
      </div>
    `;
  }).join('');

  renderActiveControls(state);
}

function renderIdleControls() {
  $controls.innerHTML = `<button class="btn-open" id="openDashBtn">Open Dashboard</button>`;
  hookDashboardBtn();
}

function renderActiveControls(state) {
  if (state.paused) {
    $controls.innerHTML = `
      <button class="btn-resume" id="resumeBtn">▶ Resume</button>
      <button class="btn-stop"   id="stopBtn">■ Stop</button>
    `;
    document.getElementById('resumeBtn').onclick = () => bg('RESUME_AUTO_APPLY');
    document.getElementById('stopBtn').onclick   = () => bg('STOP_AUTO_APPLY');
  } else if (state.running) {
    $controls.innerHTML = `
      <button class="btn-pause" id="pauseBtn">⏸ Pause</button>
      <button class="btn-stop"  id="stopBtn">■ Stop</button>
    `;
    document.getElementById('pauseBtn').onclick = () => bg('PAUSE_AUTO_APPLY');
    document.getElementById('stopBtn').onclick  = () => bg('STOP_AUTO_APPLY');
  } else {
    renderIdleControls();
  }
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ── Background messaging ──────────────────────────────────────────────────────
function bg(type, extra = {}) {
  chrome.runtime.sendMessage({ type, ...extra }, (state) => {
    if (chrome.runtime.lastError) return;
    if (state?.ok) poll();
  });
}

// ── Dashboard link ─────────────────────────────────────────────────────────────
function hookDashboardBtn() {
  const btn = document.getElementById('openDashBtn');
  if (btn) btn.onclick = openDash;
}

function openDash() {
  chrome.tabs.query({ url: ['*://*/AI-Job-Finder.html', 'file://*/AI-Job-Finder.html'] }, tabs => {
    if (tabs.length > 0) {
      chrome.tabs.update(tabs[0].id, { active: true });
      chrome.windows.update(tabs[0].windowId, { focused: true });
    } else {
      chrome.tabs.create({ url: chrome.runtime.getURL('') });
    }
    window.close();
  });
}

document.getElementById('openDashLink').onclick = (e) => { e.preventDefault(); openDash(); };

function refreshNaukriStatus() {
  chrome.runtime.sendMessage({ type: 'CHECK_NAUKRI_LOGIN' }, (resp) => {
    const el = document.getElementById('naukriPopupStatus');
    if (!el) return;
    if (chrome.runtime.lastError || !resp) {
      el.textContent = 'Naukri: extension busy';
      return;
    }
    el.textContent = resp.loggedIn ? 'Naukri: logged in' : 'Naukri: login needed';
  });
}

const naukriBtn = document.getElementById('naukriLoginBtn');
if (naukriBtn) {
  naukriBtn.onclick = () => {
    chrome.runtime.sendMessage({ type: 'OPEN_NAUKRI_LOGIN', query: 'Software Engineer', location: 'India' }, () => {
      refreshNaukriStatus();
    });
  };
}

// ── Polling ────────────────────────────────────────────────────────────────────
function poll() {
  chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
    if (chrome.runtime.lastError) { render(null); return; }
    render(state);
  });
}

// Poll every 2 s while popup is open
poll();
refreshNaukriStatus();
const pollTimer = setInterval(poll, 2000);
const naukriTimer = setInterval(refreshNaukriStatus, 4000);
window.addEventListener('unload', () => {
  clearInterval(pollTimer);
  clearInterval(naukriTimer);
});
