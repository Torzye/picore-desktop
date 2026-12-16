export const completionSoundPreference = 'picore-completion-sound';
const receiptsKey = 'picore-completion-sound-receipts';
let context;
let nextSound = 0;
let sample;

function loadSample() {
  sample ??= fetch('/api/sounds/task-completed')
    .then(async (response) =>
      response.ok ? context.decodeAudioData(await response.arrayBuffer()) : null,
    )
    .catch(() => null);
  return sample;
}

export const completionSoundEnabled = () =>
  localStorage.getItem(completionSoundPreference) !== 'off';

export async function unlockCompletionSound() {
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return false;
    context ??= new Audio();
    if (context.state !== 'running') await context.resume();
    if (context.state === 'running') void loadSample();
    return context.state === 'running';
  } catch {
    return false;
  }
}

function strike(recording) {
  const start = Math.max(context.currentTime, nextSound);
  if (recording) {
    const source = context.createBufferSource();
    source.buffer = recording;
    source.connect(context.destination);
    source.onended = () => source.disconnect();
    source.start(start);
    nextSound = start + recording.duration;
    return;
  }
  nextSound = start + 0.18;
  for (const [pitch, endPitch, volume, duration] of [
    [660, 560, 0.18, 0.16],
    [1320, 1120, 0.08, 0.07],
  ]) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.frequency.setValueAtTime(pitch, start);
    oscillator.frequency.exponentialRampToValueAtTime(endPitch, start + 0.075);
    envelope.gain.setValueAtTime(0.001, start);
    envelope.gain.linearRampToValueAtTime(volume, start + 0.009);
    envelope.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(envelope).connect(context.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(start + duration + 0.005);
  }
}

export async function previewCompletionSound() {
  if (!(await unlockCompletionSound())) return false;
  strike(await loadSample());
  return true;
}

export async function playTaskCompletion(event) {
  if (event.kind !== 'turn.completed' || !event.turn_id || !completionSoundEnabled() || !context)
    return;
  if (!(await unlockCompletionSound())) return;
  const recording = await loadSample();
  const playOnce = () => {
    if (!completionSoundEnabled()) return;
    const receipts = JSON.parse(localStorage.getItem(receiptsKey) || '[]');
    if (receipts.includes(event.turn_id)) return;
    strike(recording);
    localStorage.setItem(receiptsKey, JSON.stringify([...receipts.slice(-63), event.turn_id]));
  };
  // Hold the lock only while scheduling playback and recording the event ID.
  if (navigator.locks) await navigator.locks.request(receiptsKey, playOnce);
  else playOnce();
}
