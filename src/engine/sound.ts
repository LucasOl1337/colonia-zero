/**
 * Efeitos sonoros curtos, gerados na hora (sem arquivos de áudio): eleição, golpe, domínio,
 * consenso, print e fim da simulação. Respeitam o liga/desliga e o volume das configurações.
 */
import type { WorldEventKind } from './types';

export type SoundCue = WorldEventKind | 'shot' | 'end' | 'save';

let ctx: AudioContext | null = null;
let enabled = true;
let volume = 0.35;
let lastAt = 0;

export function configureSound(on: boolean, vol: number): void {
  enabled = on;
  volume = Math.min(1, Math.max(0, vol));
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

const NOTES: Record<SoundCue, Array<[number, number, OscillatorType]>> = {
  // [frequência Hz, início em s, forma]
  election: [[523.25, 0, 'triangle'], [659.25, 0.09, 'triangle'], [783.99, 0.18, 'triangle']],
  policy: [[440, 0, 'sine'], [554.37, 0.08, 'sine']],
  coup: [[196, 0, 'sawtooth'], [146.83, 0.12, 'sawtooth']],
  domination: [[261.63, 0, 'square'], [329.63, 0.1, 'square'], [392, 0.2, 'square'], [523.25, 0.3, 'square']],
  consensus: [[392, 0, 'sine'], [493.88, 0.1, 'sine'], [587.33, 0.2, 'sine']],
  contact: [[349.23, 0, 'triangle'], [440, 0.1, 'triangle'], [523.25, 0.2, 'triangle']],
  war: [[130.81, 0, 'sawtooth'], [98, 0.12, 'sawtooth'], [130.81, 0.24, 'sawtooth']],
  peace: [[523.25, 0, 'sine'], [659.25, 0.12, 'sine']],
  alliance: [[392, 0, 'sine'], [523.25, 0.1, 'sine']],
  revolt: [[220, 0, 'sawtooth'], [174.61, 0.1, 'sawtooth']],
  famine: [[220, 0, 'sine'], [196, 0.15, 'sine']],
  crisis: [[293.66, 0, 'triangle'], [220, 0.12, 'triangle']],
  shot: [[1318.5, 0, 'square'], [987.77, 0.04, 'square']],
  save: [[659.25, 0, 'sine'], [987.77, 0.07, 'sine']],
  end: [[523.25, 0, 'triangle'], [392, 0.14, 'triangle'], [261.63, 0.28, 'triangle']],
};

export function playCue(cue: SoundCue): void {
  if (!enabled || volume <= 0) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  // Em velocidade alta os eventos chegam em rajada: um som por vez
  if (now - lastAt < 450) return;
  lastAt = now;
  const ac = audio();
  if (!ac) return;
  const master = ac.createGain();
  master.gain.value = volume * 0.22;
  master.connect(ac.destination);
  const t0 = ac.currentTime + 0.01;
  for (const [freq, start, type] of NOTES[cue] ?? []) {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0 + start);
    g.gain.exponentialRampToValueAtTime(1, t0 + start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + 0.22);
    osc.connect(g);
    g.connect(master);
    osc.start(t0 + start);
    osc.stop(t0 + start + 0.25);
  }
}
