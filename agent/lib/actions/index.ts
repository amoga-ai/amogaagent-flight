// Actions registry: the "action" name in a botflow JSON maps to a function here.
import { createLeaveRequest } from "./demo.js";

export type ActionFn = (input: Record<string, unknown>) => Promise<unknown>;

export const actions: Record<string, ActionFn> = {
  createLeaveRequest,
};