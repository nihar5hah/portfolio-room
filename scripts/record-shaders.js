// Records the room's shaders for Utils/Rehearsal.ts, which builds them while a
// first visitor's files are still loading. Again whenever a shader changes
// (tests/rehearsal.test.mjs notices). In a DEBUG_TOOLS=1 build, opened with
// ?debug, once the room is up, paste this into the console:
//   - on a phone's tier (a phone, or its emulation with a touch pointer) it
//     makes static/room/shaders-phone.json
//   - on a computer's high tier, static/room/shaders-high.json
(() => {
    const app = window.__app;
    const renderer = app.renderer.instance;
    const gl = renderer.getContext();
    const lines = [];
    const at = new Map();
    /** A source as runs of `lines`: the shaders have most of them in common. */
    const runs = (source) => {
        const out = [];
        for (const line of source.split('\n')) {
            const end = out[out.length - 2] + out[out.length - 1];
            if (out.length && lines[end] === line) {
                out[out.length - 1]++;
                continue;
            }
            // Go on in new lines if that is where the last run ended.
            if (!at.has(line)) {
                at.set(line, lines.length);
                lines.push(line);
                if (out.length && end === lines.length - 1) {
                    out[out.length - 1]++;
                    continue;
                }
            }
            out.push(at.get(line), 1);
        }
        return out;
    };
    const kinds = new Map([
        [Float32Array, gl.FLOAT],
        [Uint8Array, gl.UNSIGNED_BYTE],
        [Uint16Array, gl.UNSIGNED_SHORT],
        [Int8Array, gl.BYTE],
        [Int16Array, gl.SHORT],
    ]);
    const draws = new Map();
    app.scene.traverse((object) => {
        const { geometry, material } = object;
        if (!geometry || !material || !(object.layers.mask & 1)) return;
        for (const m of [material].flat()) {
            const { currentProgram } = renderer.properties.get(m);
            if (!currentProgram) continue;
            const attributes = Object.keys(currentProgram.getAttributes())
                .map((name) => [name, geometry.attributes[name]])
                .filter(([, attribute]) => attribute)
                .map(([name, attribute]) => [
                    name,
                    attribute.itemSize,
                    kinds.get(attribute.array.constructor) ?? gl.FLOAT,
                    attribute.normalized,
                ]);
            // 0: none, 1: over what is there, 2: added to it.
            const blend = !m.transparent ? 0 : m.blending === 2 ? 2 : 1;
            const list = draws.get(currentProgram) ?? new Map();
            const draw = { attributes, blend };
            list.set(JSON.stringify(draw), draw);
            draws.set(currentProgram, list);
        }
    });
    const programs = renderer.info.programs.map((program) => ({
        vertex: runs(gl.getShaderSource(program.vertexShader)),
        fragment: runs(gl.getShaderSource(program.fragmentShader)),
        draws: [...(draws.get(program)?.values() ?? [])],
    }));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
        new Blob([JSON.stringify({ lines, programs })]),
    );
    link.download = `shaders-${app.quality.device.touch ? 'phone' : 'high'}.json`;
    link.click();
    console.log(`${programs.length} shaders, ${lines.length} lines`);
})();
