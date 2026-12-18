import sql from "mssql";
import { getPool } from "./gameStatuses";
import type { ControlReport } from "./controlCenter";

export async function listControlReports(): Promise<ControlReport[]> {
    const pool = await getPool();
    const result = await pool.request().query(
        "SELECT SourceId AS sourceId, Status AS status, ObservedAt AS observedAt, Summary AS summary, Action AS action FROM dbo.ControlReport"
    );
    return result.recordset.map(row => ({ ...row, observedAt: new Date(row.observedAt).toISOString() })) as ControlReport[];
}

// One record per source. Old events and retried duplicate events cannot overwrite a newer result.
export async function saveControlReport(report: ControlReport): Promise<boolean> {
    const pool = await getPool();
    const result = await pool.request()
        .input("source", sql.NVarChar(64), report.sourceId)
        .input("status", sql.NVarChar(16), report.status)
        .input("observedAt", sql.DateTime2, new Date(report.observedAt))
        .input("summary", sql.NVarChar(2000), report.summary)
        .input("action", sql.NVarChar(500), report.action)
        .query(`
            MERGE dbo.ControlReport WITH (HOLDLOCK) AS target
            USING (SELECT @source AS SourceId) AS incoming
            ON target.SourceId = incoming.SourceId
            WHEN MATCHED AND @observedAt > target.ObservedAt THEN
                UPDATE SET Status = @status, ObservedAt = @observedAt, Summary = @summary, Action = @action
            WHEN NOT MATCHED THEN
                INSERT (SourceId, Status, ObservedAt, Summary, Action)
                VALUES (@source, @status, @observedAt, @summary, @action)
            OUTPUT $action AS operation;
        `);
    return result.recordset.length > 0;
}
