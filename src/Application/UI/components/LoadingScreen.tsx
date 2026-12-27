import React, { useCallback, useEffect, useRef, useState } from 'react';
import Application from '../../Application';
import eventBus from '../EventBus';
import { blueprintUrl, handheld } from '../blueprint';

/** Debug tools: dev builds and `DEBUG_TOOLS=1 npm run build` only (webpack). */
declare const __DEBUG_TOOLS__: boolean | undefined;

/** Linework rendered from the room's opening camera; see render-blueprint.js. */
export const PLATE_ASPECT = 2.4;

/** Match the live camera's vertical/landscape and horizontal/portrait lens. */
export function visibleSpan(width: number, height: number) {
    const aspect = width / height;
    const fraction =
        aspect >= 1 ? Math.min(1, aspect / PLATE_ASPECT) : 1 / PLATE_ASPECT;
    return [0.5 - fraction / 2, 0.5 + fraction / 2] as const;
}

/** Exclude immediately counted lazy album-art placeholders. */
export const drafted = (loaded: number, toLoad: number, lazy: number) =>
    toLoad - lazy <= 0
        ? 1
        : Math.min(1, Math.max(0, (loaded - lazy) / (toLoad - lazy)));

const DRAW_SECONDS = 1.6;
/** How much is drawn once everything is here but the room is not built. */
const BUILDING = 0.9;

export default function LoadingScreen() {
    const app = useRef(new Application()).current;
    const lazy = app.resources.lazySources?.size ?? 0;
    const [arrived, setArrived] = useState(() =>
        drafted(app.resources.loaded, app.resources.toLoad, lazy),
    );
    const [ready, setReady] = useState(() => !!app.renderer?.ready);
    const target = ready ? arrived : Math.min(arrived, BUILDING);
    const [shown, setShown] = useState(0);
    const position = useRef(0);
    const [failed, setFailed] = useState(() => app.resources.failed);
    const [leaving, setLeaving] = useState(false);
    const [gone, setGone] = useState(false);
    const started = useRef(false);
    const exitTimer = useRef<ReturnType<typeof setTimeout>>();
    const [mobile, setMobile] = useState(handheld);
    // Settled once: a resized window must not fetch the other drawing.
    const [blueprint] = useState(blueprintUrl);
    const [span, setSpan] = useState(() =>
        visibleSpan(innerWidth, innerHeight),
    );
    const reduced = app.reducedMotion.matches;
    const drawn = shown >= 1 && target >= 1 && !failed;

    useEffect(() => {
        const offLoaded = eventBus.on('loadedSource', (data) =>
            setArrived(drafted(data.loaded, data.toLoad, lazy)),
        );
        const offReady = eventBus.on('roomReady', () => setReady(true));
        // Whatever happened between the first render and now.
        setArrived(drafted(app.resources.loaded, app.resources.toLoad, lazy));
        setReady(!!app.renderer?.ready);
        setFailed(app.resources.failed);
        const offError = eventBus.on('resourceError', () => {
            setFailed(true);
            // The room could not be rebuilt mid-visit: back here to say so.
            setLeaving(false);
            setGone(false);
            document.getElementById('ui')!.style.pointerEvents = '';
        });
        const onResize = () => {
            setMobile(handheld());
            setSpan(visibleSpan(innerWidth, innerHeight));
        };
        window.addEventListener('resize', onResize);
        return () => {
            offLoaded();
            offReady();
            offError();
            window.removeEventListener('resize', onResize);
            clearTimeout(exitTimer.current);
        };
    }, []);

    useEffect(() => {
        if (reduced) {
            position.current = target;
            setShown(target);
            return;
        }
        let frame = 0;
        let last = performance.now();
        const step = (now: number) => {
            const dt = Math.min(0.1, (now - last) / 1000);
            last = now;
            const next = Math.min(target, position.current + dt / DRAW_SECONDS);
            position.current = next;
            setShown(next);
            if (next < target) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
        return () => cancelAnimationFrame(frame);
    }, [target, reduced]);

    const start = useCallback(() => {
        if (started.current || !drawn) return;
        started.current = true;
        setLeaving(true);
        exitTimer.current = setTimeout(
            () => {
                document.getElementById('css')?.removeAttribute('inert');
                eventBus.dispatch('loadingScreenDone', {});
                document.getElementById('ui')!.style.pointerEvents = 'none';
                setGone(true);
            },
            reduced ? 0 : 420,
        );
    }, [drawn, reduced]);

    useEffect(() => {
        if (leaving || gone) return;
        if (
            typeof __DEBUG_TOOLS__ !== 'undefined' &&
            __DEBUG_TOOLS__ &&
            drawn &&
            new URLSearchParams(location.search).has('debug')
        )
            start();
        const onKey = (event: KeyboardEvent) => {
            // Preserve native keyboard activation of the alternative link.
            if (
                event.target instanceof HTMLElement &&
                event.target.closest('a, button')
            )
                return;
            if (event.key === 'Enter') start();
            else if (event.key === 'p' || event.key === 'P')
                location.assign('/desktop/');
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [drawn, start, leaving, gone]);

    if (gone) return null;
    const scan = span[0] + (span[1] - span[0]) * shown;

    return (
        <main
            className="boot-screen"
            data-drawn={drawn}
            data-leaving={leaving}
            data-mobile={mobile}
            aria-label={
                drawn || failed
                    ? "Nihar Shah's room"
                    : "Loading Nihar Shah's room"
            }
        >
            <div className="bp-paper" aria-hidden="true" />
            <div
                className="bp-plate"
                aria-hidden="true"
                style={{ '--scan': `${scan * 100}%` } as React.CSSProperties}
            >
                <img
                    className="bp-lines"
                    src={blueprint}
                    alt=""
                    decoding="async"
                />
                {!drawn && !failed && !reduced && (
                    <span className="bp-plotter" />
                )}
            </div>
            <div className="bp-shade" aria-hidden="true" />
            <div className="bp-controls">
                <p className="bp-job">
                    Nihar Shah, Product Engineer Intern at Confido Health,
                    working on AI agents and how they’re evaluated.
                </p>
                <p className="bp-note" role={failed ? 'alert' : undefined}>
                    {failed
                        ? 'The room didn’t load. Check your connection and try again.'
                        : 'Best experienced on a laptop or desktop.'}
                </p>
                <div className="bp-actions">
                    {failed ? (
                        <button
                            className="bp-enter"
                            onClick={() => location.reload()}
                        >
                            Try again
                        </button>
                    ) : (
                        <button
                            className="bp-enter"
                            onClick={start}
                            disabled={!drawn || leaving}
                        >
                            {drawn
                                ? mobile
                                    ? 'Enter anyway'
                                    : 'Enter the room'
                                : `Loading · ${Math.round(shown * 100)}%`}
                            {drawn && <span aria-hidden="true">→</span>}
                        </button>
                    )}
                    <a className="bp-plain" href="/work/">
                        My work in 30 seconds
                    </a>
                    <a className="bp-plain" href="/desktop/">
                        2D portfolio
                    </a>
                </div>
            </div>
        </main>
    );
}
