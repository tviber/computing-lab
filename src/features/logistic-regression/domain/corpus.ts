import { TRAIN_ROWS, VAL_ROWS } from "./corpusData.ts";
import { tokenizeWords } from "./tokenizer.ts";

export type CorpusMessage = {
  id: number;
  label: 0 | 1;
  text: string;
  tokens: string[];
};

function parseCorpusRows(rows: readonly string[]): CorpusMessage[] {
  const len = rows.length;
  const result = new Array<CorpusMessage>(len);
  for (let i = 0; i < len; i += 1) {
    const row = rows[i];
    const t1 = row.indexOf("\t");
    const label: 0 | 1 = t1 === 1 && row.charCodeAt(0) === 49 ? 1 : 0;
    const t2 = t1 >= 0 ? row.indexOf("\t", t1 + 1) : -1;
    const text = t1 >= 0 ? (t2 >= 0 ? row.slice(t1 + 1, t2) : row.slice(t1 + 1)) : "";
    const tokStr = t2 >= 0 ? row.slice(t2 + 1) : "";
    const msg: CorpusMessage = {
      id: i,
      label,
      text,
      get tokens(): string[] {
        const tokens = tokStr ? tokStr.split(" ").filter(Boolean) : tokenizeWords(text);
        Object.defineProperty(this, "tokens", {
          value: tokens,
          enumerable: true,
          writable: true,
          configurable: true,
        });
        return tokens;
      },
    };
    result[i] = msg;
  }
  return result;
}

export type PublicCorpus = {
  train: CorpusMessage[];
  val: CorpusMessage[];
  fullTrainVocab: Set<string>;
};

let cachedPublicCorpus: PublicCorpus | null = null;

export function getPublicCorpus(): PublicCorpus {
  if (cachedPublicCorpus) return cachedPublicCorpus;
  const train = parseCorpusRows(TRAIN_ROWS);
  const val = parseCorpusRows(VAL_ROWS);
  const corpus: PublicCorpus = {
    train,
    val,
    get fullTrainVocab(): Set<string> {
      const vocab = new Set<string>();
      for (let i = 0; i < train.length; i += 1) {
        const toks = train[i].tokens;
        for (let k = 0; k < toks.length; k += 1) vocab.add(toks[k]);
      }
      Object.defineProperty(this, "fullTrainVocab", {
        value: vocab,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      return vocab;
    },
  };
  cachedPublicCorpus = corpus;
  return cachedPublicCorpus;
}
