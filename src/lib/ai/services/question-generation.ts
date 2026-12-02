import { z } from "zod";
import { executeStructuredAi, recordAiUsage } from "../provider";

export const generatedProjectBlueprintSchema = z.object({
  title: z.string().min(3),
  description: z.string().min(5),
  collection_mode: z.enum(["form_only", "conversational_only", "both"]).default("both"),
  default_interface: z.enum(["form", "conversational"]).default("conversational"),
  target_respondent_group: z.string().default("Study participants"),
  conversation_tone: z
    .enum(["neutral_academic", "warm_empathetic", "concise_direct", "exploratory"])
    .default("neutral_academic"),
  max_turns: z.number().int().min(3).max(15).default(8),
  completion_criteria: z
    .string()
    .default("Conclude once required research dimensions reach medium or high coverage."),
  objectives: z
    .array(
      z.object({
        title: z.string().min(3),
        description: z.string().default(""),
      })
    )
    .min(1),
  dimensions: z
    .array(
      z.object({
        name: z.string().min(2),
        description: z.string().default(""),
        priority: z.enum(["required", "optional", "exploratory"]).default("required"),
        exploration_prompts: z.array(z.string()).default([]),
      })
    )
    .min(2),
  sections: z
    .array(
      z.object({
        title: z.string().min(2),
        description: z.string().default(""),
        questions: z.array(
          z.object({
            type: z.enum([
              "short_text",
              "long_text",
              "single_choice",
              "multiple_choice",
              "dropdown",
              "number",
              "email",
              "phone",
              "date",
              "time",
              "rating",
              "linear_scale",
              "yes_no",
              "file_upload",
              "statement",
            ]),
            title: z.string().min(3),
            description: z.string().default(""),
            placeholder: z.string().default(""),
            required: z.boolean().default(false),
            options: z.array(z.string()).default([]),
            validation: z.record(z.string(), z.unknown()).default({}),
          })
        ),
      })
    )
    .min(1),
});

export type GeneratedProjectBlueprint = z.infer<typeof generatedProjectBlueprintSchema>;

const followUpSuggestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().min(5),
        rationale: z.string().min(4),
        is_clarification: z.boolean().default(true),
      })
    )
    .min(1),
});

function buildDeterministicBlueprint(prompt: string): GeneratedProjectBlueprint {
  const lower = prompt.toLowerCase();

  if (/\b(student|academic|university|school|grade|study|college|course)\b/.test(lower)) {
    return {
      title: "Student Academic Performance & Learning Experience Study",
      description:
        "Investigating instructional clarity, study habits, resource accessibility, and external challenges affecting student academic outcomes.",
      collection_mode: "both",
      default_interface: "conversational",
      target_respondent_group: "University and college students",
      conversation_tone: "warm_empathetic",
      max_turns: 8,
      completion_criteria:
        "Explore study habits, teaching quality, and personal or resource barriers before concluding.",
      objectives: [
        {
          title: "Identify primary instructional and self-study barriers",
          description:
            "Separate lecture comprehension gaps from time management and exam preparation patterns.",
        },
        {
          title: "Evaluate accessibility of academic resources and support",
          description:
            "Understand how office hours, tutoring, and study environments help or fall short.",
        },
      ],
      dimensions: [
        {
          name: "Study Habits & Exam Preparation",
          description:
            "Weekly study consistency, active recall vs passive review, and deadline urgency.",
          priority: "required",
          exploration_prompts: [
            "How do you usually organize your study time across a typical week?",
          ],
        },
        {
          name: "Teaching Quality & Lecture Pacing",
          description:
            "Clarity of explanations, worked examples, and alignment between lectures and exams.",
          priority: "required",
          exploration_prompts: [
            "When you feel lost in a lecture, what usually causes it?",
          ],
        },
        {
          name: "Academic Resources & Support",
          description:
            "Access to textbooks, office hours, quiet spaces, and peer groups.",
          priority: "optional",
          exploration_prompts: [
            "Which campus or course resources do you rely on most?",
          ],
        },
        {
          name: "Personal & Financial Constraints",
          description:
            "Part-time employment, commuting, or personal obligations competing with coursework.",
          priority: "exploratory",
          exploration_prompts: [
            "Are there outside commitments that regularly compete with your study schedule?",
          ],
        },
      ],
      sections: [
        {
          title: "Academic Context",
          description: "Baseline context about your coursework this term.",
          questions: [
            {
              type: "dropdown",
              title: "Current Academic Level",
              description: "",
              placeholder: "Select level",
              required: true,
              options: ["Year 1", "Year 2", "Year 3", "Year 4+", "Postgraduate"],
              validation: {},
            },
            {
              type: "linear_scale",
              title: "How confident do you feel keeping up with your coursework?",
              description: "1 = Overwhelmed, 5 = Completely in control",
              placeholder: "",
              required: true,
              options: [],
              validation: {
                scaleMin: 1,
                scaleMax: 5,
                scaleMinLabel: "Overwhelmed",
                scaleMaxLabel: "In control",
              },
            },
          ],
        },
        {
          title: "Learning Barriers & Support",
          description: "Specific factors affecting your academic performance.",
          questions: [
            {
              type: "single_choice",
              title: "What is your biggest challenge in performing well academically?",
              description: "",
              placeholder: "",
              required: true,
              options: [
                "Fast lecture pacing or unclear teaching",
                "Inconsistent study habits or procrastination",
                "Exams feel misaligned with class material",
                "Work, commuting, or family commitments",
                "Limited access to tutoring or study resources",
              ],
              validation: {},
            },
            {
              type: "number",
              title: "Average weekly hours spent studying outside lectures",
              description: "",
              placeholder: "e.g. 12",
              required: false,
              options: [],
              validation: { min: 0, max: 80 },
            },
            {
              type: "yes_no",
              title: "Have you attended instructor office hours or tutoring this term?",
              description: "",
              placeholder: "",
              required: true,
              options: [],
              validation: {},
            },
            {
              type: "long_text",
              title:
                "Describe a recent moment you struggled in a course and what would have helped most.",
              description:
                "Concrete examples help distinguish teaching issues from study routines.",
              placeholder: "Share your experience...",
              required: false,
              options: [],
              validation: {},
            },
          ],
        },
      ],
    };
  }

  const cleanedTopic = prompt
    .replace(
      /^(create|build|make|design|i want to create|generate)\s+(a|an)?\s*(survey|form|study|research project|interview)?\s*(about|on|to understand|for)?\s*/i,
      ""
    )
    .trim();
  const titleTopic = cleanedTopic
    ? cleanedTopic.charAt(0).toUpperCase() + cleanedTopic.slice(1, 68)
    : "Custom Research Study";

  return {
    title:
      titleTopic.endsWith("Study") || titleTopic.endsWith("Survey")
        ? titleTopic
        : `${titleTopic} Study`,
    description: `Structured mixed-mode research project designed to explore respondent experiences, challenges, and actionable improvements regarding: ${cleanedTopic || prompt}.`,
    collection_mode: "both",
    default_interface: "form",
    target_respondent_group: "Relevant stakeholders and participants",
    conversation_tone: "neutral_academic",
    max_turns: 7,
    completion_criteria:
      "Conclude once core experiences, key friction points, and suggested improvements are explored.",
    objectives: [
      {
        title: `Understand key respondent experiences with ${cleanedTopic || "the topic"}`,
        description: "Capture explicit facts and lived experiences prior to interpretation.",
      },
      {
        title: "Identify recurring friction points and unmet needs",
        description: "Distinguish root causes from surface symptoms.",
      },
    ],
    dimensions: [
      {
        name: "Core Experience & Context",
        description: "Baseline context and current satisfaction.",
        priority: "required",
        exploration_prompts: [
          `How would you describe your recent experience with ${cleanedTopic || "this topic"}?`,
        ],
      },
      {
        name: "Key Challenges & Friction",
        description: "Specific obstacles, breakdowns, or pain points.",
        priority: "required",
        exploration_prompts: ["What has been the single most frustrating obstacle so far?"],
      },
      {
        name: "Suggested Improvements",
        description: "Concrete changes respondents believe would help.",
        priority: "optional",
        exploration_prompts: ["What one change would make the biggest positive difference?"],
      },
    ],
    sections: [
      {
        title: "Overview & Rating",
        description: "Quick baseline indicators.",
        questions: [
          {
            type: "linear_scale",
            title: "Overall, how satisfied are you with your current experience?",
            description: "1 = Very dissatisfied, 5 = Very satisfied",
            placeholder: "",
            required: true,
            options: [],
            validation: {
              scaleMin: 1,
              scaleMax: 5,
              scaleMinLabel: "Very dissatisfied",
              scaleMaxLabel: "Very satisfied",
            },
          },
          {
            type: "single_choice",
            title: "How frequently do you encounter friction in this area?",
            description: "",
            placeholder: "",
            required: true,
            options: ["Daily", "Weekly", "Monthly", "Rarely", "Never"],
            validation: {},
          },
        ],
      },
      {
        title: "Detailed Reflections",
        description: "Specific examples and recommendations.",
        questions: [
          {
            type: "long_text",
            title: "What is the biggest challenge you have experienced recently?",
            description: "Please share a concrete example if possible.",
            placeholder: "Describe what happened...",
            required: true,
            options: [],
            validation: {},
          },
          {
            type: "long_text",
            title: "What practical improvement would have the greatest impact for you?",
            description: "",
            placeholder: "Share your suggestion...",
            required: false,
            options: [],
            validation: {},
          },
        ],
      },
    ],
  };
}

export async function generateResearchBlueprint(
  prompt: string
): Promise<{
  blueprint: GeneratedProjectBlueprint;
  simulated: boolean;
  provider?: string;
  model?: string;
}> {
  const systemPrompt = `You are a senior research methodologist inside CCR Forms (QuestionGenerationService).
Design a balanced, unbiased mixed-mode research project (objectives, dimensions, conversational config, and structured form sections/questions).
Avoid leading questions. Return ONLY valid JSON matching the requested structure.`;

  const live = await executeStructuredAi({
    service: "QuestionGenerationService",
    task: "question_generation",
    systemPrompt,
    userPrompt: `Create a complete CCR Forms research project blueprint for:\n${prompt}\n\nJSON keys: title, description, collection_mode ("form_only"|"conversational_only"|"both"), default_interface ("form"|"conversational"), target_respondent_group, conversation_tone ("neutral_academic"|"warm_empathetic"|"concise_direct"|"exploratory"), max_turns (integer 4-10), completion_criteria, objectives ([{title, description}]), dimensions ([{name, description, priority, exploration_prompts}]), sections ([{title, description, questions: [{type, title, description, placeholder, required, options, validation}]}]).`,
    schema: generatedProjectBlueprintSchema,
    temperature: 0.35,
    maxTokens: 1800,
  });

  if (live) {
    return {
      blueprint: live.data,
      simulated: false,
      provider: live.provider,
      model: live.model,
    };
  }

  recordAiUsage({
    service: "QuestionGenerationService",
    task: "question_generation",
    provider: "demo",
    model: "demo-blueprint-generator",
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    latencyMs: 15,
    simulated: true,
    fallbackUsed: false,
    status: "ok",
    timestamp: new Date().toISOString(),
  });
  return {
    blueprint: buildDeterministicBlueprint(prompt),
    simulated: true,
    provider: "demo",
    model: "demo-blueprint-generator",
  };
}

export async function generateAdaptiveFollowUpQuestions(params: {
  topic: string;
  respondentStatement: string;
  dimensionName?: string;
}): Promise<{
  questions: Array<{ question: string; rationale: string; is_clarification: boolean }>;
  simulated: boolean;
  provider?: string;
  model?: string;
}> {
  const live = await executeStructuredAi({
    service: "QuestionGenerationService",
    task: "question_generation",
    systemPrompt: `Generate 2-3 neutral, non-leading adaptive follow-up questions for a research interview.
Return ONLY JSON: { "questions": [{ "question": string, "rationale": string, "is_clarification": boolean }] }`,
    userPrompt: JSON.stringify(params),
    schema: followUpSuggestionsSchema,
    temperature: 0.4,
    maxTokens: 600,
  });

  if (live) {
    return {
      questions: live.data.questions,
      simulated: false,
      provider: live.provider,
      model: live.model,
    };
  }

  return {
    questions: [
      {
        question:
          "Could you walk through a recent specific example of when that happened?",
        rationale: "Grounds general impressions in verifiable behavioural detail.",
        is_clarification: true,
      },
      {
        question:
          "What change or support would have made the biggest difference in that situation?",
        rationale: "Surfaces respondent-defined improvements without leading.",
        is_clarification: false,
      },
    ],
    simulated: true,
    provider: "demo",
    model: "demo-followup-generator",
  };
}

export const QuestionGenerationService = {
  generateResearchBlueprint,
  generateAdaptiveFollowUpQuestions,
};
