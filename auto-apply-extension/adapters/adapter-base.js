/**
 * adapter-base.js — Base adapter class with shared form-filling utilities.
 *
 * All platform-specific adapters extend this class.
 * Key design decisions:
 *  - Fuzzy label matching: checks label text, placeholder, name, id, aria-label
 *  - React/Vue-aware filling: dispatches input + change + blur events
 *  - iframe-safe: only operates on accessible same-origin iframes
 *  - CAPTCHA detection: returns early with CAPTCHA_DETECTED signal
 */

// Field label synonyms — must match strings in profile/appAnswers keys
const FIELD_MAP = {
  firstName:    ['first name', 'given name', 'firstname', 'fname', 'first-name', 'your first name'],
  lastName:     ['last name', 'family name', 'surname', 'lastname', 'lname', 'last-name'],
  fullName:     ['full name', 'name', 'full-name', 'your name', 'applicant name'],
  email:        ['email', 'email address', 'e-mail', 'your email', 'contact email'],
  phone:        ['phone', 'mobile', 'telephone', 'contact number', 'cell', 'mobile number', 'phone number'],
  city:         ['city', 'town', 'your city'],
  state:        ['state', 'province', 'region'],
  country:      ['country', 'nationality'],
  zip:          ['zip', 'postal code', 'pin code', 'pincode', 'zip code'],
  address:      ['address', 'street address', 'current address'],
  linkedin:     ['linkedin', 'linkedin url', 'linkedin profile', 'linkedin link'],
  github:       ['github', 'github url', 'github profile', 'github link'],
  portfolio:    ['portfolio', 'website', 'personal website', 'portfolio url'],
  coverLetter:  ['cover letter', 'cover note', 'motivation letter', 'why do you want', 'why are you interested', 'tell us about yourself'],
  experience:   ['years of experience', 'years experience', 'total experience', 'how many years'],
  salary:       ['expected salary', 'salary expectation', 'current ctc', 'expected ctc', 'desired salary', 'compensation'],
  notice:       ['notice period', 'availability', 'joining date', 'when can you start', 'can you start'],
  currentTitle: ['current title', 'current role', 'current job title', 'your current position'],
  currentComp:  ['current company', 'current employer', 'current organization'],
  // Application answer questions
  workAuth:     ['authorized to work', 'eligible to work', 'work authorization', 'visa status', 'legally authorized'],
  sponsorship:  ['sponsorship', 'require visa', 'need sponsorship', 'visa sponsorship'],
  relocate:     ['willing to relocate', 'can you relocate', 'open to relocation'],
  remote:       ['remote work', 'work remotely', 'open to remote', 'remote preference'],
};

// File input synonyms for resume upload
const RESUME_SYNONYMS = ['resume', 'cv', 'curriculum vitae', 'attach resume', 'upload cv', 'upload resume', 'attach cv'];

// CAPTCHA detection signatures
const CAPTCHA_SIGNATURES = [
  '[data-sitekey]',
  '.g-recaptcha',
  '#captcha',
  'iframe[src*="captcha"]',
  'iframe[src*="recaptcha"]',
  'iframe[src*="hcaptcha"]',
  'iframe[src*="cloudflare"]',
  '.cf-browser-verification',
  '#challenge-running',
];

// Login wall signatures
const LOGIN_SIGNATURES = [
  'form[action*="login"]',
  'form[action*="signin"]',
  'input[name="password"]:not([name*="confirm"])',
];

class BaseAdapter {
  constructor(profile, job, appAnswers, coverLetter) {
    this.profile     = profile     || {};
    this.job         = job         || {};
    this.appAnswers  = appAnswers  || {};
    this.coverLetter = coverLetter || '';
    this.filledCount = 0;
    this.foundCount  = 0;
    this.resumeFile  = null; // Set externally if available
  }

  // ── Detection ─────────────────────────────────────────────────────────────
  /** Returns 0-100 confidence that this adapter should handle the current page. */
  detect() { return 0; }

  detectCaptcha() {
    for (const sel of CAPTCHA_SIGNATURES) {
      if (document.querySelector(sel)) return true;
    }
    return false;
  }

  detectLoginWall() {
    // Only flag as login wall if there's a password field and no other form inputs
    const pwds = document.querySelectorAll('input[type="password"]');
    const allInputs = document.querySelectorAll('input:not([type="hidden"])');
    if (pwds.length > 0 && allInputs.length <= 3) return true;
    const url = location.href.toLowerCase();
    return /\/(login|signin|sign-in|auth)(\?|$|#)/.test(url);
  }

  detectSubmitButton() {
    const labels = ['submit application', 'submit', 'apply', 'send application',
                    'finish', 'complete application', 'apply now'];
    const buttons = [...document.querySelectorAll('button, input[type="submit"], [role="button"]')];
    for (const btn of buttons) {
      const text = (btn.textContent || btn.value || '').toLowerCase().trim();
      if (labels.some(l => text.includes(l))) return btn;
    }
    return null;
  }

  detectNextButton() {
    const labels = ['next', 'continue', 'proceed', 'save & continue', 'save and continue', 'next step'];
    const buttons = [...document.querySelectorAll('button, [role="button"]')];
    for (const btn of buttons) {
      const text = (btn.textContent || '').toLowerCase().trim();
      if (labels.some(l => text === l || text.startsWith(l))) return btn;
    }
    return null;
  }

  // ── Field finding by fuzzy label ──────────────────────────────────────────
  /**
   * Find an input/textarea/select by matching against synonyms array.
   * Checks: associated label text, placeholder, name attr, id attr, aria-label,
   * and nearby text nodes in the parent element.
   */
  findInputByLabel(synonyms) {
    const normalize = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
    const synNorm = synonyms.map(normalize);

    const matches = (text) => synNorm.some(s => normalize(text).includes(s));

    const candidates = document.querySelectorAll(
      'input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]), textarea, select'
    );

    for (const el of candidates) {
      if (!this._isVisible(el)) continue;

      // aria-label
      if (el.getAttribute('aria-label') && matches(el.getAttribute('aria-label'))) return el;

      // placeholder
      if (el.placeholder && matches(el.placeholder)) return el;

      // name / id
      if (el.name && matches(el.name)) return el;
      if (el.id && matches(el.id)) return el;

      // Associated <label>
      const labelEl = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
      if (labelEl && matches(labelEl.textContent)) return el;

      // Aria-labelledby
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const lblEl = document.getElementById(labelledBy);
        if (lblEl && matches(lblEl.textContent)) return el;
      }

      // Parent text
      const parent = el.closest('div, li, fieldset, label, p');
      if (parent) {
        const parentText = parent.textContent || '';
        if (matches(parentText)) return el;
      }
    }
    return null;
  }

  findFileInput() {
    const files = document.querySelectorAll('input[type="file"]');
    for (const el of files) {
      if (!this._isVisible(el) && !this._isNearVisible(el)) continue;
      // Check accept attr or nearby labels
      const accept = (el.accept || '').toLowerCase();
      const isResume = accept.includes('pdf') || accept.includes('doc') || accept === '';
      if (!isResume) continue;

      const label = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
      const nearText = (label?.textContent || el.closest('div')?.textContent || '').toLowerCase();
      const looksLikeResume = RESUME_SYNONYMS.some(s => nearText.includes(s));

      if (looksLikeResume || isResume) return el;
    }
    return null;
  }

  _isVisible(el) {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && !el.disabled && !el.hidden;
  }

  _isNearVisible(el) {
    // For file inputs that may be visually hidden but functionally active
    const style = window.getComputedStyle(el);
    return style.opacity !== '0' && style.display !== 'none' && style.visibility !== 'hidden';
  }

  // ── Filling a single input ────────────────────────────────────────────────
  /**
   * Fill an input with value, dispatching React/Vue-compatible events.
   * For select elements, finds the closest matching option.
   */
  fillInput(el, value) {
    if (!el || value === null || value === undefined || value === '') return false;
    const v = String(value);

    try {
      if (el.tagName === 'SELECT') {
        return this._fillSelect(el, v);
      }

      if (el.tagName === 'TEXTAREA' || el.type === 'text' || el.type === 'email' ||
          el.type === 'tel' || el.type === 'number' || el.type === 'url' || !el.type) {
        // React-compatible native input value setter
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype, 'value'
        ) || Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');

        if (nativeInputValueSetter?.set) {
          nativeInputValueSetter.set.call(el, v);
        } else {
          el.value = v;
        }

        el.dispatchEvent(new Event('focus', { bubbles: true }));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
        return true;
      }
    } catch (e) {
      console.warn('[Adapter] fillInput error:', e);
    }
    return false;
  }

  _fillSelect(el, value) {
    const v = value.toLowerCase();
    let bestOption = null, bestScore = -1;
    for (const opt of el.options) {
      const text  = opt.text.toLowerCase();
      const optVal = opt.value.toLowerCase();
      const score = text === v || optVal === v ? 100
                  : text.includes(v) || v.includes(text) ? 50 : 0;
      if (score > bestScore) { bestScore = score; bestOption = opt; }
    }
    if (bestOption && bestScore > 0) {
      el.value = bestOption.value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    return false;
  }

  // Attempt to fill a checkbox or radio by matching its label
  fillRadioOrCheckbox(synonyms, value) {
    const normalize = s => s.toLowerCase();
    const synNorm = synonyms.map(normalize);
    const valNorm = normalize(String(value));

    const inputs = document.querySelectorAll('input[type="radio"], input[type="checkbox"]');
    for (const el of inputs) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id || '')}"]`);
      const text = (label?.textContent || el.value || '').toLowerCase();
      const isField = synNorm.some(s => text.includes(s));
      const isValue = text.includes(valNorm) || el.value.toLowerCase().includes(valNorm);
      if (isField && isValue && !el.checked) {
        el.click();
        return true;
      }
    }
    return false;
  }

  // ── Profile value resolution ──────────────────────────────────────────────
  getProfileValue(fieldKey) {
    const p = this.profile;
    const a = this.appAnswers;
    const map = {
      firstName:    p.firstName || (p.name || '').split(' ')[0],
      lastName:     p.lastName  || (p.name || '').split(' ').slice(1).join(' '),
      fullName:     p.name,
      email:        p.email,
      phone:        p.phone,
      city:         p.city || (p.preferredLocation || '').split(',')[0]?.trim(),
      state:        p.state || (p.preferredLocation || '').split(',')[1]?.trim(),
      country:      p.country || 'India',
      zip:          p.zip,
      address:      p.address,
      linkedin:     p.linkedin,
      github:       p.github,
      portfolio:    p.portfolio,
      coverLetter:  this.coverLetter,
      experience:   p.experienceYears ? String(p.experienceYears) : null,
      salary:       a.expectedSalaryINR,
      notice:       a.noticePeriod,
      currentTitle: p.preferredRole || p.currentTitle,
      currentComp:  p.currentCompany,
      workAuth:     a.workAuthorization,
      sponsorship:  a.requiresSponsorship,
      relocate:     a.willingToRelocate,
      remote:       a.remotePreference,
    };
    return map[fieldKey] || null;
  }

  // ── Main fill loop ────────────────────────────────────────────────────────
  /** Fill all recognisable fields on the current page. Returns { filled, found }. */
  fillAllFields() {
    let filled = 0, found = 0;
    for (const [fieldKey, synonyms] of Object.entries(FIELD_MAP)) {
      const el = this.findInputByLabel(synonyms);
      if (!el) continue;
      found++;
      const value = this.getProfileValue(fieldKey);
      if (value && this.fillInput(el, value)) filled++;
    }
    this.filledCount += filled;
    this.foundCount  += found;
    return { filled, found };
  }

  // ── Resume upload ─────────────────────────────────────────────────────────
  async uploadResume(resumeDataUrl, filename) {
    const fileInput = this.findFileInput();
    if (!fileInput) return false;
    if (!resumeDataUrl) return false;

    try {
      // Convert base64 data URL to File object
      const arr  = resumeDataUrl.split(',');
      const mime = arr[0].match(/:(.*?);/)?.[1] || 'application/pdf';
      const bstr = atob(arr[1]);
      const u8   = new Uint8Array(bstr.length);
      for (let i = 0; i < bstr.length; i++) u8[i] = bstr.charCodeAt(i);
      const file = new File([u8], filename || 'resume.pdf', { type: mime });

      const dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      fileInput.dispatchEvent(new Event('input',  { bubbles: true }));
      return true;
    } catch (e) {
      console.warn('[Adapter] uploadResume failed:', e);
      return false;
    }
  }

  // ── Navigation ────────────────────────────────────────────────────────────
  async goToNextStep() {
    const nextBtn = this.detectNextButton();
    if (nextBtn) {
      nextBtn.click();
      await this._waitForDomChange(4000);
      return true;
    }
    return false;
  }

  _waitForDomChange(timeout) {
    return new Promise(resolve => {
      let resolved = false;
      const done = () => { if (!resolved) { resolved = true; obs.disconnect(); resolve(); } };
      const obs = new MutationObserver(() => { setTimeout(done, 500); });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true });
      setTimeout(done, timeout);
    });
  }

  // ── Submission ────────────────────────────────────────────────────────────
  async submit(mode) {
    if (mode === 'review') {
      this._injectReviewOverlay();
      return 'paused_for_review';
    }
    const btn = this.detectSubmitButton();
    if (!btn) return 'no_submit_button';
    btn.click();
    await this._waitForDomChange(3000);
    return 'submitted';
  }

  _injectReviewOverlay() {
    if (document.getElementById('__aja_overlay')) return;
    const overlay = document.createElement('div');
    overlay.id = '__aja_overlay';
    overlay.innerHTML = `
      <div style="
        position:fixed;bottom:20px;right:20px;z-index:2147483647;
        background:linear-gradient(135deg,#0f766e,#0891b2);color:#fff;
        border-radius:16px;padding:18px 22px;max-width:320px;
        box-shadow:0 8px 32px rgba(0,0,0,.35);font-family:system-ui,sans-serif;
        animation:aja-slide-in .3s ease;
      ">
        <div style="font-weight:800;font-size:1rem;margin-bottom:6px">
          ⚡ Auto Apply — Review Ready
        </div>
        <div style="font-size:.85rem;opacity:.9;margin-bottom:14px">
          All fields have been filled. Review the form, then click <b>Submit</b>.
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button id="__aja_confirm" style="
            background:#fff;color:#0f766e;border:none;border-radius:8px;
            padding:8px 16px;font-weight:700;cursor:pointer;font-size:.85rem;">
            ✓ I've Submitted
          </button>
          <button id="__aja_skip" style="
            background:rgba(255,255,255,.2);color:#fff;border:1px solid rgba(255,255,255,.4);
            border-radius:8px;padding:8px 16px;font-weight:600;cursor:pointer;font-size:.85rem;">
            Skip Job
          </button>
        </div>
      </div>
      <style>
        @keyframes aja-slide-in {
          from { transform:translateY(30px); opacity:0; }
          to   { transform:none; opacity:1; }
        }
      </style>
    `;
    document.body.appendChild(overlay);

    document.getElementById('__aja_confirm').onclick = () => {
      overlay.remove();
      chrome.runtime.sendMessage({
        type: 'STATUS_UPDATE',
        recordId: this._recordId,
        status: 'submitted',
        submission_result: 'success',
        adapter_used: this.constructor.name,
      });
    };
    document.getElementById('__aja_skip').onclick = () => {
      overlay.remove();
      chrome.runtime.sendMessage({
        type: 'STATUS_UPDATE',
        recordId: this._recordId,
        status: 'skipped',
        notes: 'Skipped at review stage.',
      });
    };
  }
}

// Export for use by content.js (content scripts cannot use ES module imports directly)
if (typeof window !== 'undefined') window.BaseAdapter = BaseAdapter;
if (typeof module !== 'undefined') module.exports = { BaseAdapter, FIELD_MAP, RESUME_SYNONYMS };
