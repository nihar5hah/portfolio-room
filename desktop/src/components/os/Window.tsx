import React, { useEffect, useRef, useState } from 'react';
import { IconName } from '../../assets/icons';
import { fitWindow, WindowGeometry } from '../applications/geometry';
import Button from './Button';

export interface WindowProps {
    closeWindow: () => void;
    minimizeWindow: () => void;
    onInteract: () => void;
    /** Where the app opens in the current viewport; asked again when that changes. */
    geometry: () => WindowGeometry;
    windowTitle?: string;
    bottomLeftText?: string;
    windowBarIcon?: IconName;
    active?: boolean;
}

const Window: React.FC<WindowProps> = (props) => {
    const windowRef = useRef<any>(null);

    const dragProps = useRef<{
        dragStartX: any;
        dragStartY: any;
    }>();

    const [box, setBox] = useState(props.geometry);
    const { top, left, width, height } = box;

    const windowActive = props.active ?? true;

    const [isMaximized, setIsMaximized] = useState(false);

    useEffect(() => {
        if (window.parent === window || document.hasFocus())
            windowRef.current?.focus();
    }, []);
    // What the visitor chose by dragging. Placing always starts from this over
    // the app's own geometry, so a window squeezed by a narrow viewport returns
    // to its intended place when space does.
    const chosen = useRef<Partial<WindowGeometry>>({});
    const place = (maximized: boolean) =>
        setBox(
            maximized
                ? {
                      top: 32,
                      left: 0,
                      width: window.innerWidth,
                      height: window.innerHeight - 120,
                  }
                : fitWindow({ ...props.geometry(), ...chosen.current }),
        );
    useEffect(() => {
        const refit = () => place(isMaximized);
        window.addEventListener('resize', refit);
        return () => window.removeEventListener('resize', refit);
    }, [isMaximized]); // eslint-disable-line react-hooks/exhaustive-deps
    // The window itself follows the cursor: during a drag it is only translated
    // (composited, no layout or shadow repaint) and a resize writes its size
    // straight to the node, at most once per frame. Both are committed to state
    // on release, so a gesture never re-renders the contents. top/left/width/
    // height stay frozen meanwhile, which keeps every delta below anchored to
    // where the gesture started.
    const gesture = useRef<'drag' | 'resize' | null>(null);
    const capture = useRef<{ element: HTMLDivElement; id: number }>();
    // Where the gesture has taken the window so far, and the frame that will show it.
    const live = useRef({ left, top, width, height });
    const pointer = useRef({ x: 0, y: 0 });
    const frame = useRef<number>();
    const startGesture = (
        event: React.PointerEvent<HTMLDivElement>,
        mode: 'drag' | 'resize',
    ) => {
        if (event.button !== 0 || gesture.current || isMaximized) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        capture.current = { element: event.currentTarget, id: event.pointerId };
        gesture.current = mode;
        live.current = { left, top, width, height };
        dragProps.current = {
            dragStartX: event.clientX,
            dragStartY: event.clientY,
        };
    };

    // Apply the latest pointer position to the node.
    const applyGesture = () => {
        frame.current = undefined;
        const node = windowRef.current;
        if (!node || !gesture.current) return;
        const { x: clientX, y: clientY } = pointer.current;
        if (gesture.current === 'drag') {
            const { x, y } = getXYFromDragProps(clientX, clientY);
            live.current = { ...live.current, left: x, top: y };
            node.style.transform = `translate3d(${x - left}px, ${y - top}px, 0)`;
        } else {
            const curWidth = Math.min(
                window.innerWidth - left - 6,
                Math.max(520, clientX - left),
            );
            const curHeight = Math.min(
                window.innerHeight - top - 90,
                Math.max(220, clientY - top),
            );
            live.current = {
                ...live.current,
                width: curWidth,
                height: curHeight,
            };
            node.style.width = `${curWidth}px`;
            node.style.height = `${curHeight}px`;
        }
    };

    const stopGesture = () => {
        if (!gesture.current) return;
        // Land exactly where the pointer was released, even mid-frame.
        if (frame.current !== undefined) {
            cancelAnimationFrame(frame.current);
            applyGesture();
        }
        const resized = gesture.current === 'resize';
        gesture.current = null;
        const next = live.current;
        // A plain click on the title bar chooses nothing.
        if (
            next.left !== left ||
            next.top !== top ||
            next.width !== width ||
            next.height !== height
        ) {
            chosen.current = resized
                ? next
                : { ...chosen.current, left: next.left, top: next.top };
            // Render the final geometry, then drop the translation it
            // replaces, so the window never jumps.
            setBox(next);
        }
        if (windowRef.current) windowRef.current.style.transform = '';
        const held = capture.current;
        capture.current = undefined;
        if (held?.element.hasPointerCapture(held.id))
            held.element.releasePointerCapture(held.id);
    };

    const moveGesture = (event: PointerEvent) => {
        if (!gesture.current || event.pointerId !== capture.current?.id) return;
        if (!(event.buttons & 1)) return stopGesture();
        pointer.current = { x: event.clientX, y: event.clientY };
        frame.current ??= requestAnimationFrame(applyGesture);
    };

    useEffect(() => {
        // A transformed iframe can lose native capture. Observe release in its
        // same-origin parent too; a cross-origin embed has no accessible frameElement.
        const targets = new Set([
            window,
            window.frameElement ? window.parent : window,
        ]);
        const blur = () => {
            if ([...targets].every((target) => !target.document.hasFocus()))
                stopGesture();
        };
        window.addEventListener('pointermove', moveGesture);
        for (const target of targets) {
            target.addEventListener('pointerup', stopGesture);
            target.addEventListener('pointercancel', stopGesture);
            target.addEventListener('blur', blur);
        }
        return () => {
            window.removeEventListener('pointermove', moveGesture);
            for (const target of targets) {
                target.removeEventListener('pointerup', stopGesture);
                target.removeEventListener('pointercancel', stopGesture);
                target.removeEventListener('blur', blur);
            }
        };
    }, [top, left, width, height]);

    const getXYFromDragProps = (
        clientX: number,
        clientY: number,
    ): { x: number; y: number } => {
        if (!dragProps.current) return { x: 0, y: 0 };
        const { dragStartX, dragStartY } = dragProps.current;

        const x = Math.max(
            0,
            Math.min(
                window.innerWidth - width - 6,
                clientX - dragStartX + left,
            ),
        );
        const y = Math.max(
            32,
            Math.min(
                window.innerHeight - height - 90,
                clientY - dragStartY + top,
            ),
        );

        return { x, y };
    };

    const maximize = () => {
        place(!isMaximized);
        setIsMaximized(!isMaximized);
    };

    const onWindowInteract = () => {
        props.onInteract();
    };

    return (
        <div onMouseDown={onWindowInteract} onFocus={onWindowInteract}>
            <div
                className="os-window"
                role="region"
                tabIndex={-1}
                data-active={windowActive}
                data-maximized={isMaximized}
                aria-label={props.windowTitle}
                style={{ position: 'absolute', width, height, top, left }}
                ref={windowRef}
            >
                <header className="os-titlebar">
                    <div
                        className="window-drag-handle"
                        onPointerDown={(event) => startGesture(event, 'drag')}
                        onLostPointerCapture={stopGesture}
                        onDoubleClick={maximize}
                    />
                    <div className="traffic-lights">
                        <Button icon="close" onClick={props.closeWindow} />
                        <Button
                            icon="minimize"
                            onClick={props.minimizeWindow}
                        />
                        <Button icon="maximize" onClick={maximize} />
                    </div>
                    <span className="showcase-header">{props.windowTitle}</span>
                </header>
                <div className="window-content">{props.children}</div>
                <footer className="window-status">
                    <span>{props.bottomLeftText}</span>
                </footer>
                <div
                    className="window-resize-handle"
                    onPointerDown={(event) => startGesture(event, 'resize')}
                    onLostPointerCapture={stopGesture}
                />
            </div>
        </div>
    );
};
export default Window;
