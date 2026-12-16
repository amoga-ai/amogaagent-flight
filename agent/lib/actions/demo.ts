// Demo action for the template's demo botflow. Pretends to create a leave request.
export async function createLeaveRequest(input: Record<string, unknown>) {
  return {
    id: `LR-${Math.floor(100 + Math.random() * 900)}`,
    type: String(input.type ?? ""),
    from: String(input.from ?? ""),
    days: Number(input.days ?? 1),
    status: "pending",
  };
}