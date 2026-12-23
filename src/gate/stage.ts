import type { Browser, BrowserContext, CDPSession, HTTPRequest, Page } from 'puppeteer-core';

import { CannotCheckError } from './shared.ts';
import { toDocument, type WebSource } from './source.ts';
import type { Clip } from './timeline.ts';

export interface FoundClip extends Clip { selector: string; inline: boolean; smil: boolean }
export interface Fault {
  kind: 'missing-keyframes' | 'no-duration' | 'bad-target' | 'waits' | 'unused';
  name: string; path: string; selector: string; inline: boolean;
  /** For a misspelled name: the full list to use instead. */
  instead?: string;
}
export interface Pivot { name: string; path: string; selector: string; inline: boolean; turn: number; grows: number }
export interface Inventory {
  error?: string;
  width: number; height: number;
  clips: FoundClip[]; faults: Fault[];
  unsafe: string[]; unsupported: string[];
}
export interface Part { name: string; path: string; skip: boolean }

type Box = [number, number, number, number];
const HOME = 'https://motionproof.invalid/';
const DEFAULT_SIZE = { width: 400, height: 300 };
const MAX_SIDE = 8_000;
/** Longest side of the pictures that are measured, in pixels. */
export const RASTER = 320;
// nothing may run or load; images and fonts may only come from inside the file
const POLICY = "default-src 'none'; style-src 'unsafe-inline' https:; img-src data: https:; font-src data: https:; media-src https:; form-action 'none'; base-uri 'none'";

/**
 * Runs inside the page that holds the file being checked. It never decides anything. Scripts in that
 * page are blocked, and everything it returns is treated as untrusted text.
 */
/* eslint-disable */
function installStage(): void {
  const w = window as any, SVG = 'http://www.w3.org/2000/svg';
  // asked for by hand, because an element called name="getAnimations" would otherwise answer instead of the browser
  const own = (name: string): any => { let proto: any = Document.prototype; while (proto && !Object.getOwnPropertyDescriptor(proto, name)) proto = Object.getPrototypeOf(proto); const found = Object.getOwnPropertyDescriptor(proto, name)!; return found.get ? found.get.call(document) : found.value.bind(document); };
  const root = own('documentElement') as any, doc = { querySelector: own('querySelector') as Document['querySelector'], querySelectorAll: own('querySelectorAll') as Document['querySelectorAll'], getAnimations: own('getAnimations') as Document['getAnimations'], contentType: own('contentType') as string, body: own('body') as HTMLElement, styleSheets: own('styleSheets') as StyleSheetList, fonts: own('fonts') as FontFaceSet };
  // a transition would delay the changes made while looking
  const calm = new CSSStyleSheet(); calm.replaceSync('*, *::before, *::after { transition: none !important }');
  Object.getOwnPropertyDescriptor(Document.prototype, 'adoptedStyleSheets')!.set!.call(document, [calm]);
  const short = (text: string, most = 40) => text.replace(/[^\w-]+/g, '').slice(0, most);
  const nameOf = (el: Element) => { const tag = short(el.localName, 20), id = short(el.id ?? ''), first = short(String(el.getAttribute('class') ?? '').trim().split(/\s+/)[0] ?? ''); return id ? `${tag}#${id}` : first ? `${tag}.${first}` : tag; };
  const pathOf = (el: Element): string => {
    if (/^[A-Za-z][\w-]{0,60}$/.test(el.id ?? '') && doc.querySelectorAll(`#${el.id}`).length === 1) return `#${el.id}`;
    const parent = el.parentElement; const tag = short(el.localName, 30);
    if (!parent) return tag;
    const same = [...parent.children].filter((other) => other.localName === el.localName);
    const step = same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(el) + 1})` : tag;
    return parent === doc.body ? `body > ${step}` : `${pathOf(parent)} > ${step}`;
  };
  const outer = () => [...doc.querySelectorAll('svg')].filter((el) => !(el as any).ownerSVGElement) as any[];
  const seeThrough = (color: string) => color === 'transparent' || /^rgba\([^)]*,\s*0\)$/.test(color) || /\/\s*0(?:\.0+)?\s*\)$/.test(color);

  function rules(): { rule: CSSStyleRule; selector: string }[] {
    const out: { rule: CSSStyleRule; selector: string }[] = [];
    const walk = (list: any, parent: string) => { for (const rule of list) { if (rule.type === 7 || rule.type === 3) continue; const selector = rule.selectorText ? (parent ? rule.selectorText.replace(/&/g, `:is(${parent})`) : rule.selectorText) : parent; if (rule.selectorText) out.push({ rule, selector }); if (rule.cssRules) walk(rule.cssRules, selector); } };
    for (const sheet of doc.styleSheets) walk(sheet.cssRules, ''); return out;
  }
  function keyframeNames(): string[] {
    const names: string[] = [];
    const walk = (list: any) => { for (const rule of list) { if (rule.type === 7) names.push(rule.name); else if (rule.cssRules) walk(rule.cssRules); } };
    for (const sheet of doc.styleSheets) walk(sheet.cssRules); return names;
  }
  /** The selector the author wrote for this animation, or the element's own path. */
  function selectorOf(el: Element, pseudo: string, name: string, all: ReturnType<typeof rules>): { selector: string; inline: boolean } {
    if (!pseudo && (el as HTMLElement).style?.animationName) return { selector: pathOf(el), inline: true };
    let best = '';
    for (const { rule, selector } of all) {
      if (!rule.style.animationName?.includes(name) && !rule.style.getPropertyValue('animation').includes(name)) continue;
      for (const one of selector.split(/,(?![^(]*\))/)) {
        const bare = one.trim(), match = /^(.*?)(::?(?:before|after))?$/.exec(bare)!;
        if ((match[2] ? match[2].replace(/^:?:/, '::') : '') !== pseudo) continue;
        try { if (el.matches(match[1] || '*')) best = bare; } catch { /* a selector this browser cannot test */ }
      }
    }
    return { selector: best || `${pathOf(el)}${pseudo}`, inline: false };
  }
  const near = (a: string, b: string) => { // letters to change, or swap with a neighbour, to get from one word to the other
    const [p, q] = [a.toLowerCase(), b.toLowerCase()], rows = [Array.from({ length: q.length + 1 }, (_, i) => i)];
    for (let i = 1; i <= p.length; i += 1) { rows[i] = [i]; for (let j = 1; j <= q.length; j += 1) {
      rows[i][j] = Math.min(rows[i][j - 1] + 1, rows[i - 1][j] + 1, rows[i - 1][j - 1] + (p[i - 1] === q[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && p[i - 1] === q[j - 2] && p[i - 2] === q[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    } }
    return rows[p.length][q.length];
  };

  const FADES = new Set(['opacity', 'color', 'fill', 'stroke', 'backgroundColor', 'borderColor', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'outlineColor', 'boxShadow', 'textShadow', 'filter', 'visibility', 'fillOpacity', 'strokeOpacity', 'fill-opacity', 'stroke-opacity', 'stop-color', 'stopColor', 'stop-opacity', 'stopOpacity', 'content', 'offset', 'computedOffset', 'easing', 'composite']);
  let driven: { animation: any; duration: number }[] = [], known = new Set<any>(), smil = false, parts: Element[] = [], origin = { x: 0, y: 0 };
  const seek = (ms: number) => {
    for (const { animation } of driven) animation.currentTime = ms;
    if (smil) for (const svg of outer()) { if (svg.getCurrentTime() * 1000 > ms) svg.setCurrentTime(0); svg.setCurrentTime(ms / 1000); }
  };

  w.__stage = {
    async inventory() {
      const out: any = { width: innerWidth, height: innerHeight, clips: [], faults: [], unsafe: [], unsupported: [] };
      const failure = doc.querySelector('parsererror');
      if (failure && (failure.namespaceURI !== root.namespaceURI || doc.contentType.includes('svg'))) {
        const detail = /error on line (\d+)[^:]*: ([^\n]*?)\s*(?:Below is a rendering|\n|$)/i.exec(failure.textContent ?? '');
        out.error = detail ? `line ${detail[1]}: ${detail[2].slice(0, 120)}` : 'the file is not well-formed XML'; return out;
      }
      if (doc.contentType.includes('svg') && (root.localName !== 'svg' || root.namespaceURI !== SVG)) { out.error = root.localName === 'svg' ? 'the root element has no xmlns="http://www.w3.org/2000/svg", so browsers draw nothing' : 'the root element is not <svg>'; return out; }
      const all = [...doc.querySelectorAll('*')];
      if (all.some((el) => el.shadowRoot)) { out.unsupported.push('a shadow root'); return out; }
      if (all.length > 5000) { out.unsupported.push(`${all.length} elements; the most it can check is 5,000`); return out; }

      // ---- things that run code or come from somewhere else
      const outside = (url: string | null) => Boolean(url) && !/^\s*(?:#|data:|$)/i.test(url!);
      const flag = (what: string) => { if (!out.unsafe.includes(what)) out.unsafe.push(what); };
      const urls = (css: string, where: string) => {
        for (const match of css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
          const url = match[2].replace(/\\(.)/g, '$1');
          if (outside(url)) flag(`${where} (loads a file from outside)`);
          embedded(url);
        }
      };
      // a moving picture inside the file keeps its own clock, so it cannot be stepped through
      const embedded = (url: string | null) => {
        if (!url || !/^\s*data:/i.test(url)) return;
        let text = url; try { text = /;base64,/i.test(url) ? atob(url.split(',')[1].replace(/%3d/gi, '=')) : decodeURIComponent(url); } catch { /* judged as it is written */ }
        if (/^\s*data:image\/(?:gif|apng)/i.test(url) || /acTL|ANIM|NETSCAPE2\.0/.test(text) || (/^\s*data:image\/svg/i.test(url) && /<animate|<set\b|@(?:-webkit-)?keyframes/i.test(text))) out.unsupported.push('an embedded picture that moves by itself');
      };
      for (const el of all) {
        const at = nameOf(el), tag = el.localName;
        if (tag === 'script') flag('<script> (runs code)');
        if (['iframe', 'object', 'embed', 'video', 'audio', 'frame', 'portal'].includes(tag)) flag(`<${tag}> (holds something MotionProof cannot see into)`);
        if (tag === 'canvas') flag('<canvas> (needs a script to draw)');
        if (tag === 'link' && /stylesheet/i.test(el.getAttribute('rel') ?? '')) flag('<link> (loads styles from outside)');
        if (tag === 'meta' && /refresh/i.test(el.getAttribute('http-equiv') ?? '')) flag('<meta http-equiv="refresh"> (leaves the page)');
        for (const { name, value } of el.attributes) {
          if (/^on/i.test(name)) flag(`${short(name)} on ${at} (runs code)`);
          if (/^\s*javascript:/i.test(value.replace(/[\u0000-\u0020]+/g, ''))) flag(`${at} (runs code)`);
          const local = name.replace(/^.*:/, '');
          if (((local === 'href' && tag !== 'a') || local === 'src' || local === 'srcset' || local === 'poster' || local === 'data') && el.namespaceURI !== null) { if (outside(value)) flag(`${short(local)} on ${at} (loads a file from outside)`); embedded(value); }
          if (/url\(/i.test(value)) urls(value, at);
        }
      }
      for (const sheet of doc.styleSheets) for (const rule of sheet.cssRules) { if (rule.type === 3) flag('@import (loads styles from outside)'); else urls(rule.cssText, rule.type === 5 ? '@font-face' : 'a style rule'); }

      // ---- start every CSS animation again and stop the clock before anything can finish
      root.style.setProperty('display', 'none', 'important'); void getComputedStyle(root).display;
      root.style.removeProperty('display'); if (!root.getAttribute('style')) root.removeAttribute('style');
      const running = doc.getAnimations() as any[];
      const css = rules();
      for (const animation of running) {
        if (!(animation instanceof CSSAnimation)) continue;
        known.add(animation);
        if (!(animation.timeline instanceof DocumentTimeline)) { out.unsupported.push('an animation driven by scrolling'); continue; }
        if (animation.playState === 'paused') continue; // the author paused it, so it stays paused
        animation.pause();
        const effect = animation.effect as KeyframeEffect, el = effect.target!, pseudo = effect.pseudoElement ?? '', name = animation.animationName, timing = effect.getComputedTiming() as any;
        const where = { name, path: `${pathOf(el)}${pseudo}`, ...selectorOf(el, pseudo, name, css) };
        if (!(timing.duration > 0)) continue; // reported below, with the ones the browser does not list at all
        driven.push({ animation, duration: timing.duration });
        out.clips.push({ ...where, smil: false, delay: timing.delay, duration: timing.duration, iterations: timing.iterations === Infinity ? null : timing.iterations, alternate: /alternate/.test(timing.direction), holdsStart: /backwards|both/.test(timing.fill), holdsEnd: /forwards|both/.test(timing.fill), moves: effect.getKeyframes().some((frame) => Object.keys(frame).some((key) => !FADES.has(key))) });
      }

      // ---- names that lead nowhere
      const names = keyframeNames(), used = new Set<string>();
      for (const el of all) for (const pseudo of ['', '::before', '::after']) {
        const style = getComputedStyle(el, pseudo || undefined); if (pseudo && (style.content === 'none' || style.content === 'normal')) continue;
        if (style.animationName === 'none') continue;
        const wanted = style.animationName.split(',').map((name) => name.trim().replace(/^"|"$/g, ''));
        wanted.forEach((name) => used.add(name));
        const lasts = style.animationDuration.split(',').map((time) => parseFloat(time));
        wanted.forEach((name, i) => { if (names.includes(name) && !(lasts[i % lasts.length] > 0) && !(style.animationDuration === 'auto')) out.faults.push({ kind: 'no-duration', name, path: `${pathOf(el)}${pseudo}`, ...selectorOf(el, pseudo, name, css) }); });
        for (const name of wanted) if (name !== 'none' && !names.includes(name)) {
          const close = names.map((other) => [near(name, other), other] as [number, string]).sort((a, b) => a[0] - b[0])[0];
          const fits = close && close[0] <= Math.max(1, Math.floor(Math.min(name.length, close[1].length) / 3));
          const instead = fits ? wanted.map((other) => (other === name ? close[1] : other)).join(', ') : undefined;
          if (instead && fits) used.add(close[1]);
          out.faults.push({ kind: 'missing-keyframes', name, path: `${pathOf(el)}${pseudo}`, ...selectorOf(el, pseudo, name, css), instead });
        }
      }
      for (const name of new Set(names)) if (!used.has(name)) out.faults.push({ kind: 'unused', name, path: '', selector: '', inline: false });

      // ---- SMIL
      const smils = [...doc.querySelectorAll('animate,animateTransform,animateMotion,set')] as any[];
      for (const svg of outer()) svg.pauseAnimations();
      smil = smils.length > 0;
      for (const el of smils) {
        const target = el.targetElement as Element | null, what = el.getAttribute('attributeName') ?? '', name = `${short(el.localName)} ${short(what)}`.trim(), path = pathOf(el);
        const fault = (kind: string) => out.faults.push({ kind, name, path, selector: path, inline: false });
        if (!target || (el.localName !== 'animateMotion' && !what)) { fault('bad-target'); continue; }
        const begins = (el.getAttribute('begin') ?? '0s').split(';').map((part: string) => part.trim()).filter(Boolean);
        const clock = (text: string): number | null => { const m = /^([+-]?)\s*(?:(?:(\d+):)?(\d+):)?(\d*\.?\d+)\s*(h|min|s|ms)?$/.exec(text); if (!m) return null; const unit = { h: 3_600_000, min: 60_000, s: 1_000, ms: 1 }[m[5] ?? 's']!; return (m[1] === '-' ? -1 : 1) * ((Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) * 60_000 + Number(m[4]) * unit); };
        const times = begins.map(clock).filter((time: number | null) => time !== null) as number[];
        const chained = begins.some((part: string) => /\.(?:begin|end)\b/.test(part));
        if (!times.length && !chained) { fault('waits'); continue; }
        let duration = 0; try { duration = el.getSimpleDuration() * 1000; } catch { duration = 0; }
        const isSet = el.localName === 'set';
        if (!isSet && !(duration > 0)) { fault('no-duration'); continue; }
        const count = el.getAttribute('repeatCount'), span = clock(el.getAttribute('repeatDur') ?? '');
        const iterations = count === 'indefinite' || el.getAttribute('repeatDur') === 'indefinite' ? null : span && duration ? span / duration : Number(count) > 0 ? Number(count) : 1;
        out.clips.push({ name, path, selector: path, inline: false, smil: true, delay: times.length ? Math.min(...times) : 0, duration, iterations: isSet && !duration ? 1 : iterations, alternate: false, holdsStart: false, holdsEnd: el.getAttribute('fill') === 'freeze' || (isSet && !duration), chained: chained || times.length > 1 || undefined, moves: el.localName === 'animateMotion' || el.localName === 'animateTransform' || !FADES.has(what) });
      }

      if (doc.contentType.includes('svg')) {
        const view = root.viewBox?.baseVal, number = (name: string) => { const m = /^\s*(\d*\.?\d+)(?:px)?\s*$/.exec(root.getAttribute(name) ?? ''); return m ? Number(m[1]) : 0; };
        const wide = number('width'), high = number('height'), box = view && view.width > 0 && view.height > 0;
        out.width = wide && high ? wide : box ? view.width : wide || 300; out.height = wide && high ? high : box ? view.height : high || 150;
      } else { out.width = Math.max(root.scrollWidth, innerWidth); out.height = Math.max(root.scrollHeight, innerHeight); }
      await doc.fonts.ready;
      return out;
    },

    /** SVG shapes that turn or grow round the corner of the picture. */
    pivots() {
      const css = rules(), out: any[] = [];
      for (const { animation, duration } of driven) {
        const effect = animation.effect as KeyframeEffect, el = effect.target as any;
        if (effect.pseudoElement || el.namespaceURI !== SVG || !el.ownerSVGElement || !effect.getKeyframes().some((frame) => 'transform' in frame || 'rotate' in frame || 'scale' in frame)) continue;
        const style = getComputedStyle(el); if ((style as any).transformBox !== 'view-box' || !/^0px 0px/.test(style.transformOrigin)) continue;
        const matrix = el.parentNode.getScreenCTM?.(); if (!matrix) continue;
        const svg = el.ownerSVGElement.getBoundingClientRect(), dx = Math.abs(matrix.e - svg.left) / svg.width, dy = Math.abs(matrix.f - svg.top) / svg.height;
        if (dx > 0.02 || dy > 0.02) continue; // the corner is somewhere else, so this was set up on purpose
        const angles: number[] = [], sizes: number[] = [], centres: [number, number][] = []; let reach = 0;
        const delay = effect.getComputedTiming().delay as number;
        for (let i = 0; i <= 8; i += 1) {
          animation.currentTime = delay + Math.min(duration * (i / 8), duration - 0.01);
          const now = getComputedStyle(el), m = new DOMMatrix(now.transform === 'none' ? undefined : now.transform), box = el.getBoundingClientRect();
          angles.push(Math.atan2(m.b, m.a) * 180 / Math.PI + (parseFloat(now.rotate) || 0)); sizes.push(Math.hypot(m.a, m.b) * (now.scale === 'none' ? 1 : parseFloat(now.scale)));
          centres.push([box.left + box.width / 2, box.top + box.height / 2]); reach = Math.max(reach, Math.hypot(box.width, box.height));
        }
        animation.currentTime = 0;
        const travel = Math.max(...centres.map((a) => Math.max(...centres.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])))));
        if (travel < reach * 0.5) continue; // it ends up in its own middle anyway
        const turn = Math.max(...angles.map((angle) => Math.abs(((angle - angles[0]) % 360 + 540) % 360 - 180))), grows = Math.max(...sizes) / Math.max(0.001, Math.min(...sizes));
        out.push({ name: animation.animationName, path: pathOf(el), ...selectorOf(el, '', animation.animationName, css), turn, grows });
      }
      return out;
    },

    /** Gives an SVG file the whole window. Gives a snippet its usual box in the middle of a bigger one, so nothing it draws outside itself is lost. */
    settle(box: { width: number; height: number } | null) {
      const set = (name: string, value: string) => root.style.setProperty(name, value, 'important');
      if (doc.contentType.includes('svg')) { set('width', `${innerWidth}px`); set('height', `${innerHeight}px`); return; }
      if (!box) return;
      set('width', `${box.width}px`); set('min-height', `${box.height}px`); set('box-sizing', 'border-box');
      set('translate', `${Math.round((innerWidth - box.width) / 2)}px ${Math.round((innerHeight - box.height) / 2)}px`);
    },

    /** Every element that draws something of its own at any of these times, in the order they are written. */
    survey(times: number[]) {
      const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'use', 'image']);
      const paints = (style: CSSStyleDeclaration): boolean => {
        if (style.backgroundImage !== 'none' || !seeThrough(style.backgroundColor) || style.boxShadow !== 'none') return true;
        return ['Top', 'Right', 'Bottom', 'Left'].some((side) => { const s = style as any; return parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none' && !seeThrough(s[`border${side}Color`]); });
      };
      const words = (text: string, style: CSSStyleDeclaration) => Boolean(text.trim()) && parseFloat(style.fontSize) > 0 && !seeThrough(style.color) && Math.abs(parseFloat(style.textIndent) || 0) < 500;
      const found = new Map<Element, { drawn: boolean; allowed: boolean }>();
      for (const ms of times) {
        seek(ms);
        for (const el of doc.querySelectorAll('*')) {
          if (el === root || el === doc.body || el.closest('head,defs,clipPath,mask,symbol,marker,pattern,linearGradient,radialGradient,filter,style,script,template,title,desc,metadata')) continue;
          const style = getComputedStyle(el); let own = false;
          if (el.namespaceURI === SVG) {
            if (!SHAPES.has(el.localName)) continue;
            own = ['use', 'image'].includes(el.localName) || (style.fill !== 'none' && !seeThrough(style.fill)) || (style.stroke !== 'none' && !seeThrough(style.stroke) && parseFloat(style.strokeWidth) > 0);
          } else {
            own = paints(style) || ['img', 'input', 'progress', 'meter', 'hr'].includes(el.localName) || [...el.childNodes].some((node) => node.nodeType === 3 && words(node.textContent ?? '', style));
            for (const pseudo of ['::before', '::after']) { if (own) break; const p = getComputedStyle(el, pseudo); if (p.content === 'none' || p.content === 'normal') continue; own = paints(p) || words(p.content.replace(/^"|"$/g, ''), p); }
          }
          if (!own && !found.has(el)) continue;
          const r = el.getBoundingClientRect(), hiddenText = el.namespaceURI !== SVG && ((r.width <= 1.5 && r.height <= 1.5 && (r.width > 0 || r.height > 0)) || /^rect\(0px,? 0px,? 0px,? 0px\)$|^rect\(1px/.test(style.clip) || style.clipPath === 'inset(50%)');
          const allowed = !hiddenText && (el as any).checkVisibility({ visibilityProperty: true });
          const entry = found.get(el) ?? { drawn: false, allowed: false }; entry.drawn ||= own; entry.allowed ||= allowed; found.set(el, entry);
        }
      }
      const order = new Map([...doc.querySelectorAll('*')].map((el, i) => [el, i]));
      parts = [...found.keys()].filter((el) => found.get(el)!.drawn).sort((a, b) => order.get(a)! - order.get(b)!);
      return { parts: parts.map((el) => ({ name: nameOf(el), path: pathOf(el), skip: !found.get(el)!.allowed })) };
    },
    crop(x: number, y: number) { origin = { x, y }; },
    seek,
    place(index: number) { const r = parts[index].getBoundingClientRect(); return [r.left - origin.x, r.top - origin.y, r.width, r.height]; },
    /** Hides what the element draws itself. Its children are pinned to how they look now, because they are looked at separately. */
    hide(index: number, hidden: boolean) {
      const el = parts[index] as any, held = (el.__held ??= []);
      el.style.setProperty('transition', 'none', 'important');
      if (hidden) {
        for (const child of el.children) { const style = (child as any).style; if (!style) continue; held.push([child, style.getPropertyValue('visibility'), style.getPropertyPriority('visibility')]); const now = getComputedStyle(child).visibility; style.setProperty('visibility', now, 'important'); }
        held.push([el, el.style.getPropertyValue('visibility'), el.style.getPropertyPriority('visibility')]); el.style.setProperty('visibility', 'hidden', 'important');
      } else for (const [node, value, priority] of held.splice(0)) { if (value) node.style.setProperty('visibility', value, priority); else node.style.removeProperty('visibility'); }
    },
    /** Animations that only began part-way through run on the real clock, so nothing measured can be trusted. */
    strays: () => (doc.getAnimations() as any[]).filter((animation) => animation instanceof CSSAnimation && !known.has(animation)).length,
  };
}
/* eslint-enable */

/** A page of its own for one file. It holds the clock and takes the pictures. */
export class Stage {
  readonly context: BrowserContext; readonly page: Page; readonly session: CDPSession;
  readonly requested = new Set<string>();
  inventory!: Inventory;
  width = 0; height = 0;
  clip = { x: 0, y: 0, width: 0, height: 0 };
  parts: Part[] = [];
  pivots: Pivot[] = [];
  private frameMs = 1_000 / 60;
  private hidden = new Set<number>();
  private pictures = new Map<string, string>();

  private constructor(context: BrowserContext, page: Page, session: CDPSession) { this.context = context; this.page = page; this.session = session; }

  static async open(browser: Browser, source: WebSource, options: { size?: { width: number; height: number }; reduced?: boolean; centre: boolean }): Promise<Stage> {
    const context = await browser.createBrowserContext({ proxyServer: 'http://127.0.0.1:9' }); // a closed door: nothing gets out, not even a lookup
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(60_000);
      page.on('dialog', (dialog) => { void dialog.dismiss().catch(() => undefined); });
      const stage = new Stage(context, page, await page.createCDPSession());
      const document = toDocument(source);
      let served = false;
      await page.setRequestInterception(true);
      page.on('request', (request: HTTPRequest) => {
        if (request.url() === HOME && !served) { served = true; void request.respond({ status: 200, headers: { 'content-type': document.type, 'content-security-policy': POLICY }, body: document.body }); return; }
        if (/^data:/i.test(request.url())) { void request.continue(); return; }
        // the browser asks for a page icon by itself
        if (request.url() !== `${HOME}favicon.ico`) stage.requested.add(request.url());
        void request.abort('blockedbyclient');
      });
      if (options.reduced) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      const size = options.size ?? DEFAULT_SIZE;
      Object.assign(stage, size);
      await stage.resize(1);
      await stage.session.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
      await page.goto(HOME, { waitUntil: 'load' });
      await page.evaluate('globalThis.__name = (value) => value');
      await page.evaluate(installStage);
      stage.inventory = await stage.ask('inventory') as Inventory;
      if (stage.inventory.unsupported.length) throw new CannotCheckError(`MotionProof cannot check this file. It has ${[...new Set(stage.inventory.unsupported)].slice(0, 3).join(', ')}.`);
      if (stage.inventory.error) return stage;
      if (source.kind === 'svg' || !options.size) Object.assign(stage, { width: Math.ceil(stage.inventory.width), height: Math.ceil(stage.inventory.height) });
      if (Math.max(stage.width, stage.height) > MAX_SIDE) throw new CannotCheckError(`It is ${stage.width} by ${stage.height} pixels. The most MotionProof can check is ${MAX_SIDE} on a side.`);
      const box = options.centre ? { width: stage.width, height: stage.height } : null;
      if (box) Object.assign(stage, { width: box.width * 2, height: box.height * 2 });
      await stage.resize(1);
      await stage.ask('settle', box);
      stage.pivots = await stage.ask('pivots') as Pivot[];
      return stage;
    } catch (error) { await context.close().catch(() => undefined); throw error; }
  }

  private async ask(method: string, ...args: unknown[]): Promise<unknown> {
    return await this.page.evaluate((name, list) => (window as any).__stage[name](...list), method, args); // eslint-disable-line
  }
  // set on the session that takes the pictures: a scale set on any other is ignored, and small artwork comes back blurred
  private async resize(scale: number): Promise<void> { await this.session.send('Emulation.setDeviceMetricsOverride', { width: this.width, height: this.height, deviceScaleFactor: scale, mobile: false }); }

  /** Lists what is drawn, and decides what to look at. Without a size of its own, that is the part of the page that is ever painted. */
  async survey(seconds: number, fps: number, extent?: (png: string) => Promise<Box | null>): Promise<void> {
    this.frameMs = 1_000 / fps;
    const times = Array.from({ length: 17 }, (_, i) => (seconds * 1_000 * i) / 16);
    this.parts = (await this.ask('survey', times) as { parts: Part[] }).parts;
    this.clip = { x: 0, y: 0, width: this.width, height: this.height };
    if (extent) {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const ms of times) { const box = await extent(await this.shoot(ms)); if (box) { x0 = Math.min(x0, box[0]); y0 = Math.min(y0, box[1]); x1 = Math.max(x1, box[0] + box[2]); y1 = Math.max(y1, box[1] + box[3]); } }
      const room = Math.max(16, Math.max(x1 - x0, y1 - y0) * 0.25);
      if (x1 > x0) {
        const x = Math.max(0, Math.floor(x0 - room)), y = Math.max(0, Math.floor(y0 - room));
        this.clip = { x, y, width: Math.min(this.width, Math.ceil(x1 + room)) - x, height: Math.min(this.height, Math.ceil(y1 + room)) - y };
      }
    }
    await this.frame(this.clip);
  }
  async frame(clip: Stage['clip']): Promise<void> {
    this.clip = clip;
    await this.ask('crop', clip.x, clip.y);
    await this.resize(RASTER / Math.max(clip.width, clip.height));
  }

  /** The picture at a moment, as PNG. Pictures with nothing hidden are kept, because they are asked for again. */
  async at(ms: number): Promise<string> {
    const key = ms.toFixed(3);
    const kept = this.hidden.size === 0 ? this.pictures.get(key) : undefined;
    if (kept) return kept;
    const data = await this.shoot(ms);
    if (this.hidden.size === 0) this.pictures.set(key, data);
    return data;
  }
  private async shoot(ms: number): Promise<string> {
    await this.ask('seek', ms);
    return (await this.session.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: { ...this.clip, scale: 1 } })).data;
  }
  /** What the measuring page asks for. */
  async answer(what: string, first: number, second?: number | boolean): Promise<unknown> {
    if (what === 'draw') return await this.at(first * this.frameMs);
    if (what === 'place') { await this.ask('seek', (second as number) * this.frameMs); return await this.ask('place', first); }
    if (what === 'hide') { if (second) this.hidden.add(first); else this.hidden.delete(first); await this.ask('hide', first, second); return null; }
    throw new Error('unknown question');
  }
  async strays(): Promise<number> { return await this.ask('strays') as number; }
  async close(): Promise<void> { await this.context.close().catch(() => undefined); }
}
