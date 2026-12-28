<script lang="ts" module>
    /**
     * The page a search started from, so that clearing the field returns there
     * instead of stranding the reader on stale results. Module scope, so it
     * survives client-side navigation to the search page and back.
     */
    let origin: string | undefined = undefined;
</script>

<script lang="ts">
    import { page } from '$app/state';
    import { resolve } from '$app/paths';
    import { flushSync, onMount } from 'svelte';
    import { beforeNavigate, goto } from '$app/navigation';
    import Emoji from './Emoji.svelte';
    import Link from './Link.svelte';
    import Social from './Social.svelte';
    import Thumbnail from './Thumbnail.svelte';
    import { headshotSrcset } from './headshot';
    import SpeechBubble from './SpeechBubble.svelte';
    import { profile } from '#lib/models/stores.ts';
    import loadSearch from '#lib/models/searchIndex.ts';
    import pile, {
        canPile,
        finishRestoring,
        KEPT,
        textsIn,
        WORDS,
    } from '#lib/models/pile.ts';
    import SearchField from './SearchField.svelte';

    interface Props {
        headers?: [string, string][];
        activeid: string | undefined;
        /** Called when censored text has been put back. */
        onuncensor?: () => void;
    }

    let { headers = [], activeid, onuncensor }: Props = $props();

    const words = [
        'anti-racism',
        'racism',
        'allyship',
        'bias',
        'diversity',
        'equity',
        'inclusion',
        'feminism',
        'gender',
        'justice',
        'injustice',
        'intersectionality',
        'prejudice',
        'privilege',
        // A no-break space, so that it counts as one word.
        'racial\u00a0identity',
        'sexuality',
        'pronouns',
        'queer',
        'transgender',
        'equality',
    ];

    /**
     * Seeded from the URL so the field keeps the query on the search page. Done
     * in an effect because search params are unreadable while prerendering.
     */
    let query = $state('');
    $effect(() => {
        query = page.url.searchParams.get('q') ?? '';
    });

    let searching = $derived(page.url.pathname === resolve('/(app)/search'));

    /** How long typing has to settle before searching. */
    const DWELL = 250;

    let pending: ReturnType<typeof setTimeout> | undefined = undefined;

    /**
     * Search as you type. The whole index is in memory and Fuse runs
     * synchronously, so there's no round trip to wait on — only the reader's
     * typing to settle.
     *
     * The `q === current` guard is load-bearing. The effect above writes
     * `query` from the URL and this one writes the URL from `query`, so
     * without it every navigation would schedule another one, forever.
     */
    $effect(() => {
        const q = query.trim();
        const current = page.url.searchParams.get('q')?.trim() ?? '';
        if (q === current) return;
        pending = setTimeout(() => navigate(q), DWELL);
        return () => clearTimeout(pending);
    });

    /** A page's address without the search query, which is ours to manage. */
    function withoutQuery(url: typeof page.url): string {
        const params = new URLSearchParams(url.search);
        params.delete('q');
        const rest = params.toString();
        return url.pathname + (rest.length > 0 ? `?${rest}` : '');
    }

    /**
     * Shows results for a query, or returns to where the search began when it
     * is empty. Shared by typing, Enter, and the field's clear button.
     *
     * Focus is kept because otherwise navigating mid-word drops the reader out
     * of the field, and scrolling is suppressed so results don't yank the page.
     * Every update after the first replaces history, so a search session leaves
     * one entry rather than one per keystroke, and Back returns to the origin.
     */
    function navigate(q: string) {
        if (q.length > 0) {
            const replace = searching;
            if (!searching) origin = withoutQuery(page.url);
            goto(resolve(`search?q=${encodeURIComponent(q)}`), {
                reset: false,
                replace,
            });
        } else if (searching) {
            // Emptied on the results page: go back where the search began.
            goto(origin ?? resolve('/(app)'), {
                reset: false,
                replace: true,
            });
            origin = undefined;
        } else if (page.url.searchParams.has('q')) {
            // Emptied on a page reached from a result: drop its highlight.
            goto(withoutQuery(page.url), {
                reset: false,
                replace: true,
            });
        }
    }

    function search(event: Event) {
        event.preventDefault();
        // Enter commits immediately rather than waiting out the dwell.
        clearTimeout(pending);
        navigate(query.trim());
    }

    /** Whether the page's words and images are in a pile at the bottom of the window. */
    let piled = $state(false);

    /** Only known in the browser, so the button isn't prerendered. */
    let pileable = $state(false);
    onMount(() => {
        pileable = canPile();
    });

    /** Whether to fly back when restoring, rather than restoring at once. */
    let flyBack = false;

    /** Something to do once restored. */
    let afterward: (() => void) | undefined = undefined;

    $effect(() => {
        if (!piled) return;
        const restore = pile();
        return () => {
            restore(flyBack, afterward);
            flyBack = false;
            afterward = undefined;
        };
    });

    function rebuild() {
        if (!piled) return;
        flyBack = true;
        piled = false;
    }

    // Another page's words haven't fallen.
    beforeNavigate(({ from, to }) => {
        if (from?.url.pathname === to?.url.pathname) return;
        piled = false;
        finishRestoring();
    });

    /** What censored text said before, and what it was last replaced with. */
    const uncensored = new Map<Text, { original: string; censored: string }>();

    /** Puts back all censored text. */
    function uncensor() {
        if (uncensored.size === 0) return;
        for (const [text, { original, censored }] of uncensored)
            // Leave alone any text that the page has since updated.
            if (text.data === censored) text.data = original;
        uncensored.clear();
        onuncensor?.();
    }

    /** Undoes everything, whether censored, collapsed, or both. */
    function undo() {
        if (piled) {
            // Fly back first, since what's flying is the censored words.
            afterward = uncensor;
            rebuild();
        } else {
            finishRestoring();
            uncensor();
        }
    }

    function censor() {
        // Put any fallen words back first, so that the new ones fall instead.
        const wasPiled = piled;
        piled = false;
        flushSync();
        finishRestoring();
        // Forget text that's no longer on the page.
        for (const text of uncensored.keys())
            if (!text.isConnected) uncensored.delete(text);
        for (const text of textsIn(document.body, KEPT)) {
            // Each word is replaced in place, leaving the space around it, so
            // that censoring again never adds words.
            const censored = text.data.replace(
                WORDS,
                () => words[Math.floor(Math.random() * words.length)],
            );
            if (censored === text.data) continue;
            const before = uncensored.get(text);
            uncensored.set(text, {
                original:
                    before?.censored === text.data
                        ? before.original
                        : text.data,
                censored,
            });
            text.data = censored;
        }
        piled = wasPiled;
    }
</script>

<section class="info">
    <!-- Only a link away from home, since on home it would go nowhere. -->
    {#if page.route.id === '/(app)'}
        <Thumbnail
            url="/images/headshots/ajko.jpg"
            srcset={headshotSrcset}
            sizes="10em"
            alt="Headshot of Amy J. Ko"
        />
    {:else}
        <Link to="/(app)" plain
            ><Thumbnail
                url="/images/headshots/ajko.jpg"
                srcset={headshotSrcset}
                sizes="10em"
                alt="Headshot of Amy J. Ko"
            /></Link
        >
    {/if}
    {#if $profile.json.announcement}
        <div class="mobile-bubble">
            <SpeechBubble>{$profile.json.announcement}</SpeechBubble>
        </div>
    {/if}
    <h1>Amy J. Ko, Ph.D.</h1>
    <div class="metadata">
        <span class="small"
            ><em
                ><Link to="https://www.mypronouns.org/she-her" annotate={false}
                    >she/her</Link
                ></em
            ></span
        >
        <strong
            ><Link
                to="https://ap.washington.edu/ahr/academic-titles-ranks/professor/"
                annotate={false}>Professor</Link
            ></strong
        >
        <strong
            ><Link
                to="https://ischool.uw.edu/about/leadership"
                annotate={false}
            >
                Associate Dean for Academics</Link
            ></strong
        >
        <span>
            <Link to="http://ischool.uw.edu" annotate={false}
                ><em>The Information School</em></Link
            ></span
        >
        <span style:font-size="0.8em">
            <Link to="http://cs.uw.edu" annotate={false}
                ><em
                    >Paul G. Allen School of Computer Science &amp; Engineering</em
                >
                <span class="small">[<em>courtesy</em>]</span></Link
            ></span
        >
        <span style:font-size="0.8em">
            <Link to="http://education.uw.edu" annotate={false}
                ><em>College of Education</em>
                <span class="small">[<em>courtesy</em>]</span></Link
            ></span
        >
        <span>
            <Link to="http://www.washington.edu" annotate={false}
                >University of Washington, Seattle</Link
            ></span
        >
        <span class="small"
            >- Editor-in-Chief, <Link
                to="https://dl.acm.org/journal/toce"
                annotate={false}>ACM TOCE</Link
            ></span
        >
        <span class="small"
            >- Co-Director, <Link to="https://csforallwa.org/" annotate={false}
                >CS for All WA</Link
            ></span
        >
        <span class="small"
            >- Co-Director, <Link
                to="https://reciprocal.reviews/"
                annotate={false}>Reciprocal Reviews</Link
            ></span
        >
        <Social />
    </div></section
>

<svelte:window
    onkeydown={(event) => {
        if (event.key === 'Escape') undo();
    }}
/>

<br /><button onclick={censor}>censor</button>
{#if pileable}
    <!-- Kept out of the pile, and above it, so there's always a way back. -->
    <button
        class="collapse"
        data-keep
        onclick={() => (piled ? rebuild() : (piled = true))}
        >{piled ? 'rebuild' : 'collapse'}</button
    >
{/if}

<hr />
<nav>
    <div class="links">
        <Link to="/(app)/latest"><em>Latest</em></Link>
        <Link to="/(app)">Research</Link>
        <Link to="/(app)/wordplay"
            ><Emoji symbol="💬" /> <strong>Wordplay</strong></Link
        >
        <Link to="/(app)/lab">Lab</Link>
        <Link to="/(app)/communities">Communities</Link>
        <Link to="/(app)/publications">Publications</Link>
        <Link to="/(app)/essays">Essays</Link>
        <Link to="/(app)/talks">Talks</Link>
        <Link to="/(app)/classes">Classes</Link>
        <Link to="/(app)/books">Books</Link>
        <Link to="/(app)/code">Code</Link>
        <Link to="/(app)/impact">Impact</Link>
        <Link to="/(app)/funding">Funding</Link>
        <Link to="/(app)/travel">Travel</Link>
        <Link to="/(app)/bio">Bio</Link>
        <Link to="/(app)/commitments">Commitments</Link>
        <Link to="/(app)/contact">Contact</Link>
        <Link to="/(app)/faq">FAQ</Link>
        <Link to="/(app)/cer">CER FAQ</Link>
        <Link to="/(cv)/cv" newTab>CV</Link>
    </div>
    <form class="search" onsubmit={search}>
        <!-- The clear button's search event keeps stale results from
             lingering once the field is emptied. -->
        <SearchField
            id="search"
            label="Search this site"
            placeholder="search"
            bind:value={query}
            onfocus={() => loadSearch().catch(() => undefined)}
            onsearch={search}
        />
    </form>
    {#if headers.length > 1}
        <div class="outline">
            <ul>
                {#each headers as [header, id]}
                    <li
                        ><Link to="" {id} active={id === activeid}
                            >{header.substring(0, 32) +
                                (header.length > 32 ? '…' : '')}</Link
                        ></li
                    >
                {/each}
            </ul>
        </div>
    {/if}
</nav>

<hr class="small-hr" />

<style>
    .collapse {
        position: relative;
        z-index: 1001;
    }

    .mobile-bubble {
        display: none;
    }

    @media only screen and (max-width: 800px) {
        .mobile-bubble {
            display: block;
        }
    }

    nav,
    .metadata {
        font-size: var(--small-font-size);
        line-height: 1.5;
        display: flex;
        flex-direction: column;
        gap: 0;
    }

    .small {
        font-size: calc(var(--small-font-size) * 0.8);
    }

    .links {
        font-size: var(--small-font-size);
        line-height: 1.5;
        display: flex;
        flex-direction: row;
        flex-wrap: wrap;
        row-gap: calc(var(--padding) / 2);
    }

    :global(.links > *) {
        padding-left: var(--padding);
        padding-right: var(--padding);
        border-radius: var(--roundedness);
    }

    :global(.links > a:hover) {
        background-color: var(--border-color);
    }

    :global(.links > span.at) {
        background-color: transparent;
        text-decoration: underline;
        text-decoration-thickness: 3px;
    }

    .search {
        margin-top: calc(var(--padding) * 2);
        padding-left: var(--padding);
        padding-right: var(--padding);
    }

    .outline li {
        font-style: italic;
        font-size: var(--extra-small-font-size);
        list-style-type: square;
    }

    .outline ul {
        padding-inline-start: calc(3 * var(--padding));
    }

    @media only screen and (min-width: 800px) {
        nav {
            position: sticky;
            top: var(--margin);
        }
        .small-hr {
            display: none;
        }
        .mobile-bubble {
            display: none;
        }
    }

    @media only screen and (max-width: 800px) {
        .outline {
            display: none;
        }

        nav {
            white-space: nowrap;
        }
    }
</style>
