(() => {
  'use strict';

  function init() {
    const header = document.getElementById('site-header');
    const menuToggle = document.getElementById('menu-toggle');
    const mobileNav = document.getElementById('mobile-nav');

    function closeMenu({ restoreFocus = false } = {}) {
      if (!menuToggle || !mobileNav) return;
      const wasOpen = menuToggle.getAttribute('aria-expanded') === 'true';
      menuToggle.setAttribute('aria-expanded', 'false');
      menuToggle.setAttribute('aria-label', 'Open menu');
      mobileNav.hidden = true;
      if (wasOpen && restoreFocus) menuToggle.focus();
    }

    if (menuToggle && mobileNav) {
      closeMenu();
      menuToggle.addEventListener('click', () => {
        const open = menuToggle.getAttribute('aria-expanded') !== 'true';
        menuToggle.setAttribute('aria-expanded', String(open));
        menuToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
        mobileNav.hidden = !open;
      });
      mobileNav.querySelectorAll('a').forEach(link => {
        link.addEventListener('click', () => closeMenu());
      });
      document.addEventListener('pointerdown', event => {
        if (!mobileNav.contains(event.target) && !menuToggle.contains(event.target)) {
          closeMenu();
        }
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && menuToggle.getAttribute('aria-expanded') === 'true') {
          closeMenu({ restoreFocus: true });
        }
      });
    }

    if (header) {
      const syncHeader = () => header.classList.toggle('is-scrolled', window.scrollY > 12);
      syncHeader();
      window.addEventListener('scroll', syncHeader, { passive: true });
    }

    const tabs = [...document.querySelectorAll('[data-step]')];
    const panels = [...document.querySelectorAll('[data-step-panel]')];
    const stepIndex = document.getElementById('demo-step-index');

    function selectStep(value, { focus = false } = {}) {
      const index = tabs.findIndex(tab => Number(tab.dataset.step) === Number(value));
      if (index < 0) return;
      const selected = tabs[index];
      const selectedId = `step-panel-${selected.dataset.step}`;
      tabs.forEach(tab => {
        const active = tab === selected;
        tab.setAttribute('aria-selected', String(active));
        tab.setAttribute('aria-controls', `step-panel-${tab.dataset.step}`);
        tab.tabIndex = active ? 0 : -1;
        tab.classList.toggle('is-active', active);
      });
      panels.forEach(panel => {
        const active = panel.id === selectedId;
        panel.hidden = !active;
        panel.setAttribute('aria-hidden', String(!active));
      });
      if (stepIndex) stepIndex.textContent = String(Number(selected.dataset.step) + 1).padStart(2, '0');
      if (focus) selected.focus();
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => selectStep(tab.dataset.step));
      tab.addEventListener('keydown', event => {
        let next;
        if (['ArrowDown', 'ArrowRight'].includes(event.key)) next = (index + 1) % tabs.length;
        if (['ArrowUp', 'ArrowLeft'].includes(event.key)) next = (index - 1 + tabs.length) % tabs.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = tabs.length - 1;
        if (next === undefined) return;
        event.preventDefault();
        selectStep(tabs[next].dataset.step, { focus: true });
      });
    });
    if (tabs.length) {
      const current = tabs.find(tab => tab.getAttribute('aria-selected') === 'true') || tabs[0];
      selectStep(current.dataset.step);
    }
    document.querySelectorAll('[data-select-step]').forEach(trigger => {
      trigger.addEventListener('click', () => selectStep(trigger.dataset.selectStep));
    });

    const practice = document.getElementById('practice-example');
    const feedback = document.getElementById('answer-feedback');
    const answers = practice ? [...practice.querySelectorAll('[data-answer]')] : [];

    function showFeedback(message, state) {
      if (!feedback) return;
      feedback.textContent = message;
      feedback.classList.toggle('correct', state === 'correct');
      feedback.classList.toggle('hint', state === 'hint');
      feedback.hidden = false;
      practice?.setAttribute('data-answer-state', state);
    }

    answers.forEach(answer => {
      answer.setAttribute('aria-pressed', 'false');
      answer.addEventListener('click', () => {
        const correct = answer.dataset.answer === '3/5';
        answers.forEach(button => {
          button.setAttribute('aria-pressed', String(button === answer));
          button.classList.toggle('correct', button === answer && correct);
          button.classList.toggle('hint', button === answer && !correct);
        });
        showFeedback(
          correct
            ? '3/5 is correct. You counted three fifths without changing the size of the pieces.'
            : 'The pieces are still fifths. Count the three shaded pieces, then try again.',
          correct ? 'correct' : 'hint'
        );
      });
    });
    document.querySelector('[data-quiz-hint]')?.addEventListener('click', () => {
      showFeedback('Each piece is one fifth. Count how many shaded pieces you have altogether.', 'hint');
    });
    document.getElementById('reset-example')?.addEventListener('click', () => {
      if (feedback) {
        feedback.textContent = 'Choose an answer to check your thinking.';
        feedback.classList.remove('correct', 'hint');
        feedback.hidden = false;
      }
      practice?.removeAttribute('data-answer-state');
      answers.forEach(button => {
        button.setAttribute('aria-pressed', 'false');
        button.classList.remove('correct', 'hint');
      });
    });

    const revealItems = [...document.querySelectorAll('[data-reveal]')];
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reducedMotion.matches || !('IntersectionObserver' in window)) {
      revealItems.forEach(item => item.classList.add('is-visible'));
    } else {
      const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -24px 0px' });
      revealItems.forEach(item => observer.observe(item));
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
