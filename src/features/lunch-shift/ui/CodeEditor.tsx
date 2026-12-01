/**
 * Shared CodeMirror wrapper for the lunch-shift Python editors — same
 * configuration as the other Python labs' editors.
 */

import { PythonEditor } from "../../../shared/ui/PythonEditor";
import type { EditorInsertRequest } from "../../../shared/ui/editorInsert";

export function CodeEditor(props: {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  height?: string;
  disabled?: boolean;
  insertRequest?: EditorInsertRequest | null;
}) {
  return (
    <PythonEditor
      ariaLabel={props.ariaLabel}
      class="lunch-editor"
      editable={!(props.disabled ?? false)}
      height={props.height ?? "220px"}
      insertRequest={props.insertRequest ?? null}
      onChange={(value) => props.onChange(value)}
      value={props.value}
    />
  );
}
