import React, { useEffect, useRef, useState } from 'react';
import data from '../../data/content.json';
export default function Contact() {
    const [message, setMessage] = useState('');
    const timer = useRef<ReturnType<typeof setTimeout>>();
    useEffect(() => () => clearTimeout(timer.current), []);
    async function copy() {
        try {
            await navigator.clipboard.writeText(data.siteConfig.email);
            setMessage('Copied');
        } catch {
            setMessage('Select the address to copy');
        }
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setMessage(''), 3000);
    }
    return (
        <article>
            <h1>Contact</h1>
            <p className="page-lead">
                Write to me about work, a project, or anything on this site.
            </p>
            <section className="contact-letter">
                <span className="facts">To: {data.siteConfig.name}</span>
                <a
                    className="contact-address"
                    href={'mailto:' + data.siteConfig.email}
                >
                    {data.siteConfig.email}
                </a>
                <div className="page-actions">
                    <a
                        className="primary-link"
                        href={'mailto:' + data.siteConfig.email}
                    >
                        Write an email
                    </a>
                    <button
                        type="button"
                        className="secondary-link"
                        onClick={copy}
                    >
                        {message || 'Copy email address'}
                    </button>
                    {/* A button's own text change isn't reliably announced. */}
                    <span className="sr-only" role="status">
                        {message}
                    </span>
                </div>
            </section>
            <ul className="social-links">
                {data.socialLinks
                    .filter((s) => s.name !== 'Email')
                    .map((s) => (
                        <li key={s.name}>
                            <a href={s.url} target="_blank" rel="noreferrer">
                                {s.name}
                                <span aria-hidden="true">↗</span>
                            </a>
                        </li>
                    ))}
            </ul>
            <p className="facts">Based in {data.siteConfig.location}.</p>
        </article>
    );
}
