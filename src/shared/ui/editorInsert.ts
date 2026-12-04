import { createSignal } from "solid-js";

export type EditorInsertRequest = {
  text: string;
  nonce: number;
};

export function createEditorInsertion() {
  const [request, setRequest] = createSignal<EditorInsertRequest | null>(null);
  let nonce = 0;

  return {
    request,
    insertLine(text: string) {
      nonce += 1;
      setRequest({ text: `${text}\n`, nonce });
    },
  };
}
