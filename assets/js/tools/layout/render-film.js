/**
 * PV Layout 3D: from light to the screen. The scene is drawn into pictures that hold real light
 * (more than white), and developed at the end like a film: bloom, curve, vignette. A moving view
 * is one antialiased picture; a still one is the mean of many, each lit a little differently.
 */
import { BRIGHT_SHADERS, COPY_SHADERS, DEVELOP_SHADERS } from './shader-sky.js?v=__BUILD__';

const BLOOM_PART = 4;       // the bloom is found at a quarter of the size

/** Null when this graphics card cannot draw into such pictures. */
export function filmOf(gl, build) {
  if (!gl.getExtension('EXT_color_buffer_float')) return null;
  const copy = build(COPY_SHADERS), bright = build(BRIGHT_SHADERS), develop = build(DEVELOP_SHADERS);
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
  let moving = null, still = null, glow = null, size = [0, 0], still_ = [0, 0], count = 0;

  function texture(format, w, h, levels = 1) {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texStorage2D(gl.TEXTURE_2D, levels, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return made;
  }
  function target(picture, depth) {
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    if (picture) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
    const buffers = [];
    const attach = (format, point, multi) => {
      const buffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, multi, format, ...depth);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, buffer);
      buffers.push(buffer);
    };
    if (depth) {
      if (!picture) attach(gl.R11F_G11F_B10F, gl.COLOR_ATTACHMENT0, samples);
      attach(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT, picture ? 0 : samples);
    }
    const whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { frame, picture, buffers, whole };
  }
  function drop(...targets) {
    for (const one of targets) if (one) {
      gl.deleteFramebuffer(one.frame);
      if (one.picture) gl.deleteTexture(one.picture);
      for (const buffer of one.buffers) gl.deleteRenderbuffer(buffer);
    }
  }
  const whole = (parts) => Object.values(parts).every((part) => part.whole);

  /** Where a moving view is drawn; false when the memory for it is missing. */
  function openMoving(w, h) {
    if (!moving || size[0] !== w || size[1] !== h) {
      if (moving) drop(...Object.values(moving));
      size = [w, h];
      moving = { scene: target(null, [w, h]), flat: target(texture(gl.R11F_G11F_B10F, w, h)) };
      if (!whole(moving)) return false;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, moving.scene.frame);
    gl.viewport(0, 0, w, h);
    count = 0;
    return true;
  }
  function closeMoving() {
    const [w, h] = size;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, moving.scene.frame);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, moving.flat.frame);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  /** Where the next pass of a still view is drawn. */
  function openStill(w, h) {
    if (!still || still_[0] !== w || still_[1] !== h) {
      if (still) drop(...Object.values(still));
      still_ = [w, h];
      still = { pass: target(texture(gl.R11F_G11F_B10F, w, h), [w, h]), mean: target(texture(gl.RGBA16F, w, h)) };
      if (!whole(still)) return false;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, still.pass.frame);
    gl.viewport(0, 0, w, h);
    return true;
  }
  function closeStill() {
    count += 1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, still.mean.frame);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(copy.program);
    use(copy, 'picture', 0, still.pass.picture);
    gl.uniform1f(copy.at('share'), 1 / count);
    cover();
    gl.enable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  const cover = () => gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, 1);
  function use(pass, name, unit, picture) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.uniform1i(pass.at(name), unit);
  }
  /** Puts the picture on the canvas; `share` (0..1) is how much of the still one already shows. */
  function show(w, h, exposure, share) {
    const bw = Math.max(1, Math.round(w / BLOOM_PART)), bh = Math.max(1, Math.round(h / BLOOM_PART));
    if (!glow || glow.w !== bw || glow.h !== bh) {
      drop(glow);
      glow = { ...target(texture(gl.R11F_G11F_B10F, bw, bh, Math.min(6, Math.floor(Math.log2(Math.max(bw, bh))) + 1))), w: bw, h: bh };
    }
    const second = share > 0 ? still.mean.picture : moving.flat.picture;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, glow.frame);
    gl.viewport(0, 0, bw, bh);
    for (const pass of [bright, develop]) {
      gl.useProgram(pass.program);
      use(pass, 'moving', 0, moving.flat.picture);
      use(pass, 'still', 1, second);
      gl.uniform1f(pass.at('share'), share);
      gl.uniform1f(pass.at('exposure'), exposure);
      if (pass === develop) use(pass, 'bright', 2, glow.picture);
      cover();
      if (pass === bright) {
        gl.bindTexture(gl.TEXTURE_2D, glow.picture);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      }
    }
    gl.enable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
  }
  function destroy() {
    for (const parts of [moving, still]) if (parts) drop(...Object.values(parts));
    drop(glow);
    for (const pass of [copy, bright, develop]) gl.deleteProgram(pass.program);
  }
  return { openMoving, closeMoving, openStill, closeStill, show, destroy, get count() { return count; } };
}
