import type { Page } from 'puppeteer-core';

import type { Measurements } from './types.ts';

export interface ProbeInput { animation: unknown; backgrounds: string[]; minShiftShare: number; maxLayers: number }
export interface StripRequest { frames: number[]; background: string; box?: [number, number, number, number]; tone?: 'fail' | 'plain' }

/**
 * Runs inside the page. It plays every frame, turns each into pixels, and reports numbers. It makes
 * no decisions. Everything it needs is inside this function because it is sent to the browser as text.
 */
/* eslint-disable */
function installProbe(): void {
  const RASTER = 400;
  const w = window as any;
  const linear = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) { const v = i / 255; linear[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }

  const state: any = {};
  w.__motionproof = {
    async load(animation: any) {
      w.lottie.destroy();
      const host = document.getElementById('anim')!;
      host.innerHTML = '';
      host.style.width = `${animation.w}px`; host.style.height = `${animation.h}px`;
      const anim = w.lottie.loadAnimation({ container: host, renderer: 'svg', loop: false, autoplay: false, animationData: animation });
      if (!anim.isLoaded) await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('the player never finished loading the animation')), 10_000);
        anim.addEventListener('DOMLoaded', () => { clearTimeout(timer); resolve(); });
        anim.addEventListener('data_failed', () => { clearTimeout(timer); reject(new Error('the player refused the animation')); });
      });
      const svg = host.querySelector('svg');
      if (!svg) throw new Error('the player drew nothing');
      const scale = Math.min(2, RASTER / Math.max(animation.w, animation.h));
      const W = Math.max(1, Math.round(animation.w * scale)), H = Math.max(1, Math.round(animation.h * scale));
      const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
      Object.assign(state, { anim, svg, scale, W, H, canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }), animation, last: null, drawn: 0, weight: 0 });
    },

    async image(frame: number) {
      const { anim, svg, animation } = state;
      anim.goToAndStop(frame, true);
      const clone = svg.cloneNode(true) as SVGSVGElement;
      clone.setAttribute('width', String(state.W)); clone.setAttribute('height', String(state.H));
      clone.setAttribute('viewBox', `0 0 ${animation.w} ${animation.h}`); clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const markup = new XMLSerializer().serializeToString(clone);
      if (state.last?.markup === markup) return state.last.image;
      // every decoded picture keeps a whole document alive until the browser tidies up
      state.drawn += 1; state.weight += markup.length;
      if (state.drawn >= 30 || state.weight > 3_000_000) { state.drawn = 0; state.weight = 0; await w.__motionproofTidy?.(); }
      const image = new Image(); image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
      await image.decode(); state.last = { markup, image };
      return image;
    },

    /** One frame on one background: colours, and relative luminance. */
    async pixels(frame: number, backgrounds: number[][]) {
      const { W, H, ctx } = state; const image = await this.image(frame);
      ctx.clearRect(0, 0, W, H); ctx.drawImage(image, 0, 0, W, H);
      const raw = ctx.getImageData(0, 0, W, H).data, n = W * H;
      let opaque = true; for (let p = 3; p < raw.length; p += 4) if (raw[p] < 255) { opaque = false; break; }
      // with no transparency the background makes no difference, so one answer serves them all
      return backgrounds.reduce((views: any[], bg) => {
        if (opaque && views.length) { views.push(views[0]); return views; }
        const rgb = new Uint8Array(n * 3), lum = new Float32Array(n);
        for (let i = 0, p = 0, q = 0; i < n; i += 1, p += 4, q += 3) {
          const a = raw[p + 3] / 255, b = 1 - a;
          const r = raw[p] * a + bg[0] * b, g = raw[p + 1] * a + bg[1] * b, bl = raw[p + 2] * a + bg[2] * b;
          rgb[q] = r; rgb[q + 1] = g; rgb[q + 2] = bl;
          lum[i] = 0.2126 * linear[rgb[q]] + 0.7152 * linear[rgb[q + 1]] + 0.0722 * linear[rgb[q + 2]];
        }
        views.push({ rgb, lum }); return views;
      }, []);
    },

    /** Would a person see the difference? Either the colour shifts clearly or the contrast does. */
    differ(a: any, b: any): number {
      const { rgb: A, lum: La } = a, { rgb: B, lum: Lb } = b; let count = 0;
      for (let i = 0, q = 0; i < La.length; i += 1, q += 3) if (this.seen(A[q], A[q + 1], A[q + 2], La[i], B[q], B[q + 1], B[q + 2], Lb[i])) count += 1;
      return count;
    },
    seen(r: number, g: number, b: number, l: number, r2: number, g2: number, b2: number, l2: number): boolean {
      const d = Math.max(Math.abs(r - r2), Math.abs(g - g2), Math.abs(b - b2));
      if (d >= 28) return true;
      if (d < 6) return false;
      return (Math.max(l, l2) + 0.05) / (Math.min(l, l2) + 0.05) >= 1.25;
    },

    /** Pixels that changed to a colour that was not already right next door, so a wobble does not count. */
    shifted(a: any, b: any, reach: number, enough: number): number {
      const { W, H } = state, { rgb: A, lum: La } = a, { rgb: B, lum: Lb } = b; let count = 0;
      for (let y = 0, i = 0; y < H; y += 1) for (let x = 0; x < W; x += 1, i += 1) {
        const q = i * 3; if (!this.seen(A[q], A[q + 1], A[q + 2], La[i], B[q], B[q + 1], B[q + 2], Lb[i])) continue;
        // the range of colours next door in the other frame; an edge that slid slightly stays inside it
        let r0 = 255, r1 = 0, g0 = 255, g1 = 0, b0 = 255, b1 = 0;
        for (let ny = Math.max(0, y - reach); ny <= Math.min(H - 1, y + reach); ny += 1) for (let nx = Math.max(0, x - reach); nx <= Math.min(W - 1, x + reach); nx += 1) {
          const k = (ny * W + nx) * 3, r = B[k], g = B[k + 1], bl = B[k + 2];
          if (r < r0) r0 = r; if (r > r1) r1 = r; if (g < g0) g0 = g; if (g > g1) g1 = g; if (bl < b0) b0 = bl; if (bl > b1) b1 = bl;
        }
        const near = A[q] >= r0 - 6 && A[q] <= r1 + 6 && A[q + 1] >= g0 - 6 && A[q + 1] <= g1 + 6 && A[q + 2] >= b0 - 6 && A[q + 2] <= b1 + 6;
        if (!near && (count += 1) >= enough) return count;
      }
      return count;
    },

    async measure(colors: string[], minShiftShare: number, maxLayers: number) {
      const { anim, W, H, scale, animation } = state, n = W * H, frames = Math.max(1, Math.round(anim.totalFrames)), fps = animation.fr;
      const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), bgs = colors.map(parse);
      const out = colors.map((color) => ({ color, visible: [] as number[], box: [] as any[], moving: [] as number[], contrast: 0, seam: 0, step: 0, luminance: [] as number[][], red: [] as number[][], steps: [] as number[] }));
      const gx = Math.min(48, W), gy = Math.min(36, H), grid: number[] = [];
      for (let y = 0; y < gy; y += 1) for (let x = 0; x < gx; x += 1) grid.push(Math.floor((y + 0.5) * H / gy) * W + Math.floor((x + 0.5) * W / gx));
      const quarter = Math.max(1, Math.round(fps / 4)), second = Math.min(120, Math.max(1, Math.round(fps))), reach = Math.max(1, Math.round(Math.max(W, H) * minShiftShare)), enough = Math.max(20, Math.round(n / 20)), history: any[][] = [];
      let first: any[] = [], previousMarkup = '', shared = true;
      const hist = new Uint32Array(4096);

      for (let f = 0; f < frames; f += 1) {
        const views = await this.pixels(f, bgs), same = state.last.markup === previousMarkup; previousMarkup = state.last.markup;
        if (f === 0) first = views;
        views.forEach((view: any, k: number) => {
          const o = out[k], { rgb, lum } = view;
          shared = shared && view === views[0];
          if (k > 0 && shared) { const a = out[0]; o.visible.push(a.visible[f]); o.box.push(a.box[f]); o.moving.push(a.moving[f]); o.luminance.push(a.luminance[f]); o.red.push(a.red[f]); o.seam = a.seam; o.steps = a.steps; o.contrast = a.contrast; return; }
          if (same) { o.visible.push(o.visible[f - 1]); o.box.push(o.box[f - 1]); } else {
            // the dominant colour is what the picture sits on; anything that stands out from it is content
            hist.fill(0); for (let q = 0; q < rgb.length; q += 3) hist[((rgb[q] >> 4) << 8) | ((rgb[q + 1] >> 4) << 4) | (rgb[q + 2] >> 4)] += 1;
            let top = 0; for (let i = 1; i < 4096; i += 1) if (hist[i] > hist[top]) top = i;
            let r = 0, g = 0, b = 0, c = 0;
            for (let q = 0; q < rgb.length; q += 3) if ((((rgb[q] >> 4) << 8) | ((rgb[q + 1] >> 4) << 4) | (rgb[q + 2] >> 4)) === top) { r += rgb[q]; g += rgb[q + 1]; b += rgb[q + 2]; c += 1; }
            r /= c; g /= c; b /= c; const l = 0.2126 * linear[Math.round(r)] + 0.7152 * linear[Math.round(g)] + 0.0722 * linear[Math.round(b)];
            let count = 0, x0 = W, y0 = H, x1 = -1, y1 = -1; const ratios = new Uint32Array(211); // tenths, 0 to 21
            for (let i = 0, q = 0; i < n; i += 1, q += 3) if (this.seen(rgb[q], rgb[q + 1], rgb[q + 2], lum[i], r, g, b, l)) { count += 1; ratios[Math.min(210, Math.round(((Math.max(lum[i], l) + 0.05) / (Math.min(lum[i], l) + 0.05)) * 10))] += 1; const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
            if (count > 3) { let above = 0, r = 210; for (; r > 0 && above + ratios[r] < count * 0.1; r -= 1) above += ratios[r]; o.contrast = Math.max(o.contrast, r / 10); }
            o.visible.push(count); o.box.push(count ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1].map((v) => Math.round(v / scale)) : null);
          }
          let moved = 0;
          if (f > 0) {
            const step = same ? 0 : this.differ(view, history[history.length - 1][k]); if (step) { o.steps.push(step); moved = this.shifted(view, history[history.length - 1][k], reach, enough); }
            for (const lag of [quarter, second]) if (moved < enough && f >= lag && lag > 1) moved = Math.max(moved, this.shifted(view, history[history.length - lag][k], reach, enough));
            if (moved < enough) moved = Math.max(moved, this.shifted(view, first[k], reach, enough));
            if (f === frames - 1) o.seam = this.differ(view, first[k]);
          }
          o.moving.push(moved);
          o.luminance.push(grid.map((i) => Math.round(lum[i] * 1000)));
          o.red.push(grid.map((i) => { const R = linear[rgb[i * 3]], G = linear[rgb[i * 3 + 1]], B = linear[rgb[i * 3 + 2]], s = R + G + B; return s > 0 && R / s >= 0.8 ? Math.round(Math.max(0, R - G - B) * 1000) : 0; }));
        });
        history.push(views); if (history.length > second) history.shift();
      }
      for (const o of out) { const steps = [...o.steps].sort((a, b) => a - b); o.step = steps[steps.length >> 1] ?? 0; }

      return { width: animation.w, height: animation.h, fps, firstFrame: animation.ip, frames, pixels: n, backgrounds: out.map(({ steps, ...rest }) => rest), layers: await this.layers(bgs, frames, maxLayers), layerCount: animation.layers.length };
    },

    /** Take each layer away in turn. If the picture never changes, nobody can see that layer. */
    async layers(bgs: number[][], frames: number, maxLayers: number) {
      const { anim, animation, svg, W, H } = state, elements = anim.renderer.elements ?? [], results = [];
      const unseen: any[] = [], total = animation.layers.length, inspect = Math.min(total, maxLayers);
      for (let turn = 0; turn < inspect; turn += 1) {
        const index = Math.floor((turn * total) / inspect);
        const layer = animation.layers[index], node = elements[index]?.getBaseElement?.() ?? null;
        const result: any = { index, name: layer.nm || `Layer ${index + 1}`, path: `/layers/${index}`, skip: false, contrast: bgs.map(() => 0), shown: bgs.map(() => 0), backdrop: false, outsideMin: 1, outsideMax: 0, box: null };
        if (layer.hd || layer.td || [3, 6, 13].includes(layer.ty)) { result.skip = true; result.outsideMin = 0; results.push(result); continue; }
        const from = Math.max(0, Math.floor(layer.ip - animation.ip)), to = Math.min(frames - 1, Math.ceil(layer.op - animation.ip) - 1);
        const count = Math.min(inspect > 40 ? 6 : 16, Math.max(1, to - from + 1)); let found = 0, present = 0, full = 0;
        for (let s = 0; s < count && to >= from; s += 1) {
          const f = Math.round(from + (count === 1 ? 0 : (s * (to - from)) / (count - 1)));
          anim.goToAndStop(f, true); if (!node) break;
          const c = svg.getBoundingClientRect(), r = node.getBoundingClientRect();
          if (r.width > 0 || r.height > 0) {
            const rw = Math.max(1, r.width), rh = Math.max(1, r.height), iw = Math.max(0, Math.min(r.left + rw, c.right) - Math.max(r.left, c.left)), ih = Math.max(0, Math.min(r.top + rh, c.bottom) - Math.max(r.top, c.top));
            const outside = 1 - (iw * ih) / (rw * rh); present += 1; result.outsideMin = Math.min(result.outsideMin, outside); result.outsideMax = Math.max(result.outsideMax, outside);
            if (!result.box || rw * rh > result.box[2] * result.box[3]) result.box = [r.left - c.left, r.top - c.top, rw, rh].map((v: number) => Math.round(v));
          }
          if (found >= 4 && Math.max(...result.contrast) >= 3) continue; // seen well enough; keep going only for its position
          const withIt = await this.pixels(f, bgs); node.style.visibility = 'hidden'; const without = await this.pixels(f, bgs); node.style.visibility = '';
          let any = false;
          withIt.forEach((a: any, k: number) => {
            const b = without[k];
            if (k > 0 && a === withIt[0] && b === without[0]) { result.shown[k] = Math.max(result.shown[k], result.shown[0]); result.contrast[k] = Math.max(result.contrast[k], result.contrast[0]); return; }
            const ratios: number[] = []; let shown = 0;
            for (let i = 0, q = 0; i < a.lum.length; i += 1, q += 3) if (this.seen(a.rgb[q], a.rgb[q + 1], a.rgb[q + 2], a.lum[i], b.rgb[q], b.rgb[q + 1], b.rgb[q + 2], b.lum[i])) { shown += 1; ratios.push((Math.max(a.lum[i], b.lum[i]) + 0.05) / (Math.min(a.lum[i], b.lum[i]) + 0.05)); }
            result.shown[k] = Math.max(result.shown[k], shown); if (shown) any = true;
            if (shown > 3) { ratios.sort((x, y) => x - y); result.contrast[k] = Math.max(result.contrast[k], ratios[Math.floor(ratios.length * 0.9)]); }
            if (shown > W * H * 0.8) full += 1;
          });
          if (any) found += 1;
        }
        // leave a layer nobody can see switched off, so two copies of the same thing do not hide each other
        if (!found && node) { node.style.visibility = 'hidden'; unseen.push(node); }
        result.backdrop = full > 0; if (!present) result.outsideMin = 0;
        results.push(result);
      }
      for (const node of unseen) node.style.visibility = '';
      return results;
    },

    /** Frames side by side with their numbers, and a box round the trouble. */
    async strip(frames: number[], background: string, box: number[] | null, tone: string) {
      const { W, H, scale, animation } = state, cell = Math.max(170, Math.min(260, W)), k = cell / W, h = Math.round(H * k), columns = Math.min(4, frames.length), rows = Math.ceil(frames.length / columns), gap = 8, label = 22;
      const sheet = document.createElement('canvas'); sheet.width = columns * (cell + gap) + gap; sheet.height = rows * (h + label + gap) + gap;
      const c = sheet.getContext('2d')!; c.fillStyle = '#d6dbde'; c.fillRect(0, 0, sheet.width, sheet.height); c.font = '600 13px system-ui, sans-serif'; c.textBaseline = 'middle';
      for (const [i, frame] of frames.entries()) {
        const x = gap + (i % columns) * (cell + gap), y = gap + Math.floor(i / columns) * (h + label + gap), image = await this.image(frame);
        c.fillStyle = background; c.fillRect(x, y, cell, h); c.save(); c.beginPath(); c.rect(x, y, cell, h); c.clip(); c.drawImage(image, x, y, cell, h);
        if (box) { c.strokeStyle = '#ff2b18'; c.lineWidth = 3; const s = scale * k, pad = 5; c.strokeRect(Math.max(x + 2, x + box[0] * s - pad), Math.max(y + 2, y + box[1] * s - pad), Math.min(cell - 4, box[2] * s + pad * 2), Math.min(h - 4, box[3] * s + pad * 2)); }
        c.restore(); c.fillStyle = tone === 'fail' ? '#8f1408' : '#20282d'; c.fillText(`frame ${frame + animation.ip}  ·  ${(frame / animation.fr).toFixed(2)} s`, x + 2, y + h + label / 2 + 1);
      }
      return sheet.toDataURL('image/png').split(',')[1];
    },
  };
}
/* eslint-enable */

export async function preparePage(page: Page, playerPath: string): Promise<void> {
  // bundlers wrap inner functions in a naming helper that does not exist inside the page
  await page.evaluate('globalThis.__name = (value) => value');
  await page.addScriptTag({ path: playerPath });
  const session = await page.createCDPSession();
  await page.exposeFunction('__motionproofTidy', async () => { await session.send('HeapProfiler.collectGarbage').catch(() => undefined); });
  await page.evaluate(installProbe);
}

export async function measure(page: Page, input: ProbeInput): Promise<Measurements> {
  return await page.evaluate(async (animation, backgrounds, minShiftShare, maxLayers) => {
    const probe = (window as any).__motionproof; // eslint-disable-line
    await probe.load(animation);
    return await probe.measure(backgrounds, minShiftShare, maxLayers);
  }, input.animation as never, input.backgrounds, input.minShiftShare, input.maxLayers) as Measurements;
}

export async function drawStrip(page: Page, request: StripRequest): Promise<string> {
  return await page.evaluate(async (frames, background, box, tone) => (window as any).__motionproof.strip(frames, background, box, tone), // eslint-disable-line
    request.frames, request.background, request.box ?? null, request.tone ?? 'plain') as string;
}
