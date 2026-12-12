/* Thin WebGL2 layer: programs with reflected uniforms, render targets,
 * fullscreen passes and GPU-baked 3D textures. */
'use strict';

(function (ATC) {
  const FULLSCREEN_VS = `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  class GLContext {
    /** @param {HTMLCanvasElement} canvas */
    constructor(canvas) {
      const gl = canvas.getContext('webgl2', {
        antialias: false, alpha: false, depth: false, stencil: false,
        premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance',
      });
      if (!gl) throw new Error('WebGL2 is not available in this browser.');
      this.gl = gl;
      this.canvas = canvas;
      this.floatRT = !!gl.getExtension('EXT_color_buffer_float');
      gl.getExtension('EXT_color_buffer_half_float');
      this.emptyVAO = gl.createVertexArray();
      this.FULLSCREEN_VS = FULLSCREEN_VS;
      this.programs = [];
    }

    _compile(type, src, name) {
      const gl = this.gl;
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        const lines = src.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n');
        console.error('[' + name + '] shader error\n' + log + '\n' + lines);
        throw new Error('Shader compile failed: ' + name + '\n' + log);
      }
      return s;
    }

    /** Creates a program and reflects its uniforms. */
    program(vs, fs, name = 'program') {
      const gl = this.gl;
      const p = gl.createProgram();
      gl.attachShader(p, this._compile(gl.VERTEX_SHADER, vs, name + '.vs'));
      gl.attachShader(p, this._compile(gl.FRAGMENT_SHADER, fs, name + '.fs'));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        throw new Error('Program link failed: ' + name + '\n' + gl.getProgramInfoLog(p));
      }
      const uniforms = [];
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(p, i);
        const base = info.name.replace(/\[0\]$/, '');
        uniforms.push({ base, loc: gl.getUniformLocation(p, info.name), type: info.type, size: info.size });
      }
      const prog = { p, uniforms, name };
      this.programs.push(prog);
      return prog;
    }

    /** Binds a program and uploads every uniform present in `values`. */
    use(prog, values) {
      const gl = this.gl;
      gl.useProgram(prog.p);
      let unit = 0;
      for (const u of prog.uniforms) {
        const v = values[u.base];
        if (v === undefined || v === null) continue;
        switch (u.type) {
          case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
          case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
          case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
          case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
          case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, v); break;
          case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
          case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
          case gl.SAMPLER_2D:
            gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(u.loc, unit++); break;
          case gl.SAMPLER_3D:
            gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_3D, v); gl.uniform1i(u.loc, unit++); break;
          default: break;
        }
      }
    }

    /** RGBA render target. kind: 'hdr' (half float when possible) or 'ldr'. */
    target(w, h, kind = 'hdr') {
      const gl = this.gl;
      const t = { tex: gl.createTexture(), fb: gl.createFramebuffer(), w: 0, h: 0, kind };
      this.resizeTarget(t, w, h);
      return t;
    }

    resizeTarget(t, w, h) {
      const gl = this.gl;
      w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
      if (t.w === w && t.h === h) return;
      t.w = w; t.h = h;
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      if (t.kind === 'hdr' && this.floatRT) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    bindTarget(t) {
      const gl = this.gl;
      if (t) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, t.w, t.h); }
      else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height); }
    }

    /** Draws a fullscreen triangle with `prog` into `target` (null = screen). */
    pass(prog, values, target) {
      const gl = this.gl;
      this.bindTarget(target);
      this.use(prog, values);
      gl.bindVertexArray(this.emptyVAO);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    /** Bakes a tileable 3D texture by rendering each slice with a generator shader. */
    bake3D(size, fs, values) {
      const gl = this.gl;
      const prog = this.program(FULLSCREEN_VS, fs, 'noise-bake');
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_3D, tex);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, size, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.viewport(0, 0, size, size);
      gl.useProgram(prog.p);
      gl.bindVertexArray(this.emptyVAO);
      for (let z = 0; z < size; z++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
        this.use(prog, Object.assign({}, values, { uZ: (z + 0.5) / size }));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb);
      gl.bindTexture(gl.TEXTURE_3D, tex);
      gl.generateMipmap(gl.TEXTURE_3D);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
      gl.deleteProgram(prog.p);
      return tex;
    }

    /** Bakes a tileable 2D texture (repeat wrap, mipmapped). */
    bake2D(size, fs, values) {
      const gl = this.gl;
      const prog = this.program(FULLSCREEN_VS, fs, 'weather-bake');
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.viewport(0, 0, size, size);
      this.use(prog, Object.assign({}, values, { uZ: 0.37 }));
      gl.bindVertexArray(this.emptyVAO);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.deleteProgram(prog.p);
      return tex;
    }
  }

  ATC.GLContext = GLContext;
})(window.ATC);
