import React from 'react';
import { Link, useParams } from 'react-router-dom';
import Markdown from 'react-markdown';
import notes from '../../data/notes.json';

const day = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeZone: 'UTC',
});
const Facts = ({ date, category }: { date: string; category: string }) => (
    <span className="facts">
        <time dateTime={date}>{day.format(new Date(date))}</time> · {category}
    </span>
);
// In the room this page is a frame: a link that opened in place would replace
// the whole desktop with a page the site isn't allowed to frame.
const MARKDOWN = {
    a: ({ href, children }: { href?: string; children?: React.ReactNode }) => (
        <a
            href={href}
            target={href && /^https?:/.test(href) ? '_blank' : undefined}
            rel="noreferrer"
        >
            {children}
        </a>
    ),
};

export default function Notes() {
    const { id } = useParams();
    const note = notes.find((n) => n.id === id);
    return note ? (
        <article>
            <Link className="back-link" to="/notes">
                ← All notes
            </Link>
            <h1>{note.title}</h1>
            <p className="page-lead">{note.excerpt}</p>
            <Facts {...note} />
            <div className="markdown">
                <Markdown components={MARKDOWN}>{note.body}</Markdown>
            </div>
        </article>
    ) : (
        <article>
            <h1>Notes</h1>
            <ul className="row-list">
                {notes.map((n) => (
                    <li key={n.id}>
                        <Link className="note-row" to={'/notes/' + n.id}>
                            <h2>{n.title}</h2>
                            <p>{n.excerpt}</p>
                            <Facts {...n} />
                        </Link>
                    </li>
                ))}
            </ul>
        </article>
    );
}
