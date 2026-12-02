import type { JSX } from "@solidjs/web";
import { Button } from "@ui-sdk/solid/button";
import {
  Tooltip as TooltipRoot,
  TooltipArrow,
  TooltipContent,
  TooltipTrigger,
  type TooltipController,
} from "@ui-sdk/solid/tooltip";
import { createSignal, merge, omit, Show } from "solid-js";

export type HintSide = "top" | "right" | "bottom" | "left";
export type HintAlign = "start" | "center" | "end";

/** The payload shared by grouped hints: one tooltip follows many triggers. */
export type HintPayload = {
  title?: JSX.Element;
  body?: JSX.Element;
  meta?: JSX.Element;
};

type TriggerState = { open: boolean };
type TriggerAttrs = Record<string, unknown>;
type TriggerRender = (props: TriggerAttrs, state: TriggerState) => JSX.Element;
type TriggerElement = "button" | "span" | "div" | "abbr" | "li";

const DEFAULT_DELAY = 120;
const DEFAULT_CLOSE_DELAY = 90;
const DEFAULT_SIDE_OFFSET = 8;
const defaultContainer = () => (typeof document === "undefined" ? null : document.body);

type TriggerAttributes = Omit<
  JSX.ButtonHTMLAttributes<HTMLButtonElement>,
  "title" | "class" | "children" | "content"
>;

export type HintProps = TriggerAttributes & {
  /** The tooltip copy. Keep it short; inline formatting is fine, controls are not. */
  content: JSX.Element;
  children?: JSX.Element;
  /** Renders the trigger yourself, like when wrapping another button component. */
  render?: TriggerRender;
  /** The trigger element when `render` is not used. Defaults to `button`. */
  as?: TriggerElement;
  class?: string;
  contentClass?: string;
  side?: HintSide;
  align?: HintAlign;
  sideOffset?: number;
  delay?: number;
  closeDelay?: number;
  /** Lets touch users open the tip with a tap. Use it for explanatory text. */
  toggleable?: boolean;
  /** Where the floating layer mounts. Defaults to `document.body`. */
  container?: Element | DocumentFragment | null;
};

export type HintButtonProps = Omit<Parameters<typeof Button>[0], "render"> & {
  /** The tooltip copy for this button. */
  hint: JSX.Element;
  hintSide?: HintSide;
  hintAlign?: HintAlign;
  hintDelay?: number;
  hintContentClass?: string;
};

export type HintTriggerProps = TriggerAttributes & {
  controller: TooltipController<HintPayload>;
  payload: HintPayload;
  children?: JSX.Element;
  render?: TriggerRender;
  as?: TriggerElement;
  class?: string;
};

export type HintLayerProps = {
  controller: TooltipController<HintPayload>;
  side?: HintSide;
  align?: HintAlign;
  sideOffset?: number;
  delay?: number;
  closeDelay?: number;
  container?: Element | DocumentFragment | null;
};

function triggerContent(tag: TriggerElement, props: TriggerAttrs, tabindex?: number | string) {
  const attrs = merge(omit(props, "type", "disabled"), { tabindex: tabindex ?? 0 });
  if (tag === "abbr") return <abbr {...attrs} />;
  if (tag === "span") return <span {...attrs} />;
  if (tag === "li") return <li {...attrs} />;
  return <div {...attrs} />;
}

function TooltipSurface(props: {
  children: JSX.Element;
  class?: string;
  side?: HintSide;
  align?: HintAlign;
  sideOffset?: number;
  container?: Element | DocumentFragment | null;
}) {
  return (
    <TooltipContent
      align={props.align ?? "center"}
      class={`ui-tooltip-content${props.class ? ` ${props.class}` : ""}`}
      collisionPadding={12}
      container={props.container ?? defaultContainer()}
      side={props.side ?? "top"}
      sideOffset={props.sideOffset ?? DEFAULT_SIDE_OFFSET}
    >
      <TooltipArrow class="ui-tooltip-arrow" />
      <div class="ui-tooltip-body">{props.children}</div>
    </TooltipContent>
  );
}

/** A low-latency tooltip for a single trigger. */
export function Hint(props: HintProps) {
  const trigger = omit(
    props,
    "content",
    "children",
    "render",
    "as",
    "class",
    "contentClass",
    "side",
    "align",
    "sideOffset",
    "delay",
    "closeDelay",
    "toggleable",
    "container",
    "tabindex",
  );
  const tag = () => props.as ?? "button";

  return (
    <TooltipRoot
      closeDelay={props.closeDelay ?? DEFAULT_CLOSE_DELAY}
      delay={props.delay ?? DEFAULT_DELAY}
      toggleable={props.toggleable}
    >
      <TooltipTrigger
        {...(trigger as Parameters<typeof TooltipTrigger>[0])}
        render={(triggerProps, state) => {
          const attrs = merge(triggerProps, { class: props.class });
          if (props.render) return props.render(attrs, state);
          if (tag() === "button") return <button {...attrs} />;
          return triggerContent(tag(), attrs, props.tabindex as number | string | undefined);
        }}
      >
        {props.children}
      </TooltipTrigger>
      <TooltipSurface
        align={props.align}
        class={props.contentClass}
        container={props.container}
        side={props.side}
        sideOffset={props.sideOffset}
      >
        {props.content}
      </TooltipSurface>
    </TooltipRoot>
  );
}

/** A tooltip attached to an existing `@ui-sdk/solid/button`. */
export function HintButton(props: HintButtonProps) {
  const rest = omit(props, "hint", "hintSide", "hintAlign", "hintDelay", "hintContentClass");

  return (
    <Hint
      {...(rest as Omit<HintProps, "content">)}
      align={props.hintAlign}
      content={props.hint}
      contentClass={props.hintContentClass}
      delay={props.hintDelay}
      render={(triggerProps) => <Button {...(triggerProps as Parameters<typeof Button>[0])} />}
      side={props.hintSide}
    />
  );
}

/** Connects one trigger to a shared hint layer. */
export function HintTrigger(props: HintTriggerProps) {
  const trigger = omit(
    props,
    "controller",
    "payload",
    "children",
    "render",
    "as",
    "class",
    "tabindex",
  );
  const tag = () => props.as ?? "button";

  return (
    <TooltipTrigger
      {...(trigger as Parameters<typeof TooltipTrigger>[0])}
      controller={props.controller}
      payload={props.payload}
      render={(triggerProps, state) => {
        const attrs = merge(triggerProps, { class: props.class });
        if (props.render) return props.render(attrs, state);
        if (tag() === "button") return <button {...attrs} />;
        return triggerContent(tag(), attrs, props.tabindex as number | string | undefined);
      }}
    >
      {props.children}
    </TooltipTrigger>
  );
}

/** One tooltip shared by many `HintTrigger`s, so dense grids stay cheap. */
export function HintLayer(props: HintLayerProps) {
  const [payload, setPayload] = createSignal<HintPayload | undefined>();

  return (
    <TooltipRoot
      closeDelay={props.closeDelay ?? DEFAULT_CLOSE_DELAY}
      controller={props.controller}
      delay={props.delay ?? DEFAULT_DELAY}
      onPayloadChange={(next) => setPayload((next as HintPayload | undefined) ?? undefined)}
    >
      <TooltipContent
        align={props.align ?? "center"}
        class="ui-tooltip-content"
        collisionPadding={12}
        container={props.container ?? defaultContainer()}
        side={props.side ?? "top"}
        sideOffset={props.sideOffset ?? DEFAULT_SIDE_OFFSET}
      >
        <TooltipArrow class="ui-tooltip-arrow" />
        <Show when={payload()} fallback={null}>
          {(current) => (
            <div class="ui-tooltip-body">
              {current().title ? <strong class="ui-tooltip-title">{current().title}</strong> : null}
              {current().body ? <div class="ui-tooltip-copy">{current().body}</div> : null}
              {current().meta ? <div class="ui-tooltip-meta">{current().meta}</div> : null}
            </div>
          )}
        </Show>
      </TooltipContent>
    </TooltipRoot>
  );
}
