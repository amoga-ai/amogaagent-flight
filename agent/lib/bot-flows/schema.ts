// Shape of a botflow JSON file and the runner state. Runtime-neutral: no Eve or AI SDK imports.

export type Option = {
  id: string;
  label: string;
  style?: "primary" | "danger" | "default";
};

type Base = {
  id: string;     // unique inside the flow
  next?: string;  // step id to go to next; default is the next step in the list; "end" stops
};

export type AskStep = Base & {
  type: "ask";
  prompt: string;      // can use {{var}}
  save: string;        // var name to store the answer in
  options?: Option[];  // no options = free text answer
};

export type ApprovalStep = Base & {
  type: "approval";
  prompt: string;
  options?: Option[];  // default: Approve / Cancel
  onDeny?: string;     // step id if denied; default "end"
};

export type ActionStep = Base & {
  type: "action";
  action: string;                   // name of a function in agent/actions
  input?: Record<string, unknown>;  // values can use {{var}}
  save?: string;                    // var name for the result
};

export type CardStep = Base & {
  type: "card";
  card: string;  // card id drawn by the chat's UI registry
  data: string;  // var name holding the card data
};

export type MessageStep = Base & {
  type: "message";
  text: string;  // can use {{var}}
};

export type BranchStep = Base & {
  type: "branch";
  when: { var: string; equals: unknown; goto: string }[];
  else?: string;  // step id if nothing matches; default is the next step
};

export type SubflowStep = Base & {
  type: "subflow";
  flow: string;  // id of another botflow; returns here when it ends
};

export type Step =
  | AskStep
  | ApprovalStep
  | ActionStep
  | CardStep
  | MessageStep
  | BranchStep
  | SubflowStep;

export type BotFlow = {
  id: string;
  title: string;
  trigger?: string[];  // user messages that start this flow (e.g. "Leave approval")
  main?: boolean;      // shown as a start button on the welcome screen
  steps: Step[];
};

// What the runner carries between clicks (inside the signed token).
export type FlowState = {
  flow: string;                       // current flow id
  step: string;                       // step waiting for an answer
  vars: Record<string, unknown>;      // saved answers and action results
  stack: { flow: string; step: string }[];  // where to return after a subflow
};