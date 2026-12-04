import type { JSX } from "@solidjs/web";
import { Disclosure } from "./Disclosure";

type HintDisclosureProps = {

  children?: JSX.Element;

  onOpenChange?: (open: boolean) => void;
};

export function HintDisclosure(props: HintDisclosureProps) {
  return (
    <Disclosure
      class="hint-disclosure"
      panelClass="hint-disclosure-content"
      summary="提示"
      summaryClass="hint-disclosure-trigger"
      onOpenChange={props.onOpenChange}
    >
      {props.children}
    </Disclosure>
  );
}
