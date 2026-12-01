import { createEffect, createSignal, onCleanup } from "solid-js";
import { AUDIO_SAMPLE_RATE, audioSamples } from "../domain/forensics.ts";

type ForensicAudioOptions = {
  bytes: () => readonly number[] | null;
  enabled: () => boolean;
  playbackKey: () => string;
};

export function useForensicAudio(props: ForensicAudioOptions) {
  const [isPlaying, setIsPlaying] = createSignal(false);
  const [muted, setMuted] = createSignal(false);
  const [audioError, setAudioError] = createSignal<string | null>(null);

  let audioContext: AudioContext | undefined;
  let audioSource: AudioBufferSourceNode | undefined;
  let audioGain: GainNode | undefined;

  const stopPlayback = () => {
    const source = audioSource;
    const context = audioContext;
    audioSource = undefined;
    audioGain = undefined;
    audioContext = undefined;
    setIsPlaying(false);
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // A source may already have stopped naturally.
      }
    }
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
  };

  const play = () => {
    const bytes = props.bytes();
    if (!bytes || !props.enabled()) return;
    stopPlayback();
    setAudioError(null);
    const failPlayback = () => {
      stopPlayback();
      setAudioError("声音未能启动，再点一次播放；也可按波形与采样指纹鉴定。");
    };
    try {
      // Let the device choose a supported output rate; the PCM buffer keeps its
      // original rate and Web Audio resamples it for playback.
      const context = new AudioContext();
      audioContext = context;
      const values = audioSamples(bytes);
      const buffer = context.createBuffer(1, values.length, AUDIO_SAMPLE_RATE);
      buffer.copyToChannel(new Float32Array(values), 0);
      const source = context.createBufferSource();
      audioSource = source;
      const gain = context.createGain();
      audioGain = gain;
      source.buffer = buffer;
      gain.gain.value = muted() ? 0 : 0.55;
      source.connect(gain);
      gain.connect(context.destination);
      source.onended = () => {
        if (audioSource !== source) return;
        audioSource = undefined;
        audioGain = undefined;
        audioContext = undefined;
        setIsPlaying(false);
        if (context.state !== "closed") void context.close().catch(() => undefined);
      };
      setIsPlaying(true);
      void context
        .resume()
        .then(() => {
          if (audioSource === source) source.start();
        })
        .catch(() => {
          if (audioSource === source) failPlayback();
        });
    } catch {
      failPlayback();
    }
  };

  const toggleMuted = () => {
    const nextMuted = !muted();
    setMuted(nextMuted);
    if (audioGain) audioGain.gain.value = nextMuted ? 0 : 0.55;
  };

  createEffect(props.playbackKey, stopPlayback);
  onCleanup(stopPlayback);

  return {
    audioError,
    isPlaying,
    muted,
    play,
    stopPlayback,
    toggleMuted,
  };
}
