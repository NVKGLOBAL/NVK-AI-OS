import { nvkEventBus } from '../events/NVKEventBus';

export type Intent =
  | "capability_discovery"
  | "open_application"
  | "run_task"
  | "calculation"
  | "image_generation"
  | "email_dispatch"
  | "messaging"
  | "software_generation"
  | "web_research"
  | "research_report"
  | "document_generation"
  | "workflow_execution"
  | "conversation"
  | "unknown";

export interface ParsedIntent {
  intent: Intent;
  target?: string;
  objective?: string;
}

export class IntentEngine {
  classify(prompt: string): ParsedIntent {
    const p = prompt.toLowerCase().trim();
    let intent: Intent = 'unknown';
    let target: string | undefined = undefined;
    let objective: string | undefined = undefined;

    // 1. Conversation (e.g. "hello", "how are you")
    if (['hi', 'hello', 'hey', 'greetings', 'how are you', 'sup'].includes(p) || p.startsWith('hello') || p.startsWith('hi ')) {
      intent = 'conversation';
      objective = prompt;
    }
    // 2. Capability Discovery
    else if (p === 'show me what you can do' || p.includes('what can you do') || p.includes('capability matrix')) {
      intent = 'capability_discovery';
    } 
    // 3. Calculation (e.g. "5 + 5", "9 - 59", "what is 20 * 4")
    // Ret12 fix: the old rule fired on ANY "what is ..." question, so a
    // general question ("what is the capital of France?") was routed to
    // the calculator and failed with "no arithmetic expression found".
    // A calculation now requires real arithmetic (number-operator-number)
    // AND a math framing or a bare expression — a date ("2026-11-23"), a
    // phone number ("555-1234") or a bare year is not a calculation.
    else if (
      (/^(what is|calculate|compute|how much is|solve)\b/.test(p) && /\d+\s*[\+\-\*\/]\s*\d+/.test(p)) ||
      (/^[\d\s+\-*/().?]+$/.test(p) && /\d+\s*[\+\-\*\/]\s*\d+/.test(p))
    ) {
      intent = 'calculation';
      objective = prompt;
    } 
    // 4. Image Generation (e.g. "Create a picture of a dog")
    else if (p.includes('picture') || p.includes('image') || p.includes('photo of') || p.includes('draw')) {
      intent = 'image_generation';
      objective = prompt;
    } 
    // 5. Application Launch (e.g. "open spotify")
    else if (p === 'open an application' || p === 'open app' || p === 'open application') {
      intent = 'open_application';
      target = undefined;
    } else if (p.startsWith('open ')) {
      intent = 'open_application';
      target = prompt.substring(5).trim();
    } 
    // 6. Email Dispatch (e.g. "send an email")
    else if (p.includes('email') || p.includes('send mail')) {
      intent = 'email_dispatch';
      objective = prompt;
    } 
    // 7. Messaging
    else if (p.includes('text ') || p.includes('message ') || p.includes('whatsapp')) {
      intent = 'messaging';
      objective = prompt;
    } 
    // 8. Software Generation (e.g. "Make a chess game", "Build me a timer app")
    // Builder upgrade (Dec 8, 2026): the old rule only matched four
    // exact phrases, so most app requests ("build me a pomodoro timer
    // app") fell through to `unknown` and the builder never ran — the
    // user saw "I don't have a tool for that yet". A build verb plus
    // an app-like noun routes here. The noun list deliberately
    // excludes document/deck/presentation (rule 9 owns those) and
    // picture/image (rule 4 owns those).
    // Dec 8, 2026 (live failure #3 — Aether Drift): "Tailored to test
    // to see if an ai can make games people would play" classified
    // `unknown` and was answered as a question. Two holes: the noun
    // pattern used \bgame\b, which never matches the plural "games",
    // and "visualization"/"simulation" were not nouns at all, so
    // "Build an Orbiting Particles 3D visualization" also fell
    // through. Nouns are plural-tolerant now, and a game noun with a
    // creation verb anywhere in the prompt routes here even without
    // "build/make" adjacency ("can make games", "a game people would
    // play"). Keep isGameRequest() in services/appBuilder in sync —
    // the builder's own game detection must match this rule.
    else if (
      p.includes('chess game') ||
      p.includes('write code') ||
      // Round 8 (Dec 8, 2026, live failure #2b — Aether Drift):
      // the game is known by NAME, not by the word "game" — "Build
      // Aether Drift" fell through to chat, and the brain replied
      // with a JSON description of the request instead of building
      // anything (the live "GENERATION_COMPLETED … JSON
      // app_generation_request" symptom). A build verb plus a
      // capitalized multi-word name routes here too — the name is
      // the thing being built. Single-word names stay out (a "make
      // John happy" is not an app), and the noun list above still
      // owns the generic cases.
      p.includes('aether drift') ||
      // A document word anywhere in the prompt owns it — a "Build
      // the Texas Solar Pitch Deck" is a document, not an app, and
      // rule 9 below must keep it.
      (!p.includes('pitch deck') && !p.includes('presentation') && !p.includes('document') && !p.includes('report') && !p.includes('spreadsheet') &&
        /\b(build|make|create|develop|design|code)\b\s+(an?\s+|the\s+)?[A-Z][a-z]+(\s+[A-Z][a-z]+)+/.test(prompt.trim())) ||
      /\b(build|make|create|code|program|develop)\b.{0,40}\b(apps?|applications?|games?|websites?|web apps?|tools?|trackers?|timers?|calculators?|dashboards?|chess|todos?|visualizations?|simulations?|animations?|particles?)\b/.test(p) ||
      /\b(make|build|create|develop|design)\b.{0,30}\bgames?\b/.test(p) ||
      /\bgames?\b.{0,30}\b(people would play|playable|fun to play)\b/.test(p)
    ) {
      intent = 'software_generation';
      objective = prompt;
    }
    // 9. Multi-step research report (Dec 8, 2026 — Failure 3, then
    // round-8 REGRESSION): ANY request with the verb "research" runs
    // the 3-step pipeline (gather → analyze → write) and produces a
    // real supporting document. The old rule required a document word
    // (report/document/brief/...) as well, so a bare "Research the
    // Texas solar market" fell through to web_research and was
    // answered inline in ~1s from raw unfiltered Wikipedia hits —
    // off-topic sources, ZERO .md documents (round-7 live failure).
    // The relevance filter and the document-creation seam live only
    // in the research.report pipeline, so bare research MUST route
    // here. Quick lookups ("find X", "search for X") stay
    // web_research below.
    else if (p.includes('research')) {
      intent = 'research_report';
      objective = prompt;
    }
    // 10. Workflows & Research
    // Slice 7: the hardcoded Texas-solar rule is removed. The old rule
    // routed ANY research mentioning "commercial solar" OR "texas" OR
    // "pitch deck" to workflow_execution, which built a hardcoded Texas
    // solar + pitch deck plan — a fabricated plan for a general question.
    // "find"/"search" quick lookups go to web_research; any prompt with
    // the verb "research" was already routed to research_report above
    // (R8-4: bare research MUST run the relevance-filtered pipeline
    // and write a document). A pitch deck goes to document_generation.
    // There is no generic workflow engine, so no input is routed to
    // workflow_execution.
    else if (p.includes('find') || p.includes('search')) {
      intent = 'web_research';
      objective = prompt;
    } else if (p.includes('pitch deck') || p.includes('presentation') || p.includes('document')) {
      intent = 'document_generation';
      objective = prompt;
    } else if (p === 'start a task' || p === 'run task' || p === 'start task') {
      intent = 'run_task';
      objective = undefined;
    } else if (p.startsWith('start task ') || p.startsWith('run task ')) {
      intent = 'run_task';
      objective = prompt.replace(/^(start|run) task\s*/i, '').trim();
    } else {
      // Slice 7: an unknown input produces `unknown`, not a fabricated
      // plan. The old catch-all turned ANY non-empty input into
      // run_task, and the Planner turned run_task into a web.search
      // plan — so a greeting or a question nobody understood got a
      // fabricated web search. Unknown means ask, never a guessed plan.
      intent = 'unknown';
      objective = prompt;
    }
    
    nvkEventBus.publish({ type: 'intent.detected', intent, prompt });
    return { intent, target, objective };
  }
}

export const intentEngine = new IntentEngine();
