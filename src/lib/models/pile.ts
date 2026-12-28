/**
 * Makes the words and images on the page fall into a pile at the bottom of the
 * window.
 *
 * Like highlight.ts, this never mutates DOM that Svelte owns. What falls are
 * copies in an overlay outside the body. The original words are hidden with a
 * CSS custom highlight (see ::highlight(fallen) in static/css/global.css), and
 * the original images with animations, which unlike styles leave no trace in the
 * DOM. Restoring the page is just removing all three.
 */

/** A word, as a span of characters in a text node. */
type Word = { node: Text; start: number; end: number };

/**
 * A copy of a word or image, with its place in the pile. Heights are from the
 * pile's own floor, which sinks below the window's as the pile grows.
 */
type Fallen = {
    element: HTMLElement;
    /** What it's a copy of. */
    original: Range | HTMLImageElement;
    /** Whether it wasn't in the window at first, so falls from above it. */
    above: boolean;
    width: number;
    height: number;
    /** The left edge it falls from, in pixels from the left of the window. */
    fromX: number;
    /** The left edge where it rests. */
    x: number;
    /** The center's height where it rests. */
    y: number;
    /** The center's height where it first lands, before it slides to rest. */
    contact: number;
    /** Tilt, in radians. */
    angle: number;
    /** When it should start falling, first land, and come to rest. */
    starts: number;
    lands: number;
    rests: number;
    state: 'waiting' | 'falling' | 'resting';
};

/** Runs of anything but ordinary whitespace, so a no-break space joins words. */
export const WORDS = /[^ \t\r\n\f]+/g;

/** Text inside these is never censored or piled. */
export const KEPT = 'script, style, noscript, [data-keep]';

/** Text that isn't laid out as ordinary words, so can't be copied faithfully. */
const UNPILED = `${KEPT}, svg, textarea, select, iframe`;

/** The width of the columns in which the pile's height is tracked, in pixels. */
const COLUMN = 6;
/** The most of the window's height the pile may fill before it sinks. */
const FILL = 0.5;
/** Once this many are on their way down, others wait their turn. */
const BUSY = 400;
/** How long things take to fly back, and at most wait to, in milliseconds. */
const FLIGHT = 800;
const STAGGER = 200;
/** Pixels per second squared. */
const GRAVITY = 2500;
/** The steepest a word can lean, in radians. */
const STEEPEST = 0.45;
/** How steep the pile's sides can be before words tumble down them. */
const REPOSE = 0.2;
/** How many places to consider for each word to land. */
const TRIES = 16;

export function canPile(): boolean {
    return (
        typeof CSS !== 'undefined' &&
        'highlights' in CSS &&
        typeof Highlight !== 'undefined'
    );
}

/** The text nodes beneath a node, or the node itself if it is text. */
export function textsIn(root: Node, except: string): Text[] {
    const texts: Text[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node: Node | null = root instanceof Text ? root : walker.nextNode();
    while (node !== null) {
        if (node instanceof Text && !node.parentElement?.closest(except))
            texts.push(node);
        node = walker.nextNode();
    }
    return texts;
}

/** The images beneath a node, or the node itself if it is an image. */
function imagesIn(root: Node): HTMLImageElement[] {
    if (!(root instanceof Element)) return [];
    const images = Array.from(root.querySelectorAll('img'));
    if (root instanceof HTMLImageElement) images.push(root);
    return images.filter((image) => !image.closest(KEPT));
}

/** Puts everything back at once, if it's on its way back. */
let finish: (() => void) | undefined = undefined;

/** Skips to the end of any flight back, before the page changes. */
export function finishRestoring() {
    finish?.();
}

/**
 * Starts the pile, returning a function that puts everything back, either by
 * flying there or at once. It can be given something to do once that's done.
 */
export default function pile(): (fly: boolean, then?: () => void) => void {
    finishRestoring();

    const root = document.documentElement;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const overlay = document.createElement('div');
    overlay.className = 'pile';
    overlay.setAttribute('aria-hidden', 'true');
    root.append(overlay);
    root.classList.add('piled');

    const hidden = new Highlight();
    // Above the search highlight, so matches vanish with their words.
    hidden.priority = 1;
    CSS.highlights.set('fallen', hidden);

    /** Moves everything in the pile at once, as it sinks. */
    const heap = document.createElement('div');
    overlay.append(heap);

    /** Hides images, remembering how opaque they were. */
    const veils = new Map<
        HTMLImageElement,
        { animation: Animation; opacity: string }
    >();

    /** Words still in place, by the element containing them. */
    const waiting = new Map<Element, Word[]>();
    /** Images, and elements with waiting words, at least partly in the window. */
    const visible = new Set<Element>();

    let fallen: Fallen[] = [];
    /** What has sunk out of the window, kept so that it can fly back. */
    const buried: Fallen[] = [];
    let width = root.clientWidth;
    /** The height of the pile in each column, once everything has landed. */
    let heights: number[] = [];
    /** When the top of each column comes to rest. */
    let ready: number[] = [];
    /** The height of what has come to rest so far, in each column. */
    let landed: number[] = [];
    /** How far the pile has sunk below the window. */
    let sunk = 0;
    /** Whether it's known what's in the window. */
    let looked = false;
    /** Whether what was in the window at first has been dropped. */
    let begun = false;
    /** Whether there may be something new in the window to drop. */
    let stale = true;
    let frame: number | undefined = undefined;

    function rangeOf({ node, start, end }: Word): Range {
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, end);
        return range;
    }

    function wordsIn(node: Text): Word[] {
        return Array.from(node.data.matchAll(WORDS), (match) => ({
            node,
            start: match.index,
            end: match.index + match[0].length,
        }));
    }

    function clearColumns() {
        const count = Math.max(1, Math.ceil(width / COLUMN));
        heights = new Array(count).fill(0);
        ready = new Array(count).fill(0);
        landed = new Array(count).fill(0);
    }

    /** The largest value in the columns between two horizontal positions. */
    function largest(columns: number[], from: number, to: number): number {
        const first = Math.max(0, Math.floor(from / COLUMN));
        const last = Math.min(columns.length - 1, Math.floor(to / COLUMN));
        let most = 0;
        for (let i = first; i <= last; i++) most = Math.max(most, columns[i]);
        return most;
    }

    /** Where an original is in the window, if it is. */
    function boxOf({ original }: Fallen): DOMRect | undefined {
        const box =
            original instanceof Range
                ? original.getClientRects()[0]
                : original.getBoundingClientRect();
        return box !== undefined &&
            box.width > 0 &&
            box.height > 0 &&
            box.bottom > 0 &&
            box.top < window.innerHeight
            ? box
            : undefined;
    }

    /** The height of the center from which something falls. */
    function startOf(item: Fallen, box: DOMRect | undefined): number {
        // Only what was in the window at first was ever seen in place.
        return item.above || box === undefined
            ? window.innerHeight + item.height + sunk
            : window.innerHeight - (box.top + box.height / 2) + sunk;
    }

    /** Milliseconds to fall some distance. */
    function fallTime(distance: number): number {
        return Math.sqrt((2 * Math.max(0, distance)) / GRAVITY) * 1000;
    }

    /**
     * Finds a resting place near where something is, and adds it to the pile.
     * It's timed to land only after whatever it lands on has come to rest.
     */
    function settle(item: Fallen, box: DOMRect | undefined, now: number) {
        const { width: w, height: h, fromX } = item;
        const furthest = Math.max(0, width - w);

        // Things fall straight down, then tumble toward low ground, but only as
        // far as the slope is steep, so that the pile spreads as it grows.
        const under = Math.min(furthest, Math.max(0, fromX));
        let x = under;
        let least = largest(heights, x, x + w);
        item.contact = least + h / 2;
        for (let i = 0; i < TRIES; i++) {
            const candidate =
                i < TRIES / 2
                    ? Math.min(
                          furthest,
                          Math.max(0, fromX + (Math.random() - 0.5) * 160),
                      )
                    : Math.random() * furthest;
            const cost =
                largest(heights, candidate, candidate + w) +
                Math.abs(candidate - fromX) * REPOSE;
            if (cost < least) {
                least = cost;
                x = candidate;
            }
        }

        // Lean on whatever is under each half.
        const left = largest(heights, x, x + w / 2);
        const right = largest(heights, x + w / 2, x + w);
        const lean =
            Math.atan2(right - left, w / 2) + (Math.random() - 0.5) * 0.2;
        const angle = Math.max(-STEEPEST, Math.min(STEEPEST, lean));
        const slope = Math.tan(angle);

        item.x = x;
        item.y = (left + right) / 2 + h / 2 + (Math.abs(slope) * w) / 4;
        // Up is positive in the pile, but down is positive on screen.
        item.angle = -angle;

        const fall = fallTime(startOf(item, box) - item.contact);
        item.lands = Math.max(
            now + Math.random() * 250 + fall,
            largest(ready, under, under + w),
            largest(ready, x, x + w),
        );
        item.starts = item.lands - fall;
        // Settle faster the further behind the pile is, so it can catch up.
        const behind = item.lands - now;
        const slide = Math.min(400, 120 + Math.abs(x - fromX));
        item.rests = item.lands + slide / (1 + behind / 400);

        const first = Math.floor(x / COLUMN);
        const last = Math.min(heights.length - 1, Math.floor((x + w) / COLUMN));
        for (let i = first; i <= last; i++) {
            const across = (i + 0.5) * COLUMN - (x + w / 2);
            heights[i] = Math.max(heights[i], item.y + across * slope + h / 2);
            ready[i] = Math.max(ready[i], item.rests);
        }
    }

    /** Copies hang from the bottom of the window, so upward is negative. */
    function transform(x: number, center: number, h: number, angle: number) {
        return `translate(${x}px, ${h / 2 - center}px) rotate(${angle}rad)`;
    }

    /** The height of something's highest corner. */
    function peakOf({ y, width: w, height: h, angle }: Fallen): number {
        return y + (h * Math.cos(angle) + w * Math.abs(Math.sin(angle))) / 2;
    }

    /** Marks something as part of what the pile has built up to so far. */
    function rest(item: Fallen) {
        item.state = 'resting';
        const peak = peakOf(item);
        const first = Math.floor(item.x / COLUMN);
        const last = Math.floor((item.x + item.width) / COLUMN);
        for (let i = first; i <= last && i < landed.length; i++)
            landed[i] = Math.max(landed[i], peak);
    }

    /**
     * How high the pile is overall. Mostly ignores peaks, since otherwise one
     * tall image would sink everything around it.
     */
    function level(): number {
        const sorted = landed.toSorted((a, b) => a - b);
        return Math.max(
            sorted[Math.floor(sorted.length * 0.7)],
            sorted[sorted.length - 1] - window.innerHeight * 0.3,
        );
    }

    function place(item: Fallen) {
        item.element.style.transform = transform(
            item.x,
            item.y,
            item.height,
            item.angle,
        );
    }

    function hideImage(image: HTMLImageElement) {
        if (veils.has(image)) return;
        const { opacity } = getComputedStyle(image);
        const animation = image.animate([{ opacity: 0 }, { opacity: 0 }], {
            duration: 1,
            fill: 'forwards',
        });
        veils.set(image, { animation, opacity });
    }

    /** Hides words that haven't fallen, with as few ranges as possible. */
    function hideWords(words: Word[]) {
        let run: Word | undefined = undefined;
        for (const word of words) {
            if (
                run !== undefined &&
                run.node === word.node &&
                run.node.data.slice(run.end, word.start).trim() === ''
            )
                run.end = word.end;
            else {
                if (run !== undefined) hidden.add(rangeOf(run));
                run = { ...word };
            }
        }
        if (run !== undefined) hidden.add(rangeOf(run));
    }

    /**
     * Hides everything outside the window, so that scrolling to it never shows
     * it in place before it falls.
     */
    function hideRest() {
        for (const words of waiting.values()) hideWords(words);
        const falling = new Set(fallen.map(({ original }) => original));
        for (const image of imagesIn(document.body))
            if (!falling.has(image)) hideImage(image);
    }

    /** Swaps an original for its copy, and lets go of it. */
    function release(item: Fallen, box: DOMRect | undefined, now: number) {
        const { element, original, height, fromX, contact } = item;
        item.state = 'falling';
        if (original instanceof Range) hidden.add(original);
        else hideImage(original);
        place(item);
        heap.append(element);
        if (still) return;

        const start = startOf(item, box);
        const landing = Math.min(start, contact);
        // Keep to the schedule, since others are timed to land on this.
        const fall = Math.max(0, item.lands - now);
        const duration = Math.max(1, item.rests - now);
        element.animate(
            [
                {
                    transform: transform(fromX, start, height, 0),
                    // Exactly the curve of constant acceleration.
                    easing: 'cubic-bezier(0.333, 0, 0.667, 0.333)',
                },
                {
                    transform: transform(fromX, landing, height, 0),
                    offset: Math.min(1, fall / duration),
                    easing: 'ease-out',
                },
                { transform: element.style.transform },
            ],
            { duration },
        );
    }

    /** Copies a word as it appears. */
    function copyWord(word: Word, style: CSSStyleDeclaration): HTMLElement {
        const copy = document.createElement('span');
        copy.textContent = word.node.data.slice(word.start, word.end);
        copy.style.font = style.font;
        copy.style.color = style.color;
        copy.style.letterSpacing = style.letterSpacing;
        copy.style.textTransform = style.textTransform;
        copy.style.textDecorationLine = style.textDecorationLine;
        return copy;
    }

    /** Copies an image as it appears, without any of its page's styles. */
    function copyImage(image: HTMLImageElement): HTMLImageElement {
        const style = getComputedStyle(image);
        const copy = document.createElement('img');
        copy.src = image.currentSrc;
        copy.alt = '';
        copy.style.width = `${image.offsetWidth}px`;
        copy.style.height = `${image.offsetHeight}px`;
        copy.style.boxSizing = 'border-box';
        copy.style.padding = style.padding;
        copy.style.objectFit = style.objectFit;
        copy.style.objectPosition = style.objectPosition;
        copy.style.borderRadius = style.borderRadius;
        copy.style.opacity = veils.get(image)?.opacity ?? style.opacity;
        copy.style.filter = style.filter;
        return copy;
    }

    /** Adds every waiting word and image in the window to the pile. */
    function drop(now: number) {
        // Measure everything before changing anything, to lay out only once.
        const falling: { item: Fallen; box: DOMRect }[] = [];
        function add(
            element: HTMLElement,
            original: Range | HTMLImageElement,
            box: DOMRect,
            height: number,
        ) {
            const item: Fallen = {
                element,
                original,
                above: begun,
                width: box.width,
                height,
                fromX: box.left,
                x: box.left,
                y: 0,
                contact: 0,
                angle: 0,
                starts: now,
                lands: now,
                rests: now,
                state: 'waiting',
            };
            falling.push({ item, box });
        }

        for (const element of visible) {
            if (element instanceof HTMLImageElement) {
                // It'll be tried again once it has loaded.
                if (!element.complete || element.naturalWidth === 0) continue;
                const box = element.getBoundingClientRect();
                visible.delete(element);
                observer.unobserve(element);
                if (box.width > 0 && box.height > 0)
                    add(copyImage(element), element, box, box.height);
                continue;
            }
            const words = waiting.get(element) ?? [];
            const style = getComputedStyle(element);
            // Line boxes are taller than letters, and would pile loosely.
            const height = parseFloat(style.fontSize) * 0.9;
            const kept: Word[] = [];
            for (const word of words) {
                // Svelte may have removed or shortened the text.
                if (!word.node.isConnected || word.end > word.node.length)
                    continue;
                const range = rangeOf(word);
                const box = range.getClientRects()[0];
                if (
                    box === undefined ||
                    box.width === 0 ||
                    box.bottom <= 0 ||
                    box.top >= window.innerHeight
                ) {
                    kept.push(word);
                    continue;
                }
                const copy = copyWord(word, style);
                copy.style.lineHeight = `${height}px`;
                add(copy, range, box, height);
            }
            if (kept.length > 0) waiting.set(element, kept);
            else {
                waiting.delete(element);
                visible.delete(element);
                observer.unobserve(element);
            }
        }

        // Whatever is lowest lands first, going by tops, since the bottom of an
        // image may be well below the window.
        falling.sort((a, b) => b.box.top - a.box.top);
        for (const { item, box } of falling) {
            settle(item, box, now);
            fallen.push(item);
        }
    }

    /** Sinks the pile so that what has landed fills only part of the window. */
    function sink() {
        const goal = Math.max(sunk, level() - window.innerHeight * FILL);
        sunk = still || goal - sunk < 0.5 ? goal : sunk + (goal - sunk) * 0.12;
        heap.style.transform = `translateY(${sunk}px)`;
        // Whatever has sunk out of the window won't be seen again.
        fallen = fallen.filter((item) => {
            const seen = item.state !== 'resting' || peakOf(item) > sunk - 20;
            if (!seen) {
                item.element.remove();
                buried.push(item);
            }
            return seen;
        });
        return goal !== sunk;
    }

    /** Runs each frame, for as long as anything is moving. */
    function tick() {
        frame = undefined;
        const now = performance.now();

        let firstDrop = false;
        let busy = fallen.filter((item) => item.state !== 'resting').length;
        if (looked && stale && busy < BUSY) {
            stale = false;
            drop(now);
            if (!begun) firstDrop = true;
            begun = true;
            busy = fallen.length;
        }

        // Again, measure everything first.
        const due = fallen
            .filter(
                (item) =>
                    item.state === 'waiting' && (still || item.starts <= now),
            )
            .map((item) => ({ item, box: boxOf(item) }));
        for (const { item, box } of due) release(item, box, now);
        if (firstDrop) hideRest();

        let moving = false;
        for (const item of fallen)
            if (item.state === 'falling' && (still || item.rests <= now)) {
                rest(item);
            } else if (item.state !== 'resting') moving = true;

        if (sink() || moving || (looked && stale)) schedule();
    }

    function schedule() {
        frame ??= requestAnimationFrame(tick);
    }

    /** Looks for anything new to drop. */
    function look() {
        stale = true;
        schedule();
    }

    const observer = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries)
            if (isIntersecting) visible.add(target);
            else visible.delete(target);
        looked = true;
        look();
    });

    /** Lines up the words in some text to fall once they're in the window. */
    function wait(node: Text) {
        const element = node.parentElement;
        const words = wordsIn(node);
        if (element === null || words.length === 0) return;
        const others = (waiting.get(element) ?? []).filter(
            (word) => word.node !== node,
        );
        waiting.set(element, [...others, ...words]);
        if (begun) hideWords(words);
        observer.observe(element);
    }

    // The page can still change underneath, such as when filtering a list.
    const mutations = new MutationObserver((records) => {
        const changed = new Set<Text>();
        for (const { type, target, addedNodes } of records)
            for (const node of type === 'characterData'
                ? [target]
                : addedNodes) {
                for (const text of textsIn(node, UNPILED))
                    if (text.isConnected) changed.add(text);
                for (const image of imagesIn(node))
                    if (image.isConnected) {
                        if (begun) hideImage(image);
                        observer.observe(image);
                    }
            }
        for (const text of changed) {
            // The outline is redrawn while scrolling. Its words already fell.
            if (text.parentElement?.closest('.outline'))
                for (const word of wordsIn(text)) hidden.add(rangeOf(word));
            else wait(text);
        }
        look();
    });

    function resize() {
        if (root.clientWidth !== width) {
            // Pile what's left again, to fit the new width.
            width = root.clientWidth;
            clearColumns();
            sunk = 0;
            const now = performance.now();
            for (const item of fallen) {
                const released = item.state !== 'waiting';
                if (released) item.fromX = item.x;
                settle(item, undefined, now);
                if (released) {
                    for (const fall of item.element.getAnimations())
                        fall.cancel();
                    place(item);
                    rest(item);
                }
            }
        }
        look();
    }

    // Paper shows the page as usual, so bring the images back for it.
    function unveil() {
        for (const { animation } of veils.values()) animation.cancel();
    }
    function veil() {
        for (const { animation } of veils.values()) animation.play();
    }

    clearColumns();
    for (const text of textsIn(document.body, UNPILED)) wait(text);
    for (const image of imagesIn(document.body)) observer.observe(image);
    mutations.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
    });
    window.addEventListener('scroll', look, { passive: true });
    window.addEventListener('resize', resize);
    window.addEventListener('beforeprint', unveil);
    window.addEventListener('afterprint', veil);
    // Image load events don't bubble, but they can be captured.
    document.body.addEventListener('load', look, true);

    /** Stops everything, leaving the pile as it is. */
    function stop() {
        if (frame !== undefined) cancelAnimationFrame(frame);
        observer.disconnect();
        mutations.disconnect();
        window.removeEventListener('scroll', look);
        window.removeEventListener('resize', resize);
        window.removeEventListener('beforeprint', unveil);
        window.removeEventListener('afterprint', veil);
        document.body.removeEventListener('load', look, true);
    }

    /** Replaces the pile with the page. */
    function clear() {
        unveil();
        CSS.highlights.delete('fallen');
        root.classList.remove('piled');
        overlay.remove();
    }

    /** Flies everything back to where its original is, then clears the pile. */
    function flyBack(then?: () => void) {
        const { innerHeight } = window;
        // Measure everything before changing anything, to lay out only once.
        const flights = [...buried, ...fallen].flatMap((item) => {
            // Anything still waiting to fall never left.
            if (item.state === 'waiting') return [];
            const { original, element, height } = item;
            const box =
                original instanceof Range
                    ? original.getClientRects()[0]
                    : original.getBoundingClientRect();
            const inside =
                box !== undefined && box.bottom > 0 && box.top < innerHeight;
            // Only bring back what's buried if it'll be seen.
            if (box === undefined || (!inside && !element.isConnected))
                return [];
            // What belongs far outside the window only has to leave it.
            const center = Math.max(
                -innerHeight / 2,
                Math.min(
                    innerHeight * 1.5,
                    innerHeight - (box.top + box.height / 2),
                ),
            );
            return [
                {
                    element,
                    from: element.isConnected
                        ? getComputedStyle(element).transform
                        : element.style.transform,
                    to: transform(box.left, center + sunk, height, 0),
                },
            ];
        });

        const flying = new Set(flights.map(({ element }) => element));
        for (const { element } of fallen)
            if (!flying.has(element)) element.remove();
        const animations = flights.map(({ element, from, to }) => {
            for (const fall of element.getAnimations()) fall.cancel();
            if (!element.isConnected) heap.append(element);
            return element.animate([{ transform: from }, { transform: to }], {
                duration: FLIGHT,
                delay: Math.random() * STAGGER,
                easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
                fill: 'both',
            });
        });

        // The originals move if the page scrolls, so go with them.
        const { scrollX, scrollY } = window;
        function follow() {
            const x = scrollX - window.scrollX;
            const y = scrollY - window.scrollY + sunk;
            heap.style.transform = `translate(${x}px, ${y}px)`;
        }
        function done() {
            if (finish !== done) return;
            finish = undefined;
            window.removeEventListener('scroll', follow);
            window.removeEventListener('resize', done);
            window.removeEventListener('beforeprint', done);
            clear();
            then?.();
        }
        finish = done;
        window.addEventListener('scroll', follow, { passive: true });
        window.addEventListener('resize', done);
        window.addEventListener('beforeprint', done);
        Promise.allSettled(animations.map(({ finished }) => finished)).then(
            done,
        );
    }

    return (fly, then) => {
        stop();
        if (fly && !still) flyBack(then);
        else {
            clear();
            then?.();
        }
    };
}
