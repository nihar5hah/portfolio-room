import React from 'react';
export interface ShutdownSequenceProps {
    numShutdowns: number;
    setShutdown: React.Dispatch<React.SetStateAction<boolean>>;
}
export default function ShutdownSequence({
    setShutdown,
}: ShutdownSequenceProps) {
    return (
        <main className="shutdown-screen">
            <h1>Your Mac is off.</h1>
            <button
                className="primary-link"
                onClick={() => window.location.reload()}
            >
                Restart desktop
            </button>
            <a className="secondary-link" href="/" target="_top">
                Back to the room
            </a>
        </main>
    );
}
