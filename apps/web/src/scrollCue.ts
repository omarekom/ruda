import { watch, type Directive, type WatchStopHandle } from 'vue';
import { touchUi } from './input/touchUi';

/**
 * Phones show a scrollbar only while the content moves, so a player may never learn that a
 * dialog goes on below its edge. `v-scroll-cue` on a scroll area tells them in two ways:
 *
 * - The cut: the area is made a little shorter where needed, so its bottom edge runs through a
 *   line of text instead of a gap between paragraphs. A line cut in half plainly goes on.
 * - The bar: on a touch screen, a thin bar that stays at the area's right edge while it can
 *   scroll, showing where in the content the view is.
 *
 * `v-scroll-cue="{ cut: false }"` leaves out the cut, for an area that must keep its size. The bar
 * stands at the right edge of the area, or with `edge: 'content'` just right of what it holds,
 * for an area that reaches under something else (a menu under the corner buttons).
 */
export interface ScrollCueOptions {
  readonly cut?: boolean;
  readonly edge?: 'frame' | 'content';
}

// TODO(prototype): ?cue=cut, ?cue=bar or ?cue=none tries one cue alone; remove before merging.
const only = new URLSearchParams(window.location.search).get('cue');
const CUT_ON = only === null || only === 'cut';
const BAR_ON = only === null || only === 'bar';

/** The bar's gap from the area's edges, in CSS pixels. */
const BAR_INSET = 3;

/** The thumb is never shorter than this, so it stays visible over a long list. */
const MIN_THUMB = 24;

/**
 * How far into a line the edge must run to count as cutting it: a share of the line's height,
 * at most this many pixels. Less than that reads as a clean gap.
 */
const CUT_DEPTH_SHARE = 0.3;
const CUT_DEPTH_MAX = 12;

/** Pieces taller than this (pictures, cards) are not cut in half; they show as cut anyway. */
const LINE_MAX_HEIGHT = 48;

/** The cut never takes away more than this share of the area's height. */
const CUT_MAX_SHARE = 0.25;

interface Span {
  readonly top: number;
  readonly bottom: number;
}

/** Where text lines and pictures lie in the area's content, from its top, in CSS pixels. */
function inkSpans(area: HTMLElement): Span[] {
  const origin = area.getBoundingClientRect().top + area.clientTop - area.scrollTop;
  const spans: Span[] = [];
  const add = (rect: DOMRect): void => {
    if (rect.height > 0) spans.push({ top: rect.top - origin, bottom: rect.bottom - origin });
  };
  const range = document.createRange();
  const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      if (!node.data.trim()) continue;
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) add(rect);
    } else if (
      node instanceof HTMLCanvasElement ||
      node instanceof HTMLImageElement ||
      node instanceof SVGSVGElement
    ) {
      add(node.getBoundingClientRect());
    }
  }
  return spans;
}

/** How high the area's view should be so that its bottom edge cuts through a line. */
function cutHeight(spans: readonly Span[], height: number): number {
  const isCut = ({ top, bottom }: Span): boolean => {
    const depth = Math.min((bottom - top) * CUT_DEPTH_SHARE, CUT_DEPTH_MAX);
    return top + depth < height && height < bottom - depth;
  };
  if (spans.some(isCut)) return height;
  let best: number | undefined;
  for (const { top, bottom } of spans) {
    const middle = (top + bottom) / 2;
    if (bottom - top <= LINE_MAX_HEIGHT && middle < height && (best === undefined || middle > best))
      best = middle;
  }
  if (best === undefined || height - best > height * CUT_MAX_SHARE) return height;
  return Math.floor(best);
}

class ScrollCue {
  private readonly parent: HTMLElement;
  private readonly bar = document.createElement('div');
  private readonly thumb = document.createElement('div');
  private readonly contentObserver = new ResizeObserver(() => this.schedule(true));
  private readonly layoutObserver = new ResizeObserver(() => this.schedule(false));
  private readonly mutationObserver = new MutationObserver(() => this.observeContent());
  private readonly stopTouchWatch: WatchStopHandle;
  private readonly madeParentRelative: boolean;
  private frame = 0;
  private recut = false;

  constructor(
    private readonly area: HTMLElement,
    private readonly options: ScrollCueOptions,
  ) {
    const parent = area.parentElement;
    if (!parent) throw new Error('v-scroll-cue needs an element with a parent');
    this.parent = parent;
    // The bar stands beside the area, not in it, so it does not scroll with the content.
    this.madeParentRelative = getComputedStyle(parent).position === 'static';
    if (this.madeParentRelative) parent.style.position = 'relative';
    this.bar.className = 'scroll-cue';
    this.bar.setAttribute('aria-hidden', 'true');
    this.thumb.className = 'scroll-cue-thumb';
    this.bar.append(this.thumb);
    parent.append(this.bar);

    area.addEventListener('scroll', this.onScroll, { passive: true });
    window.addEventListener('resize', this.onResize);
    this.layoutObserver.observe(area);
    this.layoutObserver.observe(parent);
    this.mutationObserver.observe(area, { childList: true });
    this.observeContent();
    this.stopTouchWatch = watch(touchUi, () => this.schedule(false));
    void document.fonts.ready.then(() => this.schedule(true));
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.area.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('resize', this.onResize);
    this.contentObserver.disconnect();
    this.layoutObserver.disconnect();
    this.mutationObserver.disconnect();
    this.stopTouchWatch();
    this.bar.remove();
    if (this.madeParentRelative) this.parent.style.position = '';
  }

  private readonly onScroll = (): void => this.placeThumb();
  private readonly onResize = (): void => this.schedule(true);

  /** Content that grows or shrinks moves the lines, so the cut is found again. */
  private observeContent(): void {
    this.contentObserver.disconnect();
    for (const child of this.area.children) this.contentObserver.observe(child);
    this.schedule(true);
  }

  private schedule(recut: boolean): void {
    this.recut ||= recut;
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.recut && (this.options.cut ?? true) && CUT_ON) this.applyCut();
      this.recut = false;
      this.placeBar();
    });
  }

  private applyCut(): void {
    const { area } = this;
    area.style.maxHeight = '';
    const height = area.clientHeight;
    if (area.scrollHeight - height <= 1) return;
    const target = cutHeight(inkSpans(area), height);
    if (target >= height) return;
    const style = getComputedStyle(area);
    const box =
      style.boxSizing === 'border-box'
        ? area.offsetHeight
        : height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    area.style.maxHeight = `${box - (height - target)}px`;
  }

  private placeBar(): void {
    const { area, bar, parent } = this;
    bar.hidden = !BAR_ON || !touchUi.value || area.scrollHeight - area.clientHeight <= 1;
    if (bar.hidden) return;
    // In the parent's padding box, where the bar is positioned.
    const frame = parent.getBoundingClientRect();
    const originX = frame.left + parent.clientLeft - parent.scrollLeft;
    const originY = frame.top + parent.clientTop - parent.scrollTop;
    const view = area.getBoundingClientRect();
    const top = view.top + area.clientTop - originY + BAR_INSET;
    const right =
      this.options.edge === 'content'
        ? this.contentRight() + BAR_INSET + bar.offsetWidth
        : view.left + area.clientLeft + area.clientWidth - BAR_INSET;
    bar.style.top = `${top}px`;
    bar.style.left = `${right - originX}px`;
    bar.style.height = `${area.clientHeight - 2 * BAR_INSET}px`;
    this.placeThumb();
  }

  /** The right edge of what the area holds, in the viewport. */
  private contentRight(): number {
    let right = -Infinity;
    for (const child of this.area.children)
      right = Math.max(right, child.getBoundingClientRect().right);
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
