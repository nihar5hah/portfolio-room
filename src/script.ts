import './style.css';
import Application from './Application/Application';
import { phone } from './Application/UI/blueprint';
try {
    new Application();
} catch {
    // On a phone the page is whole without the room: its picture stays, and
    // the way to the work.
    if (phone()) document.querySelector('.phone-enter')?.remove();
    else
        document.getElementById('ui')!.innerHTML =
            '<main style="padding:10vw;font:20px system-ui"><h1>Nihar Shah</h1><p>The 3D room is unavailable in this browser.</p><a href="/desktop/">Open the complete desktop portfolio →</a></main>';
}
