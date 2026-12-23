import { RefObject, useEffect } from 'react';
import bus from './EventBus';

/**
 * A full-screen view over the room (the TV, the PS5) as a modal dialog:
 * nothing behind it can be reached, the focus returns to whatever opened
 * it, and the room hears how much of it is `covered` so it can rest. Call
 * it before the view moves the focus inside itself.
 */
export default function useOverlay(
    dialog: RefObject<HTMLElement>,
    open: boolean,
    covers: 'full' | 'most',
) {
    useEffect(() => {
        const view = dialog.current;
        if (!open || !view) return;
        const opener = document.activeElement as HTMLElement | null;
        const behind = [
            ...Array.from(view.parentElement?.children ?? []),
            document.getElementById('css'), // the Mac's screen
        ].filter(
            (el): el is Element =>
                !!el && el !== view && !el.hasAttribute('inert'),
        );
        behind.forEach((el) => el.setAttribute('inert', ''));
        bus.dispatch('roomCovered', covers);
        return () => {
            behind.forEach((el) => el.removeAttribute('inert'));
            bus.dispatch('roomCovered', false);
            if (opener !== document.body && opener?.isConnected) opener.focus();
        };
    }, [open]);
}
