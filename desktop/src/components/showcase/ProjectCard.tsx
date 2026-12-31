import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import data from '../../data/content.json';

export type Project = (typeof data.projects)[number];

/** Reserves the picture's space before it loads. Captures are 5:3 unless listed. */
const SIZES: Record<string, [width: number, height: number]> = {
    '/projects/faceattend.webp': [1280, 648],
    '/projects/kalexam.webp': [1425, 855],
    '/projects/room.webp': [1440, 900],
};
function ProjectImage({
    project,
    card = false,
    lazy = false,
}: {
    project: Project;
    /** The 960 px copy (optimize-images.mjs): sharp in a card on any screen. */
    card?: boolean;
    lazy?: boolean;
}) {
    const [width, height] = SIZES[project.image] ?? [1440, 864];
    return (
        <img
            // Before src: React sets attributes in order, and src starts the fetch.
            loading={lazy ? 'lazy' : undefined}
            decoding={lazy ? 'async' : undefined}
            src={
                card
                    ? project.image.replace(/\.webp$/, '-960.webp')
                    : project.image
            }
            alt={project.imageAlt}
            width={width}
            height={height}
        />
    );
}

/**
 * A muted, looping clip over its still. It plays while it is on screen, and in
 * the room only while the Mac is open (its frame is inert until then). With
 * reduced motion the still stays, and a project's own page has the controls.
 */
function ProjectClip({
    project: p,
    card,
}: {
    project: Project;
    card?: boolean;
}) {
    const ref = useRef<HTMLVideoElement>(null);
    useEffect(() => {
        const video = ref.current;
        if (
            !video ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        )
            return;
        const frame = window.frameElement;
        let onScreen = false;
        let active = false;
        let wanted = true; // False once the visitor pauses it.
        const update = () => {
            const next = onScreen && !frame?.hasAttribute('inert');
            if (next === active) return;
            active = next;
            if (!active) {
                wanted = !video.paused;
                video.pause();
            } else if (wanted) video.play().catch(() => undefined);
        };
        const seen = new IntersectionObserver((entries) => {
            onScreen = entries[entries.length - 1].isIntersecting;
            update();
        });
        seen.observe(video);
        const lid = new MutationObserver(update);
        if (frame) lid.observe(frame, { attributeFilter: ['inert'] });
        return () => {
            seen.disconnect();
            lid.disconnect();
        };
    }, []);
    return (
        <video
            ref={ref}
            src={'clip' in p ? p.clip : undefined}
            poster={p.image}
            width={960}
            height={540}
            preload="none"
            muted
            loop
            playsInline
            controls={!card}
            aria-label={card ? undefined : p.imageAlt}
            aria-hidden={card}
        />
    );
}

/** A project's clip if it has one, else its picture. */
export function ProjectMedia(props: {
    project: Project;
    card?: boolean;
    lazy?: boolean;
}) {
    const { project: p, card } = props;
    if ('clip' in p) return <ProjectClip project={p} card={card} />;
    return p.image ? <ProjectImage {...props} /> : null;
}

/** A featured project: picture first, then what it is and what came of it. */
export function ProjectCard({
    project: p,
    lazy,
}: {
    project: Project;
    lazy?: boolean;
}) {
    return (
        <Link className="project-card" to={'/projects/' + p.id}>
            <ProjectMedia project={p} card lazy={lazy} />
            <div className="project-card-copy">
                <h3>{p.name}</h3>
                <p>{p.summary}</p>
                {p.result && <p className="project-result">{p.result}</p>}
                <span className="facts">
                    {p.year} · {p.role}
                </span>
            </div>
        </Link>
    );
}

/** Finder-style rows, one link each. Under a year heading, `dated` is off. */
export function ProjectList({
    projects,
    dated = true,
}: {
    projects: Project[];
    dated?: boolean;
}) {
    return (
        <ul className="row-list">
            {projects.map((p) => (
                <li key={p.id}>
                    <Link className="project-row" to={'/projects/' + p.id}>
                        <strong>{p.name}</strong>
                        <span className="row-summary">{p.summary}</span>
                        <span className="row-role">{p.role}</span>
                        {dated && <span className="row-year">{p.year}</span>}
                    </Link>
                </li>
            ))}
        </ul>
    );
}
