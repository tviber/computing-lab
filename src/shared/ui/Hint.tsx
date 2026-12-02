import type { JSX } from "@solidjs/web";
import { Button } from "@ui-sdk/solid/button";
import {
  createTooltipController,
  Tooltip as TooltipRoot,
  TooltipArrow,
  TooltipContent,
  TooltipTrigger,
  type TooltipController,
} from "@ui-sdk/solid/tooltip";
import { createSignal, merge, omit, onCleanup, Show } from "solid-js";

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

function useDismissWhenClipped<Payload>(
  controller: TooltipController<Payload>,
  content: () => HTMLElement | null,
) {
  if (typeof window === "undefined") return;
  let frame: number | undefined;

  const dismissIfClipped = () => {
    if (!controller.isOpen()) return;
    const element = content();
    if (!element) return;
    const rect = element.getBoundingClientRect();
    if (!rect.width && !rect.height) return;
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const width = viewport?.width || document.documentElement.clientWidth || window.innerWidth;
    const height = viewport?.height || document.documentElement.clientHeight || window.innerHeight;
    const right = left + width;
    const bottom = top + height;
    if (
      rect.top < top - 0.5 ||
      rect.left < left - 0.5 ||
      rect.bottom > bottom + 0.5 ||
      rect.right > right + 0.5
    ) {
      controller.setOpen(false, { reason: "imperative" });
    }
  };

  const dismissAfterPosition = () => {
    if (!controller.isOpen()) return;
    window.cancelAnimationFrame(frame ?? 0);
    frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(dismissIfClipped);
    });
  };

  window.addEventListener("scroll", dismissAfterPosition, { capture: true, passive: true });
  window.addEventListener("resize", dismissAfterPosition);
  window.visualViewport?.addEventListener("resize", dismissAfterPosition);
  window.visualViewport?.addEventListener("scroll", dismissAfterPosition);

  onCleanup(() => {
    window.cancelAnimationFrame(frame ?? 0);
    window.removeEventListener("scroll", dismissAfterPosition, { capture: true });
    window.removeEventListener("resize", dismissAfterPosition);
    window.visualViewport?.removeEventListener("resize", dismissAfterPosition);
    window.visualViewport?.removeEventListener("scroll", dismissAfterPosition);
  });
}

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
  contentRef?: (element: HTMLElement | null) => void;
}) {
  return (
    <TooltipContent
      align={props.align ?? "center"}
      class={`ui-tooltip-content${props.class ? ` ${props.class}` : ""}`}
      collisionPadding={12}
      container={props.container ?? defaultContainer()}
      ref={props.contentRef}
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
  const controller = createTooltipController();
  let contentElement: HTMLElement | null = null;
  const setContentElement = (element: HTMLElement | null) => {
    contentElement = element;
  };
  useDismissWhenClipped(controller, () => contentElement);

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
      controller={controller}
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
        contentRef={setContentElement}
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
  let contentElement: HTMLElement | null = null;
  const setContentElement = (element: HTMLElement | null) => {
    contentElement = element;
  };
  useDismissWhenClipped(props.controller, () => contentElement);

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
        ref={setContentElement}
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
