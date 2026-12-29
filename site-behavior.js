/* Everything that has to run in the visitor's browser. The published pages are pre-rendered by
   scripts/publish.js and load only this script, so it must work from the HTML alone, without content.js. */
(() => {
  const initializeMapConsent = (map) => {
    map.querySelector('[data-load-google-map]')?.addEventListener('click',() => {
      const iframe = document.createElement('iframe');
      iframe.title = 'Standort auf Google Maps';
      iframe.loading = 'lazy';
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.allowFullscreen = true;
      iframe.src = map.dataset.mapEmbedUrl;
      const linkUrl = map.dataset.mapLinkUrl;
      const linkLabel = map.dataset.mapLinkLabel;
      map.replaceChildren();
      map.classList.remove('map-consent');
      map.classList.add('map-embed');
      if (linkUrl && linkLabel) {
        const link = document.createElement('a');
        link.className = 'map-link';
        link.href = linkUrl;
        link.target = '_blank';
        link.rel = 'noreferrer';
        link.textContent = linkLabel;
        map.append(link);
      }
      map.append(iframe);
    },{ once:true });
  };
  document.querySelectorAll('[data-map-consent]').forEach(initializeMapConsent);
  const initializeTimelineToggle = (toggle) => {
    const tabs = [...toggle.querySelectorAll('[data-timeline-toggle-target]')];
    const section = toggle.closest('.layout-timeline-toggle');
    const panels = [...section.querySelectorAll('[data-timeline-view]')];
    const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)').matches;
    const transitionDuration = Math.min(2000,Math.max(0,Number(section.dataset.timelineTransitionDuration) || 0));
    const outgoingDuration = Math.round(transitionDuration * .4);
    const incomingDuration = transitionDuration - outgoingDuration;
    let transitionId = 0;
    const switchPanel = async (key) => {
      const target = panels.find((panel) => panel.dataset.timelineView === key);
      const current = panels.find((panel) => panel.classList.contains('is-active')) || panels.find((panel) => !panel.hidden);
      const currentTransition = ++transitionId;
      panels.forEach((panel) => {
        panel.getAnimations().forEach((animation) => animation.cancel());
        panel.hidden = panel !== current;
      });
      if (!target || target === current) {
        current?.classList.add('is-active');
        return;
      }

      const offset = reducedMotion ? '0' : '-6px';
      const outgoing = current.animate(
        [{ opacity:1,transform:'translateY(0)' },{ opacity:0,transform:`translateY(${offset})` }],
        { duration:outgoingDuration,easing:'ease-in',fill:'both' }
      );
      await outgoing.finished.catch(() => {});
      if (currentTransition !== transitionId) return;
      outgoing.cancel();

      current.hidden = true;
      current.classList.remove('is-active');
      target.hidden = false;
      target.classList.add('is-active');

      const incomingOffset = reducedMotion ? '0' : '7px';
      const incoming = target.animate(
        [{ opacity:0,transform:`translateY(${incomingOffset})` },{ opacity:1,transform:'translateY(0)' }],
        { duration:incomingDuration,easing:'cubic-bezier(.16,1,.3,1)',fill:'both' }
      );
      await incoming.finished.catch(() => {});
      if (currentTransition === transitionId) {
        incoming.cancel();
      }
    };
    const activate = (key,{ focus = false } = {}) => {
      tabs.forEach((tab) => {
        const active = tab.dataset.timelineToggleTarget === key;
        tab.setAttribute('aria-selected',String(active));
        tab.tabIndex = active ? 0 : -1;
        if (active && focus) tab.focus();
      });
      void switchPanel(key);
    };
    tabs.forEach((tab,index) => {
      tab.addEventListener('click',() => activate(tab.dataset.timelineToggleTarget));
      tab.addEventListener('keydown',(event) => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        event.preventDefault();
        const nextIndex = event.key === 'Home' ? 0
          : event.key === 'End' ? tabs.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        activate(tabs[nextIndex].dataset.timelineToggleTarget,{ focus:true });
      });
    });
  };
  document.querySelectorAll('[data-timeline-toggle]').forEach(initializeTimelineToggle);

  const initializeCarousel = (carousel) => {
    const slides = [...carousel.querySelectorAll('[data-carousel-slide]')];
    const dots = [...carousel.querySelectorAll('[data-carousel-dot]')];
    if (slides.length < 2) return;

    const delay = Math.max(3000,Number(carousel.dataset.autoplayDelay) || 5000);
    const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)').matches;
    let current = 0;
    let timer;
    let userInteracted = reducedMotion;
    let temporarilyPaused = false;

    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const show = (next) => {
      current = (next + slides.length) % slides.length;
      slides.forEach((slide,index) => {
        const active = index === current;
        slide.dataset.active = String(active);
        slide.setAttribute('aria-hidden',String(!active));
      });
      dots.forEach((dot,index) => {
        const active = index === current;
        dot.dataset.active = String(active);
        dot.setAttribute('aria-pressed',String(active));
      });
    };
    const start = () => {
      stop();
      if (!userInteracted && !temporarilyPaused) timer = setInterval(() => show(current + 1),delay);
    };
    const browse = (next) => {
      userInteracted = true;
      carousel.dataset.autoplayStopped = 'true';
      stop();
      show(next);
    };
    const stage = carousel.querySelector('.carousel-stage');
    const reserveStageHeight = () => {
      if (!stage) return;
      const stageWidth = stage.getBoundingClientRect().width;
      if (!stageWidth) return;
      const heights = slides.map((slide) => {
        const image = slide.querySelector('.section-image');
        if (!image) return 0;
        const naturalWidth = Number(image.naturalWidth);
        const naturalHeight = Number(image.naturalHeight);
        return naturalWidth && naturalHeight ? stageWidth * naturalHeight / naturalWidth : image.getBoundingClientRect().height;
      });
      const reservedHeight = Math.max(...heights,0);
      if (reservedHeight) stage.style.setProperty('--carousel-reserved-height',`${reservedHeight}px`);
    };
    slides.forEach((slide) => slide.querySelector('.section-image')?.addEventListener('load',reserveStageHeight));
    window.addEventListener('resize',reserveStageHeight,{ passive:true });
    reserveStageHeight();
    let swipeStart;
    const finishSwipe = (event) => {
      if (!swipeStart || event.pointerId !== swipeStart.pointerId) return;
      const horizontal = event.clientX - swipeStart.x;
      const vertical = event.clientY - swipeStart.y;
      swipeStart = undefined;
      if (Math.abs(horizontal) < 48 || Math.abs(horizontal) <= Math.abs(vertical) * 1.2) return;
      browse(current + (horizontal < 0 ? 1 : -1));
    };

    carousel.querySelector('[data-carousel-previous]')?.addEventListener('click',() => browse(current - 1));
    carousel.querySelector('[data-carousel-next]')?.addEventListener('click',() => browse(current + 1));
    dots.forEach((dot,index) => dot.addEventListener('click',() => browse(index)));
    stage?.addEventListener('pointerdown',(event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      swipeStart = { pointerId:event.pointerId,x:event.clientX,y:event.clientY };
      try { stage.setPointerCapture(event.pointerId); } catch {}
    });
    stage?.addEventListener('pointerup',finishSwipe);
    stage?.addEventListener('pointercancel',() => { swipeStart = undefined; });
    stage?.addEventListener('dragstart',(event) => event.preventDefault());
    carousel.addEventListener('mouseenter',() => {
      temporarilyPaused = true;
      stop();
    });
    carousel.addEventListener('mouseleave',() => {
      temporarilyPaused = false;
      start();
    });
    carousel.addEventListener('focusin',() => {
      temporarilyPaused = true;
      stop();
    });
    carousel.addEventListener('focusout',(event) => {
      if (carousel.contains(event.relatedTarget)) return;
      temporarilyPaused = false;
      start();
    });

    start();
  };
  document.querySelectorAll('[data-carousel]').forEach(initializeCarousel);

  const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const reveal = (divider) => {
    if (reducedMotion || !('IntersectionObserver' in window)) {
      divider.classList.add('in-view');
      return;
    }
    const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in-view');
        observer.unobserve(entry.target);
      }
    }),{ threshold:.22 });
    observer.observe(divider);
  };

  document.querySelectorAll('.ribbons').forEach(reveal);

  const navigation = document.querySelector('.nav-list');
  const menu = document.querySelector('.menu-toggle');
  menu.addEventListener('click',() => {
    const open = navigation.classList.toggle('is-open');
    menu.setAttribute('aria-expanded',String(open));
  });
  navigation.addEventListener('click',() => {
    navigation.classList.remove('is-open');
    menu.setAttribute('aria-expanded','false');
  });
})();
