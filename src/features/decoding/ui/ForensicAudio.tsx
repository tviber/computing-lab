import { createMemo } from "solid-js";
import { AUDIO_SAMPLE_RATE, audioFingerprint, audioSamples } from "../domain/forensics.ts";

export function AudioScope(props: { bytes: number[] }) {
  const samples = createMemo(() => audioSamples(props.bytes));
  const waveform = createMemo(() => {
    const data = samples();
    if (data.length === 0) return "";
    const width = 320;
    const height = 72;
    const points = Array.from({ length: Math.min(120, data.length) }, (_, i) => {
      const index = Math.floor(
        (i / Math.max(1, Math.min(120, data.length) - 1)) * (data.length - 1),
      );
      const x = (i / Math.max(1, Math.min(120, data.length) - 1)) * width;
      const y = height / 2 - data[index] * 120;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return points.join(" ");
  });

  return (
    <div class="decoding-scope">
      <svg aria-label="字节采样波形" class="decoding-scope__wave" role="img" viewBox="0 0 320 72">
        <line x1="0" x2="320" y1="36" y2="36" />
        <polyline points={waveform()} />
      </svg>
      <div class="decoding-scope__caption">
        <span>8-bit PCM · {samples().length.toLocaleString()} samples</span>
        <code>
          指纹 {audioFingerprint(props.bytes)[1].toString(16).toUpperCase()} · {AUDIO_SAMPLE_RATE}{" "}
          Hz
        </code>
      </div>
      <p class="decoding-scope__transcript">
        波形与采样指纹用于识别这段声音；播放由你点击开始，音量上限固定。
      </p>
    </div>
  );
}
