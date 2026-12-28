import React from 'react';
import { Link } from 'react-router-dom';
import data from '../../data/content.json';

export type Project = (typeof data.projects)[number];

/** Reserves the picture's space before it loads. Captures are 5:3 unless listed. */
const SIZES: Record<string, [width: number, height: number]> = {
    '/projects/faceattend.webp': [1280, 648],
    '/projects/farside.webp': [1440, 900],
    '/projects/kalexam.webp': [1425, 855],
    '/projects/patchcage.webp': [1440, 949],
    '/projects/room.webp': [1440, 900],
    '/projects/t3-swap.webp': [1280, 800],
    '/projects/t3lood.webp': [1440, 810],
};
export function ProjectImage({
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
            {p.image && <ProjectImage project={p} card lazy={lazy} />}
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
