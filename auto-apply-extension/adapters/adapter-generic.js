/**
 * adapter-generic.js — Generic ATS / company career page adapter (Phase 1)
 *
 * Strategy:
 *   1. Use BaseAdapter fuzzy label matching to find standard fields
 *   2. Attempt multi-step: fill → Next → fill → Next → ... → Review/Submit
 *   3. Handle standard <form> submissions for non-SPA pages
 *   4. Detect known ATS signatures to suggest a better adapter
 *
 * Confidence detection: returns 30 (low) for all pages not matched by a
 * specific adapter — it always tries but knows it's a best-effort fallback.
 */

// Inline base adapter (content.js will have loaded it already via script injection)
const _Base = typeof BaseAdapter !== 'undefined' ? BaseAdapter : class {};

class GenericAdapter extends _Base {
  constructor(...args) {
    super(...args);
    this.name = 'generic';
    this.maxSteps = 10; // safety limit on step navigation
  }

  // ── Detection ─────────────────────────────────────────────────────────────
  detect() {
    // Give a low-but-non-zero score — this runs when no specific adapter matched
    return 30;
  }

  detectAtsType() {
    const url = location.href.toLowerCase();
    const html = document.documentElement.innerHTML.toLowerCase();
    if (url.includes('myworkdayjobs') || html.includes('workday'))    return 'workday';
    if (url.includes('greenhouse')   || html.includes('greenhouse'))  return 'greenhouse';
    if (url.includes('lever.co')     || html.includes('lever.co'))    return 'lever';
    if (url.includes('linkedin.com') || html.includes('linkedin'))    return 'linkedin';
    if (url.includes('indeed.com')   || html.includes('smartapply')) return 'indeed';
    if (url.includes('naukri.com')   || html.includes('naukri'))     return 'naukri';
    return 'generic';
  }

  // ── Full application flow ─────────────────────────────────────────────────
  async run(config) {
    const {
      recordId, job, profile, appAnswers, coverLetter,
      resumeDataUrl, resumeFilename, mode, apiBase, authToken,
    } = config;

    this._recordId   = recordId;
    this.profile     = profile     || {};
    this.appAnswers  = appAnswers  || {};
    this.coverLetter = coverLetter || '';

    // Guard: CAPTCHA / login wall
    if (this.detectCaptcha()) {
      return { status: 'captcha', message: 'CAPTCHA detected — manual action required.' };
    }
    if (this.detectLoginWall()) {
      return { status: 'login_required', message: 'Login wall detected.' };
    }

    let step = 0;
    let maxSteps = this.maxSteps;
    let resumeUploaded = false;
    let submitted = false;

    while (step < maxSteps) {
      step++;

      // Short pause to let SPA render
      await this._sleep(700);

      // Re-check for CAPTCHA on each new page
      if (this.detectCaptcha()) {
        return { status: 'captcha', step, message: 'CAPTCHA appeared mid-form.' };
      }

      // Fill all recognisable text fields on this step
      const { filled, found } = this.fillAllFields();
      console.log(`[Generic] Step ${step}: found=${found}, filled=${filled}`);

      // Upload resume (only once)
      if (!resumeUploaded && resumeDataUrl) {
        const ok = await this.uploadResume(resumeDataUrl, resumeFilename);
        if (ok) resumeUploaded = true;
      }

      // Check if we've reached the submit button
      const submitBtn = this.detectSubmitButton();
      const nextBtn   = this.detectNextButton();

      if (submitBtn && !nextBtn) {
        // Final page — submit or hand to user
        const result = await this.submit(mode);
        if (result === 'paused_for_review') {
          return { status: 'paused_for_review', step, filled: this.filledCount };
        }
        submitted = true;
        return { status: 'submitted', step, filled: this.filledCount, adapterUsed: this.name };
      }

      if (nextBtn) {
        const advanced = await this.goToNextStep();
        if (!advanced) break; // couldn't advance
        // Update progress
        chrome.runtime.sendMessage({
          type:    'STATUS_UPDATE',
          recordId,
          status:  'in-progress',
          steps_completed: step,
          current_step_name: `Step ${step}`,
        }).catch(() => {});
        continue;
      }

      // No next, no submit — form may be single-page or already completed
      break;
    }

    if (!submitted) {
      return { status: 'no_submit_found', step, filled: this.filledCount };
    }
    return { status: 'done', step, filled: this.filledCount };
  }

  _sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }
}

if (typeof window !== 'undefined') window.GenericAdapter = GenericAdapter;
if (typeof module !== 'undefined') module.exports = { GenericAdapter };
