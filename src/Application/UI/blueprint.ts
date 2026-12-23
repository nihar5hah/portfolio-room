import assetUrl from '../Utils/assetUrl';

/** Phones and tablets: a narrow window, or touch without a mouse. */
export const handheld = () =>
    window.innerWidth < 768 ||
    (matchMedia('(pointer: coarse)').matches &&
        !matchMedia('(hover: hover)').matches);

/**
 * The loading screen's drawing: a lighter copy for phones. Resources waits
 * for the same file before it starts the models.
 */
export const blueprintUrl = () =>
    assetUrl(
        handheld() ? '/room/blueprint-small.webp' : '/room/blueprint.webp',
    );
