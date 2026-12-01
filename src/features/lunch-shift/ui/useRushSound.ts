import { createSignal } from "solid-js";

export function useRushSound() {
  let audio: AudioContext | undefined;
  const oscillators = new Set<OscillatorNode>();
  const [muted, setMuted] = createSignal(false);
  return {
    muted,
    toggle: () => setMuted((value) => !value),
    play(type: string) {
      if (muted()) return;
      try {
        audio ??= new AudioContext();
        if (audio.state === "suspended") void audio.resume();
        const now = audio.currentTime;
        const oscillator = audio.createOscillator();
        oscillators.add(oscillator);
        const gain = audio.createGain();
        const notes: Record<string, [number, number, OscillatorType]> = {
          arrive: [740, 0.095, "sine"],
          cook: [185, 0.2, "sawtooth"],
          serve: [920, 0.1, "triangle"],
          served: [1040, 0.18, "sine"],
          lost: [115, 0.34, "triangle"],
          phase: [560, 0.16, "sine"],
        };
        const [frequency, duration, wave] = notes[type] ?? [440, 0.08, "sine"];
        oscillator.type = wave;
        oscillator.frequency.setValueAtTime(frequency, now);
        if (type === "served")
          oscillator.frequency.exponentialRampToValueAtTime(frequency * 1.45, now + duration);
        if (type === "lost") oscillator.frequency.exponentialRampToValueAtTime(70, now + duration);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.13, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        oscillator.connect(gain);
        gain.connect(audio.destination);
        oscillator.onended = () => {
          oscillators.delete(oscillator);
          oscillator.disconnect();
          gain.disconnect();
        };
        oscillator.start(now);
        oscillator.stop(now + duration);
      } catch {
        // Audio is optional; visible game state remains authoritative.
      }
    },
    dispose() {
      for (const oscillator of oscillators) {
        try {
          oscillator.stop();
        } catch {
          // Already stopped.
        }
        oscillator.disconnect();
      }
      oscillators.clear();
      void audio?.close().catch(() => {});
    },
  };
}
