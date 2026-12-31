import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import data from '../../data/content.json';
import { Project, ProjectCard, ProjectList, ProjectMedia } from './ProjectCard';

function ProjectDetail({ project: p }: { project: Project }) {
    const { projects } = data;
    const next = projects[(projects.indexOf(p) + 1) % projects.length];
    const { demo, github }: { demo?: string; github?: string } = p.links;
    const sections = [
        ['Problem', p.problem],
        [p.problem || p.outcome ? 'What I did' : 'How it works', p.work],
        ['Result', p.outcome],
    ].filter(([, text]) => text);
    return (
        <article className="project-detail">
            <Link className="back-link" to="/projects">
                ← All projects
            </Link>
            <h1>{p.name}</h1>
            <p className="page-lead">{p.summary}</p>
            {p.result && <p className="project-result">{p.result}</p>}
            <p className="facts">
                {[p.year, p.role, p.technologies.join(', ')]
                    .filter(Boolean)
                    .join(' · ')}
            </p>
            <div className="page-actions">
                {demo && (
                    <a
                        className="primary-link"
                        href={demo}
                        target="_blank"
                        rel="noreferrer"
                    >
                        Open it
                    </a>
                )}
                {github && (
                    <a
                        className={demo ? 'text-link' : 'secondary-link'}
                        href={github}
                        target="_blank"
                        rel="noreferrer"
                    >
                        Source
                    </a>
                )}
                {'story' in p &&
                    (Array.isArray(p.story) ? (
                        p.story.map((s) => (
                            <Link
                                key={s.id}
                                className="text-link"
                                to={'/notes/' + s.id}
                            >
                                {s.label}
                            </Link>
                        ))
                    ) : (
                        <Link className="text-link" to={'/notes/' + p.story}>
                            Read the story
                        </Link>
                    ))}
                {!demo && !github && (
                    <Link className="text-link" to="/contact">
                        Ask me about this project
                    </Link>
                )}
            </div>
            <ProjectMedia project={p} />
            {'clipCaption' in p && (
                <p className="clip-caption">{p.clipCaption}</p>
            )}
            {'screenshots' in p && p.screenshots && (
                <div className="project-shots">
                    {p.screenshots.map((s) => (
                        <figure key={s.src}>
                            <img
                                src={s.src}
                                alt={s.alt}
                                width={1120}
                                height={640}
                                loading="lazy"
                                decoding="async"
                            />
                            <figcaption>{s.caption}</figcaption>
                        </figure>
                    ))}
                </div>
            )}
            {sections.map(([title, text]) => (
                <section key={title}>
                    <h2>{title}</h2>
                    <p>{text}</p>
                </section>
            ))}
            {p.highlights.length > 0 && (
                <ul className="project-highlights" aria-label="Highlights">
                    {p.highlights.map((h) => (
                        <li key={h}>{h}</li>
                    ))}
                </ul>
            )}
            <Link className="text-link next-link" to={'/projects/' + next.id}>
                Next: {next.name}
            </Link>
        </article>
    );
}

/** Projects matching every word, wherever each one appears. */
export function searchProjects(query: string) {
    const words = query.trim().toLowerCase().split(/\s+/);
    return data.projects.filter((p) => {
        const text = [p.name, p.year, p.role, p.summary, ...p.technologies]
            .join(' ')
            .toLowerCase();
        return words.every((word) => text.includes(word));
    });
}

export default function Projects() {
    const { id } = useParams();
    // Kept while a project is open, so going back returns to the same results.
    const [query, setQuery] = useState('');
    const project = data.projects.find((p) => p.id === id);
    if (project) return <ProjectDetail key={project.id} project={project} />;
    const found = searchProjects(query);
    const featured = found.filter((p) => p.featured);
    const more = found.filter((p) => !p.featured);
    return (
        <article>
            <h1>Projects</h1>
            <div className="project-search">
                <label htmlFor="project-search" className="sr-only">
                    Search projects
                </label>
                <input
                    id="project-search"
                    type="search"
                    placeholder="Search by name, technology or year"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                />
                <span className="facts" role="status">
                    {found.length} {found.length === 1 ? 'project' : 'projects'}
                </span>
            </div>
            {featured.length > 0 && (
                <section>
                    <h2 className="sr-only">Featured</h2>
                    <ul className="project-grid">
                        {featured.map((p) => (
                            <li className="card-slot" key={p.id}>
                                <ProjectCard project={p} lazy />
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {more.length > 0 && (
                <section>
                    <h2>More projects</h2>
                    {[...new Set(more.map((p) => p.year))].map((year) => (
                        <section key={year}>
                            <h3 className="row-heading">{year}</h3>
                            <ProjectList
                                dated={false}
                                projects={more.filter((p) => p.year === year)}
                            />
                        </section>
                    ))}
                </section>
            )}
            {!found.length && (
                <div className="empty-state">
                    <h2>No projects found</h2>
                    <p>Try a project name, Python, or RAG.</p>
                    <button
                        className="secondary-link"
                        onClick={() => setQuery('')}
                    >
                        Clear search
                    </button>
                </div>
            )}
        </article>
    );
}
