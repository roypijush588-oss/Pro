import type { StudyMode } from "../../types.ts";
import { PRO_GLOBAL_INSTRUCTION, PROMPT_INJECTION_DEFENSE_NOTE } from "./systemInstruction.ts";

export type ProFeature =
  | "summary"
  | "study"
  | "notemaker"
  | "questions"
  | "practice"
  | "revision"
  | "homework"
  | "notes_chat"
  | "flashcards"
  | "exam"
  | "educational"
  | "deep_dive"
  | "general";

export type TaskIntent =
  | "answer"
  | "explain"
  | "teach"
  | "summarize"
  | "solve"
  | "compare"
  | "create"
  | "verify"
  | "revise"
  | "quiz";

export type SubjectDomain =
  | "mathematics"
  | "physical_science"
  | "life_science"
  | "geography"
  | "history"
  | "civics"
  | "economics"
  | "language_grammar"
  | "literature"
  | "writing"
  | "general";

export type ResponseDepth =
  | "direct"
  | "standard"
  | "detailed"
  | "step_by_step"
  | "interactive";

export type StudyToolMode = "auto" | "roadmap" | "quiz" | "solver" | "explain";

export type SourceMode = "provided_source" | "web_research" | "model_knowledge" | "mixed";

export interface ClassifyRequestInput {
  feature: ProFeature;
  text: string;
  hasImage?: boolean;
  hasUrl?: boolean;
  hasFileAttachment?: boolean;
  summaryLanguage?: string;
  summaryMode?: string;
  summaryLength?: string;
  studyMode?: StudyMode | string;
  hasActiveRoadmap?: boolean;
  selectedTool?: StudyToolMode;
}

export interface RequestClassification {
  feature: ProFeature;
  taskIntent: TaskIntent;
  subject: SubjectDomain;
  depth: ResponseDepth;
  sourceMode: SourceMode;
  selectedTool: StudyToolMode;
  isBroadTeachRequest: boolean;
  exactCount?: number;
  requestedCategories: string[];
  excludedCategories: string[];
  languageHint: string;
  explicitLanguageForced: boolean;
  bilingualRequested: boolean;
  strictSourceOnly: boolean;
  wantsVisualOrTable: boolean;
  wantsImageRetrieval: boolean;
  wantsMultipleImages: boolean;
}

const BENGALI_CHAR_RE = /[\u0980-\u09FF]/;
const HINDI_CHAR_RE = /[\u0900-\u097F]/;

function detectLanguageHint(
  text: string,
  explicitLanguage?: string
): { languageHint: string; explicitLanguageForced: boolean; bilingualRequested: boolean } {
  const lower = text.toLowerCase();
  const bilingualRequested =
    /\bbilingual\b|\bin brackets\b|\bin parentheses\b|\benglish terms?\b|\bwith english\b|পাশে ইংরেজি|ইংরেজি টার্ম/.test(
      lower
    );

  const trimmedExplicit = explicitLanguage?.trim();
  const isAutoExplicit = !trimmedExplicit || /^(?:auto|same as source)$/i.test(trimmedExplicit);
  if (!isAutoExplicit) {
    return {
      languageHint: trimmedExplicit,
      explicitLanguageForced: true,
      bilingualRequested,
    };
  }

  if (/\b(?:in|using)\s+bengali\b|\bbangla\b|বাংলায়|বাংলাতে/i.test(text) || BENGALI_CHAR_RE.test(text)) {
    return {
      languageHint: "Bengali",
      explicitLanguageForced: false,
      bilingualRequested: bilingualRequested || /[a-zA-Z]{3,}/.test(text),
    };
  }

  if (/\b(?:in|using)\s+hindi\b|हिंदी\s*में/i.test(text) || HINDI_CHAR_RE.test(text)) {
    return {
      languageHint: "Hindi",
      explicitLanguageForced: false,
      bilingualRequested,
    };
  }

  return {
    languageHint: "English",
    explicitLanguageForced: false,
    bilingualRequested,
  };
}

export function detectSubjectDomain(text: string): SubjectDomain {
  const lower = text.toLowerCase();

  // Order matters slightly so domain keywords resolve accurately
  if (
    /\b(write an?|draft an?|formal letter|informal letter|application to|notice writing|report writing|essay on|paragraph on)\b/.test(
      lower
    ) ||
    /(পত্র রচনা|আবেদনপত্র|প্রতিবেদন|অনুচ্ছেদ|রচনা লেখ)/.test(text)
  ) {
    return "writing";
  }

  if (
    /\b(math(?:ematics)?|algebra|quadratic|polynomial|equation|inequality|trigonometry|geometry|calculus|derivative|integral|matrix|matrices|determinant|logarithm|probability|permutation|combination|theorem|proof|triangle|circle|hypotenuse|parabola|vector|arithmetic progression|fraction|square root)\b/.test(
      lower
    ) ||
    /\$[^$]*[=^\\frac\\sqrt][^$]*\$|\\(?:frac|sqrt|sum|int|lim|theta|alpha|beta|pi)\b|\b(?:sin|cos|tan|cot|sec|csc|log|ln)\s*\(?[a-z0-9θ]|\b[a-z]\s*\^\s*\d+|\b\d*[a-z]\s*[+\-*/^]\s*\d+[^?\n]*=\s*[^?\n]+/i.test(
      text
    ) ||
    /(দ্বিঘাত|সমীকরণ|ত্রিকোণমিতি|জ্যামিতি|উপপাদ্য|বীজগণিত|ক্যালকুলাস|সমাকলন|অবকলন|ক্ষেত্রফল|আয়তন)/.test(
      text
    )
  ) {
    return "mathematics";
  }

  if (
    /\b(physics|chemistry|newton|velocity|acceleration|momentum|kinetic|potential energy|thermodynamics|entropy|ohm|voltage|current|resistance|circuit|magnetic|refraction|reflection|lens|wavelength|frequency|atom|molecule|mole|molarity|stoichiometry|acid|base|ph\b|oxidation|reduction|redox|periodic table|covalent|ionic)\b/.test(
      lower
    ) ||
    /(পদার্থবিদ্যা|রসায়ন|বল|ত্বরণ|বেগ|ওহম|তড়িৎ|আলোক|প্রতিসরণ|রাসায়নিক|মোল|অ্যাসিড|ক্ষার|জারণ|বিজারণ)/.test(
      text
    )
  ) {
    return "physical_science";
  }

  if (
    /\b(biology|photosynthesis|respiration|mitosis|meiosis|cell|organelle|mitochondria|chloroplast|dna|rna|gene|genetics|ecosystem|food chain|neuron|hormone|enzyme|digestion|circulation|heart|kidney|plant tissue|taxonomy)\b/.test(
      lower
    ) ||
    /(জীববিজ্ঞান|সালোকসংশ্লেষ|শ্বসন|কোষ|মাইটোসিস|মিয়োসিস|জিন|বাস্তুতন্ত্র|হরমোন|উৎসেচক|স্নায়ু|হৃৎপিণ্ড)/.test(
      text
    )
  ) {
    return "life_science";
  }

  if (
    /\b(history|revolution|treaty|empire|dynasty|colonial|independence|revolt|civilization|ancient|medieval|world war|industrial revolution|mughal|maurya|gupta|sepoy mutiny)\b/.test(
      lower
    ) ||
    /(ইতিহাস|বিপ্লব|সাম্রাজ্য|বংশ|চুক্তি|স্বাধীনতা|সিপাহী বিদ্রোহ|মুঘল|মৌর্য|সভ্যতা)/.test(text)
  ) {
    return "history";
  }

  if (
    /\b(geography|climate|monsoon|weathering|erosion|latitude|longitude|plate tectonics|volcano|earthquake|river basin|delta|alluvial|biome|topography|ocean current|soil profile)\b/.test(
      lower
    ) ||
    /(ভূগোল|জলবায়ু|মৌসুমী|অক্ষাংশ|দ্রাঘিমাংশ|বদ্বীপ|নদী|ভূমিকম্প|আগ্নেয়গিরি|মৃত্তিকা|মালভূমি)/.test(
      text
    )
  ) {
    return "geography";
  }

  if (
    /\b(civics|constitution|parliament|democracy|fundamental rights|judiciary|supreme court|legislature|executive|federalism|citizenship|sovereignty|election commission)\b/.test(
      lower
    ) ||
    /(পৌরবিজ্ঞান|সংবিধান|সংসদ|গণতন্ত্র|মৌলিক অধিকার|বিচারবিভাগ|যুক্তরাষ্ট্রীয়)/.test(text)
  ) {
    return "civics";
  }

  if (
    /\b(economics|inflation|deflation|gdp|gnp|demand|supply|elasticity|monopoly|oligopoly|fiscal policy|monetary policy|central bank|opportunity cost|marginal utility)\b/.test(
      lower
    ) ||
    /(অর্থনীতি|মুদ্রাস্ফীতি|চাহিদা|যোগান|একচেটিয়া|বাজেট|জাতীয় আয়)/.test(text)
  ) {
    return "economics";
  }

  if (
    /\b(grammar|tense|passive voice|active voice|direct speech|indirect speech|narration|preposition|conjunction|clause|syntax|gerund|participle|punctuation|parts of speech)\b/.test(
      lower
    ) ||
    /(ব্যাকরণ|সন্ধি|সমাস|কারক|বিভক্তি|কাল|বাচ্য|পদ পরিবর্তন)/.test(text)
  ) {
    return "language_grammar";
  }

  if (
    /\b(poem|poetry|stanza|sonnet|metaphor|simile|alliteration|symbolism|protagonist|theme of|literary device|character sketch|narrator|chapter summary)\b/.test(
      lower
    ) ||
    /(কবিতা|উপন্যাস|গল্প|সাহিত্য|অলংকার|চরিত্র বিশ্লেষণ)/.test(text)
  ) {
    return "literature";
  }

  return "general";
}

function detectQuestionConstraints(text: string): {
  exactCount?: number;
  requestedCategories: string[];
  excludedCategories: string[];
} {
  const lower = text.toLowerCase();
  const countMatch = lower.match(
    /\b(\d{1,3})\s*(?:total\s*)?(?:questions?|mcqs?|multiple[- ]choice|flashcards?|cards?|problems?|items?|টি প্রশ্ন|টা প্রশ্ন)\b/
  );
  const rawCount = countMatch ? Number(countMatch[1]) : undefined;
  const exactCount =
    rawCount && Number.isFinite(rawCount) && rawCount >= 1 && rawCount <= 100
      ? rawCount
      : undefined;

  const requestedCategories: string[] = [];
  const excludedCategories: string[] = [];

  if (/\bmcq(?:s)?\s*only\b|\bonly\s*mcq(?:s)?\b|\bonly\s*multiple\s*choice\b/.test(lower)) {
    requestedCategories.push("mcq");
  } else {
    if (/\bmcq|multiple[- ]choice\b/.test(lower)) requestedCategories.push("mcq");
    if (/\bvery short|vsa\b/.test(lower)) requestedCategories.push("vsa");
    if (/\bshort answer|\bsa\b/.test(lower)) requestedCategories.push("sa");
    if (/\blong answer|\bessay|\bla\b/.test(lower)) requestedCategories.push("la");
    if (/\bfill in the blank|\bfib\b/.test(lower)) requestedCategories.push("fib");
  }

  if (/\bno short answer|\bwithout short answer|\bexclude short answer/.test(lower)) {
    excludedCategories.push("sa");
  }
  if (/\bno long answer|\bwithout long answer|\bexclude long answer/.test(lower)) {
    excludedCategories.push("la");
  }
  if (/\bno fill in the blank|\bwithout fill in the blank/.test(lower)) {
    excludedCategories.push("fib");
  }
  if (/\bno mcq|\bwithout mcq/.test(lower)) {
    excludedCategories.push("mcq");
  }

  return { exactCount, requestedCategories, excludedCategories };
}

export function isBroadTeachingPrompt(text: string, hasAttachments = false): boolean {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  if (!trimmed) return false;

  // Simple factual/direct doubt patterns should NOT spawn a roadmap
  if (
    /^(?:what is|what are|who is|who was|when did|where is|define|give the formula for|state)\b/i.test(
      trimmed
    ) &&
    !/\b(from basics|from scratch|from zero|roadmap|full chapter|step by step)\b/i.test(lower)
  ) {
    return false;
  }

  const explicitTeachPhrases =
    /\b(teach me|start teaching|explain .* from (?:the )?(?:basics|scratch|zero|beginning)|walk me through|learn .* from scratch|guide me through|step[- ]by[- ]step(?: course| guide| lesson)?|roadmap|learning plan|full chapter)\b/i.test(
      lower
    ) ||
    /(আমাকে .* শেখাও|এটা শেখাও|শুরু থেকে .* শেখাও|প্রথম থেকে বোঝাও|রোডম্যাপ|ধাপে ধাপে)/.test(trimmed);

  if (explicitTeachPhrases) {
    return true;
  }

  if (hasAttachments && /\b(teach|explain this page|teach me this)\b/i.test(lower)) {
    return true;
  }

  return false;
}

export function classifyStudyRequest(input: ClassifyRequestInput): RequestClassification {
  const text = input.text.trim();
  const lower = text.toLowerCase();
  const hasAttachments = Boolean(input.hasImage || input.hasUrl || input.hasFileAttachment);
  const selectedTool: StudyToolMode = input.selectedTool ?? "auto";

  const subject = detectSubjectDomain(text);
  const { languageHint, explicitLanguageForced, bilingualRequested } = detectLanguageHint(
    text,
    input.summaryLanguage
  );
  const { exactCount, requestedCategories, excludedCategories } = detectQuestionConstraints(text);
  const explicitBroadTeach = isBroadTeachingPrompt(text, hasAttachments);
  const broadTeach =
    selectedTool === "roadmap"
      ? Boolean(text || hasAttachments)
      : explicitBroadTeach;

  const strictSourceOnly =
    input.feature === "notes_chat" ||
    /\b(only (?:use|from) (?:the |this )?(?:source|text|notes|page|image|pdf)|do not add outside|strictly based on)\b/i.test(
      lower
    );

  // Determine TaskIntent
  let taskIntent: TaskIntent = "explain";
  if (input.feature === "summary") {
    taskIntent = "summarize";
  } else if (input.feature === "homework") {
    taskIntent = /\b(check my|is this correct|find the mistake)\b/i.test(lower) ? "verify" : "solve";
  } else if (input.feature === "revision") {
    taskIntent = "revise";
  } else if (input.feature === "practice" || input.feature === "exam") {
    taskIntent = "quiz";
  } else if (
    input.feature === "notemaker" ||
    input.feature === "questions" ||
    input.feature === "flashcards" ||
    input.feature === "educational" ||
    input.feature === "deep_dive"
  ) {
    taskIntent = "create";
  } else if (input.feature === "study" && selectedTool === "quiz") {
    taskIntent = "quiz";
  } else if (input.feature === "study" && selectedTool === "solver") {
    taskIntent = "solve";
  } else if (input.feature === "study" && selectedTool === "explain") {
    taskIntent = "explain";
  } else if (input.feature === "study" && selectedTool === "roadmap") {
    taskIntent = "teach";
  } else if (/\b(check my|is my answer|is this right|is this correct|find the error|verify)\b/i.test(lower)) {
    taskIntent = "verify";
  } else if (broadTeach) {
    taskIntent = "teach";
  } else if (/\b(compare|difference between|distinguish between|contrast|vs\.?)\b/i.test(lower)) {
    taskIntent = "compare";
  } else if (
    /\b(solve|calculate|compute|evaluate|find the value|prove that|factorize|simplify)\b/i.test(lower)
  ) {
    taskIntent = "solve";
  } else if (/^(?:what is|what are|who is|who was|when did|where is|define)\b/i.test(lower)) {
    taskIntent = "answer";
  } else if (/\b(why|how does|how do|explain)\b/i.test(lower)) {
    taskIntent = "explain";
  } else if (input.feature === "study" && input.hasActiveRoadmap) {
    taskIntent = "teach";
  }

  // Determine ResponseDepth
  let depth: ResponseDepth = "standard";
  if (
    /\b(short|brief|concise|in one line|in two sentences|only key points)\b/i.test(lower) ||
    input.summaryMode === "Key points only" ||
    input.summaryLength === "25%"
  ) {
    depth = "direct";
  } else if (
    /\b(detailed|in depth|comprehensive|complete notes|full explanation|everything about)\b/i.test(
      lower
    ) ||
    input.feature === "deep_dive" ||
    input.studyMode === "DeepDive" ||
    input.summaryLength === "75%"
  ) {
    depth = "detailed";
  } else if (taskIntent === "solve" || /\b(step[- ]by[- ]step|derivation|proof)\b/i.test(lower)) {
    depth = "step_by_step";
  } else if (taskIntent === "teach" || taskIntent === "quiz" || input.feature === "practice") {
    depth = "interactive";
  } else if (taskIntent === "answer") {
    depth = "direct";
  }

  const sourceMode: SourceMode =
    input.hasUrl && !text && !input.hasImage
      ? "web_research"
      : strictSourceOnly || input.hasImage || input.hasFileAttachment || text.length > 260
        ? "provided_source"
        : hasAttachments
          ? "mixed"
          : "model_knowledge";

  const wantsVisualOrTable =
    taskIntent === "compare" ||
    /\b(table|diagram|flowchart|chart|timeline|comparison|তালিকা|ছক)\b/i.test(lower);

  const explicitImageRequest =
    /\b(show (?:me )?(?:an? |some |multiple |\d+ )?(?:images?|pictures?|photos?|diagrams?|illustrations?|figures?|maps?)|images? of|diagrams? of|pictures? of|photos? of|labeled diagram|labelled diagram|visual(?:ize|s)?)\b/i.test(
      lower
    ) ||
    /(ছবি|ছবিগুলো|চিত্র|চিত্রগুলো|ডায়াগ্রাম|নকশা|মানচিত্র)\s*(?:দেখাও|দাও|সহ|দিয়ে)?/.test(text);

  const visualTopicSignal =
    ((subject === "life_science" || subject === "geography" || subject === "physical_science" || subject === "history") &&
      /\b(structure|anatomy|internal|parts of|organelle|mitochondria|mitochondrion|chloroplast|cell|heart|brain|kidney|nephron|neuron|lungs|liver|skeleton|digestive|respiratory|circulatory|nervous system|photosynthesis|dna|rna|chromosome|mitosis|meiosis|flower|leaf|stomata|eye|ear|volcano|earthquake|delta|glacier|river|mountain|plateau|ocean|solar system|planet|eclipse|prism|lens|mirror|refraction|reflection|magnet|circuit|motor|generator|microscope|telescope|atom|molecule|water cycle|carbon cycle|nitrogen cycle|taj mahal|pyramid|eiffel|monument|empire|map)\b/i.test(
        lower
      )) ||
    /\b(black hole|galaxy|milky way|constellation|continent|rainforest|coral reef|ecosystem|food web|food chain|human body)\b/i.test(
      lower
    ) ||
    /(গঠন|অঙ্গ|কোষ|মাইটোকন্ড্রিয়া|ক্লোরোপ্লাস্ট|হৃৎপিণ্ড|মস্তিষ্ক|বৃক্ক|নেফ্রন|নিউরন|ফুসফুস|সালোকসংশ্লেষ|শ্বসন|পরিপাক|আগ্নেয়গিরি|বদ্বীপ|সৌরজগৎ|গ্রহণ|প্রিজম|লেন্স|তড়িৎ|চুম্বক|অণু|পরমাণু|তাজমহল|মানচিত্র)/.test(
      text
    );

  const wantsImageRetrieval =
    explicitImageRequest ||
    (visualTopicSignal &&
      selectedTool !== "quiz" &&
      !/^(?:calculate|compute|solve|evaluate|find the value)\b/i.test(lower));

  const wantsMultipleImages =
    wantsImageRetrieval &&
    (/\b(images|pictures|photos|diagrams|illustrations|examples|types of|kinds of|stages|phases|compare|difference between|contrast|vs\.?)\b/i.test(
      lower
    ) ||
      /(ছবিগুলো|চিত্রগুলো|পার্থক্য|তুলনা|ধরন|প্রকারভেদ|ধাপগুলো)/.test(text));

  return {
    feature: input.feature,
    taskIntent,
    subject,
    depth,
    sourceMode,
    selectedTool,
    isBroadTeachRequest: broadTeach,
    exactCount,
    requestedCategories,
    excludedCategories,
    languageHint,
    explicitLanguageForced,
    bilingualRequested,
    strictSourceOnly,
    wantsVisualOrTable,
    wantsImageRetrieval,
    wantsMultipleImages,
  };
}

export function getSubjectTemplateGuidance(
  subject: SubjectDomain,
  intent: TaskIntent
): string {
  switch (subject) {
    case "mathematics":
      if (intent === "solve" || intent === "verify") {
        return `SUBJECT STRUCTURE (MATHEMATICS — PROBLEM SOLVING):
Organize logically using only relevant parts:
1. **Given & Find** (restate values accurately; note domain restrictions or assumptions)
2. **Method / Formula** (state theorem/formula and symbol meanings)
3. **Step-by-Step Solution** (one clear operation per step; preserve signs, brackets, fractions, and units)
4. **Final Answer** (clearly marked, exact form + rounded value if asked)
5. **Quick Verification** (substitute back or check units/domain; mention a likely trap only if helpful).`;
      }
      return `SUBJECT STRUCTURE (MATHEMATICS — CONCEPT):
Present Definition & Conditions -> Key Formula(s) in $...$/$$...$$ with symbol meanings -> Geometric/Intuitive Idea -> Worked Example -> Common Pitfall or Restriction.`;

    case "physical_science":
      return `SUBJECT STRUCTURE (PHYSICAL SCIENCE — PHYSICS/CHEMISTRY):
Adapt order to task: Law/Principle Statement -> Plain Meaning -> Validity Conditions -> Mechanism / Balanced Equations -> Formula & SI Units of each symbol -> Worked Numerical (Given -> Formula -> Substitution -> Result + Unit) or Applications & Limitations.`;

    case "life_science":
      return `SUBJECT STRUCTURE (LIFE SCIENCE / BIOLOGY):
Connect Structure & Function cleanly: Definition & Biological Context -> Parts/Components -> Function of each part -> Ordered Causal/Cycle Steps (Inputs -> Process -> Outputs) -> Examples & Key Differences. Do NOT force mathematics problem headers here.`;

    case "geography":
      return `SUBJECT STRUCTURE (GEOGRAPHY):
Overview/Definition -> Spatial Context (where it occurs) -> Controlling Factors / Causes -> Formation Sequence -> Resulting Patterns & Real Examples -> Compact Mobile-Friendly Comparison Table if comparing regions/types. Never invent coordinates or statistics.`;

    case "history":
      return `SUBJECT STRUCTURE (HISTORY):
Background & Period -> Key Place & People/Groups -> Long-Term vs Immediate Causes -> Triggering Event -> Chronological Events -> Immediate & Long-Term Consequences -> Historical Significance (note differing interpretations if relevant). Never invent dates or quotes.`;

    case "civics":
      return `SUBJECT STRUCTURE (CIVICS / POLITICAL SCIENCE):
Definition & Constitutional/Institutional Context -> Core Principles -> Structure & Powers/Roles -> How Process Works -> Rights, Safeguards & Limitations -> Concrete Case/Example.`;

    case "economics":
      return `SUBJECT STRUCTURE (ECONOMICS):
Economic Definition -> Core Intuition -> Actors & Assumptions -> Mechanism/Relationship (with formula/table only if clarifying) -> Real Example -> Trade-offs & Limitations (keep correlation vs causation and nominal vs real distinct).`;

    case "language_grammar":
      return `SUBJECT STRUCTURE (LANGUAGE & GRAMMAR):
Rule / Concept -> Structure / Form -> When & Why Used -> Correct Examples -> Common Incorrect Form & Correction -> Exceptions -> Brief Practice if helpful.`;

    case "literature":
      return `SUBJECT STRUCTURE (LITERATURE / PROSE / POETRY):
Work & Context (only if supplied or certain) -> Plain Overview -> Situation / Events -> Themes & Characters -> Imagery / Symbols / Literary Devices -> Text-Supported Interpretation. Do not fabricate quotes.`;

    case "writing":
      return `SUBJECT STRUCTURE (WRITING TASK):
Deliver the complete requested draft FIRST in the exact convention (letter/report/notice/essay/paragraph) matching audience, tone, and length — do not precede it with writing advice.`;

    case "general":
    default:
      if (intent === "compare") {
        return `STRUCTURE (COMPARISON):
State the central distinction in 1–2 sentences first, then present a clean compact Markdown comparison table with clear criteria (mobile-friendly column widths), followed by brief key takeaways.`;
      }
      if (intent === "answer") {
        return `STRUCTURE (DIRECT ANSWER):
Give the exact answer immediately in the opening sentence, followed only by essential context or an example if genuinely helpful.`;
      }
      return `STRUCTURE (ADAPTIVE EXPLANATION):
Order logically by content: Core Idea -> Necessary Terms/Prerequisites -> Mechanism or Reasoning (Why/How) -> Concrete Example -> Exceptions/Takeaway. Include only sections that add value.`;
  }
}

export function buildFeaturePromptPrefix(classification: RequestClassification): string {
  const constraints: string[] = [];

  if (classification.explicitLanguageForced) {
    constraints.push(
      classification.bilingualRequested
        ? `STRICT OUTPUT LANGUAGE: Write your ENTIRE response strictly in ${classification.languageHint} (keeping technical terms consistent using **native term (English term)** notation), EVEN IF the user's prompt, command, or source text is written in English or another language.`
        : `STRICT OUTPUT LANGUAGE: Write your ENTIRE response strictly in ${classification.languageHint} (all headings, explanations, questions, answer options, answers, summaries, flashcards, and labels), EVEN IF the user's prompt, command, or source material is written in English or another language.`
    );
  } else if (classification.languageHint !== "English" || classification.bilingualRequested) {
    constraints.push(
      classification.bilingualRequested
        ? `Language requirement: Write explanations clearly in ${classification.languageHint} and keep technical terms consistent using **native term (English term)** notation.`
        : `Language requirement: Respond consistently in ${classification.languageHint}.`
    );
  }

  if (classification.exactCount) {
    constraints.push(
      `Quantity constraint: Generate EXACTLY ${classification.exactCount} items unless the caller schema requires splitting across requested categories totaling ${classification.exactCount}.`
    );
  }

  if (classification.requestedCategories.length > 0) {
    constraints.push(
      `Included question types: Strictly include ONLY [${classification.requestedCategories.join(", ")}].`
    );
  }

  if (classification.excludedCategories.length > 0) {
    constraints.push(
      `Excluded question types: Strictly EXCLUDE [${classification.excludedCategories.join(", ")}].`
    );
  }

  if (classification.strictSourceOnly) {
    constraints.push(
      "Source-only rule: Ground claims in the supplied source first. If something is absent from the source, explicitly state that it is not in the source before offering clearly labeled external context."
    );
  }

  const subjectGuidance = getSubjectTemplateGuidance(
    classification.subject,
    classification.taskIntent
  );

  return [
    PRO_GLOBAL_INSTRUCTION,
    PROMPT_INJECTION_DEFENSE_NOTE,
    `DETECTED CONTEXT: feature=${classification.feature} | intent=${classification.taskIntent} | subject=${classification.subject} | depth=${classification.depth} | source=${classification.sourceMode}`,
    subjectGuidance,
    ...(constraints.length > 0 ? [`EXPLICIT CONSTRAINTS:\n- ${constraints.join("\n- ")}`] : []),
  ].join("\n\n");
}
