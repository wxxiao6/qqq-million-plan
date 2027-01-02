// Guard both the initial read and D1's conditional write against a receipt
// arriving while a debit-only correction is open.
export const editableExecution = `user_id IS COALESCE(?,user_id)
  AND EXISTS (SELECT 1 FROM dca_plans d WHERE d.id=positions.dca_plan_id AND d.user_id IS positions.user_id)
  AND NOT EXISTS (SELECT 1 FROM platform_reconciliation_rows r WHERE r.user_id=positions.user_id AND r.position_id=positions.id)`;
