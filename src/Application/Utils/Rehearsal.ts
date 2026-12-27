import assetUrl from './assetUrl';

/** What scripts/record-shaders.js writes down. */
interface Recording {
    /** Every line of every shader, once. */
    lines: string[];
    programs: {
        /** Runs of those lines: from, how many, from, how many ... */
        vertex: number[];
        fragment: number[];
        /** What is drawn with it: [name, size, type, normalized], and how it blends. */
        draws: {
            attributes: [string, number, number, boolean][];
            blend: number;
        }[];
    }[];
}

/**
 * The room's shaders, built while its files are still on their way. They are
 * 70,000 characters each and more than half of a first visit's wait; three.js can only
 * write them once the furniture is there. So a build ships a recording of
 * them (30 KB, scripts/record-shaders.js), and this builds them and draws nothing with each. When
 * three.js asks for the same ones later, the driver has them at hand. One
 * that is no longer the same is merely built then.
 *
 * On the page itself: tried in a worker, with a canvas of its own, it took
 * twice as long in Safari. Resolves when all is done, or there was nothing to
 * do.
 */
export async function rehearse(
    gl: WebGL2RenderingContext,
    path: string,
    until: (done: () => boolean) => Promise<void>,
) {
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    // Without it every question to the driver waits for the answer.
    if (!parallel) return;
    const response = await fetch(assetUrl(path));
    if (!response.ok) return;
    const { lines, programs } = (await response.json()) as Recording;
    const text = (runs: number[]) => {
        const parts: string[] = [];
        for (let i = 0; i < runs.length; i += 2)
            parts.push(...lines.slice(runs[i], runs[i] + runs[i + 1]));
        return parts.join('\n');
    };
    const made = programs.map(({ vertex, fragment, draws }) => {
        const program = gl.createProgram()!;
        for (const [type, runs] of [
            [gl.VERTEX_SHADER, vertex],
            [gl.FRAGMENT_SHADER, fragment],
        ] as const) {
            const shader = gl.createShader(type)!;
            gl.shaderSource(shader, text(runs));
            gl.compileShader(shader);
            gl.attachShader(program, shader);
            gl.deleteShader(shader);
        }
        gl.linkProgram(program);
        return { program, draws };
    });
    // All of them first: until then, any other question to the driver (where
    // is this uniform?) holds the page up, for seconds.
    await until(
        () =>
            gl.isContextLost() ||
            made.every(({ program }) =>
                gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR),
            ),
    );
    const samplers = new Set<number>([
        gl.SAMPLER_2D,
        gl.SAMPLER_CUBE,
        gl.SAMPLER_3D,
        gl.SAMPLER_2D_SHADOW,
    ]);
    const nothing = gl.createBuffer();
    for (const { program, draws } of made) {
        // One at a time, so that the page can breathe.
        await new Promise((resolve) => setTimeout(resolve));
        if (gl.isContextLost()) return;
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) continue;
        // Metal finishes a shader for what it is drawn with.
        gl.useProgram(program);
        const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
        for (let i = 0, unit = 0; i < count; i++) {
            const { name, type } = gl.getActiveUniform(program, i)!;
            // No two kinds of picture may share a place.
            if (samplers.has(type))
                gl.uniform1i(gl.getUniformLocation(program, name), unit++);
        }
        const array = gl.createVertexArray();
        for (const { attributes, blend } of draws) {
            gl.bindVertexArray(array);
            gl.bindBuffer(gl.ARRAY_BUFFER, nothing);
            gl.bufferData(gl.ARRAY_BUFFER, 256, gl.STATIC_DRAW);
            for (const [name, size, type, normalized] of attributes) {
                const at = gl.getAttribLocation(program, name);
                if (at < 0) continue;
                gl.enableVertexAttribArray(at);
                gl.vertexAttribPointer(at, size, type, normalized, 0, 0);
            }
            gl[blend ? 'enable' : 'disable'](gl.BLEND);
            gl.enable(gl.DEPTH_TEST);
            if (blend === 1)
                gl.blendFuncSeparate(
                    gl.SRC_ALPHA,
                    gl.ONE_MINUS_SRC_ALPHA,
                    gl.ONE,
                    gl.ONE_MINUS_SRC_ALPHA,
                );
            else if (blend === 2) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.bindVertexArray(null);
        gl.deleteVertexArray(array);
        gl.flush();
    }
    gl.deleteBuffer(nothing);
}
