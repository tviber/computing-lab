export function isMathJudgePart(id: string): boolean {
  return (
    id === "prior" ||
    id === "train-loss" ||
    id === "val-loss" ||
    id === "redteam-spam" ||
    id === "redteam-ham"
  );
}
