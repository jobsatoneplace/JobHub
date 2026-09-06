/**
 * content.js — Injected into every page (all_frames: true)
 *
 * Responsibilities:
 *   1. Signal CONTENT_READY to background.js when the page is loaded
 *   2. Listen for FILL_FORM message → load appropriate adapter → run application flow
 *   3. Handle NEEDS_USER_INPUT: inject overlay asking user to answer a question
 *   4. Handle USER_ANSWER_PROVIDED: resume form filling with user's answer
 *   5. Report STATUS_UPDATE, FORM_SUBMITTED, ERROR back to background.js
 *
 * iframe notes:
 *   - content.js runs in all accessible same-origin frames (all_frames: true)
 *   - Cross-origin iframes are NOT accessible and are gracefully skipped
 *   - We only operate on the top-level frame unless the form is inside an
 *     accessible same-origin iframe
 */

(function () {
  'use strict';

  // Prevent double-injection
  if (window.__ajaContentLoaded) return;
  window.__ajaContentLoaded = true;

  let _fillConfig = null;         // Stored FILL_FORM config
  let _pendingQuestion = null;    // Current needs-user-input state

  // ── Adapter loader (inline — no ES module imports in content scripts) ─────
  // adapter-base.js and adapter-generic.js are injected by background.js
  // via chrome.scripting.executeScript before sending FILL_FORM.
  // We reference window.BaseAdapter and window.GenericAdapter set by those files.

  function selectAdapter(job) {
    const url = (job?.url || location.href).toLowerCase();
    // Phase 1: only Generic. Phase 2 will add Greenhouse/Lever/Workday.
    // Each future adapter registers itself on window.XxxAdapter.
    return new (window.GenericAdapter || FallbackAdapter)();
  }

  // Minimal fallback if adapters aren't loaded yet
  class FallbackAdapter {
    detect()  { return 10; }
    async run() { return { status: 'adapter_not_loaded' }; }
  }

  // ── Signal page is ready ──────────────────────────────────────────────────
  function signalReady() {
    chrome.runtime.sendMessage({ type: 'CONTENT_READY' }).catch(() => {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', signalReady);
  } else {
    signalReady();
  }

  // Naukri search messages are handled by naukri-search.js on naukri.com
  const NAUKRI_MSG_TYPES = {
    EXTRACT_NAUKRI_JOBS: 1,
    CHECK_NAUKRI_LOGIN: 1,
    NAUKRI_SHOW_LOGIN_HINT: 1,
    FILL_NAUKRI_LOGIN: 1,
    CLICK_NAUKRI_GOOGLE: 1,
  };

  // ── Message listener from background.js ──────────────────────────────────
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && NAUKRI_MSG_TYPES[msg.type]) return; // let naukri-search.js answer
    handleMessage(msg).then(sendResponse).catch((e) => {
      console.error('[Content] message error:', e);
      sendResponse({ error: String(e) });
    });
    return true; // async
  });

  async function handleMessage(msg) {
    switch (msg.type) {

      case 'FILL_FORM': {
        _fillConfig = msg;
        const result = await runFormFilling(msg);
        return { ok: true, result };
      }

      case 'USER_ANSWER_PROVIDED': {
        if (_pendingQuestion && _pendingQuestion.resolve) {
          _pendingQuestion.resolve(msg.answer);
          _pendingQuestion = null;
        }
        removeInputOverlay();
        return { ok: true };
      }

      default:
        return { ok: false, reason: 'Unknown message: ' + msg.type };
    }
  }

  // ── Core: run the application form flow ───────────────────────────────────
  async function runFormFilling(config) {
    const {
      job, profile, appAnswers, coverLetter, recordId,
      apiBase, authToken, mode,
    } = config;

    try {
      // Inject adapter scripts if not already loaded
      if (!window.BaseAdapter) {
        // Adapters should already be injected by background.js via scripting API,
        // but we include a fallback console warning
        console.warn('[Content] BaseAdapter not loaded — adapters may not be injected correctly.');
      }

      // Notify background: in-progress
      chrome.runtime.sendMessage({
        type: 'STATUS_UPDATE', recordId, status: 'in-progress',
      }).catch(() => {});

      // Select adapter
      const adapter = selectAdapter(job);
      // Attach question handler to adapter
      adapter._askUser = (question) => askUserForInput(question, recordId);

      // Get resume from chrome.storage.local (stored by the dashboard)
      const resumeData = await getStoredResume();

      // Run the adapter
      const result = await adapter.run({
        recordId,
        job,
        profile,
        appAnswers,
        coverLetter,
        resumeDataUrl:   resumeData?.dataUrl   || null,
        resumeFilename:  resumeData?.filename  || 'resume.pdf',
        mode,
        apiBase,
        authToken,
      });

      console.log('[Content] adapter result:', result);

      // Translate adapter result to background messages
      if (result.status === 'submitted') {
        chrome.runtime.sendMessage({
          type: 'FORM_SUBMITTED', recordId, success: true,
          adapterUsed: result.adapterUsed || 'generic',
        }).catch(() => {});

      } else if (result.status === 'paused_for_review') {
        // Overlay already injected by adapter — nothing more to do here.
        // background.js will get STATUS_UPDATE from the overlay buttons.

      } else if (result.status === 'captcha') {
        injectCaptchaOverlay(recordId, result.message);
        chrome.runtime.sendMessage({
          type: 'STATUS_UPDATE', recordId, status: 'needs-user-input',
          notes: result.message,
        }).catch(() => {});

      } else if (result.status === 'login_required') {
        injectLoginOverlay(recordId, result.message);
        chrome.runtime.sendMessage({
          type: 'STATUS_UPDATE', recordId, status: 'needs-user-input',
          notes: result.message,
        }).catch(() => {});

      } else if (result.status === 'no_submit_found' || result.status === 'adapter_not_loaded') {
        chrome.runtime.sendMessage({
          type: 'STATUS_UPDATE', recordId, status: 'failed',
          error_message: `Adapter result: ${result.status}`,
        }).catch(() => {});

      } else {
        chrome.runtime.sendMessage({
          type: 'STATUS_UPDATE', recordId, status: 'unknown',
          notes: JSON.stringify(result),
        }).catch(() => {});
      }

      return result;

    } catch (err) {
      console.error('[Content] runFormFilling error:', err);
      chrome.runtime.sendMessage({
        type: 'ERROR', recordId, error: String(err),
      }).catch(() => {});
      return { status: 'error', error: String(err) };
    }
  }

  // ── Resume storage helpers ────────────────────────────────────────────────
  function getStoredResume() {
    return new Promise(resolve => {
      chrome.storage.local.get('aja_resume', data => {
        resolve(data.aja_resume || null);
      });
    });
  }

  // ── User input overlay (for questions needing manual answer) ─────────────
  function askUserForInput(question, recordId) {
    return new Promise(resolve => {
      _pendingQuestion = { resolve };
      // Tell background we need user input first
      chrome.runtime.sendMessage({ type: 'NEEDS_USER_INPUT', recordId, question }).catch(() => {});
      // Also show inline overlay so user can answer without switching windows
      injectInputOverlay(question, recordId, resolve);
    });
  }

  function injectInputOverlay(question, recordId, resolve) {
    removeInputOverlay();
    const overlay = document.createElement('div');
    overlay.id = '__aja_input_overlay';
    overlay.innerHTML = `
      <div style="
        position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:2147483647;
        background:#1a2632;color:#f3f1ec;border-radius:20px;padding:28px;max-width:440px;width:90%;
        box-shadow:0 24px 64px rgba(0,0,0,.5);font-family:system-ui,sans-serif;
      ">
        <div style="font-weight:800;font-size:1rem;margin-bottom:10px;color:#2dd4bf">
          ⚠️ Input Required
        </div>
        <div style="font-size:.9rem;margin-bottom:14px;line-height:1.5;color:#d1cfc9">
          ${escapeHtml(question)}
        </div>
        <textarea id="__aja_answer_box" placeholder="Type your answer here…" style="
          width:100%;border:1px solid #24333d;background:#0d161c;color:#f3f1ec;
          border-radius:10px;padding:10px;font:inherit;resize:vertical;min-height:80px;
          margin-bottom:12px;box-sizing:border-box;
        "></textarea>
        <div style="display:flex;gap:8px">
          <button id="__aja_answer_submit" style="
            flex:1;background:linear-gradient(135deg,#0f766e,#0891b2);color:#fff;
            border:none;border-radius:10px;padding:10px;font-weight:700;cursor:pointer;">
            Submit Answer
          </button>
          <button id="__aja_answer_skip" style="
            flex:1;background:#24333d;color:#9aabb6;border:none;border-radius:10px;
            padding:10px;font-weight:600;cursor:pointer;">
            Skip This Job
          </button>
        </div>
      </div>
      <div style="position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:2147483646"></div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('__aja_answer_submit').onclick = () => {
      const answer = document.getElementById('__aja_answer_box').value.trim();
      chrome.runtime.sendMessage({ type: 'USER_ANSWERED', recordId, question, answer }).catch(() => {});
      resolve(answer);
      _pendingQuestion = null;
      removeInputOverlay();
    };
    document.getElementById('__aja_answer_skip').onclick = () => {
      chrome.runtime.sendMessage({ type: 'SKIP_JOB', recordId }).catch(() => {});
      resolve(null);
      _pendingQuestion = null;
      removeInputOverlay();
    };
  }

  function removeInputOverlay() {
    document.getElementById('__aja_input_overlay')?.remove();
  }

  // ── CAPTCHA overlay ───────────────────────────────────────────────────────
  function injectCaptchaOverlay(recordId, message) {
    removeInputOverlay();
    const overlay = document.createElement('div');
    overlay.id = '__aja_captcha_overlay';
    overlay.innerHTML = `
      <div style="
        position:fixed;bottom:20px;right:20px;z-index:2147483647;
        background:#1a2632;color:#f3f1ec;border-radius:16px;padding:20px 22px;max-width:300px;
        box-shadow:0 8px 32px rgba(0,0,0,.5);font-family:system-ui,sans-serif;border:1px solid #fbbf24;
      ">
        <div style="font-weight:800;margin-bottom:6px;color:#fbbf24">⚠️ Verification Required</div>
        <div style="font-size:.85rem;opacity:.9;margin-bottom:14px">
          Complete the CAPTCHA / verification, then click Continue.
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button id="__aja_captcha_continue" style="
            background:#0f766e;color:#fff;border:none;border-radius:8px;
            padding:8px 14px;font-weight:700;cursor:pointer;font-size:.82rem;">
            ✓ Continue
          </button>
          <button id="__aja_captcha_skip" style="
            background:#24333d;color:#9aabb6;border:none;border-radius:8px;
            padding:8px 14px;font-weight:600;cursor:pointer;font-size:.82rem;">
            Skip Job
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('__aja_captcha_continue').onclick = () => {
      overlay.remove();
      // Re-run form filling after user solved CAPTCHA
      if (_fillConfig) runFormFilling(_fillConfig);
    };
    document.getElementById('__aja_captcha_skip').onclick = () => {
      overlay.remove();
      chrome.runtime.sendMessage({ type: 'SKIP_JOB', recordId }).catch(() => {});
    };
  }

  // ── Login overlay ─────────────────────────────────────────────────────────
  function injectLoginOverlay(recordId, message) {
    removeInputOverlay();
    const overlay = document.createElement('div');
    overlay.id = '__aja_login_overlay';
    overlay.innerHTML = `
      <div style="
        position:fixed;bottom:20px;right:20px;z-index:2147483647;
        background:#1a2632;color:#f3f1ec;border-radius:16px;padding:20px 22px;max-width:300px;
        box-shadow:0 8px 32px rgba(0,0,0,.5);font-family:system-ui,sans-serif;border:1px solid #b91c1c;
      ">
        <div style="font-weight:800;margin-bottom:6px;color:#f87171">🔒 Login Required</div>
        <div style="font-size:.85rem;opacity:.9;margin-bottom:14px">
          Log in to this site, then click Continue to resume form filling.
        </div>
        <div style="display:flex;gap:8px">
          <button id="__aja_login_continue" style="
            background:#0f766e;color:#fff;border:none;border-radius:8px;
            padding:8px 14px;font-weight:700;cursor:pointer;font-size:.82rem;">
            ✓ Continue
          </button>
          <button id="__aja_login_skip" style="
            background:#24333d;color:#9aabb6;border:none;border-radius:8px;
            padding:8px 14px;font-weight:600;cursor:pointer;font-size:.82rem;">
            Skip Job
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('__aja_login_continue').onclick = () => {
      overlay.remove();
      if (_fillConfig) runFormFilling(_fillConfig);
    };
    document.getElementById('__aja_login_skip').onclick = () => {
      overlay.remove();
      chrome.runtime.sendMessage({ type: 'SKIP_JOB', recordId }).catch(() => {});
    };
  }

  // ── Utility ───────────────────────────────────────────────────────────────
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  console.log('[AJA Content Script] Loaded on:', location.href);

  // ── Dashboard message relay ───────────────────────────────────────────────
  // Relay messages from AI-Job-Finder.html (which lives in the same tab or a
  // file:// page) to the background service worker.
  function handlePageRelay(event) {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || !data.__ajaRelay) return;

    // Check runtime validity
    try {
      if (!chrome.runtime?.id) {
        console.warn('[AJA Content Script] Extension context dead. Detaching relay listener.');
        window.removeEventListener('message', handlePageRelay);
        window.postMessage({
          __ajaResponse: true,
          id: data.id,
          error: 'context_invalidated',
        }, '*');
        return;
      }
    } catch (_) {
      window.removeEventListener('message', handlePageRelay);
      window.postMessage({
        __ajaResponse: true,
        id: data.id,
        error: 'context_invalidated',
      }, '*');
      return;
    }

    console.log('[AJA Content Script] Relaying message from page to background:', data.msg);

    try {
      chrome.runtime.sendMessage(data.msg).then(response => {
        console.log('[AJA Content Script] Background response:', response);
        window.postMessage({ __ajaResponse: true, id: data.id, response }, '*');
      }).catch(e => {
        const errStr = String(e);
        console.warn('[AJA Content Script] Background message error:', errStr);
        const isInvalidated = /context invalidated|extension context/i.test(errStr);
        if (isInvalidated) {
          window.removeEventListener('message', handlePageRelay);
        }
        window.postMessage({
          __ajaResponse: true,
          id: data.id,
          error: isInvalidated ? 'context_invalidated' : errStr,
        }, '*');
      });
    } catch (syncErr) {
      // Synchronous throw (e.g. extension was reloaded in chrome://extensions)
      console.warn('[AJA Content Script] Synchronous sendMessage error (context invalidated):', syncErr);
      window.removeEventListener('message', handlePageRelay);
      window.postMessage({
        __ajaResponse: true,
        id: data.id,
        error: 'context_invalidated',
      }, '*');
    }
  }

  window.addEventListener('message', handlePageRelay);

  // Relay background → dashboard messages via window.postMessage
  try {
    chrome.runtime.onMessage.addListener((msg, _sender) => {
      if (msg && msg.type === 'DASHBOARD_UPDATE') {
        window.postMessage({ __ajaDashboard: true, ...msg }, '*');
      }
    });
  } catch (_) {}

})();
