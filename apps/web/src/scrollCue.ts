import { watch, type Directive, type WatchStopHandle } from 'vue';
import { touchUi } from './input/touchUi';

/**
 * Phones show a scrollbar only while the content moves, so a player may never learn that a
 * dialog goes on below its edge. `v-scroll-cue` on a scroll area keeps a thin bar at its right
 * edge on a touch screen while it can scroll, showing where in the content the view is.
 *
 * The bar stands beside the area, in its parent, so it does not scroll with the content; an area
 * that is itself the dialog therefore needs a scroll area inside it. With
 * `v-scroll-cue="{ edge: 'content' }"` the bar stands just right of what the area holds, for an
 * area that reaches under something else (the menu under the corner buttons).
 */
export interface ScrollCueOptions {
  readonly edge?: 'area' | 'content';
}

/** The bar's gap from the area's edges, in CSS pixels. */
const BAR_INSET = 3;

/** The thumb is never shorter than this, so it stays visible over a long list. */
const MIN_THUMB = 24;

class ScrollCue {
  private readonly parent: HTMLElement;
  private readonly bar = document.createElement('div');
  private readonly thumb = document.createElement('div');
  private readonly resizeObserver = new ResizeObserver(() => this.schedule());
  private readonly mutationObserver = new MutationObserver(() => this.observe());
  private readonly stopTouchWatch: WatchStopHandle;
  private readonly madeParentRelative: boolean;
  private frame = 0;

  constructor(
    private readonly area: HTMLElement,
    private readonly options: ScrollCueOptions,
  ) {
    const parent = area.parentElement;
    if (!parent) throw new Error('v-scroll-cue needs an element with a parent');
    this.parent = parent;
    this.madeParentRelative = getComputedStyle(parent).position === 'static';
    if (this.madeParentRelative) parent.style.position = 'relative';
    this.bar.className = 'scroll-cue';
    this.bar.setAttribute('aria-hidden', 'true');
    this.thumb.className = 'scroll-cue-thumb';
    this.bar.append(this.thumb);
    parent.append(this.bar);

    area.addEventListener('scroll', this.onScroll, { passive: true });
    this.mutationObserver.observe(area, { childList: true });
    this.observe();
    this.stopTouchWatch = watch(touchUi, () => this.schedule());
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.area.removeEventListener('scroll', this.onScroll);
    this.resizeObserver.disconnect();
    this.mutationObserver.disconnect();
    this.stopTouchWatch();
    this.bar.remove();
    if (this.madeParentRelative) this.parent.style.position = '';
  }

  private readonly onScroll = (): void => this.placeThumb();

  /** The area, its parent and what it holds: any of them changing size moves or resizes the bar. */
  private observe(): void {
    this.resizeObserver.disconnect();
    this.resizeObserver.observe(this.area);
    this.resizeObserver.observe(this.parent);
    for (const child of this.area.children) this.resizeObserver.observe(child);
  }

  private schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.placeBar();
    });
  }

  private placeBar(): void {
    const { area, bar, parent } = this;
    bar.hidden = !touchUi.value || area.scrollHeight - area.clientHeight <= 1;
    if (bar.hidden) return;
    // The bar is positioned in the parent's padding box.
    const frame = parent.getBoundingClientRect();
    const originX = frame.left + parent.clientLeft - parent.scrollLeft;
    const originY = frame.top + parent.clientTop - parent.scrollTop;
    const view = area.getBoundingClientRect();
    const right =
      this.options.edge === 'content'
        ? this.contentRight() + BAR_INSET + bar.offsetWidth
        : view.left + area.clientLeft + area.clientWidth - BAR_INSET;
    bar.style.top = `${view.top + area.clientTop - originY + BAR_INSET}px`;
    bar.style.left = `${right - originX}px`;
    bar.style.height = `${area.clientHeight - 2 * BAR_INSET}px`;
    this.placeThumb();
  }

  /** The right edge of what the area holds, in the viewport. */
  private contentRight(): number {
    let right = -Infinity;
    for (const child of this.area.children) {
      right = Math.max(right, child.getBoundingClientRect().right);
    }
    return right;
  }

  private placeThumb(): void {
    const { area, bar, thumb } = this;
    if (bar.hidden) return;
    const track = area.clientHeight - 2 * BAR_INSET;
    const range = area.scrollHeight - area.clientHeight;
    const size = Math.max(MIN_THUMB, (track * area.clientHeight) / area.scrollHeight);
    const at = range > 0 ? (area.scrollTop / range) * (track - size) : 0;
    thumb.style.height = `${size}px`;
    thumb.style.transform = `translateY(${Math.round(at)}px)`;
  }
}

const cues = new WeakMap<HTMLElement, ScrollCue>();

export const vScrollCue: Directive<HTMLElement, ScrollCueOptions | undefined> = {
  mounted(element, { value }) {
    cues.set(element, new ScrollCue(element, value ?? {}));
  },
  unmounted(element) {
    cues.get(element)?.dispose();
    cues.delete(element);
  },
};
