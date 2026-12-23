import React from 'react';
import data from '../../data/content.json';
export default function Experience() {
    return (
        <article>
            <h1>Experience</h1>
            {data.experiences.map((e) => (
                <section className="company" key={e.id}>
                    <h2>
                        {e.url ? (
                            <a href={e.url} target="_blank" rel="noreferrer">
                                {e.company}
                            </a>
                        ) : (
                            e.company
                        )}
                    </h2>
                    {e.description && <p>{e.description}</p>}
                    {e.roles.map((r) => (
                        <section className="role-entry" key={r.period}>
                            <h3>{r.role}</h3>
                            <p className="facts">
                                {r.period} · {r.location}
                            </p>
                            <ul>
                                {r.achievements.map((a) => (
                                    <li key={a}>{a}</li>
                                ))}
                            </ul>
                        </section>
                    ))}
                </section>
            ))}
        </article>
    );
}
