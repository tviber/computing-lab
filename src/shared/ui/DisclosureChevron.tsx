import { Icon } from "./Icon";

export type DisclosureChevronDirection = "up" | "down" | "left" | "right";

export type DisclosureChevronProps = {
  open: boolean;

  expandDirection?: DisclosureChevronDirection;
  size?: number;

  color?: string;
  class?: string;
};

export function DisclosureChevron(props: DisclosureChevronProps) {
  return (
    <span
      aria-hidden="true"
      class={`disclosure-chevron${props.class ? ` ${props.class}` : ""}`}
      data-expand-direction={props.expandDirection ?? "down"}
      data-open={props.open ? "true" : "false"}
      style={props.color ? { color: props.color } : undefined}
    >
      <Icon name="chevron-right" size={props.size ?? 14} />
    </span>
  );
}
