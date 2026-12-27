import React from 'react';
import { Link } from 'react-router-dom';
import data from '../../data/content.json';
export default function About() {
    return (
        <article>
            <h1>About</h1>
            <p className="page-lead">
                I’m Nihar, from Ahmedabad and now in Bengaluru, where I’m a
                Product Engineer Intern at Confido Health.
            </p>
            <p>
                At work I’m on agentic AI for healthcare operations, mostly on
                how those agents are evaluated. I’m also in my final year of
                Computer Science at CHARUSAT.
            </p>
            <h2>How I build</h2>
            <p>
                Most of my own projects are built with AI coding agents. I set
                the goal and the rules, send weak work back, and often have a
                second model try to break it before it ships. A lot of what I
                make is about checking AI instead of trusting it:{' '}
                <Link to="/projects/patchcage">PatchCage</Link> tests what AI
                models refuse, <Link to="/projects/loopmedic">LoopMedic</Link>{' '}
                reads the record before it retries, and in{' '}
                <Link to="/projects/t3-swap">T3 Swap</Link> the job that reads
                strangers’ text can’t change anything.
            </p>
            <h2>Outside work</h2>
            <p>
                FC Barcelona and Messi, a lot of Kanye West and Travis Scott,
                and concerts, which I film on my phone and cut in DaVinci
                Resolve. Begu, the husky in the room, is my real dog.
            </p>
            <h2>Skills</h2>
            <div className="skills-grid">
                {data.skillCategories.map((c) => (
                    <section key={c.id}>
                        <h3>{c.title}</h3>
                        <p>{c.skills.join(', ')}</p>
                    </section>
                ))}
            </div>
            <h2>Education</h2>
            {data.education.map((e) => (
                <section key={e.school}>
                    <h3>{e.degree}</h3>
                    <p>{e.school}</p>
                    <p className="facts">
                        {[e.period, e.location].filter(Boolean).join(' · ')}
                    </p>
                </section>
            ))}
            <h2>Certifications</h2>
            <ul>
                {data.certifications.map((c) => (
                    <li key={c}>{c}</li>
                ))}
            </ul>
        </article>
    );
}
