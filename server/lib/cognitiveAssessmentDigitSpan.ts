export type DigitSpanDirection = "forward" | "backward";

export type DigitSpanTrialIdentity = {
  direction: DigitSpanDirection;
  length: number;
  attempt: 1 | 2;
  sequenceIndex: number;
  sequence: string;
};

export type StoredDigitSpanTrial = {
  id: string;
  direction: string;
  length: number;
  attempt: number;
  ordinal: number;
  sequence_index: number;
  correct: boolean | null;
};

export type DigitSpanProgress = {
  outstanding: (StoredDigitSpanTrial & { trial: DigitSpanTrialIdentity }) | null;
  next: DigitSpanTrialIdentity | null;
  complete: boolean;
  summary: {
    longestSpanForward: number;
    longestSpanBackward: number;
    answeredTrials: number;
  };
};

type TrialGroup = {
  direction: DigitSpanDirection;
  length: number;
  sequences: Array<{ sequence: string; sequenceIndex: number }>;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function digits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

/**
 * Turns the immutable pin into the ladder that Stage 0b may serve.
 *
 * `sequenceIndex` is global across forward then backward content. It is the
 * only pointer persisted in `cc_session_digit_trials`; the sequence itself is
 * never written to that table.
 */
function ladder(content: Record<string, unknown>): TrialGroup[] {
  let sequenceIndex = 0;
  const groups: TrialGroup[] = [];
  for (const direction of ["forward", "backward"] as const) {
    for (const rawTrial of array(content[`${direction}_trials`])) {
      const trial = record(rawTrial);
      const length = Number(trial.length);
      const sequences = array(trial.sequences).map((value) => ({
        sequence: String(value ?? ""),
        sequenceIndex: sequenceIndex++,
      }));
      if (!Number.isInteger(length) || length <= 0 || sequences.length < 2) {
        throw new Error(`digit_span pin has an invalid ${direction} trial`);
      }
      if (sequences.some(({ sequence }) => digits(sequence).length !== length)) {
        throw new Error(`digit_span pin has a ${direction} sequence with the wrong length`);
      }
      groups.push({ direction, length, sequences });
    }
  }
  if (!groups.some((group) => group.direction === "forward")
    || !groups.some((group) => group.direction === "backward")) {
    throw new Error("digit_span pin must contain forward and backward trials");
  }
  return groups;
}

export function digitSpanMaximums(content: Record<string, unknown>) {
  const groups = ladder(content);
  return {
    forward: Math.max(...groups.filter((group) => group.direction === "forward").map((group) => group.length)),
    backward: Math.max(...groups.filter((group) => group.direction === "backward").map((group) => group.length)),
  };
}

function firstTrial(groups: TrialGroup[], direction: DigitSpanDirection): DigitSpanTrialIdentity | null {
  const group = groups.find((candidate) => candidate.direction === direction);
  const sequence = group?.sequences[0];
  return group && sequence
    ? { direction, length: group.length, attempt: 1, sequenceIndex: sequence.sequenceIndex, sequence: sequence.sequence }
    : null;
}

function nextAfter(
  groups: TrialGroup[],
  current: DigitSpanTrialIdentity,
  correct: boolean,
): DigitSpanTrialIdentity | null {
  const groupIndex = groups.findIndex((group) => group.direction === current.direction && group.length === current.length);
  const group = groups[groupIndex];
  if (!group) throw new Error("digit_span stored trial does not exist in its pin");

  if (!correct && current.attempt === 1) {
    const retry = group.sequences[1];
    if (!retry) throw new Error("digit_span pin has no second sequence for a retry");
    return {
      direction: current.direction,
      length: current.length,
      attempt: 2,
      sequenceIndex: retry.sequenceIndex,
      sequence: retry.sequence,
    };
  }

  if (correct) {
    const nextGroup = groups.slice(groupIndex + 1).find((candidate) => candidate.direction === current.direction);
    if (nextGroup) {
      const sequence = nextGroup.sequences[0]!;
      return {
        direction: current.direction,
        length: nextGroup.length,
        attempt: 1,
        sequenceIndex: sequence.sequenceIndex,
        sequence: sequence.sequence,
      };
    }
  }

  return current.direction === "forward" ? firstTrial(groups, "backward") : null;
}

function matches(row: StoredDigitSpanTrial, expected: DigitSpanTrialIdentity) {
  return row.direction === expected.direction
    && row.length === expected.length
    && row.attempt === expected.attempt
    && row.sequence_index === expected.sequenceIndex;
}

/**
 * Replays the authoritative rows against the immutable pin.
 *
 * This validates the entire prefix, not merely the last row. A database row
 * that skips a rung, invents a third attempt or points at a different sequence
 * is rejected instead of becoming the basis for future progression.
 */
export function inspectDigitSpanProgress(
  content: Record<string, unknown>,
  storedRows: StoredDigitSpanTrial[],
): DigitSpanProgress {
  const groups = ladder(content);
  const rows = [...storedRows].sort((a, b) => a.ordinal - b.ordinal);
  let expected = firstTrial(groups, "forward");
  let outstanding: DigitSpanProgress["outstanding"] = null;
  let longestSpanForward = 0;
  let longestSpanBackward = 0;
  let answeredTrials = 0;

  rows.forEach((row, index) => {
    if (!expected || !matches(row, expected) || row.ordinal !== index) {
      throw new Error("digit_span stored trial history is not a valid server-issued prefix");
    }
    if (row.correct === null) {
      if (index !== rows.length - 1) {
        throw new Error("digit_span has trials after an unanswered trial");
      }
      outstanding = { ...row, trial: expected };
      return;
    }
    answeredTrials += 1;
    if (row.correct) {
      if (row.direction === "forward") longestSpanForward = Math.max(longestSpanForward, row.length);
      if (row.direction === "backward") longestSpanBackward = Math.max(longestSpanBackward, row.length);
    }
    expected = nextAfter(groups, expected, row.correct);
  });

  return {
    outstanding,
    next: outstanding ? null : expected,
    complete: !outstanding && expected === null,
    summary: { longestSpanForward, longestSpanBackward, answeredTrials },
  };
}

export function scoreDigitSpanAnswer(trial: DigitSpanTrialIdentity, answer: unknown): boolean {
  const shown = digits(trial.sequence);
  const expected = trial.direction === "forward" ? shown : shown.split("").reverse().join("");
  return shown.length === trial.length && digits(answer) === expected;
}
