/**
 * background.js — Service Worker (Manifest V3)
 *
 * Responsibilities:
 *   - Maintain the auto-apply queue in chrome.storage.local
 *   - Open job tabs one at a time, wait for content.js to signal ready
 *   - Relay messages from AI-Job-Finder.html dashboard → content.js and back
 *   - POST status updates to the FastAPI backend (PostgreSQL source of truth)
 *   - Keep alive via chrome.alarms (MV3 service workers sleep after ~30 s)
 *
 * Message types received from dashboard / popup:
 *   START_AUTO_APPLY  { queue, profile, appAnswers, prefs, apiBase, authToken }
 *   PAUSE_AUTO_APPLY
 *   RESUME_AUTO_APPLY
 *   STOP_AUTO_APPLY
 *   SKIP_JOB         { recordId }
 *   USER_ANSWERED    { recordId, question, answer }
 *   GET_STATE        → responds with current engine state snapshot
 *
 * Message types sent to content.js (via chrome.tabs.sendMessage):
 *   FILL_FORM        { job, profile, appAnswers, coverLetter, recordId, apiBase, authToken, mode }
 *
 * Message types received from content.js:
 *   CONTENT_READY    { tabId }
 *   STATUS_UPDATE    { recordId, status, ...extras }
 *   NEEDS_USER_INPUT { recordId, question }
 *   FORM_SUBMITTED   { recordId, success, adapterUsed }
 *   ERROR            { recordId, error }
 */

// ── Constants ────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'aja_state';     // auto-apply state in chrome.storage.local
const ALARM_KEY = 'aja_keepalive'; // alarm name for service-worker keep-alive
const ALARM_MINS = 0.4;             // ~24 seconds, within MV3 minimum of 0.1667 min

// Platforms where "Review Before Submit" is ALWAYS enforced (cannot be overridden)
const ALWAYS_REVIEW_PLATFORMS = new Set(['linkedin', 'indeed', 'naukri']);

// ── Naukri login-session fetch (one search tab, no job APIs) ────────────────
const NAUKRI_HOSTS = ['https://www.naukri.com/*', 'https://*.naukri.com/*', 'https://naukri.com/*'];
const NAUKRI_LOGIN_MS = 180000;
const NAUKRI_EXTRACT_TRIES = 4;

let naukriFetch = {
  running: false,
  cancelled: false,
  loginWaiter: null,
};

function naukriSlug(value) {
  return String(value || 'software-engineer')
    .toLowerCase()
    .replace(/\+\+/g, 'pp')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'software-engineer';
}

function buildNaukriSearchUrl(query, location) {
  const q = naukriSlug(query);
  const locRaw = String(location || 'india').split(',')[0].trim();
  const loc = naukriSlug(locRaw || 'india');
  if (!loc || loc === 'india' || loc === 'remote') {
    return `https://www.naukri.com/${q}-jobs`;
  }
  return `https://www.naukri.com/${q}-jobs-in-${loc}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForTabComplete(tabId, timeoutMs = 25000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === 'complete') finish();
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId).then((tab) => {
      if (tab.status === 'complete') finish();
    }).catch(finish);
    setTimeout(finish, timeoutMs);
  });
}

async function getAllNaukriTabs() {
  try {
    const allTabs = await chrome.tabs.query({});
    return (allTabs || []).filter((t) => t.url && /naukri\.com/i.test(t.url));
  } catch (_) {
    return [];
  }
}

async function sendToNaukriTab(tabId, msg) {
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch (_) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['naukri-search.js'] });
      return await chrome.tabs.sendMessage(tabId, msg);
    } catch (err) {
      return { error: String(err) };
    }
  }
}

function tabUrlLooksLoggedIn(url) {
  const s = String(url || '');
  // Explicit logged-in paths
  if (/naukri\.com\/mnjuser\/|naukri\.com\/mnj\/(?:homepage|dashboard)|naukri\.com\/mynaukri/i.test(s)) return true;
  return false;
}

function tabUrlLooksLogin(url) {
  return /naukri\.com\/nlogin\//i.test(String(url || ''));
}

async function naukriCookieLoggedIn() {
  try {
    const domains = ['naukri.com', '.naukri.com', 'www.naukri.com'];
    const names = ['nauk_at', 'nauk_lt', 'UNID', 'nauk_usid', 'ppid', 'nkwebuserid', 'logged_in'];
    for (const url of ['https://www.naukri.com/', 'https://naukri.com/']) {
      for (const name of names) {
        const cookie = await chrome.cookies.get({ url, name }).catch(() => null);
        if (cookie && cookie.value) return true;
      }
    }
    for (const domain of domains) {
      const all = await chrome.cookies.getAll({ domain }).catch(() => []);
      if ((all || []).some((c) => /nauk_at|nauk_lt|nauk_usid|nkwebuserid|logged_in|^UNID$|^ppid$/i.test(c.name) && c.value)) {
        return true;
      }
    }
    return false;
  } catch (_) {
    return false;
  }
}

function tabUrlLooksSearch(url) {
  return /naukri\.com\/[a-z0-9-]+-jobs/i.test(String(url || ''));
}

async function tabLooksLoggedIn(tab) {
  if (!tab) return false;
  if (tabUrlLooksLoggedIn(tab.url) || tabUrlLooksSearch(tab.url)) return true;
  if (await naukriCookieLoggedIn()) return true;
  const info = await sendToNaukriTab(tab.id, { type: 'CHECK_NAUKRI_LOGIN' });
  return !!(info && info.loggedIn);
}

async function inspectNaukriTabs() {
  const cookieOn = await naukriCookieLoggedIn();
  const tabs = await getAllNaukriTabs();

  // Prefer tabs whose URL directly signals a logged-in state or search page
  for (const tab of tabs) {
    if (tabUrlLooksLoggedIn(tab.url) || tabUrlLooksSearch(tab.url)) {
      return { loggedIn: true, tabId: tab.id, url: tab.url };
    }
  }

  // Cookies confirmed — return logged-in
  if (cookieOn) {
    const bestTab = tabs.find((t) => !tabUrlLooksLogin(t.url)) || tabs[0];
    return { loggedIn: true, tabId: bestTab?.id || null, url: bestTab?.url || null };
  }

  // Ask content scripts on each tab — check all tabs before deciding
  let candidateTabId = tabs[0]?.id || null;
  let candidateUrl = tabs[0]?.url || null;
  let hasLoginTab = false;

  for (const tab of tabs) {
    const info = await sendToNaukriTab(tab.id, { type: 'CHECK_NAUKRI_LOGIN' });
    if (info && info.loggedIn) {
      return { loggedIn: true, tabId: tab.id, url: tab.url };
    }
    if ((info && info.loginPage) || tabUrlLooksLogin(tab.url)) {
      hasLoginTab = true;
    } else if (!candidateTabId) {
      candidateTabId = tab.id;
      candidateUrl = tab.url;
    }
  }

  return { loggedIn: false, loginPage: hasLoginTab, tabId: candidateTabId, url: candidateUrl };
}

function waitForNaukriLoginOrPoll(timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (naukriFetch.loginWaiter === finish) naukriFetch.loginWaiter = null;
      resolve(value);
    };
    naukriFetch.loginWaiter = finish;
    setTimeout(() => finish('poll'), timeoutMs);
  });
}

async function waitUntilNaukriLoggedIn(tabId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !naukriFetch.cancelled) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (await tabLooksLoggedIn(tab)) return true;
    const any = await inspectNaukriTabs();
    if (any.loggedIn) return true;
    const signaled = await waitForNaukriLoginOrPoll(2500);
    if (signaled === true) return true;
  }
  return false;
}

async function openOrReuseNaukriTab(url, existingTabId) {
  if (existingTabId) {
    try {
      await chrome.tabs.update(existingTabId, { url, active: true });
      return existingTabId;
    } catch (_) { /* tab may have closed */ }
  }
  const tab = await chrome.tabs.create({ url, active: true });
  return tab.id;
}

async function extractNaukriJobsFromTab(tabId) {
  console.log('[AJA Background] Waiting for tab completion, tabId:', tabId);
  await waitForTabComplete(tabId);
  await sleep(1000);
  let last = { jobs: [], loggedIn: false };
  for (let i = 0; i < NAUKRI_EXTRACT_TRIES; i++) {
    if (naukriFetch.cancelled) return { cancelled: true, jobs: [] };
    broadcastToDashboard({
      type: 'NAUKRI_PROGRESS',
      message: `Reading job listings from Naukri (attempt ${i + 1}/${NAUKRI_EXTRACT_TRIES})...`
    });
    console.log(`[AJA Background] Requesting EXTRACT_NAUKRI_JOBS try ${i + 1}/${NAUKRI_EXTRACT_TRIES} from tabId:`, tabId);
    last = await sendToNaukriTab(tabId, { type: 'EXTRACT_NAUKRI_JOBS' }) || last;
    console.log('[AJA Background] Tab response:', last);
    if (last.jobs && last.jobs.length) return last;
    if (last.loginPage || last.loggedIn === false) return last;
    if (last.blocked) return last;
    await sleep(1200);
  }
  return last;
}

async function startNaukriFetch(msg) {
  if (naukriFetch.running) {
    console.log('[AJA Background] A Naukri fetch is already running.');
    return { ok: false, reason: 'A Naukri fetch is already running.' };
  }
  naukriFetch.running = true;
  naukriFetch.cancelled = false;
  const query = msg.query || 'Software Engineer';
  const location = msg.location || 'India';
  const searchUrl = buildNaukriSearchUrl(query, location);
  const loginUrl = 'https://www.naukri.com/nlogin/login?URL=' + encodeURIComponent(searchUrl);
  console.log('[AJA Background] startNaukriFetch query:', query, 'location:', location, 'searchUrl:', searchUrl);

  broadcastToDashboard({
    type: 'NAUKRI_PROGRESS',
    message: `Checking Naukri login session for "${query}"...`
  });

  try {
    let session = await inspectNaukriTabs();
    console.log('[AJA Background] initial inspectNaukriTabs:', session);
    if (!session.loggedIn) {
      broadcastToDashboard({
        type: 'NAUKRI_LOGIN_REQUIRED',
        searchUrl,
        message: 'Log in to Naukri in the opened tab. We only read that search page after you sign in.',
      });
      const tabId = await openOrReuseNaukriTab(loginUrl, session.tabId);
      await waitForTabComplete(tabId);
      await sendToNaukriTab(tabId, { type: 'NAUKRI_SHOW_LOGIN_HINT' });

      const loggedIn = await waitUntilNaukriLoggedIn(tabId, NAUKRI_LOGIN_MS);
      if (loggedIn) session = { loggedIn: true, tabId };

      if (!session.loggedIn) {
        console.log('[AJA Background] Naukri login not completed.');
        broadcastToDashboard({
          type: 'NAUKRI_LOGIN_TIMEOUT',
          message: 'Naukri login was not completed. Other platforms were still searched.',
        });
        return;
      }
    }

    broadcastToDashboard({
      type: 'NAUKRI_PROGRESS',
      message: `Navigating to Naukri search for "${query}"...`
    });

    let extracted = { jobs: [] };
    // If the tab is already on a matching search page, try extracting right away
    if (session.tabId && tabUrlLooksSearch(session.url) && session.url.includes(naukriSlug(query))) {
      console.log('[AJA Background] Extracting directly from existing search tabId:', session.tabId);
      extracted = await extractNaukriJobsFromTab(session.tabId);
    }

    // Otherwise navigate or open the specific search URL directly
    if (!extracted.jobs || !extracted.jobs.length) {
      const tabId = await openOrReuseNaukriTab(searchUrl, session.tabId);
      console.log('[AJA Background] Search tab opened/reused, tabId:', tabId);
      broadcastToDashboard({
        type: 'NAUKRI_PROGRESS',
        message: `Waiting for Naukri job listings to render...`
      });
      extracted = await extractNaukriJobsFromTab(tabId);
    }

    console.log('[AJA Background] Final extracted jobs result:', extracted.jobs ? extracted.jobs.length : 0);
    if (extracted.cancelled) {
      broadcastToDashboard({ type: 'NAUKRI_FETCH_ERROR', message: 'Naukri search cancelled.' });
      return;
    }
    if (extracted.loginPage || extracted.loggedIn === false) {
      broadcastToDashboard({
        type: 'NAUKRI_LOGIN_REQUIRED',
        searchUrl,
        message: 'Naukri still needs a login. Sign in, then click “I’ve logged in”.',
      });
      const loggedInAgain = await waitUntilNaukriLoggedIn(tabId, NAUKRI_LOGIN_MS);
      if (!loggedInAgain) {
        broadcastToDashboard({
          type: 'NAUKRI_LOGIN_TIMEOUT',
          message: 'Naukri login was not completed. Other platforms were still searched.',
        });
        return;
      }
      extracted = await extractNaukriJobsFromTab(tabId);
    }
    if (extracted.blocked) {
      broadcastToDashboard({
        type: 'NAUKRI_FETCH_ERROR',
        message: 'Naukri showed a verification page. Complete it in that tab and search again.',
      });
      return;
    }
    if (extracted.error && !(extracted.jobs && extracted.jobs.length)) {
      broadcastToDashboard({
        type: 'NAUKRI_FETCH_ERROR',
        message: extracted.error,
      });
      return;
    }

    broadcastToDashboard({
      type: 'NAUKRI_PROGRESS',
      message: `Found ${extracted.jobs ? extracted.jobs.length : 0} live jobs on Naukri!`
    });

    broadcastToDashboard({
      type: 'NAUKRI_JOBS_READY',
      jobs: extracted.jobs || [],
      loggedIn: true,
    });
  } catch (err) {
    broadcastToDashboard({
      type: 'NAUKRI_FETCH_ERROR',
      message: String(err && err.message ? err.message : err),
    });
  } finally {
    naukriFetch.running = false;
    naukriFetch.loginWaiter = null;
  }
}

// ── In-memory engine state (rebuilt from storage on wake) ────────────────────
let engineState = {
  running: false,
  paused: false,
  currentJobIndex: 0,
  queue: [],         // array of { job, recordId }
  profile: null,
  appAnswers: {},
  prefs: {},
  apiBase: '',
  authToken: '',
  activeTabId: null,
};

// ── Keep-alive alarm ─────────────────────────────────────────────────────────
chrome.alarms.create(ALARM_KEY, { periodInMinutes: ALARM_MINS });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_KEY) { /* heartbeat — keeps service worker alive */ }
});

// ── Persist / restore state ──────────────────────────────────────────────────
async function persistState() {
  await chrome.storage.local.set({ [STORAGE_KEY]: engineState });
}

async function restoreState() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  if (data[STORAGE_KEY]) {
    engineState = { ...engineState, ...data[STORAGE_KEY] };
    // Never auto-resume a running session after service worker restart — require explicit start
    engineState.running = false;
  }
}

// ── Backend API helpers ───────────────────────────────────────────────────────
async function apiPatch(path, body) {
  const { apiBase, authToken } = engineState;
  if (!apiBase || !authToken) return null;
  try {
    const res = await fetch(`${apiBase}${path}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) console.warn('[BG] API PATCH failed', path, res.status);
    return res.ok ? await res.json() : null;
  } catch (e) {
    console.warn('[BG] API PATCH error', path, e.message);
    return null;
  }
}

async function apiPost(path, body) {
  const { apiBase, authToken } = engineState;
  if (!apiBase || !authToken) return null;
  try {
    const res = await fetch(`${apiBase}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) console.warn('[BG] API POST failed', path, res.status);
    return res.ok ? await res.json() : null;
  } catch (e) {
    console.warn('[BG] API POST error', path, e.message);
    return null;
  }
}

// Update status in backend + chrome.storage queue entry
async function updateStatus(recordId, status, extras = {}) {
  // Update local queue entry
  const entry = engineState.queue.find(e => e.recordId === recordId);
  if (entry) {
    entry.status = status;
    entry.currentStep = extras.current_step_name || entry.currentStep;
    entry.stepsTotal = extras.total_steps ?? entry.stepsTotal;
    entry.stepsDone = extras.steps_completed ?? entry.stepsDone;
  }
  await persistState();

  // Sync to backend
  await apiPatch(`/auto-apply/${recordId}/status`, { status, ...extras });

  // Notify dashboard
  broadcastToDashboard({ type: 'STATUS_UPDATE', recordId, status, ...extras });
}

// ── Cover letter generation (mirrors AI-Job-Finder.html buildCoverLetter) ────
function buildCoverLetter(profile, job) {
  const name = profile?.name || '[Your Name]';
  const email = profile?.email || '[Your Email]';
  const role = profile?.preferredRole || 'Software Engineer';
  const skills = (profile?.skills || []).slice(0, 6).join(', ') || 'relevant technologies';
  const exp = profile?.experienceYears ? `${profile.experienceYears} years of` : 'relevant';
  const title = job?.title || '[Job Title]';
  const company = job?.company || '[Company]';
  return `${name}\n${email}\n\nHiring Manager,\n${company}\n\nDear Hiring Team,\n\n` +
    `I am writing to express my strong interest in the ${title} position at ${company}. ` +
    `With ${exp} experience in ${skills}, I am confident I would be a valuable addition to your team.\n\n` +
    `My background in ${role} aligns well with this role. ` +
    `I have hands-on experience with ${skills}, which I believe will allow me to contribute meaningfully from day one.\n\n` +
    `I am excited about the opportunity to bring my skills to ${company} and contribute to your engineering team. ` +
    `I would welcome the chance to discuss how my experience matches your needs.\n\n` +
    `Thank you for your consideration. I look forward to hearing from you.\n\nSincerely,\n${name}`;
}

// ── Determine effective submit mode for a job ─────────────────────────────────
function effectiveMode(job, userPref) {
  const platform = (job.platform || '').toLowerCase();
  if (ALWAYS_REVIEW_PLATFORMS.has(platform)) return 'review'; // always Review Before Submit
  return userPref || 'review'; // default to review
}

// ── Open next job in queue ────────────────────────────────────────────────────
async function processNextJob() {
  if (!engineState.running || engineState.paused) return;

  const idx = engineState.currentJobIndex;
  if (idx >= engineState.queue.length) {
    // Queue exhausted
    engineState.running = false;
    await persistState();
    broadcastToDashboard({ type: 'QUEUE_COMPLETE', processed: idx });
    return;
  }

  const entry = engineState.queue[idx];
  const { job, recordId } = entry;
  const url = job.url || job.careersUrl || job.job_url;

  if (!url) {
    await updateStatus(recordId, 'failed', { error_message: 'No URL for this job.' });
    engineState.currentJobIndex++;
    await persistState();
    await processNextJob();
    return;
  }

  try {
    // Open the job application page
    const tab = await chrome.tabs.create({ url, active: true });
    engineState.activeTabId = tab.id;
    await persistState();
    await updateStatus(recordId, 'opened');

    // Wait for content.js to signal CONTENT_READY (with timeout)
    await waitForContentReady(tab.id, recordId);
  } catch (e) {
    await updateStatus(recordId, 'failed', { error_message: String(e) });
    await advanceQueue();
  }
}

function waitForContentReady(tabId, recordId) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(async () => {
      chrome.runtime.onMessage.removeListener(listener);
      // Content script didn't respond — send fill anyway (it may already be loaded)
      sendFillMessage(tabId, recordId).then(resolve).catch(reject);
    }, 8000);

    const listener = (msg, sender) => {
      if (msg.type === 'CONTENT_READY' && sender.tab?.id === tabId) {
        clearTimeout(timeout);
        chrome.runtime.onMessage.removeListener(listener);
        sendFillMessage(tabId, recordId).then(resolve).catch(reject);
        return true;
      }
    };
    chrome.runtime.onMessage.addListener(listener);
  });
}

async function sendFillMessage(tabId, recordId) {
  const entry = engineState.queue.find(e => e.recordId === recordId);
  if (!entry) return;
  const { job } = entry;
  const coverLetter = buildCoverLetter(engineState.profile, job);
  const mode = effectiveMode(job, engineState.prefs?.submitMode);

  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'FILL_FORM',
      job,
      profile: engineState.profile,
      appAnswers: engineState.appAnswers,
      coverLetter,
      recordId,
      apiBase: engineState.apiBase,
      authToken: engineState.authToken,
      mode,        // 'review' | 'auto'
    });
  } catch (e) {
    console.warn('[BG] sendMessage failed, tab may not support content scripts:', e.message);
    await updateStatus(recordId, 'failed', { error_message: 'Could not inject into page (unsupported URL).' });
    await advanceQueue();
  }
}

// Advance to next job after delay
async function advanceQueue() {
  engineState.currentJobIndex++;
  await persistState();
  const delay = (engineState.prefs?.delaySeconds || 5) * 1000;
  setTimeout(processNextJob, delay);
}

// ── Message handler ───────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleMessage(msg, sender).then(sendResponse).catch((e) => {
    console.error('[BG] message handler error:', e);
    sendResponse({ error: String(e) });
  });
  return true; // keep channel open for async response
});

async function handleMessage(msg, sender) {
  switch (msg.type) {

    case 'FETCH_NAUKRI_JOBS': {
      startNaukriFetch(msg);
      return { ok: true, started: true };
    }

    case 'CHECK_NAUKRI_LOGIN': {
      const session = await inspectNaukriTabs();
      const cookieOn = await naukriCookieLoggedIn();
      return { ok: true, loggedIn: !!(session.loggedIn || cookieOn), hasTab: !!session.tabId };
    }

    case 'GET_NAUKRI_CACHED_JOBS': {
      const data = await chrome.storage.local.get('aja_naukri_jobs');
      return data.aja_naukri_jobs || { jobs: [] };
    }

    case 'NAUKRI_AUTO_EXTRACTED': {
      const jobs = msg.jobs || [];
      await chrome.storage.local.set({
        aja_naukri_jobs: { jobs, at: Date.now(), url: msg.url || '' },
      });
      broadcastToDashboard({ type: 'NAUKRI_JOBS_READY', jobs, loggedIn: true });
      return { ok: true, count: jobs.length };
    }

    case 'OPEN_NAUKRI_LOGIN': {
      const query = msg.query || 'Software Engineer';
      const location = msg.location || 'India';
      const searchUrl = buildNaukriSearchUrl(query, location);
      const loginUrl = 'https://www.naukri.com/nlogin/login?URL=' + encodeURIComponent(searchUrl);
      const session = await inspectNaukriTabs();
      const targetUrl = session.loggedIn ? searchUrl : loginUrl;
      const tabId = await openOrReuseNaukriTab(targetUrl, session.tabId);
      await chrome.tabs.update(tabId, { active: true }).catch(() => { });
      await waitForTabComplete(tabId);
      await sleep(600);
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      const loggedIn = session.loggedIn || await tabLooksLoggedIn(tab);
      if (!loggedIn) await sendToNaukriTab(tabId, { type: 'NAUKRI_SHOW_LOGIN_HINT' });
      return { ok: true, loggedIn, url: (tab && tab.url) || targetUrl };
    }

    case 'OPEN_NAUKRI_GOOGLE_LOGIN': {
      const query = msg.query || 'Software Engineer';
      const location = msg.location || 'India';
      const searchUrl = buildNaukriSearchUrl(query, location);
      const loginUrl = 'https://www.naukri.com/nlogin/login?URL=' + encodeURIComponent(searchUrl) + '#aja-google';
      const session = await inspectNaukriTabs();
      if (session.loggedIn) {
        startNaukriFetch({ query, location });
        return { ok: true, loggedIn: true };
      }
      const tabId = await openOrReuseNaukriTab(loginUrl, session.tabId);
      await chrome.tabs.update(tabId, { active: true }).catch(() => { });
      await waitForTabComplete(tabId);
      await sleep(900);
      const clicked = await sendToNaukriTab(tabId, { type: 'CLICK_NAUKRI_GOOGLE' });
      waitUntilNaukriLoggedIn(tabId, NAUKRI_LOGIN_MS).then((ok) => {
        if (ok && !naukriFetch.running) startNaukriFetch({ query, location });
      });
      return { ok: true, loggedIn: false, clicked: !!(clicked && clicked.ok) };
    }

    case 'FILL_NAUKRI_LOGIN': {
      const username = String(msg.username || '').trim();
      const password = String(msg.password || '');
      if (!username || !password) return { ok: false, error: 'Enter Naukri ID and password.' };
      const query = msg.query || 'Software Engineer';
      const location = msg.location || 'India';
      const searchUrl = buildNaukriSearchUrl(query, location);
      const loginUrl = 'https://www.naukri.com/nlogin/login?URL=' + encodeURIComponent(searchUrl);
      const session = await inspectNaukriTabs();
      const tabId = await openOrReuseNaukriTab(loginUrl, session.tabId);
      await chrome.tabs.update(tabId, { active: true }).catch(() => { });
      await waitForTabComplete(tabId);
      await sleep(800);
      const filled = await sendToNaukriTab(tabId, { type: 'FILL_NAUKRI_LOGIN', username, password });
      const loggedIn = await waitUntilNaukriLoggedIn(tabId, 120000);
      if (loggedIn) {
        startNaukriFetch({ query, location });
        return { ok: true, loggedIn: true, filled: !!(filled && filled.ok) };
      }
      return {
        ok: false,
        filled: !!(filled && filled.ok),
        loggedIn: false,
        error: 'Naukri still needs OTP or login. Finish it on the Naukri tab, then click I’ve logged in.',
      };
    }

    case 'NAUKRI_LOGIN_CONTINUE': {
      if (typeof naukriFetch.loginWaiter === 'function') naukriFetch.loginWaiter(true);
      const session = await inspectNaukriTabs();
      return { ok: true, loggedIn: !!session.loggedIn, url: session.url || null };
    }

    case 'CANCEL_NAUKRI_FETCH': {
      naukriFetch.cancelled = true;
      if (typeof naukriFetch.loginWaiter === 'function') naukriFetch.loginWaiter(false);
      return { ok: true };
    }

    case 'START_AUTO_APPLY': {
      if (engineState.running) return { ok: false, reason: 'Already running.' };

      // Enqueue jobs on backend first
      const enqueueRes = await apiPost('/auto-apply/enqueue', {
        jobs: msg.queue.map(j => ({
          id: j.id,
          title: j.title,
          company: j.company,
          url: j.url || j.careersUrl || j.job_url,
          platform: j.platform,
          match: j.match || j.match_score,
        })),
      });

      // Build local queue — map each job to its backend record ID
      const records = enqueueRes || [];
      const queueEntries = msg.queue.map((job, i) => ({
        job,
        recordId: records[i]?.id || null,
        status: 'queued',
        stepsDone: 0,
        stepsTotal: null,
        currentStep: null,
      }));

      engineState = {
        ...engineState,
        running: true,
        paused: false,
        currentJobIndex: 0,
        queue: queueEntries,
        profile: msg.profile,
        appAnswers: msg.appAnswers || {},
        prefs: msg.prefs || {},
        apiBase: msg.apiBase || '',
        authToken: msg.authToken || '',
        activeTabId: null,
      };
      await persistState();
      processNextJob();
      return { ok: true, queued: queueEntries.length };
    }

    case 'PAUSE_AUTO_APPLY':
      engineState.paused = true;
      await persistState();
      broadcastToDashboard({ type: 'PAUSED' });
      return { ok: true };

    case 'RESUME_AUTO_APPLY':
      engineState.paused = false;
      await persistState();
      broadcastToDashboard({ type: 'RESUMED' });
      processNextJob();
      return { ok: true };

    case 'STOP_AUTO_APPLY':
      engineState.running = false;
      engineState.paused = false;
      await persistState();
      broadcastToDashboard({ type: 'STOPPED' });
      return { ok: true };

    case 'SKIP_JOB': {
      const { recordId } = msg;
      await updateStatus(recordId, 'skipped', { notes: 'Skipped by user.' });
      await advanceQueue();
      return { ok: true };
    }

    case 'USER_ANSWERED': {
      const { recordId, question, answer } = msg;
      // Log to backend
      await apiPost(`/auto-apply/${recordId}/questions`, {
        question,
        answer,
        answered_by: 'user',
      });
      // Tell content.js to resume with user's answer
      if (engineState.activeTabId) {
        chrome.tabs.sendMessage(engineState.activeTabId, {
          type: 'USER_ANSWER_PROVIDED',
          recordId,
          question,
          answer,
        });
      }
      return { ok: true };
    }

    // ── From content.js ──────────────────────────────────────────────────────

    case 'CONTENT_READY':
      return { ok: true }; // handled in waitForContentReady listener

    case 'STATUS_UPDATE': {
      const { recordId, status, ...extras } = msg;
      await updateStatus(recordId, status, extras);
      if (['submitted', 'failed', 'skipped', 'unknown'].includes(status)) {
        await advanceQueue();
      }
      return { ok: true };
    }

    case 'NEEDS_USER_INPUT': {
      const { recordId, question } = msg;
      await updateStatus(recordId, 'needs-user-input');

      // Try AI classification first
      const classified = await apiPost('/auto-apply/classify-question', {
        question,
        profile: engineState.profile || {},
        application_answers: engineState.appAnswers || {},
      });

      if (classified && !classified.needs_user_input && classified.answer !== null) {
        // We got a confident answer — send it back to content.js
        await apiPost(`/auto-apply/${recordId}/questions`, {
          question,
          answer: classified.answer,
          answered_by: 'ai',
        });
        if (engineState.activeTabId) {
          chrome.tabs.sendMessage(engineState.activeTabId, {
            type: 'USER_ANSWER_PROVIDED',
            recordId,
            question,
            answer: classified.answer,
          });
        }
        await updateStatus(recordId, 'in-progress');
      } else {
        // Needs real user attention — notify dashboard
        broadcastToDashboard({ type: 'NEEDS_USER_INPUT', recordId, question, classified });
        // Show browser notification
        chrome.notifications.create(`needs-input-${recordId}`, {
          type: 'basic',
          iconUrl: 'icons/icon48.png',
          title: 'Auto Apply — Input Required',
          message: `Question on job application: "${question.slice(0, 80)}..."`,
        });
      }
      return { ok: true };
    }

    case 'FORM_SUBMITTED': {
      const { recordId, success, adapterUsed } = msg;
      const finalStatus = success ? 'submitted' : 'unknown';
      await updateStatus(recordId, finalStatus, {
        submission_result: success ? 'success' : 'unknown',
        adapter_used: adapterUsed,
      });
      await advanceQueue();
      return { ok: true };
    }

    case 'ERROR': {
      const { recordId, error } = msg;
      await updateStatus(recordId, 'failed', { error_message: error });
      await advanceQueue();
      return { ok: true };
    }

    case 'GET_STATE':
      return {
        running: engineState.running,
        paused: engineState.paused,
        total: engineState.queue.length,
        current: engineState.currentJobIndex,
        queue: engineState.queue,
      };

    default:
      return { ok: false, reason: 'Unknown message type: ' + msg.type };
  }
}

// ── External message from AI-Job-Finder.html (via window.postMessage relay) ──
// The HTML page cannot call chrome.runtime.sendMessage directly (it's a file:// page),
// so it uses a relay via a content script injected into itself.
// However for simplicity we expose a global that popup.js can use.

// ── Broadcast to dashboard tabs ───────────────────────────────────────────────
async function broadcastToDashboard(msg) {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.url && (tab.url.includes('AI-Job-Finder') || tab.url.includes('ai-job-finder'))) {
        chrome.tabs.sendMessage(tab.id, { ...msg, type: 'DASHBOARD_UPDATE', event: msg.type }).catch(() => { });
      }
    }
  } catch (_) { /* ignore — dashboard may not be open */ }
}

// ── Init ──────────────────────────────────────────────────────────────────────
restoreState();
