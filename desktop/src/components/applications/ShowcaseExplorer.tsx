import React, {
    Suspense,
    memo,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import {
    HashRouter,
    Routes,
    Route,
    useLocation,
    useNavigationType,
} from 'react-router-dom';
import Home from '../showcase/Home';
import About from '../showcase/About';
import Experience from '../showcase/Experience';
import Projects from '../showcase/Projects';
import data from '../../data/content.json';
import notes from '../../data/notes.json';
import Contact from '../showcase/Contact';
import VerticalNavbar from '../showcase/VerticalNavbar';
import Window from '../os/Window';
import GEOMETRY from './geometry';
import lazyApp from '../os/lazyApp';
import { AppErrorBoundary } from '../os/WindowPlaceholder';

// Notes render Markdown, which is most of a chunk on its own: fetched on first visit.
const NotesPage = lazyApp(
    () => import(/* webpackChunkName: "desktop-notes" */ '../showcase/Notes'),
);
function Notes() {
    const [attempt, setAttempt] = useState(0);
    const Page = useMemo(
        () => NotesPage.loaded ?? NotesPage.Component,
        [attempt], // eslint-disable-line react-hooks/exhaustive-deps
    );
    return (
        <AppErrorBoundary
            key={attempt}
            fallback={
                <article className="page-pending" role="alert">
                    <p className="page-lead">This note couldn’t load.</p>
                    <button
                        type="button"
                        className="text-link"
                        onClick={() => {
                            NotesPage.retry();
                            setAttempt((n) => n + 1);
                        }}
                    >
                        Try again
                    </button>
                </article>
            }
        >
            <Suspense
                fallback={<article className="page-pending" aria-busy="true" />}
            >
                <Page />
            </Suspense>
        </AppErrorBoundary>
    );
}
// Pointing at (or tabbing to) a link to the notes starts fetching them.
const preloadNotes = (event: React.SyntheticEvent) => {
    if ((event.target as Element).closest?.('a[href$="/notes"]'))
        NotesPage.preload().catch(() => undefined);
};
// The page follows the route, not the window: switching windows (which
// re-renders the frame for its active look) leaves the page alone.
const Pages = memo(function Pages() {
    const { pathname } = useLocation();
    const navigation = useNavigationType();
    const page = useRef<HTMLElement>(null);
    const scrolled = useRef<Record<string, number>>({});
    const previous = useRef('');
    // Before paint, and before the browser reports the new page's own scroll.
    useLayoutEffect(() => {
        const from = previous.current;
        previous.current = pathname;
        // Coming back to a list (its back link, or the browser's Back) returns
        // to the place it was left; every other page opens at the top.
        const back =
            /^\/(projects|notes)$/.test(pathname) &&
            (navigation === 'POP' || from.startsWith(pathname + '/'));
        page.current?.scrollTo(0, back ? (scrolled.current[pathname] ?? 0) : 0);
        // The link that was clicked is gone: continue from the new page, which
        // also announces it. Not on opening, and never from the room's focus.
        if (from && (window.parent === window || document.hasFocus()))
            page.current?.focus({ preventScroll: true });
    }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <div
            className="site-page portfolio-shell"
            onPointerOver={preloadNotes}
            onFocus={preloadNotes}
        >
            <VerticalNavbar />
            <main
                className="portfolio-page"
                ref={page}
                id="portfolio-content"
                tabIndex={-1}
                aria-label={describe(pathname)[0]}
                onScroll={(event) => {
                    scrolled.current[pathname] = event.currentTarget.scrollTop;
                }}
            >
                <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/about" element={<About />} />
                    <Route path="/experience" element={<Experience />} />
                    <Route path="/projects" element={<Projects />} />
                    <Route path="/projects/:id" element={<Projects />} />
                    <Route path="/notes" element={<Notes />} />
                    <Route path="/notes/:id" element={<Notes />} />
                    <Route path="/contact" element={<Contact />} />
                    <Route path="*" element={<Home />} />
                </Routes>
            </main>
        </div>
    );
});
// Like Finder, the title bar names the open page and the status bar describes it.
function describe(pathname: string): [string, string] {
    const [section, id] = pathname.split('/').filter(Boolean);
    const count = (n: number, word: string) =>
        `${n} ${word}${n === 1 ? '' : 's'}`;
    if (section === 'projects') {
        const index = data.projects.findIndex((p) => p.id === id);
        if (index < 0)
            return ['Projects', count(data.projects.length, 'project')];
        const p = data.projects[index];
        return [
            p.name,
            `${index + 1} of ${count(data.projects.length, 'project')}`,
        ];
    }
    if (section === 'notes') {
        const index = notes.findIndex((n) => n.id === id);
        if (index < 0) return ['Notes', count(notes.length, 'note')];
        return [
            notes[index].title,
            `${index + 1} of ${count(notes.length, 'note')}`,
        ];
    }
    if (section === 'about') return ['About', 'Bengaluru, India'];
    if (section === 'experience')
        return [
            'Experience',
            count(data.experiences.flatMap((e) => e.roles).length, 'role'),
        ];
    if (section === 'contact') return ['Contact', data.siteConfig.email];
    return ['Nihar Shah', count(data.projects.length, 'project')];
}
function Explorer(props: WindowAppProps) {
    const [title, status] = describe(useLocation().pathname);
    useEffect(() => {
        const { name } = data.siteConfig;
        document.title = title === name ? name : `${title} — ${name}`;
    }, [title]);
    return (
        <Window
            geometry={GEOMETRY.showcase}
            windowTitle={title}
            windowBarIcon="windowExplorerIcon"
            closeWindow={props.onClose}
            onInteract={props.onInteract}
            active={props.active}
            minimizeWindow={props.onMinimize}
            bottomLeftText={status}
        >
            <Pages />
        </Window>
    );
}
function ShowcaseExplorer(props: WindowAppProps) {
    return (
        <HashRouter
            future={{
                v7_startTransition: true,
                v7_relativeSplatPath: true,
            }}
        >
            <Explorer {...props} />
        </HashRouter>
    );
}

export default memo(ShowcaseExplorer);
