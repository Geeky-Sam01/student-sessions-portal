(() => {
  const sessions = [...document.querySelectorAll('.session')];
  const note = document.querySelector('.margin-note');
  const original = note.textContent;
  const prompts = [
    'Which tokens fit in the context window?', 'What should the API return?',
    'What breaks if we split this paragraph?', 'Which passage supports the answer?',
    'Where would you log a failure?', 'How will you know the fix worked?',
    'When should the agent ask for approval?', 'How would you explain that trade-off?'
  ];
  sessions.forEach((item, index) => item.addEventListener('toggle', () => {
    const current = item.open ? index : sessions.findLastIndex(row => row.open);
    note.textContent = current < 0 ? original : '↳ ' + prompts[current];
  }));
  function syncHash() {
    const target = sessions.find(item => '#' + item.id === location.hash);
    if (!target) return;
    target.open = true;
    target.querySelector('summary').focus({preventScroll:true});
    target.scrollIntoView();
  }
  window.addEventListener('hashchange', syncHash);
  document.querySelector('a[href="#evaluation"]').onclick = () => {
    if (location.hash === '#evaluation') syncHash();
  };
  syncHash();
  document.querySelectorAll('[data-action]').forEach(button => {
    button.onclick = async () => {
      const action = button.dataset.action;
      if (action !== 'copy') {
        sessions.forEach(item => item.open = action === 'expand');
        return;
      }
      const url = document.querySelector('link[rel=canonical]').href + '#curriculum';
      const status = document.querySelector('#copy-status');
      try {
        await navigator.clipboard.writeText(url);
        status.textContent = 'Syllabus link copied';
      } catch {
        status.textContent = 'Copy this link: ' + url;
      }
    };
  });
  const output = document.querySelector('.choice-output');
  const choices = [...document.querySelectorAll('[data-choice]')];
  const explanations = document.querySelectorAll('.fallback p');
  choices.forEach((button, index) => {
    button.onclick = () => {
      choices.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      output.textContent = explanations[index].textContent;
      document.querySelectorAll('.source-line').forEach((line,i) => {
        line.classList.toggle('marked', index === 1 || i * 2 === index);
      });
    };
  });
  document.querySelector('.fallback').hidden = true;
  document.querySelectorAll('.outline-tools,.choices,.choice-output').forEach(el => el.hidden = false);
  if (!window.gsap || !window.IntersectionObserver) return;
  const mm = gsap.matchMedia();
  mm.add('(prefers-reduced-motion: no-preference)', context => {
    const timeline = gsap.timeline({delay:.18});
    for (const [selector,duration] of [['.connector',.5],['.circle',.32]]) {
      const path = document.querySelector(selector);
      const length = path.getTotalLength();
      timeline.fromTo(path,{strokeDasharray:length,strokeDashoffset:length},{strokeDashoffset:0,duration});
    }
    context.add('enter', section => {
      if (section.matches('.signature-underline')) {
        gsap.from(section,{backgroundSize:'0% 2px',duration:.4});
      } else {
        gsap.from(section.children,{y:38,opacity:.48,duration:.65,stagger:.09,ease:'power3.out',clearProps:'transform,opacity'});
      }
    });
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        if (entry.boundingClientRect.top >= 0 && !entry.target.contains(document.activeElement)) context.enter(entry.target);
      }
    });
    document.querySelectorAll('.curriculum,.project,.lesson-inner,.support,.practice,.mentor,.faq,.contact-inner,.signature-underline')
      .forEach(section => observer.observe(section));
    const feedback = () => gsap.fromTo(output,{opacity:.4},{opacity:1,duration:.18,overwrite:true});
    choices.forEach(button => button.addEventListener('click',feedback));
    return () => {
      observer.disconnect();
      choices.forEach(button => button.removeEventListener('click',feedback));
      gsap.killTweensOf(output);
      output.style.removeProperty('opacity');
    };
  });
  window.addEventListener('pagehide', event => { if (!event.persisted) mm.revert(); });
})();
