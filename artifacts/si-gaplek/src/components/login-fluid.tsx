import { useEffect, useRef } from "react";

/**
 * Latar halaman login: simulasi fluida WebGL (tinta biru di atas kanvas putih)
 * yang teraduk mengikuti gerakan kursor/sentuhan, seperti referensi desain.
 * Memanggil onUnsupported bila WebGL2 / render target float tidak tersedia,
 * sehingga halaman bisa memakai latar CSS statis sebagai pengganti.
 */

const SIM_RES = 128;
const DYE_RES = 256;
const PRESSURE_ITERATIONS = 16;
const CURL = 3;
const VELOCITY_DISSIPATION = 0.9;
const DYE_DISSIPATION = 0.55;
const DYE_MAX = 1.15;
const PRESSURE_DECAY = 0.8;
const POINTER_FORCE = 3800;

const VERT = `
precision highp float;
attribute vec2 aPosition;
varying vec2 vUv; varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB;
uniform vec2 texelSize;
void main () {
  vUv = aPosition * 0.5 + 0.5;
  vL = vUv - vec2(texelSize.x, 0.0);
  vR = vUv + vec2(texelSize.x, 0.0);
  vT = vUv + vec2(0.0, texelSize.y);
  vB = vUv - vec2(0.0, texelSize.y);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const HEAD = `precision highp float; precision highp sampler2D;
varying vec2 vUv; varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB;`;

const FRAG = {
  splat: `${HEAD}
uniform sampler2D uTarget; uniform float aspectRatio; uniform vec3 color; uniform vec2 point; uniform float radius;
void main () {
  vec2 p = vUv - point; p.x *= aspectRatio;
  vec3 splat = exp(-dot(p, p) / radius) * color;
  gl_FragColor = vec4(texture2D(uTarget, vUv).xyz + splat, 1.0);
}`,
  advection: `${HEAD}
uniform sampler2D uVelocity; uniform sampler2D uSource; uniform vec2 texelSize; uniform float dt; uniform float dissipation; uniform float maxValue;
void main () {
  vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
  vec4 result = texture2D(uSource, coord) / (1.0 + dissipation * dt);
  gl_FragColor = clamp(result, -maxValue, maxValue);
}`,
  divergence: `${HEAD}
uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uVelocity, vL).x; float R = texture2D(uVelocity, vR).x;
  float T = texture2D(uVelocity, vT).y; float B = texture2D(uVelocity, vB).y;
  vec2 C = texture2D(uVelocity, vUv).xy;
  if (vL.x < 0.0) { L = -C.x; } if (vR.x > 1.0) { R = -C.x; }
  if (vT.y > 1.0) { T = -C.y; } if (vB.y < 0.0) { B = -C.y; }
  gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}`,
  curl: `${HEAD}
uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uVelocity, vL).y; float R = texture2D(uVelocity, vR).y;
  float T = texture2D(uVelocity, vT).x; float B = texture2D(uVelocity, vB).x;
  gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}`,
  vorticity: `${HEAD}
uniform sampler2D uVelocity; uniform sampler2D uCurl; uniform float curl; uniform float dt;
void main () {
  float L = texture2D(uCurl, vL).x; float R = texture2D(uCurl, vR).x;
  float T = texture2D(uCurl, vT).x; float B = texture2D(uCurl, vB).x;
  float C = texture2D(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= curl * C; force.y *= -1.0;
  vec2 velocity = texture2D(uVelocity, vUv).xy + force * dt;
  gl_FragColor = vec4(clamp(velocity, -1000.0, 1000.0), 0.0, 1.0);
}`,
  pressure: `${HEAD}
uniform sampler2D uPressure; uniform sampler2D uDivergence;
void main () {
  float L = texture2D(uPressure, vL).x; float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x; float B = texture2D(uPressure, vB).x;
  float divergence = texture2D(uDivergence, vUv).x;
  gl_FragColor = vec4((L + R + B + T - divergence) * 0.25, 0.0, 0.0, 1.0);
}`,
  gradient: `${HEAD}
uniform sampler2D uPressure; uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uPressure, vL).x; float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x; float B = texture2D(uPressure, vB).x;
  vec2 velocity = texture2D(uVelocity, vUv).xy - vec2(R - L, T - B);
  gl_FragColor = vec4(velocity, 0.0, 1.0);
}`,
  clear: `${HEAD}
uniform sampler2D uTexture; uniform float value;
void main () { gl_FragColor = value * texture2D(uTexture, vUv); }`,
  // Tinta biru di atas putih: makin pekat makin jenuh, memudar ke putih di tepi bawah.
  display: `${HEAD}
uniform sampler2D uTexture;
void main () {
  float d = clamp(texture2D(uTexture, vUv).r, 0.0, 1.2);
  vec3 col = mix(vec3(1.0), vec3(0.83, 0.90, 1.0), smoothstep(0.0, 0.34, d));
  col = mix(col, vec3(0.50, 0.71, 1.0), smoothstep(0.26, 0.74, d));
  col = mix(col, vec3(0.20, 0.49, 1.0), smoothstep(0.66, 1.15, d));
  col = mix(vec3(0.957, 0.969, 0.984), col, smoothstep(0.0, 0.22, vUv.y));
  gl_FragColor = vec4(col, 1.0);
}`,
};

type FBO = { texture: WebGLTexture; fbo: WebGLFramebuffer; width: number; height: number; tx: number; ty: number };
type DoubleFBO = { read: FBO; write: FBO; swap: () => void };

export function LoginFluid({ onUnsupported }: { onUnsupported?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) {
      onUnsupported?.();
      return;
    }

    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    const vertex = compile(gl.VERTEX_SHADER, VERT);
    const makeProgram = (frag: string) => {
      const program = gl.createProgram()!;
      gl.attachShader(program, vertex);
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, frag));
      gl.bindAttribLocation(program, 0, "aPosition");
      gl.linkProgram(program);
      const uniforms: Record<string, WebGLUniformLocation | null> = {};
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < count; i++) {
        const name = gl.getActiveUniform(program, i)!.name;
        uniforms[name] = gl.getUniformLocation(program, name);
      }
      return { program, uniforms, ok: gl.getProgramParameter(program, gl.LINK_STATUS) as boolean };
    };
    const programs = Object.fromEntries(
      Object.entries(FRAG).map(([name, src]) => [name, makeProgram(src)])
    ) as Record<keyof typeof FRAG, ReturnType<typeof makeProgram>>;
    if (Object.values(programs).some((p) => !p.ok)) {
      onUnsupported?.();
      return;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);

    const createFBO = (width: number, height: number, filter: number): FBO => {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { texture, fbo, width, height, tx: 1 / width, ty: 1 / height };
    };
    const createDouble = (width: number, height: number, filter: number): DoubleFBO => {
      let a = createFBO(width, height, filter);
      let b = createFBO(width, height, filter);
      return {
        get read() { return a; },
        get write() { return b; },
        swap() { [a, b] = [b, a]; },
      };
    };

    const resizeCanvas = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resizeCanvas();

    const resolution = (base: number) => {
      const aspect = canvas.width / canvas.height;
      const long = Math.round(base * (aspect > 1 ? aspect : 1 / aspect));
      return aspect > 1 ? { w: long, h: base } : { w: base, h: long };
    };
    const small = Math.min(canvas.clientWidth, canvas.clientHeight) < 520;
    const sim = resolution(SIM_RES);
    const dyeRes = resolution(small ? DYE_RES / 2 : DYE_RES);
    const velocity = createDouble(sim.w, sim.h, gl.LINEAR);
    const pressure = createDouble(sim.w, sim.h, gl.NEAREST);
    const divergence = createFBO(sim.w, sim.h, gl.NEAREST);
    const curl = createFBO(sim.w, sim.h, gl.NEAREST);
    const dye = createDouble(dyeRes.w, dyeRes.h, gl.LINEAR);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      onUnsupported?.();
      return;
    }

    const use = (name: keyof typeof FRAG) => {
      gl.useProgram(programs[name].program);
      return programs[name].uniforms;
    };
    const bind = (unit: number, fbo: FBO) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, fbo.texture);
      return unit;
    };
    const blit = (target: FBO | null) => {
      if (target) {
        gl.viewport(0, 0, target.width, target.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      } else {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    };

    /** Menyuntikkan kecepatan (dx, dy) dan tinta pada titik (x, y) dalam koordinat 0..1. */
    const splat = (x: number, y: number, dx: number, dy: number, amount: number, radius: number) => {
      const aspect = canvas.width / canvas.height;
      const r = (aspect > 1 ? radius * aspect : radius) / 100;
      let u = use("splat");
      gl.uniform1i(u.uTarget, bind(0, velocity.read));
      gl.uniform1f(u.aspectRatio, aspect);
      gl.uniform2f(u.point, x, y);
      gl.uniform3f(u.color, dx, dy, 0);
      gl.uniform1f(u.radius, r);
      blit(velocity.write);
      velocity.swap();
      u = use("splat");
      gl.uniform1i(u.uTarget, bind(0, dye.read));
      gl.uniform3f(u.color, amount, 0, 0);
      blit(dye.write);
      dye.swap();
    };

    const step = (dt: number) => {
      let u = use("curl");
      gl.uniform2f(u.texelSize, velocity.read.tx, velocity.read.ty);
      gl.uniform1i(u.uVelocity, bind(0, velocity.read));
      blit(curl);

      u = use("vorticity");
      gl.uniform2f(u.texelSize, velocity.read.tx, velocity.read.ty);
      gl.uniform1i(u.uVelocity, bind(0, velocity.read));
      gl.uniform1i(u.uCurl, bind(1, curl));
      gl.uniform1f(u.curl, CURL);
      gl.uniform1f(u.dt, dt);
      blit(velocity.write);
      velocity.swap();

      u = use("divergence");
      gl.uniform2f(u.texelSize, velocity.read.tx, velocity.read.ty);
      gl.uniform1i(u.uVelocity, bind(0, velocity.read));
      blit(divergence);

      u = use("clear");
      gl.uniform1i(u.uTexture, bind(0, pressure.read));
      gl.uniform1f(u.value, PRESSURE_DECAY);
      blit(pressure.write);
      pressure.swap();

      u = use("pressure");
      gl.uniform2f(u.texelSize, velocity.read.tx, velocity.read.ty);
      gl.uniform1i(u.uDivergence, bind(0, divergence));
      for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
        gl.uniform1i(u.uPressure, bind(1, pressure.read));
        blit(pressure.write);
        pressure.swap();
      }

      u = use("gradient");
      gl.uniform2f(u.texelSize, velocity.read.tx, velocity.read.ty);
      gl.uniform1i(u.uPressure, bind(0, pressure.read));
      gl.uniform1i(u.uVelocity, bind(1, velocity.read));
      blit(velocity.write);
      velocity.swap();

      u = use("advection");
      gl.uniform2f(u.texelSize, velocity.read.tx, velocity.read.ty);
      gl.uniform1i(u.uVelocity, bind(0, velocity.read));
      gl.uniform1i(u.uSource, bind(0, velocity.read));
      gl.uniform1f(u.dt, dt);
      gl.uniform1f(u.dissipation, VELOCITY_DISSIPATION);
      gl.uniform1f(u.maxValue, 1000);
      blit(velocity.write);
      velocity.swap();

      gl.uniform1i(u.uVelocity, bind(0, velocity.read));
      gl.uniform1i(u.uSource, bind(1, dye.read));
      gl.uniform1f(u.dissipation, DYE_DISSIPATION);
      gl.uniform1f(u.maxValue, DYE_MAX);
      blit(dye.write);
      dye.swap();
    };

    // Pointer: gerakan kursor/sentuhan mengaduk fluida.
    const pointer = { x: 0.5, y: 0.5, dx: 0, dy: 0, moved: false, seen: false };
    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const y = 1 - (e.clientY - rect.top) / rect.height;
      if (pointer.seen) {
        const aspect = rect.width / rect.height;
        pointer.dx += (x - pointer.x) * (aspect > 1 ? aspect : 1);
        pointer.dy += (y - pointer.y) * (aspect > 1 ? 1 : 1 / aspect);
        pointer.moved = true;
      }
      pointer.x = x;
      pointer.y = y;
      pointer.seen = true;
    };
    const onLeave = () => { pointer.seen = false; };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onLeave);
    window.addEventListener("resize", resizeCanvas);

    // Kondisi awal: gumpalan biru di sekitar kartu, sudah sedikit teraduk.
    const seed: Array<[number, number, number, number, number, number]> = [
      [0.57, 0.52, 150, 80, 0.85, 2.8],
      [0.42, 0.45, -130, 110, 0.6, 2.4],
      [0.63, 0.63, -90, -130, 0.45, 1.8],
      [0.35, 0.57, 120, -70, 0.3, 1.6],
    ];
    seed.forEach((s) => splat(...s));
    for (let i = 0; i < 14; i++) step(0.016);

    let raf = 0;
    let last = performance.now();
    const start = last;
    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.033);
      last = now;
      const t = (now - start) / 1000;
      resizeCanvas();

      // Dua sumber lambat menjaga fluida tetap hidup tanpa interaksi.
      const ax = 0.5 + 0.2 * Math.cos(t * 0.21);
      const ay = 0.52 + 0.15 * Math.sin(t * 0.29);
      splat(ax, ay, -Math.sin(t * 0.21) * 30, Math.cos(t * 0.29) * 30, 2.6 * dt, 1.9);
      const bx = 0.5 + 0.17 * Math.cos(t * 0.17 + 2.4);
      const by = 0.47 + 0.2 * Math.sin(t * 0.23 + 1.1);
      splat(bx, by, -Math.sin(t * 0.17 + 2.4) * 24, Math.cos(t * 0.23 + 1.1) * 24, 1.8 * dt, 1.4);

      if (pointer.moved) {
        // Tinta sebanding jarak gerak kursor, bukan per frame, agar layar tidak banjir biru.
        const travel = Math.hypot(pointer.dx, pointer.dy);
        splat(pointer.x, pointer.y, pointer.dx * POINTER_FORCE, pointer.dy * POINTER_FORCE, Math.min(travel * 3.2, 0.22), 0.9);
        pointer.dx = 0;
        pointer.dy = 0;
        pointer.moved = false;
      }

      step(dt);
      const u = use("display");
      gl.uniform2f(u.texelSize, 1 / canvas.width, 1 / canvas.height);
      gl.uniform1i(u.uTexture, bind(0, dye.read));
      blit(null);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      window.removeEventListener("resize", resizeCanvas);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <canvas ref={canvasRef} className="login-fluid" aria-hidden="true" />;
}
