import { getDb } from "@/server/db";
import type { ReconcileD1 } from "./reconcile-d1";

export type DcaImportBatchSummary = {
  id: string;
  sourceKind: "file" | "paste";
  importedAt: string;
  totalRows: number;
  updatedRows: number;
  duplicateRows: number;
  conflictRows: number;
  unmatchedRows: number;
  errorRows: number;
  linkedRows: number;
};

const SQL = `SELECT b.id,b.source_kind,b.imported_at,b.total_rows,b.updated_rows,b.duplicate_rows,
    b.conflict_rows,b.unmatched_rows,b.error_rows,COUNT(p.id) AS linked_rows
  FROM dca_transaction_import_batches b
  LEFT JOIN positions p ON p.dca_import_batch_id=b.id AND p.user_id=b.user_id
  WHERE b.user_id=?
  GROUP BY b.id
  ORDER BY b.imported_at DESC,b.id DESC
  LIMIT 12`;

function map(row: {
  id: string; source_kind: "file" | "paste"; imported_at: string; total_rows: number; updated_rows: number;
  duplicate_rows: number; conflict_rows: number; unmatched_rows: number; error_rows: number; linked_rows: number;
}): DcaImportBatchSummary {
  return {
    id: row.id, sourceKind: row.source_kind, importedAt: row.imported_at, totalRows: row.total_rows,
    updatedRows: row.updated_rows, duplicateRows: row.duplicate_rows, conflictRows: row.conflict_rows,
    unmatchedRows: row.unmatched_rows, errorRows: row.error_rows, linkedRows: row.linked_rows,
  };
}

export function listDcaImportBatches(userId: string): DcaImportBatchSummary[] {
  return (getDb().prepare(SQL).all(userId) as Parameters<typeof map>[0][]).map(map);
}

export async function listDcaImportBatchesD1(db: ReconcileD1, userId: string): Promise<DcaImportBatchSummary[]> {
  const [result] = await db.batch([db.prepare(SQL).bind(userId)]);
  return (result.results as Parameters<typeof map>[0][]).map(map);
}

