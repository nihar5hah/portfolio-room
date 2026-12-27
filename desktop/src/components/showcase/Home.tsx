import React from 'react';
import { Link } from 'react-router-dom';
import data from '../../data/content.json';
import { ProjectCard, ProjectList } from './ProjectCard';
export default function Home() {
    const [latest, ...rest] = data.projects.filter((p) => p.featured);
    return (
        <article className="home-page">
            <h1>
                Hi, I’m Nihar.
                <br />
                <span>I make AI useful.</span>
            </h1>
            <p className="page-lead">
                Product Engineer Intern at Confido Health, working on agentic AI
                for healthcare operations. Computer Science at CHARUSAT, class
                of 2027.
            </p>
            <div className="page-actions">
                <Link className="primary-link" to="/projects">
                    See my work
                </Link>
                <button
                    type="button"
                    className="secondary-link"
                    onClick={() =>
                        window.dispatchEvent(new Event('openResume'))
                    }
                >
                    Résumé
                </button>
                <Link className="text-link" to="/about">
                    About me
                </Link>
            </div>
            <section>
                <h2>Recent work</h2>
                <div className="card-slot">
                    <ProjectCard project={latest} />
                </div>
                <ProjectList projects={rest} />
                <Link className="text-link next-link" to="/projects">
                    All {data.projects.length} projects
                </Link>
            </section>
            {/* Phones only, in place of the dock. */}
            <button
                type="button"
                className="home-begu"
                onClick={() => window.dispatchEvent(new Event('openBegu'))}
            >
                Questions? Ask Begu, my dog.
            </button>
        </article>
    );
}
