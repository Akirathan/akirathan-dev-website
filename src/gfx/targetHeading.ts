import { states } from '../dom';

/** Scrolling counts as finished after this long without a `scroll` event. */
const SCROLL_REST_MS = 120;

/**
 * Marks the heading that the hash of the URL points to (`states.target`) and plays its pulse
 * (`states.pulse`) on each arrival, when the heading is in view and the scroll is at rest.
 */
export function startTargetHeading(articleText: HTMLElement): () => void {
  let target: HTMLElement | null = null;
  let observer: IntersectionObserver | null = null;
  let restTimer: number | undefined;
  let frame = 0;

  const waitForRest = () => {
    clearTimeout(restTimer);
    restTimer = window.setTimeout(play, SCROLL_REST_MS);
  };

  function stopWaiting() {
    observer?.disconnect();
    observer = null;
    clearTimeout(restTimer);
    removeEventListener('scroll', waitForRest);
  }

  function play() {
    stopWaiting();
    if (!target) {
      return;
    }
    target.removeAttribute(states.pulse);
    // A reflow between the removal and the new attribute starts the CSS animation again.
    void target.offsetWidth;
    target.setAttribute(states.pulse, '');
  }

  function arrive() {
    frame = 0;
    stopWaiting();
    const next = headingOfHash(articleText);
    if (target !== next) {
      target?.removeAttribute(states.target);
      target?.removeAttribute(states.pulse);
      target = next;
      target?.setAttribute(states.target, '');
    }
    if (!target) {
      return;
    }
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer?.disconnect();
          addEventListener('scroll', waitForRest, { passive: true });
          waitForRest();
        }
      },
      { threshold: 1 },
    );
    observer.observe(target);
  }

  // A click and the `hashchange` that it causes are one arrival.
  const schedule = () => {
    frame ||= requestAnimationFrame(arrive);
  };

  // A link to the hash that the URL has already changes nothing, so no `hashchange` fires.
  const onClick = (event: MouseEvent) => {
    const link = (event.target as Element).closest?.('a');
    if (link && link.hash && link.hash === location.hash && link.pathname === location.pathname) {
      schedule();
    }
  };

  addEventListener('hashchange', schedule);
  addEventListener('popstate', schedule);
  document.addEventListener('click', onClick);
  arrive();

  return () => {
    removeEventListener('hashchange', schedule);
    removeEventListener('popstate', schedule);
    document.removeEventListener('click', onClick);
    cancelAnimationFrame(frame);
    stopWaiting();
  };
}

function headingOfHash(articleText: HTMLElement): HTMLElement | null {
  const id = decodeURIComponent(location.hash.slice(1));
  const element = id ? document.getElementById(id) : null;
  if (element && element.matches('h2, h3') && articleText.contains(element)) {
    return element;
  }
  return null;
}
