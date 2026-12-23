import { Resend } from "resend";

const REPLY_TO = "thobelani.cele@icloud.com";
const FROM = process.env.EMAIL_FROM ?? "FxInsites <onboarding@resend.dev>";
const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function getClient(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  return key ? new Resend(key) : null;
}

async function sendEmail(to: string, subject: string, html: string, fallbackLink: string): Promise<void> {
  const client = getClient();

  if (!client && process.env.NODE_ENV === "production") {
    // Never log the link on the live site: anyone reading the logs could use it.
    console.error(`[email] Not sent: "${subject}". RESEND_API_KEY is not set.`);
    return;
  }

  if (!client) {
    // No RESEND_API_KEY yet; log the link so the flow is testable end-to-end locally.
    console.log(`[email] RESEND_API_KEY not set. Would send "${subject}" to ${to}:\n${fallbackLink}`);
    return;
  }

  // Resend reports a refusal in its answer instead of throwing.
  const { data, error } = await client.emails.send({
    from: FROM,
    to,
    subject,
    html,
    replyTo: REPLY_TO,
  });
  if (error) console.error(`[email] Not sent: "${subject}". Resend said: ${error.name}: ${error.message}`);
  else console.log(`[email] Sent: "${subject}" (${data.id})`);
}

export async function sendVerificationEmail(to: string, token: string): Promise<void> {
  const link = `${APP_URL}/api/auth/verify-email?token=${token}`;
  await sendEmail(
    to,
    "Verify your FxInsites email",
    `<p>Welcome to FxInsites. Click the button below to verify your email address:</p>
     <p>
       <a href="${link}"
          style="display:inline-block;padding:12px 24px;background-color:#18181b;color:#fafafa;
                 text-decoration:none;border-radius:9999px;font-family:sans-serif;font-size:14px;
                 font-weight:500;">
         Verify email
       </a>
     </p>
     <p style="font-family:sans-serif;font-size:13px;color:#71717a;">
       Or paste this link into your browser: <a href="${link}">${link}</a>
     </p>
     <p style="font-family:sans-serif;font-size:13px;color:#71717a;">This link expires in 24 hours.</p>`,
    link
  );
}

export async function sendPasswordResetEmail(to: string, token: string): Promise<void> {
  const link = `${APP_URL}/reset-password?token=${token}`;
  await sendEmail(
    to,
    "Reset your FxInsites password",
    `<p>We received a request to reset your password. Click the link below to choose a new one:</p>
     <p><a href="${link}">${link}</a></p>
     <p>This link expires in 1 hour. If you didn't request this, you can safely ignore this email.</p>`,
    link
  );
}

export async function sendEmailChangeConfirmation(to: string, token: string): Promise<void> {
  const link = `${APP_URL}/api/auth/change-email/confirm?token=${token}`;
  await sendEmail(
    to,
    "Confirm your new FxInsites email",
    `<p>Click the button below to confirm this address as your new FxInsites login email:</p>
     <p>
       <a href="${link}"
          style="display:inline-block;padding:12px 24px;background-color:#18181b;color:#fafafa;
                 text-decoration:none;border-radius:9999px;font-family:sans-serif;font-size:14px;
                 font-weight:500;">
         Confirm email change
       </a>
     </p>
     <p style="font-family:sans-serif;font-size:13px;color:#71717a;">
       Or paste this link into your browser: <a href="${link}">${link}</a>
     </p>
     <p style="font-family:sans-serif;font-size:13px;color:#71717a;">This link expires in 1 hour.</p>`,
    link
  );
}

export async function sendEmailChangeNotice(to: string, newEmail: string): Promise<void> {
  await sendEmail(
    to,
    "Your FxInsites email is changing",
    `<p>A request was made to change the email on your FxInsites account to <strong>${escapeHtml(newEmail)}</strong>.</p>
     <p>The change won't take effect until that new address is confirmed. If this wasn't you, log in and change your password right away.</p>`,
    `${APP_URL}/account`
  );
}

/**
 * For accounts with no password: the change only goes through once the CURRENT
 * address approves it, so a stolen login session alone can't move the account.
 */
export async function sendEmailChangeApproval(to: string, newEmail: string, token: string): Promise<void> {
  const link = `${APP_URL}/api/auth/change-email/approve?token=${token}`;
  await sendEmail(
    to,
    "Approve your FxInsites email change",
    `<p>Someone asked to change the email on your FxInsites account to <strong>${escapeHtml(newEmail)}</strong>.</p>
     <p>If that was you, click the button below to approve it. The change also needs to be confirmed from the new address.</p>
     <p>
       <a href="${link}"
          style="display:inline-block;padding:12px 24px;background-color:#18181b;color:#fafafa;
                 text-decoration:none;border-radius:9999px;font-family:sans-serif;font-size:14px;
                 font-weight:500;">
         Approve email change
       </a>
     </p>
     <p style="font-family:sans-serif;font-size:13px;color:#71717a;">
       Or paste this link into your browser: <a href="${link}">${link}</a>
     </p>
     <p style="font-family:sans-serif;font-size:13px;color:#71717a;">
       This link expires in 1 hour. If this wasn't you, do nothing and the change will not happen.
     </p>`,
    link
  );
}

/** The Behaviour Guard's alert. `until` is when the break ends, already written out, or null for a plain warning. */
export async function sendGuardAlertEmail(
  to: string,
  title: string,
  reason: string,
  until: string | null
): Promise<void> {
  const link = `${APP_URL}/guard`;
  const pause = until
    ? `<p>New trade plans in FxInsites are paused until <strong>${escapeHtml(until)}</strong>. You chose this break yourself, while you were calm.</p>
     <p>We can't stop trades at your broker, so please step away from it too.</p>`
    : `<p>Nothing is paused. Take a breath before your next trade.</p>`;
  await sendEmail(
    to,
    `Behaviour Guard: ${title}`,
    `<p><strong>${escapeHtml(title)}</strong></p>
     <p>${escapeHtml(reason)}</p>
     ${pause}
     <p><a href="${link}">See what the guard noticed</a></p>`,
    link
  );
}
