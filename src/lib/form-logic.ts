import type { ConditionalRule, FormSection, Question } from "@/types/domain";

export type AnswerMap = Record<string, string | string[] | number | null | undefined>;

function normalizeValue(val: AnswerMap[string]): string {
  if (val === null || val === undefined) return "";
  if (Array.isArray(val)) return val.join(", ");
  return String(val).trim();
}

export function evaluateRule(rule: ConditionalRule, answers: AnswerMap): boolean {
  const raw = answers[rule.source_question_id];
  const strVal = normalizeValue(raw).toLowerCase();
  const targetVal = rule.value.trim().toLowerCase();

  switch (rule.operator) {
    case "is_answered":
      return strVal.length > 0;
    case "equals":
      if (Array.isArray(raw)) {
        return raw.some((item) => item.trim().toLowerCase() === targetVal);
      }
      return strVal === targetVal;
    case "not_equals":
      return strVal.length > 0 && strVal !== targetVal;
    case "contains":
      return strVal.includes(targetVal);
    case "greater_than": {
      const a = Number(strVal);
      const b = Number(targetVal);
      return !Number.isNaN(a) && !Number.isNaN(b) && a > b;
    }
    case "less_than": {
      const a = Number(strVal);
      const b = Number(targetVal);
      return !Number.isNaN(a) && !Number.isNaN(b) && a < b;
    }
    default:
      return false;
  }
}

export function computeVisibility(
  questions: Question[],
  rules: ConditionalRule[],
  answers: AnswerMap
): {
  visibleQuestionIds: Set<string>;
  skipToSectionId: string | null;
} {
  const showRulesByTarget = new Map<string, ConditionalRule[]>();
  const hideRulesByTarget = new Map<string, ConditionalRule[]>();
  let skipToSectionId: string | null = null;

  for (const rule of rules) {
    if (rule.action === "show_question") {
      const list = showRulesByTarget.get(rule.target_id) ?? [];
      list.push(rule);
      showRulesByTarget.set(rule.target_id, list);
    } else if (rule.action === "hide_question") {
      const list = hideRulesByTarget.get(rule.target_id) ?? [];
      list.push(rule);
      hideRulesByTarget.set(rule.target_id, list);
    } else if (rule.action === "skip_to_section") {
      if (evaluateRule(rule, answers)) {
        skipToSectionId = rule.target_id;
      }
    }
  }

  const visibleQuestionIds = new Set<string>();
  for (const q of questions) {
    const showRules = showRulesByTarget.get(q.id);
    const hideRules = hideRulesByTarget.get(q.id);

    let visible = true;
    if (showRules && showRules.length > 0) {
      visible = showRules.some((r) => evaluateRule(r, answers));
    }
    if (visible && hideRules && hideRules.length > 0) {
      if (hideRules.some((r) => evaluateRule(r, answers))) {
        visible = false;
      }
    }
    if (visible) {
      visibleQuestionIds.add(q.id);
    }
  }

  return { visibleQuestionIds, skipToSectionId };
}

export function validateQuestionAnswer(
  q: Question,
  rawValue: AnswerMap[string]
): string | null {
  if (q.type === "statement") return null;

  const isEmpty =
    rawValue === null ||
    rawValue === undefined ||
    (Array.isArray(rawValue) ? rawValue.length === 0 : String(rawValue).trim() === "");

  if (q.required && isEmpty) {
    return "This question is required.";
  }
  if (isEmpty) return null;

  const str = normalizeValue(rawValue);
  const v = q.validation ?? {};

  if (q.type === "email") {
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRe.test(str)) return "Please enter a valid email address.";
  }

  if (q.type === "phone") {
    const digits = str.replace(/\D/g, "");
    if (digits.length < 7) return "Please enter a valid phone number.";
  }

  if (q.type === "number") {
    const num = Number(str);
    if (Number.isNaN(num)) return "Please enter a valid number.";
    if (v.min !== null && v.min !== undefined && num < v.min) {
      return `Value must be at least ${v.min}.`;
    }
    if (v.max !== null && v.max !== undefined && num > v.max) {
      return `Value must be at most ${v.max}.`;
    }
  }

  if (q.type === "short_text" || q.type === "long_text") {
    if (v.minLength && str.length < v.minLength) {
      return `Please enter at least ${v.minLength} characters.`;
    }
    if (v.maxLength && str.length > v.maxLength) {
      return `Maximum ${v.maxLength} characters allowed.`;
    }
  }

  return null;
}

export function getNextSectionIndex(
  sections: FormSection[],
  currentIndex: number,
  currentSectionQuestions: Question[],
  rules: ConditionalRule[],
  answers: AnswerMap
): number {
  const currentQIds = new Set(currentSectionQuestions.map((q) => q.id));
  for (const rule of rules) {
    if (
      rule.action === "skip_to_section" &&
      currentQIds.has(rule.source_question_id) &&
      evaluateRule(rule, answers)
    ) {
      const targetIdx = sections.findIndex((s) => s.id === rule.target_id);
      if (targetIdx > currentIndex) {
        return targetIdx;
      }
    }
  }
  return currentIndex + 1;
}
