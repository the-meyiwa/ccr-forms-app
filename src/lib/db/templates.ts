import type { CollectionMode, DefaultInterface, QuestionType } from "@/types/domain";

export interface ResearchTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  collection_mode: CollectionMode;
  default_interface: DefaultInterface;
  target_respondent_group: string;
  conversation_tone: "neutral_academic" | "warm_empathetic" | "concise_direct" | "exploratory";
  objectives: Array<{ title: string; description: string }>;
  dimensions: Array<{
    name: string;
    description: string;
    priority: "required" | "optional" | "exploratory";
    exploration_prompts: string[];
  }>;
  sections: Array<{
    title: string;
    description: string;
    questions: Array<{
      type: QuestionType;
      title: string;
      description?: string;
      placeholder?: string;
      required?: boolean;
      options?: string[];
      validation?: Record<string, unknown>;
    }>;
  }>;
}

export const RESEARCH_TEMPLATES: ResearchTemplate[] = [
  {
    id: "tpl-student-academic",
    name: "Academic Performance & Learning Barriers",
    category: "Higher Education",
    description:
      "Mixed-mode research template exploring teaching clarity, study routines, resource access, and external pressures.",
    collection_mode: "both",
    default_interface: "conversational",
    target_respondent_group: "Undergraduate or postgraduate students",
    conversation_tone: "warm_empathetic",
    objectives: [
      {
        title: "Diagnose core academic friction points",
        description: "Separate lecture comprehension barriers from study habits and personal constraints.",
      },
      {
        title: "Assess academic support utilization",
        description: "Identify why students use or skip tutoring, office hours, and study spaces.",
      },
    ],
    dimensions: [
      {
        name: "Study Habits & Self-Regulation",
        description: "Weekly study consistency, exam preparation triggers, and study strategies.",
        priority: "required",
        exploration_prompts: ["How do you usually prepare for assessments?"],
      },
      {
        name: "Teaching Quality & Pacing",
        description: "Lecture clarity, pacing, worked examples, and assessment alignment.",
        priority: "required",
        exploration_prompts: ["What part of lectures is hardest to follow?"],
      },
      {
        name: "Learning Resources & Support",
        description: "Office hours, textbooks, study spaces, and peer groups.",
        priority: "optional",
        exploration_prompts: ["Which campus resources have been most helpful?"],
      },
    ],
    sections: [
      {
        title: "Course Experience",
        description: "Core indicators of your academic term.",
        questions: [
          {
            type: "linear_scale",
            title: "How manageable has your coursework felt this term?",
            required: true,
            validation: { scaleMin: 1, scaleMax: 5, scaleMinLabel: "Overwhelming", scaleMaxLabel: "Very manageable" },
          },
          {
            type: "single_choice",
            title: "Which factor most affects your grades?",
            required: true,
            options: [
              "Lecture pacing & clarity",
              "Time management & study habits",
              "Work or personal commitments",
              "Assessment alignment",
            ],
          },
          {
            type: "long_text",
            title: "Describe one specific moment when you felt stuck in a course.",
            placeholder: "What happened and what did you try?",
          },
        ],
      },
    ],
  },
  {
    id: "tpl-product-churn",
    name: "Customer Churn & Onboarding Interview",
    category: "Product Research",
    description:
      "Conversational exit and onboarding study that uncovers unmet expectations, workflow friction, and switching triggers.",
    collection_mode: "conversational_only",
    default_interface: "conversational",
    target_respondent_group: "Recent sign-ups or churned customers",
    conversation_tone: "concise_direct",
    objectives: [
      {
        title: "Identify activation and value-realization blockers",
        description: "Understand where new users stall before achieving their intended outcome.",
      },
    ],
    dimensions: [
      {
        name: "Initial Goal & Expectation",
        description: "The job the user hired the product to accomplish.",
        priority: "required",
        exploration_prompts: ["What problem were you hoping to solve when you signed up?"],
      },
      {
        name: "Workflow Friction",
        description: "Specific moments of confusion, missing integrations, or setup blockers.",
        priority: "required",
        exploration_prompts: ["Where did the setup process slow you down?"],
      },
      {
        name: "Alternatives & Switching Cost",
        description: "What tool or manual process they use instead.",
        priority: "optional",
        exploration_prompts: ["How are you handling this workflow today?"],
      },
    ],
    sections: [
      {
        title: "Product Feedback",
        description: "Fallback structured form questions.",
        questions: [
          {
            type: "short_text",
            title: "What was your primary goal when trying the product?",
            required: true,
          },
          {
            type: "rating",
            title: "How smooth was your onboarding experience?",
            required: true,
            validation: { ratingMax: 5 },
          },
          {
            type: "long_text",
            title: "What prevented you from continuing?",
            required: true,
          },
        ],
      },
    ],
  },
  {
    id: "tpl-clinical-patient",
    name: "Patient Care Access & Follow-up Study",
    category: "Healthcare & Public Policy",
    description:
      "Structured intake plus optional conversational reflection on appointment access, communication clarity, and care continuity.",
    collection_mode: "both",
    default_interface: "form",
    target_respondent_group: "Outpatient clinic visitors",
    conversation_tone: "warm_empathetic",
    objectives: [
      {
        title: "Evaluate appointment scheduling and wait-time barriers",
        description: "Understand logistical and communication hurdles in outpatient follow-up.",
      },
    ],
    dimensions: [
      {
        name: "Scheduling & Access",
        description: "Ease of booking, travel, and wait times.",
        priority: "required",
        exploration_prompts: ["How easy was it to schedule your visit?"],
      },
      {
        name: "Provider Communication",
        description: "Clarity of care instructions and feeling heard.",
        priority: "required",
        exploration_prompts: ["Were your next steps explained clearly?"],
      },
    ],
    sections: [
      {
        title: "Visit Experience",
        description: "Anonymous feedback on your recent appointment.",
        questions: [
          {
            type: "date",
            title: "Approximate date of your most recent visit",
            required: false,
          },
          {
            type: "yes_no",
            title: "Did you leave the appointment with clear next steps?",
            required: true,
          },
          {
            type: "linear_scale",
            title: "Overall clarity of provider communication",
            required: true,
            validation: { scaleMin: 1, scaleMax: 5, scaleMinLabel: "Unclear", scaleMaxLabel: "Very clear" },
          },
          {
            type: "long_text",
            title: "What could have made your visit or follow-up easier?",
          },
        ],
      },
    ],
  },
  {
    id: "tpl-employee-pulse",
    name: "Quarterly Team Operations & Culture Survey",
    category: "Workplace Research",
    description:
      "Clean traditional survey measuring focus time, tooling friction, psychological safety, and team priorities.",
    collection_mode: "form_only",
    default_interface: "form",
    target_respondent_group: "Organization team members",
    conversation_tone: "neutral_academic",
    objectives: [
      {
        title: "Track operational friction and team clarity",
        description: "Monitor quarter-over-quarter changes in focus time and cross-team alignment.",
      },
    ],
    dimensions: [
      {
        name: "Focus & Meeting Load",
        description: "Balance between deep work and synchronous collaboration.",
        priority: "required",
        exploration_prompts: ["Do you have enough uninterrupted time for priority work?"],
      },
      {
        name: "Strategic Clarity",
        description: "Understanding of quarterly goals and ownership.",
        priority: "optional",
        exploration_prompts: ["Are team priorities clear this quarter?"],
      },
    ],
    sections: [
      {
        title: "Operations Check-In",
        description: "All responses are aggregated anonymously.",
        questions: [
          {
            type: "dropdown",
            title: "Department",
            required: true,
            options: ["Engineering", "Product & Design", "Research", "Operations", "Other"],
          },
          {
            type: "rating",
            title: "How clear are your team's priorities this quarter?",
            required: true,
            validation: { ratingMax: 5 },
          },
          {
            type: "multiple_choice",
            title: "Where do you experience the most friction?",
            options: ["Too many meetings", "Unclear specs", "Tooling overhead", "Cross-team dependencies"],
          },
          {
            type: "long_text",
            title: "What is one process improvement leadership should prioritize?",
          },
        ],
      },
    ],
  },
];
