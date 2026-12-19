// This controller receives eligibility from the server, never the device clock.
export function createBirthdayController({api, app, overlay, onStatus = () => {}}) {
  let status = {eligible:false}, allowed = false, dialog = null, preview = false;
  let previousFocus = null, previousEvent = null, revision = 0;
  const host = document.createElement('div');
  document.body.append(host);

  function close() {
    host.replaceChildren(); dialog = null; preview = false;
    const pendingDialog = overlay.querySelector('[data-quest-dialog]');
    app.inert = Boolean(pendingDialog); overlay.inert = false;
    if (pendingDialog) (pendingDialog.querySelector('button') || pendingDialog).focus();
    else if (previousFocus?.isConnected) previousFocus.focus();
    else app.querySelector('button')?.focus();
  }
  function entry() {
    const slot = app.querySelector('[data-event-slot]');
    if (!slot) return;
    slot.replaceChildren();
    if (!allowed || !status.eligible) return;
    const button = document.createElement('button');
    button.className = 'btn small'; button.textContent = 'Your birthday celebration';
    button.onclick = () => open(status);
    slot.append(button);
  }
  function open(event) {
    if (dialog) close();
    previousFocus = document.activeElement; preview = event.preview === true;
    host.innerHTML = `<div class="dq-birthday-backdrop"><section class="dq-birthday" role="dialog" aria-modal="true" aria-labelledby="dq-birthday-title" aria-describedby="dq-birthday-copy">
      <p class="eyebrow" data-event-label></p>
      <div class="dq-birthday-stars" aria-hidden="true"><span></span><span></span><span></span></div>
      <div class="dq-birthday-ellie" data-ellie-state="celebrate"><div class="dq-ellie-character" role="img" aria-label="Ellie celebrates with you"></div></div>
      <h1 id="dq-birthday-title">Happy Birthday, Tailer</h1>
      <p id="dq-birthday-copy"></p>
      <p>Today is yours. Your next chapter can wait until you’re ready.</p>
      <p class="dq-birthday-note" role="status" aria-live="polite"></p>
      <button type="button" class="btn primary" data-event-dismiss></button>
    </section></div>`;
    dialog = host.querySelector('[role=dialog]');
    dialog.querySelector('[data-event-label]').textContent = preview ? 'GAME MASTER PREVIEW' : 'A SPECIAL CHAPTER';
    dialog.querySelector('#dq-birthday-copy').textContent = event.firstReveal
      ? 'A little adventure, made just for you. Ellie and your seven worlds are here whenever you want to explore.'
      : 'Another year, another chapter. Ellie is here to celebrate you and every step you take.';
    const button = dialog.querySelector('[data-event-dismiss]');
    button.textContent = preview ? 'Close preview' : 'Continue my adventure';
    button.onclick = async () => {
      if (preview) { close(); return; }
      button.disabled = true; revision++;
      try { status = await api('birthday/dismiss',{eventId:event.eventId}); onStatus(status); close(); entry(); }
      catch { button.disabled = false; const note = dialog?.querySelector('[role=status]'); if(note) note.textContent = 'Could not save. Reconnect and try again; your progress is safe.'; }
    };
    app.inert = true; overlay.inert = true; button.focus();
    if (!preview) api('birthday/viewed',{eventId:event.eventId}).catch(() => {});
  }
  host.addEventListener('keydown', event => {
    if (!dialog) return;
    if (event.key === 'Tab') { event.preventDefault(); dialog.querySelector('button')?.focus(); }
    if (event.key === 'Escape') { event.preventDefault(); dialog.querySelector('button')?.click(); }
  });
  return {
    get revision() { return revision; },
    update(next, canShow, isMaster = false) {
      if (preview && !isMaster) close();
      status = next || {eligible:false}; allowed = canShow;
      if ((!allowed || !status.eligible || previousEvent !== status.eventId) && dialog && !preview) close();
      previousEvent = status.eventId;
      if (allowed && status.eligible && status.shouldShow && !dialog && !overlay.children.length) open(status);
      if (dialog) { app.inert = true; overlay.inert = true; }
      entry();
    },
    async preview() { open(await api('admin/birthday-preview')); }
  };
}
