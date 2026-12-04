import { Field, FieldLabel } from "@ui-sdk/solid/field";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
  SliderValue,
} from "@ui-sdk/solid/slider";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

export type LabeledSliderProps = {
  label: JSX.Element;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;

  valueText?: string;
  suffix?: string;

  class?: string;
  valueClass?: string;
  disabled?: boolean;

  children?: JSX.Element;

  quickValues?: readonly { label: string; value: number }[];
  quickLabel?: string;
};

function decimalPlaces(value: number): number {
  const text = String(value);
  return text.includes(".") ? text.split(".")[1].length : 0;
}

export function LabeledSlider(props: LabeledSliderProps) {
  const precision = () => decimalPlaces(props.step);
  const clamp = (value: number) => Math.min(props.max, Math.max(props.min, value));
  const rounded = (value: number) => Number(value.toFixed(precision()));
  const stepBy = (direction: -1 | 1) => {
    if (props.disabled) return;
    props.onChange(clamp(rounded(props.value + direction * props.step)));
  };
  const displayValue = (value: number) => props.valueText ?? `${value}${props.suffix ?? ""}`;

  return (
    <Field class={`labeled-slider${props.class ? ` ${props.class}` : ""}`}>
      <Slider
        class="labeled-slider-control"
        disabled={props.disabled}
        format={(value) => displayValue(value)}
        max={props.max}
        min={props.min}
        onValueChange={(next) => {
          if (typeof next === "number") props.onChange(next);
        }}
        step={props.step}
        value={props.value}
      >
        <div class="labeled-slider-head">
          <FieldLabel>{props.label}</FieldLabel>
          <SliderValue
            class={`labeled-slider-value${props.valueClass ? ` ${props.valueClass}` : ""}`}
          />
        </div>
        <div class="labeled-slider-touch-row">
          <button
            aria-label="减小数值"
            class="labeled-slider-step"
            disabled={props.disabled || props.value <= props.min}
            onClick={() => stepBy(-1)}
            type="button"
          >
            −
          </button>
          <SliderControl class="labeled-slider-control-area">
            <SliderTrack>
              <SliderIndicator />
              <SliderThumb />
            </SliderTrack>
          </SliderControl>
          <button
            aria-label="增大数值"
            class="labeled-slider-step"
            disabled={props.disabled || props.value >= props.max}
            onClick={() => stepBy(1)}
            type="button"
          >
            +
          </button>
        </div>
      </Slider>
      <Show when={props.quickValues?.length}>
        <div aria-label={props.quickLabel ?? "快捷数值"} class="labeled-slider-quick" role="group">
          <For each={props.quickValues}>
            {(item) => (
              <button
                aria-pressed={props.value === item.value ? "true" : "false"}
                class="labeled-slider-quick-item"
                disabled={props.disabled}
                onClick={() => props.onChange(clamp(item.value))}
                type="button"
              >
                {item.label}
              </button>
            )}
          </For>
        </div>
      </Show>
      {props.children}
    </Field>
  );
}
