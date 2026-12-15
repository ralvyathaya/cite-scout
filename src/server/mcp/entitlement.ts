import { paidAccess, userPlan } from '../v2/read-model';

export interface McpEntitlement {
  plan: { id: string; name: string } | null;
  paid: boolean;
  allowed: boolean;
  reasons: string[];
}

/** MCP uses the same paid-access and plan rules as the dashboard. */
export async function mcpEntitlement(
  env: CloudflareBindings,
  userId: string,
): Promise<McpEntitlement> {
  const [plan, paid] = await Promise.all([userPlan(env, userId), paidAccess(env, userId)]);
  const reasons: string[] = [];
  if (!paid) reasons.push(plan ? 'SUBSCRIPTION_NOT_ACTIVE' : 'NO_ACTIVE_PLAN');
  return {
    plan: plan ? { id: plan.id, name: plan.name } : null,
    paid,
    allowed: paid,
    reasons,
  };
}
