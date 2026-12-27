import assetUrl from '../Utils/assetUrl';

/** Phones and tablets: a narrow window, or touch without a mouse. */
export const handheld = () =>
    window.innerWidth < 768 ||
    (matchMedia('(pointer: coarse)').matches &&
        !matchMedia('(hover: hover)').matches);

/** A phone, held either way: it gets a screen of its own (PhoneScreen). */
export const phone = () =>
    matchMedia(
        '(pointer: coarse) and (max-width: 700px), (pointer: coarse) and (max-height: 500px)',
    ).matches;

/**
 * Too small for the Mac on the desk, held either way: `/desktop/` opens full
 * screen instead.
 */
export const tooSmallForMac = () =>
    matchMedia('(max-width: 700px), (max-height: 500px) and (pointer: coarse)')
        .matches;

/**
 * The loading screen's picture: a drawing, or on a phone the room itself.
 * Resources waits for the same file before it starts the models.
 */
export const blueprintUrl = () =>
    assetUrl(
        phone()
            ? '/room/cover.webp'
            : handheld()
              ? '/room/blueprint-small.webp'
              : '/room/blueprint.webp',
    );
