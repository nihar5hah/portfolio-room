import React, { useEffect, useRef, useState } from 'react';
import Application from '../../Application';
import bus from '../EventBus';
import type { AlbumState } from '../../Audio/AlbumAudio';

/**
 * A phone's whole interface. First the door: whose room it is, the room on
 * its way, and the same work without it. The room's picture (`#cover`, in the
 * page itself) stands in until the room is built, then gives way to it.
 * Inside, next to nothing: the room's things say what they do (Signs.ts).
 */
export default function PhoneScreen() {
    const app = useRef(new Application()).current;
    const lazy = app.resources.lazySources?.size ?? 0;
    const [live, setLive] = useState(false);
    const [failed, setFailed] = useState(false);
    const [inside, setInside] = useState(false);
    const [looked, setLooked] = useState(false);
    const [near, setNear] = useState(false);
    const [arrived, setArrived] = useState(0);
    const [muted, setMuted] = useState(true);
    const [song, setSong] = useState('');
    const [covered, setCovered] = useState(false);

    useEffect(() => {
        const wake = () => {
            // Two frames: the first is on its way to the screen by then.
            requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                    document
                        .getElementById('cover')
                        ?.setAttribute('data-live', '');
                    document.getElementById('css')?.removeAttribute('inert');
                    document.getElementById('ui')!.style.pointerEvents = 'none';
                    setLive(true);
                    // Quiet: whoever wants music asks for it.
                    bus.dispatch('loadingScreenDone', { quiet: true });
                }),
            );
        };
        const off = [
            bus.on('loadedSource', ({ loaded, toLoad }) =>
                setArrived(
                    Math.max(0, loaded - lazy) / Math.max(1, toLoad - lazy),
                ),
            ),
            bus.on('resourceError', () => setFailed(true)),
            bus.on('roomEntered', () => setInside(true)),
            bus.on('cameraNear', setNear),
            bus.on('muteToggle', setMuted),
            bus.on('albumChange', (state: AlbumState | null) =>
                setSong(state?.title ?? ''),
            ),
            bus.on('roomCovered', (how) => setCovered(!!how)),
            bus.on('intoMac', setCovered),
        ];
        if (app.renderer?.ready) wake();
        else {
            const offReady = bus.on('roomReady', () => (offReady(), wake()));
            off.push(offReady);
        }
        return () => off.forEach((f) => f());
    }, []);

    // Files are most of the wait; the rest is the phone's own work.
    const drawn = live ? 1 : arrived < 1 ? 0.7 * arrived : 0.96;
    if (inside)
        return (
            <main className="phone-screen" data-inside data-aside={covered}>
                {near ? (
                    <button
                        className="phone-out"
                        onClick={() => app.camera.home()}
                    >
                        Back
                    </button>
                ) : (
                    <a className="phone-out" href="/desktop/">
                        2D portfolio
                    </a>
                )}
                <button
                    className="phone-sound"
                    aria-label={muted ? 'Play music' : 'Turn the sound off'}
                    data-on={!muted}
                    onClick={() => bus.dispatch('muteToggle', !muted)}
                >
                    {!muted && <span key={song}>{song}</span>}
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />
                        <path
                            d={
                                muted
                                    ? 'M16 9.5l5 5m0-5l-5 5'
                                    : 'M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11'
                            }
                        />
                    </svg>
                </button>
                <p className="phone-hint" data-done={looked}>
                    Drag to look around, pinch to go closer
                </p>
                <Looked done={() => setLooked(true)} />
            </main>
        );
    return (
        <main className="phone-screen" data-live={live}>
            <div className="phone-caption">
                <h1>Nihar Shah</h1>
                <p>Product Engineer Intern at Confido Health</p>
                <button
                    className="phone-enter"
                    disabled={!live && !failed}
                    onClick={() =>
                        failed
                            ? location.reload()
                            : bus.dispatch('roomEntered', {})
                    }
                >
                    <i
                        style={
                            {
                                '--drawn': drawn,
                                '--pace': !live && arrived >= 1 ? '7s' : '0.5s',
                            } as React.CSSProperties
                        }
                    />
                    <span>
                        {failed
                            ? 'Couldn’t load the room. Try again'
                            : live
                              ? 'Enter my 3D room'
                              : 'Loading my 3D room'}
                    </span>
                </button>
                <a href="/work/">See my work in 30 seconds</a>
            </div>
        </main>
    );
}

/** Tells when the visitor has found out that the room turns. */
function Looked({ done }: { done: () => void }) {
    useEffect(() => {
        const controls = new Application().camera.orbitControls;
        let turned = 0;
        const change = () => ++turned > 12 && done();
        const start = () => controls.addEventListener('change', change);
        controls.addEventListener('start', start);
        return () => {
            controls.removeEventListener('start', start);
            controls.removeEventListener('change', change);
        };
    }, []);
    return null;
}
