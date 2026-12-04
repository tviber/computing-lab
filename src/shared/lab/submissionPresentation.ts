export type SubmissionCheck = {
  id: string;
  label: string;
  detail?: string | null;
  feedback?: string;
  answerSummary?: string;
};

export type SubmissionCheckProps = {
  check: SubmissionCheck;
  summary?: string;
};
