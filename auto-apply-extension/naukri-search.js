/**
 * naukri-search.js — Runs only on naukri.com
 *
 * Reads jobs from the page the user is already viewing after they log in.
 * Does not call Naukri job APIs (those get flagged as suspicious).
 */
(function () {
  'use strict';

  if (window !== window.top) return;
  if (window.__ajaNaukriSearchLoaded) return;
  window.__ajaNaukriSearchLoaded = true;

  const LOGIN_RE = /\/nlogin\/|\/mnj\/login/i;
  const LOGGED_IN_URL_RE = /\/mnjuser\/|\/mnj\/(?:homepage|dashboard)/i;

  function isLoginUrl(url) {
    return LOGIN_RE.test(String(url || location.href));
  }

  function urlLooksLoggedIn(url) {
    return LOGGED_IN_URL_RE.test(String(url || location.href));
  }

  function pageHasLoginForm() {
    return !!document.querySelector('#usernameField, #passwordField, input[name="username"], form[action*="nlogin"]');
  }

  function pageLooksLoggedIn() {
    if (urlLooksLoggedIn(location.href)) return true;
    if (isLoginUrl(location.href)) return false;
    if (/\/[a-z0-9-]+-jobs/i.test(location.pathname) && !pageHasLoginForm()) return true;

    // Check localStorage for logged-in user session data
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i) || '';
        const val = localStorage.getItem(key) || '';
        if (/user|profile|token|auth|session|account/i.test(key) && val.length > 5) {
          return true;
        }
      }
    } catch (_) {}

    // Cookies readable from page context (non-HttpOnly ones only, but worth trying)
    const cookie = document.cookie || '';
    if (/nauk_at=|nauk_lt=|nauk_usid=|logged_in=|c_user=/i.test(cookie)) return true;

    // Nav / profile UI elements present after login
    if (document.querySelector(
      '.nI-gNb-drawer, .nI-gNb-icon-img, [class*="nI-gNb-drawer"], ' +
      '.nI-gNb-info, .view-profile-link, [class*="view-profile"], ' +
      '[data-ga-label="userAvatar"], [data-ga-label="user-avatar"], ' +
      '[class*="userAvatar"], [class*="user-avatar"], ' +
      'a[href*="/mnjuser/profile"], a[href*="/mnjuser/homepage"], ' +
      '.user-name, [class*="userName"], [class*="user_name"], ' +
      '[class*="logged-in"], [class*="loggedIn"], ' +
      '.nI-gNb-user-icon, [class*="nI-gNb-user"], ' +
      'a[href*="/mynaukri"], a[href*="logout"], a[href*="signout"]'
    )) return true;

    // Text-based heuristics — expand with more logged-in-only phrases
    const text = (document.body && document.body.innerText) || '';
    if (/recommended for you|update profile|naukri pulse|profile performance|early vacancies/i.test(text)) return true;
    if (/logout|sign out|my profile|my jobs|my activity|saved jobs|applied jobs/i.test(text)) return true;
    if (/complete your profile|profile views|recruiter actions/i.test(text)) return true;

    return false;
  }


  function pageLooksBlocked() {
    const text = ((document.body && document.body.innerText) || '') + ' ' + document.title;
    return /unusual traffic|suspicious|access denied|attention required|verify you are human/i.test(text);
  }

  function absUrl(href) {
    if (!href) return '';
    try { return new URL(href, location.origin).href; } catch (_) { return href; }
  }

  function textOf(el) {
    return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  }

  function mapRawJob(raw) {
    if (!raw) return null;
    const title = raw.title || raw.jobTitle || raw.desig || '';
    const company = raw.company || raw.companyName || raw.companyDisplayName || raw.org || '';
    const placeholders = raw.placeholders || [];
    const byType = {};
    placeholders.forEach((p) => {
      if (p && p.type) byType[String(p.type).toLowerCase()] = p.label || p.value || '';
    });
    const location = raw.location || raw.placeholdersLocation || byType.location || raw.jobLocation || '';
    const experience = raw.experience || byType.experience || raw.experienceText || '';
    const salary = raw.salary || byType.salary || raw.salaryDetail || 'Not disclosed';
    const description = raw.description || raw.jobDescription || raw.jobDetails || '';
    const url = absUrl(
      raw.url || raw.jdURL || raw.jobUrl || raw.staticUrl ||
      (raw.jobId ? ('https://www.naukri.com/job-listings-' + raw.jobId) : '')
    );
    if (!title || !url) return null;
    return {
      title,
      company: company || 'Company',
      location: location || 'India',
      experience: experience || 'As per JD',
      salary: salary || 'Not disclosed',
      description: String(description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400),
      url,
      platform: 'Naukri',
    };
  }

  function walkJobArrays(node, jobs, depth) {
    if (!node || depth > 8) return;
    if (Array.isArray(node)) {
      node.forEach((item) => {
        if (item && (item.jobTitle || item.title) && (item.jobId || item.jdURL || item.jobUrl || item.staticUrl)) {
          const mapped = mapRawJob(item);
          if (mapped) jobs.push(mapped);
        } else {
          walkJobArrays(item, jobs, (depth || 0) + 1);
        }
      });
      return;
    }
    if (typeof node === 'object') {
      Object.keys(node).forEach((k) => walkJobArrays(node[k], jobs, (depth || 0) + 1));
    }
  }

  function extractFromEmbeddedState() {
    const bags = [
      window.__INITIAL_STATE__,
      window.initialState,
      window.__PRELOADED_STATE__,
    ];
    const jobs = [];
    bags.forEach((state) => {
      if (!state) return;
      const lists = [
        state.jobDetails,
        state.jobs,
        state.search && state.search.jobDetails,
        state.srp && state.srp.jobDetails,
      ];
      lists.forEach((list) => {
        if (!Array.isArray(list)) return;
        list.forEach((item) => {
          const mapped = mapRawJob(item);
          if (mapped) jobs.push(mapped);
        });
      });
    });
    if (jobs.length) return jobs;

    const nextEl = document.getElementById('__NEXT_DATA__');
    if (nextEl && nextEl.textContent) {
      try {
        walkJobArrays(JSON.parse(nextEl.textContent), jobs);
        if (jobs.length) return jobs;
      } catch (_) { /* ignore */ }
    }

    const scripts = document.querySelectorAll('script');
    for (let i = 0; i < scripts.length; i++) {
      const t = scripts[i].textContent || '';
      if (t.length < 40 || t.indexOf('jobTitle') === -1) continue;
      const match = t.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});/);
      if (!match) continue;
      try {
        const parsed = JSON.parse(match[1]);
        const list = parsed.jobDetails || (parsed.search && parsed.search.jobDetails) || [];
        if (Array.isArray(list)) {
          list.forEach((item) => {
            const mapped = mapRawJob(item);
            if (mapped) jobs.push(mapped);
          });
        }
        if (jobs.length) return jobs;
      } catch (_) { /* ignore malformed state */ }
    }
    return jobs;
  }

  function jobUrlFromCard(card, titleEl) {
    const href = titleEl && (titleEl.getAttribute('href') || titleEl.href);
    if (href && href !== location.href && !/#$/.test(href) && /job/i.test(href)) return absUrl(href);

    // Check if card contains any job link
    const anyLink = card.querySelector('a[href*="job-listings"], a[href*="job-detail"], a[href*="jid="], a[href*="/job/"]');
    if (anyLink) {
      const h = anyLink.getAttribute('href') || anyLink.href;
      if (h) return absUrl(h);
    }

    // Check data attributes
    const jobId = card.getAttribute('data-job-id') || card.getAttribute('data-jobid') || card.id;
    if (jobId && /\d+/.test(jobId)) {
      const num = jobId.match(/\d+/)[0];
      return 'https://www.naukri.com/job-listings-' + num;
    }

    const rk = Object.keys(card).find((k) =>
      k.indexOf('__reactFiber') === 0 || k.indexOf('__reactInternalInstance') === 0
    );
    let n = rk ? card[rk] : null;
    for (let i = 0; i < 10 && n; i++) {
      const p = n.memoizedProps || {};
      const u = p.jdUrl || p.jdURL || p.jobUrl || p.staticUrl || (p.htmlAttrs && p.htmlAttrs.href);
      if (u && typeof u === 'string') return absUrl(u);
      n = n.return;
    }
    return '';
  }

  function extractFromDom() {
    const cards = document.querySelectorAll([
      '.srp-jobtuple-wrapper',
      'div[class*="srp-jobtuple-wrapper"]',
      'article.jobTuple',
      '.cust-job-tuple',
      '.jobTuple',
      '[data-job-id]',
      'div[class*="styles_job-listing-container"] > div',
      '.styles_jlc__main__VdGDb article',
      'article.cust-job-tuple',
      'div[class*="styles_jlc__main"] article',
      'div[class*="jobtuple"]',
      'div[class*="tuple"]',
    ].join(','));

    const jobs = [];
    cards.forEach((card) => {
      const titleEl = card.querySelector('a.title, a[class*="title"], .jobTupleHeader a, h2 a, [class*="title"] a, .title');
      const companyEl = card.querySelector('a.comp-name, .comp-name, span.comp-name, a[class*="comp-name"], [class*="comp-name"], a[class*="comp"], .companyInfo a, .org');
      const locEl = card.querySelector('.locWdth, [class*="locWdth"], .loc-wrap .loc, [class*="loc"], .location');
      const expEl = card.querySelector('.expwdth, [class*="expwdth"], .exp, [class*="exp"]');
      const salEl = card.querySelector('.sal, .salary, [class*="sal"], [class*="srp-rupee"]');
      const descEl = card.querySelector('.job-desc, .job-description, .ellipsis, [class*="desc"], [class*="job-details"]');
      const titleText = textOf(titleEl) || textOf(card.querySelector('.row2, h2, [class*="title"]'));
      const url = jobUrlFromCard(card, titleEl);
      if (titleText) {
        const mapped = mapRawJob({
          title: titleText,
          company: textOf(companyEl),
          location: textOf(locEl),
          experience: textOf(expEl),
          salary: textOf(salEl),
          description: textOf(descEl),
          url: url || location.href,
        });
        if (mapped) jobs.push(mapped);
      }
    });

    document.querySelectorAll('a[href*="job-listings"], a[href*="/job-detail"], a[href*="jid="]').forEach((a) => {
      const title = textOf(a) || a.getAttribute('title') || '';
      if (!title || title.length < 3) return;
      const wrap = a.closest('article, li, [class*="tuple"], [class*="jobCard"], [data-job-id]') || a.parentElement;
      const mapped = mapRawJob({
        title,
        company: textOf(wrap && wrap.querySelector('[class*="comp"], [class*="org"], .company')),
        location: textOf(wrap && wrap.querySelector('[class*="loc"], .location')),
        url: a.getAttribute('href') || a.href,
      });
      if (mapped) jobs.push(mapped);
    });
    return jobs;
  }

  function dedupe(jobs) {
    const seen = {};
    const out = [];
    jobs.forEach((j) => {
      const key = j.url || (j.title + '|' + j.company);
      if (seen[key]) return;
      seen[key] = 1;
      out.push(j);
    });
    return out;
  }

  function showBanner(kind, title, body) {
    document.getElementById('__aja_naukri_banner')?.remove();
    const colors = {
      info: { border: '#0f766e', title: '#2dd4bf' },
      warn: { border: '#fbbf24', title: '#fbbf24' },
      err: { border: '#b91c1c', title: '#f87171' },
    };
    const c = colors[kind] || colors.info;
    const el = document.createElement('div');
    el.id = '__aja_naukri_banner';
    el.innerHTML = `
      <div style="
        position:fixed;bottom:20px;right:20px;z-index:2147483647;max-width:340px;
        background:#1a2632;color:#f3f1ec;border-radius:16px;padding:16px 18px;
        box-shadow:0 8px 32px rgba(0,0,0,.5);font-family:system-ui,sans-serif;
        border:1px solid ${c.border};
      ">
        <div style="font-weight:800;margin-bottom:6px;color:${c.title}">${title}</div>
        <div style="font-size:.85rem;line-height:1.45;opacity:.92">${body}</div>
      </div>
    `;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 12000);
  }

  function setNativeValue(el, value) {
    if (!el) return;
    el.focus();
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value');
    if (setter && setter.set) setter.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function fillOfficialLogin(username, password) {
    if (!username || !password) return { ok: false, error: 'Missing credentials' };
    const userEl = document.querySelector('#usernameField, input[placeholder*="Email"], input[type="text"][name*="user"], input[type="email"]');
    const passEl = document.querySelector('#passwordField, input[type="password"]');
    if (!userEl || !passEl) {
      showBanner('warn', 'Login form not on this page', 'Open Naukri login, then try again.');
      return { ok: false, error: 'Login form not found', url: location.href };
    }
    setNativeValue(userEl, username);
    await new Promise((r) => setTimeout(r, 250));
    setNativeValue(passEl, password);
    await new Promise((r) => setTimeout(r, 200));
    const btn = document.querySelector('#loginButton, button.btn-primary.loginButton, button[type="submit"]');
    if (btn) btn.click();
    showBanner('info', 'Signing in on Naukri', 'Complete OTP if Naukri asks. Stay on this official page.');
    return { ok: true, submitted: !!btn };
  }

  function findGoogleButton() {
    const exact = document.querySelector(
      'a.socialbtn.google, .socialbtn.google, #googleLogin, .google-login, .googleLogin'
    );
    if (exact) return exact;

    const nodes = document.querySelectorAll('a.socialbtn, a, button, div[role="button"]');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const label = [
        el.textContent || '',
        el.getAttribute('aria-label') || '',
        el.getAttribute('alt') || '',
        el.getAttribute('title') || '',
        el.className || '',
        el.id || '',
      ].join(' ').toLowerCase();
      if (!/google/.test(label)) continue;
      if (/google analytics|recaptcha/.test(label)) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length > 80) continue;
      return el;
    }
    const icon = document.querySelector('img.google-icon, img[alt*="Google" i], img[src*="ic-google"], img[src*="google"]');
    return icon ? (icon.closest('a.socialbtn, a, button, div[role="button"]') || icon) : null;
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function clickGoogleSignIn(retries) {
    const tries = retries == null ? 12 : retries;
    for (let i = 0; i < tries; i++) {
      if (pageLooksLoggedIn()) return { ok: true, loggedIn: true };
      const btn = findGoogleButton();
      if (btn) {
        try {
          btn.scrollIntoView({ block: 'center', inline: 'nearest' });
          btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
          btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
          btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
          btn.click();
        } catch (_) {
          try { btn.click(); } catch (__) { /* ignore */ }
        }
        showBanner('info', 'Google sign-in', 'Pick your Google account. After Naukri opens your homepage, go back and click I’ve logged in.');
        return { ok: true, clicked: true };
      }
      await sleep(700);
    }
    showBanner('warn', 'Click Continue with Google', 'The Google button is on this Naukri login page. Click it, pick your account, then return and press I’ve logged in.');
    return { ok: false, error: 'Google sign-in button not found' };
  }

  function checkLogin() {
    return {
      loggedIn: pageLooksLoggedIn(),
      loginPage: isLoginUrl(location.href),
      blocked: pageLooksBlocked(),
      url: location.href,
    };
  }

  function collectJobs() {
    return dedupe(extractFromEmbeddedState().concat(extractFromDom()));
  }

  function waitForJobs(timeoutMs) {
    return new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        const jobs = collectJobs();
        if (jobs.length || Date.now() - started >= timeoutMs) {
          resolve(jobs);
          return;
        }
        setTimeout(tick, 400);
      };
      tick();
    });
  }

  async function extractJobs() {
    console.log('[AJA Naukri Content Script] Checking login & extracting jobs on:', location.href);
    const status = checkLogin();
    console.log('[AJA Naukri Content Script] Login status:', status);
    if (status.loginPage && !status.loggedIn) {
      showBanner('warn', '🔒 Naukri login needed', 'Log in on this official Naukri page. AI Job Finder will then read the job cards from this tab.');
      return { ...status, jobs: [] };
    }
    if (status.blocked) {
      showBanner('err', 'Naukri blocked this view', 'Complete any verification Naukri shows, then try Find Jobs again.');
      return { ...status, jobs: [] };
    }

    const jobs = await waitForJobs(8000);
    console.log('[AJA Naukri Content Script] Extraction finished. Found jobs:', jobs.length, jobs);
    if (jobs.length) {
      showBanner('info', 'Naukri jobs ready', 'Read ' + jobs.length + ' listing' + (jobs.length === 1 ? '' : 's') + ' from this Naukri tab.');
    } else {
      showBanner('warn', 'No job cards yet', 'If this is the homepage, a search tab will open next. Stay logged in.');
    }
    return { ...status, loggedIn: status.loggedIn || urlLooksLoggedIn(location.href), jobs };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'CHECK_NAUKRI_LOGIN') {
      sendResponse(checkLogin());
      return false;
    }
    if (msg.type === 'FILL_NAUKRI_LOGIN') {
      fillOfficialLogin(msg.username || '', msg.password || '').then(sendResponse);
      return true;
    }
    if (msg.type === 'CLICK_NAUKRI_GOOGLE') {
      clickGoogleSignIn(16).then(sendResponse);
      return true;
    }
    if (msg.type === 'EXTRACT_NAUKRI_JOBS') {
      extractJobs().then(sendResponse).catch((err) => sendResponse({ error: String(err), jobs: [] }));
      return true;
    }
    if (msg.type === 'NAUKRI_SHOW_LOGIN_HINT') {
      showBanner('warn', '🔒 Log in to Naukri', 'Use your Naukri account here. We do not collect your password — after login we only read this search page.');
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });

  function shouldAutoGoogle() {
    return /aja-google/i.test(location.hash || '') || /[?&]aja=google/i.test(location.search || '');
  }

  if (isLoginUrl(location.href) && shouldAutoGoogle() && !pageLooksLoggedIn()) {
    showBanner('info', 'Google sign-in', 'Looking for Continue with Google on this official Naukri page…');
    clickGoogleSignIn(16);
  }

  // Search pages and the logged-in homepage both show job cards.
  if ((urlLooksLoggedIn(location.href) || /\/[a-z0-9-]+-jobs/i.test(location.pathname)) && !isLoginUrl(location.href)) {
    waitForJobs(12000).then((jobs) => {
      if (!jobs.length) return;
      chrome.runtime.sendMessage({
        type: 'NAUKRI_AUTO_EXTRACTED',
        jobs,
        url: location.href,
        loggedIn: true,
      }).catch(() => { });
      showBanner('info', 'Naukri jobs sent', 'Read ' + jobs.length + ' listings from this Naukri page.');
    });
  }
})();
