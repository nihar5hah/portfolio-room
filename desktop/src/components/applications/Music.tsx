import React, { memo, useEffect, useRef, useState } from 'react';
import Window from '../os/Window';
import GEOMETRY from './geometry';
import AlbumAudio, {
    AlbumState,
} from '../../../../src/Application/Audio/AlbumAudio';
import bus from '../../../../src/Application/UI/EventBus';

const NAMES = {
    mbdtf: 'My Beautiful Dark Twisted Fantasy · Kanye West',
    jackboys: 'JACKBOYS · JACKBOYS & Travis Scott',
    rodeo: 'Rodeo · Travis Scott',
    tlop: 'The Life of Pablo · Kanye West',
    '808s': '808s & Heartbreak · Kanye West',
    graduation: 'Graduation · Kanye West',
    yeezus: 'Yeezus · Kanye West',
    melodicblue: 'The Melodic Blue · Baby Keem',
    blonde: 'Blonde · Frank Ocean',
    currents: 'Currents · Tame Impala',
    longlive: 'LONG.LIVE.A$AP · A$AP Rocky',
    honestly: 'Honestly, Nevermind · Drake',
    livelove: 'LIVE.LOVE.A$AP · A$AP Rocky',
    atlonglast: 'AT.LONG.LAST.A$AP · A$AP Rocky',
    utopia: 'UTOPIA · Travis Scott',
    thankmelater: 'Thank Me Later · Drake',
    astroworld: 'ASTROWORLD · Travis Scott',
    collegedropout: 'The College Dropout · Kanye West',
    fouryou: 'Four You · Karan Aujla',
} as const;
type Album = keyof typeof NAMES;
// Sleeves are 500-800px images made for the room; the app shows them at 132px
// and 34px, so it uses small WebP copies (desktop/scripts/optimize-images.mjs)
// and falls back to the original if a copy is missing.
const art = (slug: Album, size: 96 | 264) =>
    `/room/albums/thumbs/${slug}-${size}.webp`;
const original = (event: React.SyntheticEvent<HTMLImageElement>) => {
    const image = event.currentTarget;
    const slug = /thumbs\/([\w-]+)-\d+\.webp$/.exec(image.src)?.[1];
    if (slug) image.src = `/room/albums/${slug}.webp`;
};

const ICONS = {
    play: 'M4 2.2v11.6L13.5 8z',
    pause: 'M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z',
    next: 'M2.5 2.5v11L10 8zM10.5 2.5h2.5v11h-2.5z',
};
const Glyph = ({ name }: { name: keyof typeof ICONS }) => (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d={ICONS[name]} fill="currentColor" />
    </svg>
);

// Both entry points use AlbumAudio; keep standalone audio alive across window closes.
let standalone: AlbumAudio | undefined;
const send = (action: 'toggle' | 'next' | 'state' | 'retry') => {
    if (window.parent !== window) {
        window.parent.postMessage({ type: 'album', action }, location.origin);
        return;
    }
    if (!standalone) {
        standalone = new AlbumAudio();
        standalone.entered = true;
    }
    if (action === 'toggle') standalone.toggle();
    else if (action === 'next') standalone.next();
    else if (action === 'retry') void standalone.load();
    else standalone.publish();
};

function Music(props: WindowAppProps) {
    const [state, setState] = useState<AlbumState | null>();
    const heard = useRef(false);
    useEffect(() => {
        const show = (next: AlbumState | null) => {
            heard.current = true;
            setState(next);
        };
        const receive = (event: MessageEvent) => {
            if (
                event.origin === location.origin &&
                event.source === window.parent &&
                event.data?.type === 'albumState'
            )
                show(event.data.state);
        };
        window.addEventListener('message', receive);
        const off =
            window.parent === window ? bus.on('albumChange', show) : () => {};
        send('state');
        return () => {
            off();
            window.removeEventListener('message', receive);
        };
    }, []);
    // The room may not be listening yet when this first asks, so ask again until
    // it answers, and give up a little after the library's own 10 s limit.
    useEffect(() => {
        if (state !== undefined) return;
        let tries = 0;
        const timer = setInterval(() => {
            if (++tries > 11) setState(null);
            else if (!heard.current) send('state');
        }, 1000);
        return () => clearInterval(timer);
    }, [state]);
    return (
        <Window
            geometry={GEOMETRY.music}
            windowTitle="Music"
            windowBarIcon="music"
            closeWindow={props.onClose}
            minimizeWindow={props.onMinimize}
            onInteract={props.onInteract}
            active={props.active}
            bottomLeftText={
                state
                    ? `${state.count} songs · shuffled`
                    : state === null
                      ? 'Library unavailable'
                      : 'Loading library…'
            }
        >
            <section className="music-app">
                {state ? (
                    <>
                        <header className="music-now">
                            <img
                                src={art(state.album, 264)}
                                alt=""
                                width={132}
                                height={132}
                                onError={original}
                            />
                            <div>
                                <small>Now playing</small>
                                <h1>{state.title}</h1>
                                <p>{NAMES[state.album]}</p>
                                <div className="music-controls">
                                    <button
                                        onClick={() => send('toggle')}
                                        aria-label={
                                            state.playing ? 'Pause' : 'Play'
                                        }
                                    >
                                        <Glyph
                                            name={
                                                state.playing ? 'pause' : 'play'
                                            }
                                        />
                                    </button>
                                    <button
                                        onClick={() => send('next')}
                                        aria-label="Next song"
                                    >
                                        <Glyph name="next" />
                                    </button>
                                    {state.error && (
                                        <span>Playback unavailable</span>
                                    )}
                                </div>
                            </div>
                        </header>
                        <ol className="music-queue">
                            {state.queue.map((track, i) => (
                                <li
                                    key={i}
                                    data-current={i === state.index}
                                    data-played={i < state.index}
                                >
                                    <img
                                        src={art(track.album, 96)}
                                        alt=""
                                        width={34}
                                        height={34}
                                        loading="lazy"
                                        decoding="async"
                                        onError={original}
                                    />
                                    <span>{track.title}</span>
                                    <small>
                                        {NAMES[track.album].split(' · ')[0]}
                                    </small>
                                </li>
                            ))}
                        </ol>
                    </>
                ) : state === null ? (
                    <div className="music-empty" role="status">
                        <p>The music library couldn’t load.</p>
                        <button
                            className="secondary-link"
                            onClick={() => {
                                setState(undefined);
                                send('retry');
                            }}
                        >
                            Try again
                        </button>
                    </div>
                ) : (
                    <p className="music-empty">Loading library…</p>
                )}
            </section>
        </Window>
    );
}

export default memo(Music);
