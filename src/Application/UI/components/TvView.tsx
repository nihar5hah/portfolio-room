import React, { useEffect, useRef, useState } from 'react';
import Application from '../../Application';
import bus from '../EventBus';
import useOverlay from '../useOverlay';
import { MATCH_STREAM_URL } from '../../config';

/**
 * Full-screen TV: the live stream while a match is on (once a stream URL is
 * configured), otherwise the same score/table board the room's TV shows,
 * drawn large. Escape or the close button returns to the room.
 */
export default function TvView() {
    const [open, setOpen] = useState(false);
    // The board's version last drawn: a new one renders its words again.
    const [, setDrawn] = useState(-1);
    const view = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const close = useRef<HTMLButtonElement>(null);
    useEffect(() => bus.on('openTv', () => setOpen(true)), []);
    const board = open
        ? new Application().world?.environment?.matchBoard
        : undefined;
    const live = board?.data?.state === 'in';
    const stream = live && MATCH_STREAM_URL;
    useOverlay(view, open, 'most');
    useEffect(() => {
        if (!open) return;
        close.current?.focus();
        const onKey = (e: KeyboardEvent) =>
            e.key === 'Escape' && setOpen(false);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);
    useEffect(() => {
        if (!board) return;
        let frame = 0;
        let drawn = -1;
        // Mirror the board's canvas rather than drawing a second one, and
        // only when it has been redrawn (each redraw bumps the version).
        const draw = () => {
            frame = requestAnimationFrame(draw);
            if (board.map.version === drawn) return;
            drawn = board.map.version;
            canvas.current?.getContext('2d')?.drawImage(board.canvas, 0, 0);
            setDrawn(drawn);
        };
        draw();
        return () => cancelAnimationFrame(frame);
    }, [board, stream]);
    if (!open) return null;
    return (
        <div
            ref={view}
            className="tv-view"
            role="dialog"
            aria-modal="true"
            aria-label="Match night TV"
            aria-describedby="tv-score"
            onMouseDown={(e) => e.stopPropagation()}
        >
            <p id="tv-score" className="visually-hidden" aria-live="polite">
                {board?.describe()}
            </p>
            <div className="tv-screen">
                {stream ? (
                    <iframe
                        src={MATCH_STREAM_URL}
                        title="Live Barça match"
                        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                        allowFullScreen
                    />
                ) : (
                    <canvas
                        ref={canvas}
                        width={1280}
                        height={720}
                        aria-hidden="true"
                    />
                )}
            </div>
            <p className="tv-caption">
                {stream
                    ? 'Live · FC Barcelona'
                    : live
                      ? 'Live score · ESPN'
                      : 'Next match and La Liga table · ESPN'}
            </p>
            <button
                ref={close}
                className="tv-close"
                onClick={() => setOpen(false)}
            >
                Back to the room
            </button>
        </div>
    );
}
