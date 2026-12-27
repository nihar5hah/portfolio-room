import React, { useEffect, useState } from 'react';
import Application from '../../Application';
import bus from '../EventBus';
import { ALBUMS, AlbumState } from '../../Audio/AlbumAudio';
import TvView from './TvView';
import Ps5View from './Ps5View';
import assetUrl from '../../Utils/assetUrl';
import { phone } from '../blueprint';
const ART = Object.fromEntries(
    Object.keys(ALBUMS).map((slug) => [
        slug,
        assetUrl(`/room/albums/${slug}.webp`),
    ]),
) as Record<keyof typeof ALBUMS, string>;
type Words = { title: string; line: string };
export default function InterfaceUI() {
    const [visible, setVisible] = useState(false);
    const [inside, setInside] = useState(false);
    const [mute, setMute] = useState(true);
    const [free, setFree] = useState(false);
    const [album, setAlbum] = useState<AlbumState | null>(null);
    const [records, setRecords] = useState({ found: 0, total: 0 });
    const [asleep, setAsleep] = useState(false);
    const [hint, setHint] = useState(false);
    const [reward, setReward] = useState(0);
    const [film, setFilm] = useState(false);
    const [words, setWords] = useState<Words | null>(null);
    // There its name, its way in and its sound are PhoneScreen's.
    const [small] = useState(phone);
    // The moment the last record is found: say what just appeared.
    useEffect(() => {
        if (!reward) return;
        const t = setTimeout(() => setReward(0), 9000);
        return () => clearTimeout(t);
    }, [reward]);
    // Show how to move around for a few seconds each time Look Around starts.
    useEffect(() => {
        setHint(free);
        if (!free) return;
        const t = setTimeout(() => setHint(false), 9000);
        return () => clearTimeout(t);
    }, [free]);
    useEffect(() => {
        if (!film) return;
        const onKey = (e: KeyboardEvent) =>
            e.key === 'Escape' && new Application().world.finale?.skip();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [film]);
    useEffect(() => {
        const off = [
            bus.on('loadingScreenDone', () => setVisible(true)),
            bus.on('enterMonitor', () => {
                setInside(true);
                setFree(false);
            }),
            bus.on('leftMonitor', () => setInside(false)),
            bus.on('muteToggle', setMute),
            bus.on('albumChange', setAlbum),
            bus.on('recordsFound', setRecords),
            bus.on('goodNight', setAsleep),
            bus.on('freeCamToggle', setFree),
            // With reduced motion there is no film (Finale.ts): just say so.
            bus.on('recordsComplete', ({ total }: { total: number }) =>
                setReward(new Application().reducedMotion.matches ? total : 0),
            ),
            bus.on('finale', ({ on }: { on: boolean }) => {
                setFilm(on);
                document.body.classList.toggle('film', on);
            }),
            bus.on('finaleWords', setWords),
        ];
        return () => off.forEach((f) => f());
    }, []);
    if (!visible) return null;
    const touch = window.matchMedia('(pointer: coarse)').matches;
    function enter(event: React.MouseEvent) {
        followFocus(event);
        const camera = new Application().camera;
        camera.freeCam = false;
        setFree(false);
        camera.trigger('enterMonitor');
    }
    // A key press (no pointer detail) takes the focus along into the Mac.
    function followFocus({ detail }: React.MouseEvent) {
        new Application().world.monitorScreen.focusWhenUsable = detail === 0;
    }
    function chat(event: React.MouseEvent) {
        followFocus(event);
        new Application().world.decor.openBegu();
    }
    function leave() {
        new Application().camera.trigger('leftMonitor');
    }
    return (
        <div
            className="room-interface"
            data-inside={inside}
            onMouseDown={(e) => e.stopPropagation()}
        >
            {/* A phone's are Signs.ts. */}
            {!small && (
                <>
                    <button
                        id="begu-label"
                        onClick={chat}
                        aria-label="Chat with Begu, the husky (click Begu himself to pet him)"
                    >
                        Begu <span>Say hi</span>
                    </button>
                    <button
                        id="laptop-label"
                        onClick={enter}
                        aria-label="Open my portfolio"
                        hidden
                    >
                        Open my portfolio
                    </button>
                </>
            )}
            <TvView />
            <Ps5View />
            {film && (
                <div
                    className="finale"
                    onClick={() => new Application().world.finale?.skip()}
                >
                    <p role="status" key={words?.title} hidden={!words}>
                        {words?.title}
                        <span>{words?.line}</span>
                    </p>
                    <button>Skip</button>
                </div>
            )}
            {reward > 0 && (
                <p className="records-reward" role="status">
                    All {reward} records found.
                    <span>
                        A gold record just went up above the leather chair, and
                        the Graduation Bear is waiting on the window bench.
                    </span>
                </p>
            )}
            {asleep && (
                <p className="good-night" role="status">
                    Good night.{' '}
                    <span>
                        {touch ? 'Tap' : 'Click'} the bed to wake the room.
                    </span>
                </p>
            )}
            <header>
                {!small && <span className="room-name">Nihar Shah</span>}
                {records.found > 0 && !inside && (
                    // Only appears once someone has found a hidden record.
                    <span className="records-found" role="status">
                        {records.found === records.total
                            ? `All ${records.total} records found`
                            : `Records found · ${records.found}/${records.total}`}
                    </span>
                )}
                {inside && (
                    // Inside the laptop the desktop renders at ~0.67 scale; offer it at full size.
                    <a className="full-size-link" href="/desktop/">
                        Open full size ↗
                    </a>
                )}
            </header>
            {!inside && (
                // The room's own objects, for the keyboard and screen readers:
                // each button shows only while it has the keyboard's focus.
                <div
                    className="room-shortcuts"
                    role="group"
                    aria-label="In the room"
                >
                    <button onClick={() => bus.dispatch('openTv', {})}>
                        Match night
                    </button>
                    <button onClick={() => bus.dispatch('openPs5', {})}>
                        Penalty Shootout
                    </button>
                    <button
                        onClick={() =>
                            new Application().world.interactables?.toggleSleep()
                        }
                    >
                        {asleep ? 'Wake up' : 'Good night'}
                    </button>
                    <button onClick={chat}>Chat with Begu</button>
                </div>
            )}
            {!small && (
                <footer>
                    {album ? (
                        <div className="album-controls">
                            <button
                                onClick={() =>
                                    new Application().world.audioManager.album.toggle()
                                }
                                aria-label={`${album.playing ? 'Pause' : 'Play'} ${album.title}`}
                            >
                                <span
                                    className="album-thumb"
                                    data-playing={album.playing}
                                >
                                    <img src={ART[album.album]} alt="" />
                                </span>
                                <span>
                                    {album.title}
                                    <small>
                                        {album.error
                                            ? 'Can’t play this · try again'
                                            : `${ALBUMS[album.album]} · Shuffle`}
                                    </small>
                                </span>
                            </button>
                            <button
                                aria-label="Next song"
                                onClick={() =>
                                    new Application().world.audioManager.album.next()
                                }
                            >
                                →
                            </button>
                        </div>
                    ) : (
                        <div className="room-caption">
                            <p>Open the Mac to explore my work and résumé.</p>
                        </div>
                    )}
                    {hint && (
                        <p className="look-hint" role="status">
                            {touch
                                ? 'Drag to look · pinch to zoom · double-tap to go there'
                                : 'Drag to look · right-drag or arrow keys to move · scroll to zoom · double-click to go there'}
                        </p>
                    )}
                    <div className="room-controls">
                        <button
                            onClick={() => {
                                bus.dispatch('muteToggle', !mute);
                                setMute(!mute);
                            }}
                        >
                            {mute ? 'Unmute' : 'Mute'}
                        </button>
                        <button
                            className="look-around"
                            data-on={free}
                            onClick={() => {
                                bus.dispatch('freeCamToggle', !free);
                                setFree(!free);
                                setInside(false);
                            }}
                        >
                            {free ? 'Reset view' : 'Look around'}
                        </button>
                        <button
                            className="enter-computer"
                            onClick={inside ? leave : enter}
                        >
                            {inside ? 'Step back' : 'Use the Mac'}
                        </button>
                    </div>
                </footer>
            )}
        </div>
    );
}
