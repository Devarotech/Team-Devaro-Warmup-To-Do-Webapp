import webpush from "web-push";
import { createHash } from "node:crypto";

export function resendTransport(env = process.env, post = fetch) {
  const sender = env.REMINDER_FROM || env.RECOVERY_FROM;
  if (!env.RESEND_API_KEY || !sender) return null;
  return async ({ to, subject, text, key }) => {
    const response = await post("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      redirect: "error",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify({ from: sender, to: [to], subject, text }),
    });
    if (!response.ok)
      throw Object.assign(new Error("Email delivery failed"), { statusCode: response.status });
  };
}

// SendGrid Single Sender Verification supports a verified individual address
// during testing. Use only an address verified with the selected provider.
export function mailTransport(env = process.env, post = fetch) {
  if (!env.SENDGRID_API_KEY || !env.REMINDER_FROM) return resendTransport(env, post);
  return async ({ to, text, subject, key }) => {
    const result = await post("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: "Bearer " + env.SENDGRID_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: to }] }],
        from: { email: env.REMINDER_FROM, name: "Devaro Tasks" },
        subject,
        content: [{ type: "text/plain", value: text }],
        custom_args: { delivery: key },
        tracking_settings: {
          click_tracking: { enable: false, enable_text: false },
          open_tracking: { enable: false },
        },
      }),
    });
    if (!result.ok)
      throw Object.assign(new Error("Email delivery failed"), { statusCode: result.status });
  };
}

export async function createDelivery(
  pool,
  { origin = "http://localhost:3000", env = process.env, mail = mailTransport(env), sendPush } = {},
) {
  const generated = webpush.generateVAPIDKeys();
  await pool.query(
    "INSERT INTO push_identity(public_key,private_key) VALUES ($1,$2) ON CONFLICT DO NOTHING",
    [generated.publicKey, generated.privateKey],
  );
  const {
    rows: [identity],
  } = await pool.query("SELECT public_key,private_key FROM push_identity WHERE singleton");
  const vapidDetails = {
    subject:
      env.VAPID_SUBJECT || (origin.startsWith("https://") ? origin : "mailto:dev@example.org"),
    publicKey: identity.public_key,
    privateKey: identity.private_key,
  };
  const push =
    sendPush ??
    (async (subscription, message, topic) => {
      await webpush.sendNotification(subscription, JSON.stringify(message), {
        vapidDetails,
        TTL: 1800,
        urgency: "normal",
        topic,
        timeout: 8000,
      });
    });
  return {
    publicKey: identity.public_key,
    mail,
    push,
    origin,
    testOnly: !!mail && /@resend\.dev\b/i.test(env.REMINDER_FROM || env.RECOVERY_FROM || ""),
  };
}

// Recompute eligibility from current records instead of enqueuing copies of
// private task data. Completed, dismissed and deleted tasks drop out immediately.
const eligible = `
  SELECT c.id AS channel_id,t.id AS task_id,c.kind,c.subscription,c.unsubscribe_key,
    t.label,u.email,time.due_at
  FROM reminder_channels c
  JOIN users u ON u.id=c.user_id
  JOIN lists l ON l.user_id=c.user_id
  JOIN tasks t ON t.list_id=l.id
  LEFT JOIN sessions s ON s.token_hash=c.session_hash AND s.user_id=u.id
  CROSS JOIN LATERAL (SELECT coalesce(t.schedule #>> '{reminder,snoozedUntil}',
      t.schedule #>> '{reminder,at}')::timestamptz AS due_at) time
  WHERE NOT t.done AND t.schedule ? 'reminder'
   AND (t.schedule #>> '{reminder,dismissed}') IS DISTINCT FROM 'true'
   AND ((c.kind='push' AND s.expires_at>now()) OR (c.kind='email' AND $1::boolean))
   AND time.due_at BETWEEN greatest(c.enabled_at,now()-interval '24 hours') AND now()`;

async function claim(pool, source) {
  // A short lease and unique key protect concurrent workers and survive restarts.
  const { rows } = await pool.query(
    `WITH active AS ( ${eligible} ), candidate AS (
    SELECT a.channel_id,a.task_id,a.due_at FROM active a
    LEFT JOIN reminder_deliveries d USING(channel_id,task_id,due_at)
    WHERE d.channel_id IS NULL OR (d.confirmed_at IS NULL AND d.retry_at<=now() AND d.attempts<5)
    ORDER BY a.due_at,a.task_id,a.channel_id LIMIT 1
  )
  INSERT INTO reminder_deliveries(channel_id,task_id,due_at,retry_at)
    SELECT channel_id,task_id,due_at,now()+interval '2 minutes' FROM candidate
    ON CONFLICT(channel_id,task_id,due_at) DO UPDATE SET
      attempts=reminder_deliveries.attempts+1,retry_pending=false,retry_at=now()+interval '2 minutes'
    WHERE reminder_deliveries.confirmed_at IS NULL AND reminder_deliveries.retry_at<=now() AND reminder_deliveries.attempts<5
    RETURNING channel_id,task_id,due_at,attempts,receipt_id`,
    [Boolean(source.mail)],
  );
  return rows[0];
}

async function dispatch(pool, source, job) {
  const ids = [job.channel_id, job.task_id, job.due_at];
  const {
    rows: [entry],
  } = await pool.query(
    `SELECT * FROM (${eligible}) a
   WHERE a.channel_id=$2 AND a.task_id=$3 AND a.due_at=$4`,
    [Boolean(source.mail), ...ids],
  );
  if (!entry) {
    await pool.query(
      "DELETE FROM reminder_deliveries WHERE channel_id=$1 AND task_id=$2 AND due_at=$3",
      ids,
    );
    return;
  }
  const key = createHash("sha256").update(JSON.stringify(ids)).digest("base64url").slice(0, 32);
  let retry = null,
    success = false;
  try {
    if (entry.kind === "push") {
      // A lock screen need not expose task names or account information.
      await source.push(
        entry.subscription,
        { kind: "reminder", tag: key, receipt: job.receipt_id },
        key,
      );
    } else {
      await source.mail({
        to: entry.email,
        key,
        subject: "Your Devaro task reminder",
        text: `A task reminder is due.\n\n${entry.label}\n\nReview your reminders\n${source.origin}/dashboard#reminders\n\nYou enabled email reminders in Devaro Tasks. Stop these emails at\n${source.origin}/unsubscribe#${entry.unsubscribe_key}`,
      });
    }
    success = true;
  } catch (error) {
    const status = error.statusCode;
    if (entry.kind === "push" && [404, 410].includes(status)) {
      await pool.query("DELETE FROM reminder_channels WHERE id=$1 AND kind='push'", [
        entry.channel_id,
      ]);
      return;
    }
    if (job.attempts < 5 && (!status || status >= 500 || [408, 425, 429].includes(status)))
      retry = [60, 300, 900, 3600][job.attempts - 1];
    console.warn(
      "Reminder delivery failed",
      entry.kind,
      status ?? "transport",
      retry ? "retry" : "stopped",
    );
  }
  await pool.query(
    `UPDATE reminder_deliveries SET sent_at=CASE WHEN $4 THEN now() END,
    retry_pending=($5::int IS NOT NULL AND confirmed_at IS NULL),
    retry_at=CASE WHEN confirmed_at IS NULL THEN now()+$5::int*interval '1 second' END WHERE channel_id=$1 AND task_id=$2 AND due_at=$3 AND attempts=$6`,
    [...ids, success, retry, job.attempts],
  );
}

export async function deliverDue(pool, source, limit = 20, stopped = () => false) {
  let count = 0;
  while (count < limit && !stopped()) {
    const job = await claim(pool, source);
    if (!job) break;
    await dispatch(pool, source, job);
    count++;
  }
  return count;
}

export function runWorker(pool, source) {
  let timer,
    running,
    stopping = false,
    lastCleanup = 0;
  function tick() {
    running = (async () => {
      if (Date.now() - lastCleanup > 3600000) {
        await pool.query("DELETE FROM push_tests WHERE requested_at<now()-interval '48 hours'");
        await pool.query("DELETE FROM reminder_deliveries WHERE due_at<now()-interval '48 hours'");
        await pool.query(
          "DELETE FROM reminder_verifications WHERE requested_at<now()-interval '15 minutes'",
        );
        await pool.query("DELETE FROM sessions WHERE expires_at<=now()");
        lastCleanup = Date.now();
      }
      return deliverDue(pool, source, 20, () => stopping);
    })()
      .catch((error) => console.error("Notification worker failed", error.code || error.name))
      .then((count) => {
        if (!stopping) timer = setTimeout(tick, count === 20 ? 1000 : 20000).unref();
      });
  }
  tick();
  return async () => {
    stopping = true;
    clearTimeout(timer);
    await running;
  };
}
