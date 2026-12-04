import { For } from "solid-js";

export function TouchCodeChips(props: {
  label: string;
  items: readonly string[];
  onInsert: (text: string) => void;
}) {
  return (
    <div aria-label={props.label} class="lunch-insert-chips" role="group">
      <For each={props.items}>
        {(item) => (
          <button class="lunch-insert-chip" onClick={() => props.onInsert(item)} type="button">
            {item}
          </button>
        )}
      </For>
    </div>
  );
}
