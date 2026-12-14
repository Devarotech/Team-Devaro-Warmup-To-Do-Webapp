import { RequestError } from "../validation.js";

export function testPush(pool, delivery) {
  return async (req, res) => {
    if (!delivery?.push) throw new RequestError(503, "Push delivery is unavailable.");
    // Record the test before dispatch. A fast browser can confirm it before
    // the push service's HTTP response reaches this process.
    const {
      rows: [device],
    } = await pool.query(
      `
      WITH device AS (
        SELECT id,subscription FROM reminder_channels
        WHERE user_id=$1 AND session_hash=$2 AND kind='push' FOR UPDATE
      ), latest AS (
        INSERT INTO push_tests(channel_id) SELECT id FROM device
        ON CONFLICT(channel_id) DO UPDATE SET receipt_id=excluded.receipt_id,
          requested_at=now(),accepted=NULL,confirmed_at=NULL
        RETURNING receipt_id
      )
      SELECT id,subscription,receipt_id FROM device CROSS JOIN latest`,
      [req.user.id, req.sessionHash],
    );
    if (!device) throw new RequestError(400, "Enable notifications on this device first.");
    try {
      await delivery.push(
        device.subscription,
        { kind: "test", tag: "devaro-test", receipt: device.receipt_id },
        "devaro-test",
      );
    } catch (error) {
      if ([404, 410].includes(error.statusCode)) {
        await pool.query("DELETE FROM reminder_channels WHERE id=$1", [device.id]);
        throw new RequestError(410, "Your subscription expired. Enable push again.");
      }
      await pool.query("UPDATE push_tests SET accepted=false WHERE receipt_id=$1", [
        device.receipt_id,
      ]);
      throw new RequestError(502, "The push service could not accept this test. Try again later.");
    }
    await pool.query("UPDATE push_tests SET accepted=true WHERE receipt_id=$1", [
      device.receipt_id,
    ]);
    res.json({ accepted: true });
  };
}

export function confirmPush(pool) {
  return async (req, res) => {
    if (!req.user) throw new RequestError(401, "Please sign in again.");
    const receipt = req.body?.receipt;
    if (
      typeof receipt !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(receipt)
    )
      throw new RequestError(400, "Invalid notification receipt.");
    // Receipt IDs are sent only inside encrypted push payloads. A stale receipt
    // cannot update another signed-in browser, even on the same account.
    const { rowCount } = await pool.query(
      `
      WITH device AS (
        SELECT id FROM reminder_channels WHERE user_id=$1 AND session_hash=$2 AND kind='push'
      ), test AS (
        UPDATE push_tests SET confirmed_at=coalesce(confirmed_at,now())
        WHERE channel_id IN (SELECT id FROM device) AND receipt_id=$3
          AND requested_at>=now()-interval '48 hours' RETURNING 1
      ), reminder AS (
        UPDATE reminder_deliveries SET confirmed_at=coalesce(confirmed_at,now()),retry_at=NULL,retry_pending=false
        WHERE channel_id IN (SELECT id FROM device) AND receipt_id=$3
          AND due_at>=now()-interval '48 hours' RETURNING 1
      )
      SELECT * FROM test UNION ALL SELECT * FROM reminder`,
      [req.user.id, req.sessionHash, receipt],
    );
    if (!rowCount) throw new RequestError(404, "Notification no longer available.");
    res.json({ confirmed: true });
  };
}

export function deliveryActivity(pool, delivery) {
  return async (req, res) => {
    const params = [req.user.id, req.sessionHash];
    const {
      rows: [test],
    } = await pool.query(
      `
      SELECT p.requested_at AS "requestedAt",floor(extract(epoch FROM now()-p.requested_at))::int AS "ageSeconds",p.accepted,p.confirmed_at AS "confirmedAt"
      FROM push_tests p JOIN reminder_channels c ON c.id=p.channel_id
      WHERE c.kind='push' AND c.session_hash=$2 AND c.user_id=$1
        AND p.requested_at>=now()-interval '48 hours'`,
      params,
    );
    const { rows: recent } = await pool.query(
      `
      SELECT c.kind,t.label,d.due_at AS "dueAt",d.attempts,d.sent_at AS "sentAt",
        d.confirmed_at AS "confirmedAt",CASE WHEN d.retry_pending THEN d.retry_at END AS "retryAt",
        CASE WHEN d.confirmed_at IS NOT NULL THEN 'confirmed'
          WHEN d.sent_at IS NOT NULL THEN 'accepted'
          WHEN d.retry_at IS NULL OR (d.attempts>=5 AND d.retry_at<=now()) THEN 'failed'
          WHEN d.due_at<now()-interval '24 hours' OR t.done OR t.id IS NULL
            OR t.schedule #>> '{reminder,dismissed}'='true'
            OR coalesce(t.schedule #>> '{reminder,snoozedUntil}',t.schedule #>> '{reminder,at}')::timestamptz IS DISTINCT FROM d.due_at
            OR (c.kind='email' AND NOT $3::boolean) THEN 'stopped'
          WHEN d.retry_pending THEN 'retry'
          ELSE 'sending' END AS status
      FROM reminder_deliveries d JOIN reminder_channels c ON c.id=d.channel_id
      LEFT JOIN tasks t ON t.id=d.task_id AND EXISTS(SELECT 1 FROM lists l WHERE l.id=t.list_id AND l.user_id=c.user_id)
      WHERE c.user_id=$1 AND (c.kind='email' OR c.session_hash=$2)
        AND d.due_at>=now()-interval '48 hours'
      ORDER BY d.due_at DESC, d.channel_id,d.task_id LIMIT 6`,
      [...params, Boolean(delivery?.mail)],
    );
    res.json({ test: test ?? null, recent });
  };
}
