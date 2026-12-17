<script lang="ts">
    import Person from '#lib/components/Person.svelte';
    import Link from '#lib/components/Link.svelte';
    import { profile } from '#lib/models/stores.ts';
    import Title from '#lib/components/Title.svelte';
    import Linkable from '#lib/components/Linkable.svelte';
    import Emoji from '#lib/components/Emoji.svelte';

    function isPersonHighlighted(id: string) {
        return (
            typeof window !== 'undefined' &&
            window.location.hash.substring(1) === id
        );
    }

    let affiliated = $derived(
        $profile.getPeople(
            (person) =>
                person.active && !person.advised && person.level === 'phd',
            (person) => -person.startdate,
        ),
    );

    let affiliatedPostdocs = $derived(
        $profile.getPeople(
            (person) =>
                person.active && !person.advised && person.level === 'postdoc',
            (person) => -person.startdate,
        ),
    );

    let activePostdocs = $derived(
        $profile.getPeople(
            (person) =>
                person.active &&
                person.advised &&
                person.id !== 'ajko' &&
                person.level === 'postdoc',
        ),
    );
</script>

<Title text="Lab" />

<h1>
    I mentor PhD students, undergraduates, postdocs, and teachers on research as
    part of the broader <Link to="https://computinged.uw.edu/"
        >Center for Learning, Computing, and Imagination</Link
    >.
</h1>

<p>
    My students are typically from <Link to="http://ischool.uw.edu"
        >The Information School</Link
    >,
    <Link to="http://cs.washington.edu"
        >The Paul G. Allen School of Computer Science & Engineering</Link
    >, the <Link to="https://education.uw.edu">College of Education</Link>, and
    occasionally other units on campus. I run the lab in a doctoral
    student-centered manner: students define their own projects within the scope
    of my interests, and often move me into new research areas. I work hard to
    be a better mentor and advisor every year. In fact, in 2021, my students
    nominated me for the <Link
        to="https://grad.uw.edu/for-faculty-and-staff/list-of-recipients/"
        >Marsha L. Landolt Distinguished Graduate Mentor Award</Link
    >, and I won honorable mention.
</p>

<p>Areas I'm currently interested in include:</p>

<ul>
    <li
        ><em
            >How can programmable media support all learners' abilities and
            language fluencies?</em
        >
        For example, I work on <Link to="https://wordplay.dev"
            ><Emoji symbol="💬" /> <strong>Wordplay</strong></Link
        >, an accessible, multilingual educational programming language for
        creating interactive typography. I'd love to collaborate with you on
        that, or create new media with you, in partnership with teachers.</li
    >
    <li
        ><em
            >How can computing teachers be culturally responsive and sustaining
            in highly diverse classrooms?</em
        > Teachers consistently share how hard it is to be responsive with the incredible
        diversity of student needs, identities, interests, and assets in their classrooms.
        How can we make that easier, through new teaching methods, new learning technologies,
        and new media?</li
    >
</ul>

<p
    >Read my <Link
        to="https://docs.google.com/document/d/1LMHv0HdxXEgSNqICt3wtq8xWuH73kP7plZ_KeXyP6qM/edit?usp=sharing"
        >advising guide</Link
    > for context on how I advise and support students.</p
>

<p>
    <strong>Current UW Ph.D. student?</strong> Lurk in
    <i>#research</i>
    on <Link to="https://computinged-uw.slack.com">LCI</Link> Slack. DM or email me
    about your interests. I'm always open to chatting, collaborating, serving on committees,
    and when I have capacity, advising. You're also welcome to visit a <Link
        to="https://computinged.uw.edu/">LCI research meeting</Link
    >, meeting the many computing education scholars on campus.
</p>
<p>
    <strong>Prospective UW Ph.D. student?</strong>
    Read my <Link to="/(app)/cer">CER FAQ</Link> and <Link
        to="/(app)/publications">recent publications</Link
    > to ensure we share interests. I'm not recruiting students unless there is an
    alert on the top of my page. Don't ask me to evaluate your CV (I don't have capacity
    to evaluate your application twice). Don't ask me for a meeting (I can't meet
    with every prospective outside of our review process,
    <em>and</em>
    meet with students during our review process.) <em>Do</em> write if you have
    specific questions about my lab's recent research that aren't answered on my
    website. Apply to the <Link to="http://ischool.uw.edu/phd">iSchool</Link> or <Link
        to="http://www.cs.washington.edu/education/grad/prospective.html"
        >CSE</Link
    > in Autumn.
</p>
<p>
    <strong>Current undergrad or masters student?</strong>
    If you are at UW, read about <Link
        to="https://ischool.uw.edu/programs/informatics/research"
        >engaging in undergrad research</Link
    >. If that sounds interesting, read about <Link to={'/(app)/wordplay'}
        >Wordplay</Link
    >, and follow the instructions there to join. I also recruit for full-time
    summer research assistants in Winter through the <Link
        to="https://dub.washington.edu/gettinginvolved.html#tab_prospective"
        >DUB REU program</Link
    >, if there is funding available. Go to that page in Winter to see if there
    is a call for applications.
</p>
<p>
    <strong>High school student?</strong>
    First, you do not do research to get into college; that is a myth. I'm of the
    opinion that you should be spending time taking risks, learning about yourself
    and the world, and exploring what kind of adult you want to be. Because of this,
    I generally do not work with high school students on reesarch, except when a research
    project is specifically about youth perspectives.
    <Link to={'/(app)/wordplay'}>Wordplay</Link> is one of those projects, and you're
    welcome to volunteer as a contributor.
</p>

{#if activePostdocs.length > 0}
    <Linkable id="current-postdoc">Current Postdocs</Linkable>
    {#each $profile.getPeople((person) => person.active && person.advised && person.id !== 'ajko' && person.level === 'postdoc') as person}
        <Person {person} highlight={isPersonHighlighted(person.id)} />
    {/each}
{/if}

<Linkable id="current-advisees">Current Advisees</Linkable>

{#each $profile.getPeople( (person) => person.active && person.advised && person.id !== 'ajko' && person.level !== 'faculty' && person.level !== 'postdoc', (person) => {
        return { undergrad: 6, masters: 5, teacher: 4, phd: 3, postdoc: 2, faculty: 1, director: 0 }[person.level] * 10000 + person.startdate;
    } ) as person}
    <Person {person} highlight={isPersonHighlighted(person.id)} />
{/each}

{#if affiliatedPostdocs.length > 0}
    <Linkable id="affiliate-postdoc">Affiliated Postdocs</Linkable>

    {#each affiliatedPostdocs as person}
        <Person {person} highlight={isPersonHighlighted(person.id)} />
    {/each}
{/if}

{#if affiliated.length > 0}
    <Linkable id="affiliate-phd">Affiliated Ph.D. students</Linkable>

    {#each affiliated as person}
        <Person {person} highlight={isPersonHighlighted(person.id)} />
    {/each}
{/if}

<Linkable id="collaborators">Active Faculty Collaborators</Linkable>

<p
    ><em
        >This isn't a complete list of collaborators, just those I've gotten
        around to adding.</em
    ></p
>

{#each $profile.getPeople( (person) => person.active && person.level === 'faculty', (person) => -person.startdate ) as person}
    <Person {person} highlight={isPersonHighlighted(person.id)} />
{/each}

<Linkable id="former-collaborators">Former Faculty Collaborators</Linkable>

<p
    ><em
        >It's been a while since I've collaborated with these folks, but I maybe
        again someday!</em
    ></p
>

{#each $profile.getPeople( (person) => !person.active && person.level === 'faculty', (person) => -person.startdate ) as person}
    <Person {person} highlight={isPersonHighlighted(person.id)} />
{/each}

<Linkable id="former-phd">Former Ph.D. students</Linkable>

{#each $profile.getPeople( (person) => !person.active && person.advised && person.level === 'phd', (person) => (person.enddate === null ? -Infinity : -person.enddate) ) as person}
    <Person {person} highlight={isPersonHighlighted(person.id)} />
{/each}

<Linkable id="former-affiliated-phd">Former Affiliated Ph.D. students</Linkable>

{#each $profile.getPeople( (person) => !person.active && !person.advised && person.level === 'phd', (person) => -person.startdate ) as person}
    <Person {person} highlight={isPersonHighlighted(person.id)} />
{/each}

<Linkable id="former-postdoc">Former Postdocs</Linkable>

{#each $profile.getPeople( (person) => !person.active && person.level === 'postdoc', (person) => -person.startdate ) as person}
    <Person {person} highlight={isPersonHighlighted(person.id)} />
{/each}

<Linkable id="former-teachers">Former Teacher Collaborators</Linkable>

{#each $profile.getPeople( (person) => !person.active && person.level === 'teacher', (person) => (person.enddate === null ? -Infinity : -person.enddate) ) as person}
    <Person {person} highlight={isPersonHighlighted(person.id)} />
{/each}

<Linkable id="former-masters">Former Masters</Linkable>

{#each $profile.getPeople( (person) => !person.active && person.level === 'masters', (person) => -person.startdate ) as person}
    <Person {person} highlight={isPersonHighlighted(person.id)} />
{/each}

<Linkable id="former-undergrad">Former Undergrads</Linkable>
{#each $profile.getPeople( (person) => !person.active && person.level === 'undergrad', (person) => -person.startdate ) as person}
    <Person {person} highlight={isPersonHighlighted(person.id)} />
{/each}
