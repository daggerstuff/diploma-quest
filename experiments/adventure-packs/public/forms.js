const messages = {
  invalid_credentials: "Email or password was not recognized. Try again.",
  registration_closed: "Registration is closed on this installation.",
  account_unavailable: "This account cannot be created. Try signing in.",
  invalid_input: "Check the fields and try again.",
  invalid_recovery_token: "That recovery token is invalid, expired or already used.",
  authentication_rate_limited: "Too many attempts. Wait before trying again.",
  authentication_busy: "Sign-in is busy. Try again shortly.",
  authentication_required: "Your session expired. Sign in again before continuing.",
  current_password_invalid: "Your current password was not recognized.",
  password_changed: "Your password changed in another request. Sign in again.",
  password_confirmation_mismatch: "The new passwords do not match.",
  pack_entitlement_required: "This paid adventure needs an active entitlement.",
  publisher_account_requires_operator: "Publisher accounts must be changed by the local operator.",
  quest_locked_or_mastered: "This quest has changed. Return to the adventure map to see your progress.",
};

for (const form of document.querySelectorAll("form[data-api]")) {
  if (!(form instanceof HTMLFormElement)) continue;
  let pending;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const status = form.querySelector('[role="alert"]');
    const button = form.querySelector("button");
    if (!(status instanceof HTMLElement) || !(button instanceof HTMLButtonElement) || button.disabled) return;
    const data = new FormData(form);
    const body = {};
    const answers = {};
    for (const [key, value] of data) {
      if (key.startsWith("answer:")) answers[key.slice(7)] = value;
      else if (key !== "actor") body[key] = value;
    }
    const assessment = form.dataset.api.endsWith("/attempts");
    if (assessment) body.answers = answers;
    const serialized = JSON.stringify(body);
    if (pending && pending.body !== serialized) {
      status.textContent = "Your previous submission has an uncertain outcome. Retry it unchanged or return to the map before changing answers.";
      return;
    }
    pending ??= { body: serialized, key: crypto.randomUUID() };
    button.disabled = true;
    form.setAttribute("aria-busy", "true");
    status.textContent = "Saving…";
    try {
      const response = await fetch(form.dataset.api, {
        method: "POST", credentials: "same-origin", signal: AbortSignal.timeout(12000),
        headers: { "Content-Type": "application/json", ...(assessment ? { "Idempotency-Key": pending.key } : {}) },
        body: pending.body,
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status < 500) pending = undefined;
        status.textContent = messages[result.error] ?? "The request could not be completed. Try again, or return to your journal.";
        if (response.status === 401) {
          const link = document.createElement("a");
          link.href = "/signin";
          link.textContent = " Sign in";
          status.append(link);
        }
        return;
      }
      const next = form.dataset.next.replace("{id}", result.enrollment?.id ?? "").replace("{attempt}", result.attempt?.id ?? "");
      window.location.assign(next);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      status.textContent = "Connection interrupted. Your answers remain here. Retry unchanged to safely check the same submission, or return to the map to check saved progress.";
    } finally {
      button.disabled = false;
      form.removeAttribute("aria-busy");
    }
  });
}
